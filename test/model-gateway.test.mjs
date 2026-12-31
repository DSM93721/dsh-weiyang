import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FALLBACK_ON,
  capabilitiesOf,
  normalizeGatewayConfig,
  requestHasImages,
  selectEligible,
} from '../lib/model/catalog.js';
import { ModelGatewayAdapter } from '../lib/model/adapter.js';
import { executeModels } from '../lib/model/tool.js';
import { apply as applyGateway } from '../lib/model-gateway.js';

class FakeLlm {
  constructor({ providers = ['up-a', 'up-b'], models = {}, streams = {} } = {}) {
    this.providers = new Set(providers);
    this.models = models;
    this.streams = streams;
    this.calls = [];
  }

  listProviders() {
    return [...this.providers].map((id) => ({ id, name: id }));
  }

  async resolveModelInfo(provider, model, signal) {
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { code: 'ABORTED' });
    if (!this.providers.has(provider)) throw Object.assign(new Error(`no provider ${provider}`), { code: 'NO_ADAPTER' });
    const key = `${provider}/${model}`;
    if (!Object.hasOwn(this.models, key)) throw Object.assign(new Error(`unknown model ${model}`), { code: 'UNKNOWN_MODEL' });
    return structuredClone(this.models[key]);
  }

  stream(options) {
    this.calls.push({ provider: options.provider, model: options.model, options });
    const handler = this.streams[`${options.provider}/${options.model}`];
    if (typeof handler !== 'function') {
      return (async function* () {
        yield finishError('NO_ADAPTER', `no fake stream for ${options.provider}/${options.model}`);
      })();
    }
    return handler(options);
  }
}

function finishError(code, message = `${code} failure`) {
  return { type: 'finish', reason: { kind: 'error', failure: { code, message } } };
}

function finishSuccess() {
  return { type: 'finish', reason: { kind: 'stop' } };
}

function fromChunks(chunks) {
  return (async function* () {
    for (const chunk of chunks) yield chunk;
  })();
}

function scripted(...chunks) {
  return () => fromChunks(chunks);
}

function modelInfo(provider, id, options = {}) {
  const info = {
    provider,
    id,
    name: options.name || id,
    inputModalities: options.inputModalities || ['text'],
  };
  if (options.context !== undefined) info.context = { contextWindow: options.context };
  if (options.defaultMaxTokens !== undefined) info.defaultMaxTokens = options.defaultMaxTokens;
  if (options.efforts !== undefined) {
    info.reasoning = {
      efforts: options.efforts.map((effort) => ({ id: effort, name: effort })),
      ...(options.defaultEffort === undefined ? {} : { defaultEffort: options.defaultEffort }),
    };
  }
  if (options.systemPromptUpdate) info.systemPromptUpdate = options.systemPromptUpdate;
  if (options.toolUpdate) info.toolUpdate = options.toolUpdate;
  return info;
}

const standardModels = {
  'up-a/flash': modelInfo('up-a', 'flash', {
    name: 'Flash', inputModalities: ['text', 'image'], context: 128000, defaultMaxTokens: 8192,
    efforts: ['off', 'low', 'high', 'max'], defaultEffort: 'high',
    systemPromptUpdate: 'in-history', toolUpdate: 'in-history',
  }),
  'up-b/pro': modelInfo('up-b', 'pro', {
    name: 'Pro', inputModalities: ['text'], context: 200000, defaultMaxTokens: 4096,
    efforts: ['off', 'high'], defaultEffort: 'high', toolUpdate: 'addition-only',
  }),
};

function gatewayConfig(overrides = {}) {
  return {
    route: 'weiyang',
    providerName: 'Test Gateway',
    models: [
      {
        id: 'auto',
        name: 'Auto',
        description: 'primary with fallback',
        requires: { tools: true },
        targets: [
          { provider: 'up-a', model: 'flash', tools: true },
          { provider: 'up-b', model: 'pro', tools: true },
        ],
        ...overrides,
      },
    ],
  };
}

