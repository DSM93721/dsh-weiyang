// A DSH LLM adapter that exposes declarative model aliases and routes them to
// other registered DSH routes. Provider wire protocols stay in upstream
// adapters; this layer owns capability gating and pre-content failover only.

import {
  capabilitiesOf,
  normalizeGatewayConfig,
  resolveAliasInfo,
  selectEligible,
} from './catalog.js';

const NON_CONTENT_CHUNKS = new Set(['block-start', 'usage']);

function abortFailure() {
  return { code: 'ABORTED', message: 'request was aborted' };
}

function errorText(error) {
  return typeof error?.message === 'string' && error.message ? error.message : String(error || 'unknown error');
}

/** Keep provider diagnostics useful without echoing credential-shaped text. */
export function safeDiagnostic(text, limit = 280) {
  return String(text ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(/\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|password|secret)\s*[:=]\s*\S+/gi, '[redacted]')
    .replace(/\b(?:sk|gh[pousr]_|xox[baprs])[-_][A-Za-z0-9_-]{10,}/gi, '[redacted]')
    .slice(0, limit);
}

function failureOf(error, signal) {
  const supplied = error && typeof error === 'object' && error.failure && typeof error.failure === 'object'
    ? error.failure
    : null;
  const code = typeof supplied?.code === 'string' && supplied.code
    ? supplied.code
    : typeof error?.code === 'string' && error.code
      ? error.code
      : signal?.aborted
        ? 'ABORTED'
        : 'STREAM_CLOSED';
  const failure = {
    code,
    message: safeDiagnostic(supplied?.message ?? errorText(error)),
  };
  for (const field of ['status', 'providerRetryAfterMs', 'requestId', 'traceId', 'offloadImages']) {
    if (supplied?.[field] !== undefined) failure[field] = supplied[field];
  }
  if (typeof failure.message !== 'string' || failure.message.length === 0) failure.message = 'upstream model call failed';
  return failure;
}

function finishFailure(failure, signal) {
  const kind = failure?.code === 'ABORTED' || signal?.aborted ? 'aborted' : 'error';
  return { type: 'finish', reason: { kind, failure } };
}

function finishOf(terminal) {
  if (!terminal || terminal.type !== 'finish' || !terminal.reason || typeof terminal.reason !== 'object') return null;
  return terminal.reason;
}

function isSuccessfulFinish(reason) {
  return reason?.kind !== 'error' && reason?.kind !== 'aborted';
}

export class ModelGatewayAdapter {
  constructor({ ctx, config }) {
    this.ctx = ctx;
    this.config = normalizeGatewayConfig(config || {});
    this.route = this.config.route;
    this.aliases = new Map(this.config.models.map((alias) => [alias.id, alias]));
  }

  providerInfo(provider) {
    return { id: provider, name: this.config.providerName };
  }

  providerRetryPolicy(_provider) {
    return undefined;
  }

  imageRequestPricing(_provider, _model) {
    return undefined;
  }

  imageRequestTarget(_provider, _model, image) {
    return {
      width: image.width,
      height: image.height,
      maxImageBytes: image.bytes,
      imageTargetBytes: image.bytes,
    };
  }

  async listModels(provider) {
    if (provider !== this.route) return [];
    const aliases = this.config.models.filter((alias) => alias.enabled);
    const infos = await Promise.all(aliases.map((alias) => this.resolveModel(this.route, alias.id)));
    return infos.map((info) => ({
      provider: this.route,
      id: info.id,
      name: info.name,
      ...(info.description === undefined ? {} : { description: info.description }),
      ...(info.inputModalities === undefined ? {} : { inputModalities: info.inputModalities }),
    }));
  }

  async resolveModel(provider, model, signal) {
    if (provider !== this.route) return { provider, id: model, name: model };
    const alias = this.aliases.get(model);
    if (!alias || !alias.enabled) return { provider, id: model, name: model };
    const states = await this.#targetStates(alias, signal);
    return resolveAliasInfo(this.route, alias, states);
  }

