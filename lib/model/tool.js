// `weiyang_models`: read-only introspection of the configured model gateway.
// It reports static configuration and upstream metadata; it never sends a
// model request and never treats a declaration as proof of capability.

export const MODEL_TOOL_NAME = 'weiyang_models';

export const MODEL_PARAMETERS = {
  type: 'object',
  properties: {
    op: {
      type: 'string',
      enum: ['list', 'check'],
      description: 'list：列出模型别名、上游 target 与可用性；check：静态核对配置与能力要求（不发起网络请求）。',
    },
    args: {
      type: 'object',
      properties: {
        model: { type: 'string', description: '可选；只查看指定模型别名。' },
      },
      additionalProperties: false,
    },
  },
  required: ['op'],
  additionalProperties: false,
};

export const MODEL_OUTPUT = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    text: { type: 'string' },
    error: { type: 'string' },
    op: { type: 'string' },
    route: { type: 'string' },
    providerName: { type: 'string' },
    models: { type: 'array', items: { type: 'object', additionalProperties: true } },
    errors: { type: 'array', items: { type: 'string' } },
    warnings: { type: 'array', items: { type: 'string' } },
    network: { type: 'boolean' },
    verified: { type: 'boolean' },
  },
  required: ['ok', 'text'],
  additionalProperties: true,
};

function ok(value) {
  if (typeof value === 'string' && value.trim()) return value;
}

function describeTarget(target) {
  const parts = [target.provider + '/' + target.model];
  parts.push(target.available ? '可用' : '不可用');
  parts.push(`tools=${target.declaredTools === true ? '声明支持' : '未声明'}`);
  parts.push(`vision=${target.vision === true ? '支持' : target.vision === false ? '不支持' : '未知'}`);
  if (target.contextWindow !== undefined) parts.push(`context=${target.contextWindow}`);
  if (target.reasoningEfforts.length > 0) parts.push(`reasoning=${target.reasoningEfforts.join(',')}`);
  if (target.diagnostic) parts.push(`诊断=${target.diagnostic}`);
  return '  - ' + parts.join('；');
}

function renderList(route, providerName, models) {
  const lines = [`未央模型网关：route=${route}（${providerName}），${models.length} 个模型别名。`];
  if (models.length === 0) lines.push('没有配置模型别名。在 weiyang-model-gateway 的 models 中声明 provider/model target；本工具不会自动发现或验证模型。');
  for (const model of models) {
    const state = model.enabled ? '' : '（已禁用）';
    lines.push(`- ${model.id}（${model.name}）${state}：${model.targets.filter((target) => target.available).length}/${model.targets.length} 个 target 可用。`);
    if (model.description) lines.push(`  ${model.description}`);
    for (const target of model.targets) lines.push(describeTarget(target));
  }
  lines.push('边界：list 只读取配置与已注册上游路由的本地元数据，不发送模型请求；tools 支持来自配置声明，vision/reasoning/context 依赖上游适配器元数据，均未在此验证。');
  return lines.join('\n');
}

function renderCheck(result) {
  const lines = [`未央模型网关静态检查：${result.ok ? 'PASS' : 'FAIL'}（${result.models.length} 个模型别名；未发起网络请求，未验证真实能力）。`];
  for (const error of result.errors) lines.push(`- ERROR：${error}`);
  for (const warning of result.warnings) lines.push(`- WARN：${warning}`);
  if (result.errors.length === 0 && result.warnings.length === 0) lines.push('没有发现静态配置问题。');
  return lines.join('\n');
}

export async function executeModels(adapter, rawArgs) {
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    return { ok: false, error: 'WEIYANG_MODEL_INVALID_ARGS', text: 'weiyang_models 未执行：参数必须是对象。' };
  }
  for (const key of Object.keys(rawArgs)) {
    if (key !== 'op' && key !== 'args') {
      return { ok: false, error: 'WEIYANG_MODEL_INVALID_ARGS', text: `weiyang_models 未执行：未知字段 ${key}。` };
    }
  }
  const op = rawArgs.op;
  if (op !== 'list' && op !== 'check') {
    return { ok: false, error: 'WEIYANG_MODEL_INVALID_ARGS', text: 'weiyang_models 未执行：op 只能是 list 或 check。' };
  }
  const args = rawArgs.args === undefined ? {} : rawArgs.args;
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, error: 'WEIYANG_MODEL_INVALID_ARGS', text: 'weiyang_models 未执行：args 必须是对象。' };
  }
  for (const key of Object.keys(args)) {
    if (key !== 'model') return { ok: false, error: 'WEIYANG_MODEL_INVALID_ARGS', text: `weiyang_models 未执行：未知 args 字段 ${key}。` };
  }
  if (args.model !== undefined && (typeof args.model !== 'string' || args.model.trim() === '')) {
    return { ok: false, error: 'WEIYANG_MODEL_INVALID_ARGS', text: 'weiyang_models 未执行：args.model 必须是非空字符串。' };
  }

  if (op === 'list') {
    let models = await adapter.describeModels();
    if (args.model !== undefined) models = models.filter((model) => model.id === args.model);
    const text = renderList(adapter.route, adapter.config.providerName, models);
    return {
      ok: true, op, route: adapter.route, providerName: adapter.config.providerName, models,
      network: false, verified: false, text,
    };
  }

  const result = await adapter.checkModels();
  if (args.model !== undefined) {
    const exists = result.models.some((model) => model.id === args.model);
    if (!exists) {
      return {
        ok: false, error: 'WEIYANG_MODEL_NOT_FOUND', op, route: adapter.route,
        text: `weiyang_models(check) 未执行：找不到模型别名 "${args.model}"。可用别名见 weiyang_models{op:"list"}。`,
      };
    }
    const models = result.models.filter((model) => model.id === args.model);
    const match = (line) => line.includes(`"${args.model}"`) || line.startsWith(`${args.model}:`);
    const errors = result.errors.filter(match);
    const warnings = result.warnings.filter(match);
    const filtered = { ...result, models, errors, warnings, ok: errors.length === 0 };
    return { ...filtered, op, text: renderCheck(filtered) };
  }
  return { ...result, op, text: renderCheck(result) };
}