function makeAdapter(config = gatewayConfig(), fake = new FakeLlm({ models: standardModels })) {
  return { adapter: new ModelGatewayAdapter({ ctx: { llm: fake }, config }), fake };
}

async function collect(iterable) {
  const chunks = [];
  for await (const chunk of iterable) chunks.push(chunk);
  return chunks;
}

test('normalizeGatewayConfig validates the onboarding contract and fills conservative defaults', () => {
  const normalized = normalizeGatewayConfig(gatewayConfig());
  assert.equal(normalized.route, 'weiyang');
  assert.equal(normalized.models[0].targets[0].tools, true);
  assert.deepEqual(normalized.models[0].fallbackOn, [...DEFAULT_FALLBACK_ON]);
  assert.deepEqual(normalized.models[0].requires, { tools: true });

  assert.throws(() => normalizeGatewayConfig({ models: [{ id: 'x', targets: [{ provider: 'weiyang', model: 'm' }] }] }), /不能指向网关自身/);
  assert.throws(() => normalizeGatewayConfig({ models: [{ id: 'x', targets: [{ provider: 'a', model: 'm' }] }, { id: 'x', targets: [{ provider: 'a', model: 'm2' }] }] }), /重复的模型别名/);
  assert.throws(() => normalizeGatewayConfig({ models: [{ id: 'x', targets: [] }] }), /至少需要一个/);
  assert.throws(() => normalizeGatewayConfig({ models: [{ id: 'x', targets: [{ provider: 'a', model: 'm' }, { provider: 'a', model: 'm' }] }] }), /重复 target/);
  assert.throws(() => normalizeGatewayConfig({ models: [{ id: 'x', targets: [{ provider: 'a', model: 'm' }], requires: { minContext: -1 } }] }), /非负整数/);
  assert.throws(() => normalizeGatewayConfig({ models: [{ id: 'x', targets: [{ provider: 'a', model: 'm', extra: true }] }] }), /未知字段 extra/);
});

test('capabilities come from explicit declarations plus upstream metadata, without network access', () => {
  const info = capabilitiesOf(
    { provider: 'p', model: 'm', tools: false, vision: true, contextWindow: 4096, reasoningEfforts: ['high'] },
    modelInfo('p', 'm', { inputModalities: ['text'], context: 100000, efforts: ['low'], defaultMaxTokens: 1024 }),
  );
  assert.equal(info.tools, false);
  assert.equal(info.vision, true);
  assert.equal(info.contextWindow, 4096);
  assert.deepEqual(info.reasoningEfforts, ['high']);
  assert.equal(info.defaultReasoningEffort, undefined);
  assert.equal(info.defaultMaxTokens, 1024);
});

test('resolveModel exposes conservative alias metadata across all available targets', async () => {
  const { adapter } = makeAdapter();
  const info = await adapter.resolveModel('weiyang', 'auto');
  assert.equal(info.provider, 'weiyang');
  assert.equal(info.id, 'auto');
  assert.equal(info.name, 'Auto');
  assert.deepEqual(info.inputModalities, ['text', 'image']);
  assert.deepEqual(info.context, { contextWindow: 128000 });
  assert.equal(info.defaultMaxTokens, 4096);
  assert.deepEqual(info.reasoning.efforts.map((effort) => effort.id), ['off', 'high']);
  assert.equal(info.reasoning.defaultEffort, 'high');
  assert.equal(info.systemPromptUpdate, undefined);
  assert.equal(info.toolUpdate, 'addition-only');
  assert.deepEqual((await adapter.listModels('weiyang')).map((entry) => entry.id), ['auto']);
  assert.deepEqual(await adapter.resolveModel('weiyang', 'missing'), { provider: 'weiyang', id: 'missing', name: 'missing' });
});