  async prepareCall(provider, model, signal) {
    if (signal?.aborted) throw Object.assign(new Error('request was aborted'), { code: 'ABORTED' });
    if (provider !== this.route) {
      return { model: { provider, id: model, name: model }, stream: (options) => this.#unknownModel(options, model) };
    }
    const alias = this.aliases.get(model);
    if (!alias || !alias.enabled) {
      return { model: { provider, id: model, name: model }, stream: (options) => this.#unknownModel(options, model) };
    }
    const states = await this.#targetStates(alias, signal);
    const info = resolveAliasInfo(this.route, alias, states);
    return {
      model: info,
      stream: (options) => this.#streamAlias(alias, states, options),
    };
  }

  async *stream(options) {
    if (options?.signal?.aborted) {
      yield finishFailure(abortFailure(), options.signal);
      return;
    }
    const prepared = await this.prepareCall(options?.provider, options?.model, options?.signal);
    yield* prepared.stream(options);
  }

  async #targetStates(alias, signal) {
    let providers;
    try {
      const listed = this.ctx.llm.listProviders ? this.ctx.llm.listProviders() : [];
      providers = new Set((Array.isArray(listed) ? listed : []).map((entry) => entry?.id).filter(Boolean));
    } catch (error) {
      providers = new Set();
    }
    return Promise.all(alias.targets.map(async (target) => {
      const base = { target, enabled: target.enabled, available: false, diagnostic: undefined };
      if (!target.enabled) return { ...base, diagnostic: 'target disabled' };
      if (!providers.has(target.provider)) {
        return { ...base, diagnostic: `upstream provider "${target.provider}" is not registered` };
      }
      try {
        if (typeof this.ctx.llm.resolveModelInfo !== 'function') {
          return { ...base, diagnostic: 'upstream llm.resolveModelInfo is unavailable' };
        }
        const upstreamInfo = await this.ctx.llm.resolveModelInfo(target.provider, target.model, signal);
        return {
          ...base,
          available: true,
          upstreamInfo,
          capabilities: capabilitiesOf(target, upstreamInfo),
        };
      } catch (error) {
        if (signal?.aborted) throw Object.assign(new Error('request was aborted'), { code: 'ABORTED' });
        return { ...base, diagnostic: safeDiagnostic(errorText(error)) };
      }
    }));
  }

  async * #unknownModel(options, model) {
    if (options?.signal?.aborted) {
      yield finishFailure(abortFailure(), options.signal);
      return;
    }
    yield {
      type: 'finish',
      reason: {
        kind: 'error',
        failure: {
          code: 'UNKNOWN_MODEL',
          message: `模型别名 "${model}" 未在 weiyang 模型网关中配置或已禁用`,
        },
      },
    };
  }

