// Pure model-gateway configuration and capability policy.
//
// This module does not call a provider and does not know any wire protocol.
// It only validates the declarative onboarding contract and decides which
// upstream target is eligible for a request.

export const DEFAULT_FALLBACK_ON = Object.freeze([
  'RATE_LIMIT',
  'SERVER',
  'TIMEOUT',
  'TRANSPORT',
  'STREAM_CLOSED',
  'EMPTY_RESPONSE',
  'MALFORMED_RESPONSE',
  'QUOTA',
  'ACCOUNT_QUOTA',
  'MISSING_CREDENTIAL',
  'UNKNOWN_MODEL',
  'NO_ADAPTER',
  'MODEL_UNSUPPORTED',
  'CONTEXT_WINDOW_EXCEEDED',
]);

const CONFIG_KEYS = new Set(['route', 'providerName', 'models']);
const ALIAS_KEYS = new Set(['id', 'name', 'description', 'targets', 'requires', 'fallbackOn', 'enabled']);
const TARGET_KEYS = new Set(['provider', 'model', 'tools', 'vision', 'reasoningEfforts', 'contextWindow', 'enabled']);
const REQUIRE_KEYS = new Set(['tools', 'vision', 'reasoning', 'minContext']);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function fail(message) {
  throw new Error(`WEIYANG_MODEL_CONFIG: ${message}`);
}

function checkString(value, label, { allowEmpty = false } = {}) {
  if (typeof value !== 'string' || (!allowEmpty && value.trim().length === 0)) {
    fail(`${label} 必须是非空字符串`);
  }
  if (value.trim() !== value || /[\u0000-\u001f]/.test(value)) {
    fail(`${label} 不能含首尾空白或控制字符`);
  }
  return value;
}

function checkUnknownKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(`${label} 含未知字段 ${key}`);
  }
}

function checkBoolean(value, label) {
  if (typeof value !== 'boolean') fail(`${label} 必须是布尔值`);
  return value;
}