test('resolveModel skips unavailable targets and omits conservative metadata when unknown', async () => {
  const fake = new FakeLlm({ providers: ['up-b'], models: { 'up-b/pro': standardModels['up-b/pro'] } });
  const { adapter } = makeAdapter(gatewayConfig(), fake);
  const info = await adapter.resolveModel('weiyang', 'auto');
  assert.deepEqual(info.inputModalities, ['text']);
  assert.deepEqual(info.context, { contextWindow: 200000 });
  assert.equal(info.toolUpdate, 'addition-only');
  assert.equal(info.systemPromptUpdate, undefined);
});

test('selectEligible hard-filters tools, vision, reasoning and context; images prefer vision stably', () => {
  const alias = normalizeGatewayConfig(gatewayConfig()).models[0];
  const stateFor = (provider, model, capabilities) => ({
    enabled: true, available: true, target: { provider, model }, capabilities,
  });
  const states = [
    stateFor('a', 'text', { tools: true, vision: false, contextWindow: 10000, reasoningEfforts: ['high'] }),
    stateFor('b', 'vision', { tools: true, vision: true, contextWindow: 20000, reasoningEfforts: ['high', 'low'] }),
  ];
  assert.deepEqual(selectEligible(alias, states, {}).candidates.map((s) => s.target.model), ['text', 'vision']);
  const imageOptions = { messages: [{ role: 'user', content: [{ type: 'image', attachment: {} }] }] };
  assert.equal(requestHasImages(imageOptions), true);
  assert.deepEqual(selectEligible(alias, states, imageOptions).candidates.map((s) => s.target.model), ['vision', 'text']);
  assert.deepEqual(
    selectEligible({ ...alias, requires: { vision: true } }, states, imageOptions).candidates.map((s) => s.target.model),
    ['vision'],
  );
  assert.deepEqual(
    selectEligible(alias, states, { reasoningEffort: 'low' }).candidates.map((s) => s.target.model),
    ['vision'],
  );
  assert.deepEqual(
    selectEligible({ ...alias, requires: { minContext: 15000 } }, states, {}).candidates.map((s) => s.target.model),
    ['vision'],
  );
  const noTool = states.map((state) => ({ ...state, capabilities: { ...state.capabilities, tools: false } }));
  assert.deepEqual(selectEligible(alias, noTool, { tools: [{ name: 't', description: '', parameters: {} }] }).candidates, []);
});

test('listModels, describeModels and static check expose availability without network calls', async () => {
  const hasUndefined = (value) => {
    if (value === undefined) return true;
    if (Array.isArray(value)) return value.some(hasUndefined);
    if (value && typeof value === 'object') return Object.values(value).some(hasUndefined);
    return false;
  };
  const { adapter, fake } = makeAdapter();
  const list = await executeModels(adapter, { op: 'list' });
  assert.equal(list.ok, true);
  assert.equal(list.network, false);
  assert.equal(list.models[0].targets.length, 2);
  assert.match(list.text, /deepseek|up-a\/flash/);
  assert.equal(hasUndefined(list), false);
  const check = await executeModels(adapter, { op: 'check' });
  assert.equal(check.ok, true);
  assert.equal(check.verified, false);
  assert.equal(check.network, false);
  assert.equal(hasUndefined(check), false);
  assert.match(check.warnings.join('\n'), /tools 支持来自配置声明/);
  assert.equal(fake.calls.length, 0);
  const filtered = await executeModels(adapter, { op: 'check', args: { model: 'missing' } });
  assert.equal(filtered.ok, false);
  assert.equal(filtered.error, 'WEIYANG_MODEL_NOT_FOUND');
});