  async * #streamAlias(alias, states, options) {
    if (options?.signal?.aborted) {
      yield finishFailure(abortFailure(), options.signal);
      return;
    }
    const selection = selectEligible(alias, states, options);
    if (selection.candidates.length === 0) {
      const anyAvailable = states.some((state) => state.enabled && state.available);
      const code = typeof options?.reasoningEffort === 'string'
        ? 'UNSUPPORTED_REASONING_EFFORT'
        : anyAvailable ? 'NO_CAPABLE_MODEL' : 'NO_ADAPTER';
      const requirements = [
        selection.needsTools || alias.requires?.tools ? 'tools' : null,
        selection.wantsVision ? 'vision' : null,
        selection.wantsReasoning ? 'reasoning' : null,
        alias.requires?.minContext !== undefined ? `minContext=${alias.requires.minContext}` : null,
        typeof options?.reasoningEffort === 'string' ? `reasoningEffort=${options.reasoningEffort}` : null,
      ].filter(Boolean);
      yield {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            code,
            message: `模型别名 "${alias.id}" 没有满足条件的可用上游 target${requirements.length ? `（要求：${requirements.join('、')}）` : ''}`,
          },
        },
      };
      return;
    }

    const attempted = [];
    let lastFailure = null;
    for (let index = 0; index < selection.candidates.length; index += 1) {
      const state = selection.candidates[index];
      const target = state.target;
      attempted.push(`${target.provider}/${target.model}`);
      const upstreamOptions = { ...options, provider: target.provider, model: target.model };
      let buffered = [];
      let committed = false;
      let terminal = null;
      let failure = null;

      try {
        for await (const chunk of this.ctx.llm.stream(upstreamOptions)) {
          if (options?.signal?.aborted) {
            failure = abortFailure();
            break;
          }
          if (!chunk || typeof chunk !== 'object') continue;
          if (chunk.type === 'finish') {
            terminal = chunk;
            break;
          }
          if (!committed) {
            if (NON_CONTENT_CHUNKS.has(chunk.type)) {
              buffered.push(chunk);
            } else {
              committed = true;
              for (const pending of buffered) yield pending;
              buffered = [];
              yield chunk;
            }
          } else {
            yield chunk;
          }
        }
      } catch (error) {
        failure = failureOf(error, options?.signal);
      }

      const reason = terminal ? finishOf(terminal) : null;
      if (!failure && terminal && !reason) {
        failure = { code: 'STREAM_CLOSED', message: 'upstream returned an invalid terminal chunk' };
      }

      if (reason && isSuccessfulFinish(reason)) {
        for (const pending of buffered) yield pending;
        if (options?.signal?.aborted) {
          yield finishFailure(abortFailure(), options.signal);
        } else {
          yield terminal;
        }
        return;
      }

      if (!failure && reason) failure = failureOf({ failure: reason.failure || { message: 'upstream finished with an error', code: 'STREAM_CLOSED' } }, options?.signal);
      if (!failure) failure = { code: 'STREAM_CLOSED', message: 'upstream stream ended without a terminal finish chunk' };

      const canFallback = index + 1 < selection.candidates.length
        && !committed
        && !options?.signal?.aborted
        && failure.code !== 'ABORTED'
        && alias.fallbackOn.includes(failure.code);
      if (canFallback) {
        lastFailure = failure;
        continue;
      }

      if (!committed && index + 1 === selection.candidates.length && lastFailure) {
        failure = {
          ...failure,
          message: `${failure.message}（未央模型网关已尝试全部 target：${attempted.join('、')}）`,
        };
      } else if (committed && index + 1 < selection.candidates.length) {
        failure = {
          ...failure,
          message: `${failure.message}（未央模型网关在已输出内容后停止降级；已尝试 ${attempted.join('、')}）`,
        };
      }
      yield finishFailure(failure, options?.signal);
      return;
    }
  }

  /** Read-only catalog view for the `weiyang_models` tool. */
  async describeModels() {
    const models = [];
    for (const alias of this.config.models) {
      const states = await this.#targetStates(alias, undefined);
      const resolved = resolveAliasInfo(this.route, alias, states);
      models.push({
        id: alias.id,
        name: alias.name,
        ...(alias.description === undefined ? {} : { description: alias.description }),
        enabled: alias.enabled,
        requires: alias.requires,
        fallbackOn: alias.fallbackOn,
        resolved,
        targets: states.map((state) => {
          const vision = state.capabilities?.vision ?? state.target.vision;
          const contextWindow = state.capabilities?.contextWindow;
          return {
            provider: state.target.provider,
            model: state.target.model,
            enabled: state.enabled,
            available: state.available,
            declaredTools: state.target.tools,
            ...(vision === undefined ? {} : { vision }),
            ...(contextWindow === undefined ? {} : { contextWindow }),
            reasoningEfforts: state.capabilities?.reasoningEfforts ?? [],
            ...(state.diagnostic === undefined ? {} : { diagnostic: state.diagnostic }),
          };
        }),
      });
    }
    return models;
  }

  /** Static configuration/capability check; never sends a model request. */
  async checkModels() {
    const models = await this.describeModels();
    const errors = [];
    const warnings = [];
    if (models.length === 0) errors.push('没有配置任何模型别名');
    for (const model of models) {
      if (!model.enabled) continue;
      const available = model.targets.filter((target) => target.available);
      if (available.length === 0) {
        errors.push(`模型 "${model.id}" 没有当前可用的上游 target`);
        for (const target of model.targets) {
          if (target.diagnostic) warnings.push(`${model.id}: ${target.provider}/${target.model} 不可用：${target.diagnostic}`);
        }
        continue;
      }
      const requires = model.requires || {};
      if (requires.tools === true && !available.some((target) => target.declaredTools === true)) {
        errors.push(`模型 "${model.id}" 要求 tools，但没有可用 target 声明支持 tools`);
      }
      if (requires.vision === true && !available.some((target) => target.vision === true)) {
        errors.push(`模型 "${model.id}" 要求 vision，但没有可用 target 声明支持视觉`);
      }
      if (requires.reasoning === true && !available.some((target) => target.reasoningEfforts.length > 0)) {
        errors.push(`模型 "${model.id}" 要求 reasoning，但没有可用 target 声明推理级别`);
      }
      if (requires.minContext !== undefined && !available.some((target) => (target.contextWindow || 0) >= requires.minContext)) {
        errors.push(`模型 "${model.id}" 要求 minContext=${requires.minContext}，但没有可用 target 达到该上下文`);
      }
      for (const target of model.targets) {
        if (!target.available && target.diagnostic) {
          warnings.push(`${model.id}: ${target.provider}/${target.model} 当前不可用：${target.diagnostic}`);
        }
      }
      if (available.some((target) => target.declaredTools === true)) {
        warnings.push(`${model.id}: tools 支持来自配置声明，未通过真实工具调用验证`);
      }
    }
    return {
      ok: errors.length === 0,
      route: this.route,
      providerName: this.config.providerName,
      models,
      errors,
      warnings,
      network: false,
      verified: false,
    };
  }
}