function uniqueStrings(value, label) {
  if (!Array.isArray(value)) fail(`${label} 必须是字符串数组`);
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const text = checkString(item, label);
    if (seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

/** Validate and normalize the `weiyang-model-gateway` row config. */
export function normalizeGatewayConfig(raw = {}) {
  if (!isObject(raw)) fail('config 必须是对象');
  checkUnknownKeys(raw, CONFIG_KEYS, 'config');
  const route = raw.route === undefined ? 'weiyang' : checkString(raw.route, 'route');
  const providerName = raw.providerName === undefined ? '未央模型网关' : checkString(raw.providerName, 'providerName');
  if (raw.models !== undefined && !Array.isArray(raw.models)) fail('models 必须是数组');
  const seenIds = new Set();
  const models = (raw.models || []).map((entry, index) => {
    const label = `models[${index}]`;
    if (!isObject(entry)) fail(`${label} 必须是对象`);
    checkUnknownKeys(entry, ALIAS_KEYS, label);
    const id = checkString(entry.id, `${label}.id`);
    if (seenIds.has(id)) fail(`重复的模型别名 id: ${id}`);
    seenIds.add(id);

    const enabled = entry.enabled === undefined ? true : checkBoolean(entry.enabled, `${label}.enabled`);
    const name = entry.name === undefined ? id : checkString(entry.name, `${label}.name`);
    let description;
    if (entry.description !== undefined) {
      if (typeof entry.description !== 'string') fail(`${label}.description 必须是字符串`);
      description = entry.description;
    }

    const requiresInput = entry.requires === undefined ? {} : entry.requires;
    if (!isObject(requiresInput)) fail(`${label}.requires 必须是对象`);
    checkUnknownKeys(requiresInput, REQUIRE_KEYS, `${label}.requires`);
    const requires = {};
    for (const key of ['tools', 'vision', 'reasoning']) {
      if (requiresInput[key] !== undefined) requires[key] = checkBoolean(requiresInput[key], `${label}.requires.${key}`);
    }
    if (requiresInput.minContext !== undefined) {
      if (!Number.isSafeInteger(requiresInput.minContext) || requiresInput.minContext < 0) {
        fail(`${label}.requires.minContext 必须是非负整数`);
      }
      requires.minContext = requiresInput.minContext;
    }

    const fallbackOn = entry.fallbackOn === undefined
      ? [...DEFAULT_FALLBACK_ON]
      : uniqueStrings(entry.fallbackOn, `${label}.fallbackOn`);
    if (!Array.isArray(entry.targets) || entry.targets.length === 0) fail(`${label}.targets 至少需要一个上游 target`);
    const seenTargets = new Set();
    const targets = entry.targets.map((target, targetIndex) => {
      const targetLabel = `${label}.targets[${targetIndex}]`;
      if (!isObject(target)) fail(`${targetLabel} 必须是对象`);
      checkUnknownKeys(target, TARGET_KEYS, targetLabel);
      const provider = checkString(target.provider, `${targetLabel}.provider`);
      if (provider === route) fail(`${targetLabel}.provider 不能指向网关自身 route "${route}"`);
      const model = checkString(target.model, `${targetLabel}.model`);
      const key = `${provider}\u0000${model}`;
      if (seenTargets.has(key)) fail(`${label} 含重复 target: ${provider}/${model}`);
      seenTargets.add(key);
      const out = { provider, model, enabled: target.enabled === undefined ? true : checkBoolean(target.enabled, `${targetLabel}.enabled`) };
      out.tools = target.tools === undefined ? true : checkBoolean(target.tools, `${targetLabel}.tools`);
      if (target.vision !== undefined) out.vision = checkBoolean(target.vision, `${targetLabel}.vision`);
      if (target.reasoningEfforts !== undefined) out.reasoningEfforts = uniqueStrings(target.reasoningEfforts, `${targetLabel}.reasoningEfforts`);
      if (target.contextWindow !== undefined) {
        if (!Number.isSafeInteger(target.contextWindow) || target.contextWindow <= 0) {
          fail(`${targetLabel}.contextWindow 必须是正整数`);
        }
        out.contextWindow = target.contextWindow;
      }
      return out;
    });

    return {
      id, name, ...(description === undefined ? {} : { description }),
      enabled, requires, fallbackOn, targets,
    };
  });
  return { route, providerName, models };
}

/** Map an upstream adapter's metadata plus a target declaration to routing capabilities. */
export function capabilitiesOf(target, upstreamInfo) {
  const upstreamReasoning = upstreamInfo?.reasoning?.efforts;
  const reasoningEfforts = target.reasoningEfforts ?? (
    Array.isArray(upstreamReasoning)
      ? upstreamReasoning.map((effort) => effort?.id).filter((id) => typeof id === 'string' && id.length > 0)
      : []
  );
  const upstreamDefault = upstreamInfo?.reasoning?.defaultEffort;
  const contextWindow = target.contextWindow ?? upstreamInfo?.context?.contextWindow;
  return {
    tools: target.tools === true,
    vision: target.vision === undefined ? upstreamInfo?.inputModalities?.includes('image') === true : target.vision,
    contextWindow: Number.isSafeInteger(contextWindow) && contextWindow > 0 ? contextWindow : undefined,
    reasoningEfforts,
    defaultReasoningEffort: typeof upstreamDefault === 'string' && reasoningEfforts.includes(upstreamDefault) ? upstreamDefault : undefined,
    defaultMaxTokens: Number.isSafeInteger(upstreamInfo?.defaultMaxTokens) && upstreamInfo.defaultMaxTokens > 0
      ? upstreamInfo.defaultMaxTokens
      : undefined,
    systemPromptUpdate: upstreamInfo?.systemPromptUpdate,
    toolUpdate: upstreamInfo?.toolUpdate,
  };
}

/** True when any request message carries a durable image block. */
export function requestHasImages(options) {
  if (!options || !Array.isArray(options.messages)) return false;
  for (const message of options.messages) {
    if (Array.isArray(message?.content) && message.content.some((block) => block?.type === 'image')) return true;
    if (message?.content?.type === 'image') return true;
  }
  return false;
}

/** True when the request needs tool-calling capability from the target route. */
export function requestNeedsTools(options) {
  if (!options) return false;
  return (Array.isArray(options.tools) && options.tools.length > 0)
    || (Array.isArray(options.toolHistory?.tools) && options.toolHistory.tools.length > 0);
}

/**
 * Select eligible upstream targets in configured order.
 * Tool requests are hard-filtered; image requests prefer vision targets but may
 * degrade to text-only targets unless the alias requires vision. Explicit
 * reasoning effort is always a hard filter.
 */
export function selectEligible(alias, states, options = {}) {
  const needsTools = requestNeedsTools(options);
  const wantsTools = alias.requires?.tools === true || needsTools;
  const wantsVision = alias.requires?.vision === true;
  const wantsReasoning = alias.requires?.reasoning === true;
  const minContext = alias.requires?.minContext;
  const effort = typeof options.reasoningEffort === 'string' ? options.reasoningEffort : undefined;
  const images = requestHasImages(options);

  const eligible = [];
  for (const state of states) {
    if (!state || !state.enabled || !state.available || !state.capabilities) continue;
    const cap = state.capabilities;
    if (wantsTools && cap.tools !== true) continue;
    if (wantsVision && cap.vision !== true) continue;
    if (wantsReasoning && cap.reasoningEfforts.length === 0) continue;
    if (minContext !== undefined && !(typeof cap.contextWindow === 'number' && cap.contextWindow >= minContext)) continue;
    if (effort !== undefined && !cap.reasoningEfforts.includes(effort)) continue;
    eligible.push({ state, order: eligible.length, vision: cap.vision === true });
  }
  if (images && !wantsVision) {
    eligible.sort((left, right) => Number(right.vision) - Number(left.vision) || left.order - right.order);
  }
  return { candidates: eligible.map((entry) => entry.state), needsTools, wantsVision, wantsReasoning, images };
}

/**
 * Intersect metadata exposed by an alias so DSH projects images and tool
 * history conservatively before the proxy forwards to an upstream route.
 */
export function resolveAliasInfo(route, alias, states) {
  const available = states.filter((state) => state.available && state.capabilities);
  const base = {
    provider: route,
    id: alias.id,
    name: alias.name,
    ...(alias.description === undefined ? {} : { description: alias.description }),
  };
  if (available.length === 0) return base;

  const modalities = new Set(['text']);
  if (available.some((state) => state.capabilities.vision)) modalities.add('image');

  const info = { ...base, inputModalities: [...modalities] };

  const contexts = available.map((state) => state.capabilities.contextWindow);
  if (contexts.every((value) => Number.isSafeInteger(value) && value > 0)) {
    info.context = { contextWindow: Math.min(...contexts) };
  }

  const outputCaps = available.map((state) => state.capabilities.defaultMaxTokens);
  if (outputCaps.every((value) => Number.isSafeInteger(value) && value > 0)) {
    info.defaultMaxTokens = Math.min(...outputCaps);
  }

  let efforts = available[0].capabilities.reasoningEfforts.slice();
  for (const state of available.slice(1)) {
    const supported = new Set(state.capabilities.reasoningEfforts);
    efforts = efforts.filter((id) => supported.has(id));
  }
  if (efforts.length > 0) {
    const firstDefault = available[0].capabilities.defaultReasoningEffort;
    info.reasoning = {
      efforts: efforts.map((id) => ({ id, name: id })),
      ...(firstDefault !== undefined && efforts.includes(firstDefault) ? { defaultEffort: firstDefault } : {}),
    };
  }

  if (available.every((state) => state.capabilities.systemPromptUpdate === 'in-history')) {
    info.systemPromptUpdate = 'in-history';
  }
  if (available.every((state) => state.capabilities.toolUpdate === 'in-history')) {
    info.toolUpdate = 'in-history';
  } else if (available.every((state) => state.capabilities.toolUpdate === 'in-history' || state.capabilities.toolUpdate === 'addition-only')) {
    info.toolUpdate = 'addition-only';
  }
  return info;
}

/** Describe one routing decision without sending any network request. */
export function describeSelection(alias, states, options = {}) {
  const selection = selectEligible(alias, states, options);
  const candidates = selection.candidates.map((state) => `${state.target.provider}/${state.target.model}`);
  return {
    model: alias.id,
    candidates,
    selected: candidates[0] ?? null,
    needsTools: selection.needsTools,
    wantsVision: selection.wantsVision,
    images: selection.images,
  };
}

/** Check that the configured route name is valid for DSH's adapter registry. */
export function validateRouteName(route) {
  return checkString(route, 'route');
}