test('stream failover happens only before content; buffered metadata from a failed target is discarded', async () => {
  const fake = new FakeLlm({
    models: standardModels,
    streams: {
      'up-a/flash': scripted(
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'usage', usage: { inputTokens: 1, outputTokens: 0 } },
        finishError('RATE_LIMIT', 'flash busy'),
      ),
      'up-b/pro': scripted(
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'text-delta', index: 0, text: 'from fallback' },
        { type: 'block-end', index: 0, block: { type: 'text', text: 'from fallback' } },
        finishSuccess(),
      ),
    },
  });
  const { adapter } = makeAdapter(gatewayConfig(), fake);
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }];
  const tools = [{ name: 't', description: 'tool', parameters: { type: 'object' } }];
  const options = { provider: 'weiyang', model: 'auto', messages, tools, signal: undefined };
  const chunks = await collect(adapter.stream(options));
  assert.deepEqual(fake.calls.map((call) => `${call.provider}/${call.model}`), ['up-a/flash', 'up-b/pro']);
  assert.equal(chunks.filter((chunk) => chunk.type === 'finish').length, 1);
  assert.equal(chunks.some((chunk) => chunk.type === 'finish' && chunk.reason.kind === 'error'), false);
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta').text, 'from fallback');
  assert.equal(chunks.some((chunk) => chunk.type === 'finish' && chunk.reason.kind === 'stop'), true);
  assert.equal(options.provider, 'weiyang');
  assert.equal(options.model, 'auto');
  assert.equal(fake.calls[0].options.messages, messages);
  assert.equal(fake.calls[0].options.tools, tools);
  assert.equal(fake.calls[0].provider, 'up-a');
});

test('no fallback after visible output; partial output gets one terminal error', async () => {
  let fallbackCalls = 0;
  const fake = new FakeLlm({
    models: standardModels,
    streams: {
      'up-a/flash': scripted(
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'text-delta', index: 0, text: 'partial' },
        finishError('RATE_LIMIT', 'cut after output'),
      ),
      'up-b/pro': () => {
        fallbackCalls += 1;
        return fromChunks([finishSuccess()]);
      },
    },
  });
  const { adapter } = makeAdapter(gatewayConfig(), fake);
  const chunks = await collect(adapter.stream({ provider: 'weiyang', model: 'auto', messages: [] }));
  assert.equal(fallbackCalls, 0);
  assert.equal(fake.calls.length, 1);
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta').text, 'partial');
  const finish = chunks.find((chunk) => chunk.type === 'finish');
  assert.equal(finish.reason.kind, 'error');
  assert.equal(finish.reason.failure.code, 'RATE_LIMIT');
  assert.match(finish.reason.failure.message, /停止降级/);
});

test('fallbackOn is enforced and all-target failures are summarized', async () => {
  let proCalls = 0;
  const fake = new FakeLlm({
    models: standardModels,
    streams: {
      'up-a/flash': scripted(finishError('AUTH', 'bad key')),
      'up-b/pro': () => {
        proCalls += 1;
        return fromChunks([finishError('SERVER', 'also down')]);
      },
    },
  });
  const { adapter } = makeAdapter(gatewayConfig(), fake);
  let chunks = await collect(adapter.stream({ provider: 'weiyang', model: 'auto', messages: [] }));
  assert.equal(proCalls, 0);
  assert.equal(chunks.at(-1).reason.failure.code, 'AUTH');

  const fake2 = new FakeLlm({
    models: standardModels,
    streams: {
      'up-a/flash': scripted(finishError('RATE_LIMIT', 'flash busy')),
      'up-b/pro': scripted(finishError('SERVER', 'pro down')),
    },
  });
  const { adapter: adapter2 } = makeAdapter(gatewayConfig(), fake2);
  chunks = await collect(adapter2.stream({ provider: 'weiyang', model: 'auto', messages: [] }));
  assert.equal(chunks.filter((chunk) => chunk.type === 'finish').length, 1);
  assert.equal(chunks.at(-1).reason.failure.code, 'SERVER');
  assert.match(chunks.at(-1).reason.failure.message, /已尝试全部 target/);
  assert.match(chunks.at(-1).reason.failure.message, /up-a\/flash/);
  assert.match(chunks.at(-1).reason.failure.message, /up-b\/pro/);

  const fake3 = new FakeLlm({
    models: standardModels,
    streams: {
      'up-a/flash': () => (async function* () {
        throw Object.assign(new Error('transport reset'), { code: 'RATE_LIMIT' });
      })(),
      'up-b/pro': scripted(
        { type: 'text-delta', index: 0, text: 'ok after thrown failure' },
        finishSuccess(),
      ),
    },
  });
  const { adapter: adapter3 } = makeAdapter(gatewayConfig(), fake3);
  chunks = await collect(adapter3.stream({ provider: 'weiyang', model: 'auto', messages: [] }));
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta').text, 'ok after thrown failure');
});

test('missing capability, unavailable provider, unknown alias and aborted signal fail closed', async () => {
  const textOnly = gatewayConfig();
  textOnly.models[0].targets = [{ provider: 'up-a', model: 'flash', tools: false }];
  const fake = new FakeLlm({
    models: standardModels,
    streams: { 'up-a/flash': scripted(finishSuccess()) },
  });
  const { adapter } = makeAdapter(textOnly, fake);
  let chunks = await collect(adapter.stream({
    provider: 'weiyang', model: 'auto', messages: [],
    tools: [{ name: 't', description: '', parameters: {} }],
  }));
  assert.equal(fake.calls.length, 0);
  assert.equal(chunks.at(-1).reason.failure.code, 'NO_CAPABLE_MODEL');

  const fakeMissing = new FakeLlm({ providers: ['up-b'], models: { 'up-b/pro': standardModels['up-b/pro'] } });
  const missingConfig = gatewayConfig();
  missingConfig.models[0].targets = [{ provider: 'up-a', model: 'flash', tools: true }];
  const { adapter: missing } = makeAdapter(missingConfig, fakeMissing);
  chunks = await collect(missing.stream({ provider: 'weiyang', model: 'auto', messages: [] }));
  assert.equal(chunks.at(-1).reason.failure.code, 'NO_ADAPTER');
  chunks = await collect(missing.stream({ provider: 'weiyang', model: 'missing', messages: [] }));
  assert.equal(chunks.at(-1).reason.failure.code, 'UNKNOWN_MODEL');

  const controller = new AbortController();
  controller.abort();
  chunks = await collect(adapter.stream({ provider: 'weiyang', model: 'auto', messages: [], signal: controller.signal }));
  assert.equal(chunks.at(-1).reason.kind, 'aborted');
  assert.equal(chunks.at(-1).reason.failure.code, 'ABORTED');
});

test('model gateway plugin registers one provider route and tool, then cleans up idempotently', async () => {
  const fake = new FakeLlm({ models: standardModels });
  const registrations = [];
  const tools = [];
  const ctx = {
    llm: {
      listProviders: () => fake.listProviders(),
      resolveModelInfo: (...args) => fake.resolveModelInfo(...args),
      stream: (...args) => fake.stream(...args),
      registerAdapter(providers, adapter) {
        assert.equal(typeof adapter.providerRetryPolicy, 'function');
        assert.equal(adapter.providerRetryPolicy('weiyang'), undefined);
        assert.equal(typeof adapter.imageRequestPricing, 'function');
        assert.equal(typeof adapter.imageRequestTarget, 'function');
        registrations.push({ providers, adapter });
        let disposed = false;
        return () => {
          if (disposed) return;
          disposed = true;
          registrations.splice(registrations.findIndex((entry) => entry.adapter === adapter), 1);
        };
      },
    },
    tools: {
      register(definition) {
        tools.push(definition);
        return () => {
          const index = tools.indexOf(definition);
          if (index >= 0) tools.splice(index, 1);
        };
      },
    },
  };
  const dispose = applyGateway(ctx, gatewayConfig());
  assert.equal(registrations.length, 1);
  assert.deepEqual(registrations[0].providers, ['weiyang']);
  assert.equal(registrations[0].adapter.providerInfo('weiyang').name, 'Test Gateway');
  assert.deepEqual(tools.map((tool) => tool.name), ['weiyang_models']);
  assert.equal(tools[0].host, 'bound');
  assert.equal(await tools[0].execute({ op: 'list' }).then((value) => value.ok), true);
  dispose();
  dispose();
  assert.equal(registrations.length, 0);
  assert.equal(tools.length, 0);
});
