// DSH Host plugin for Weiyang's evolution pattern. It exposes one tool,
// weiyang_evolve, which turns a blueprint into a complete bundle skeleton
// (Host plugin + agent preset + runtime contract) and can evolve generations.

import { captureWorkingDirectory, makeWorkspaceResolver } from './workspace.js';
import { EVOLVE_OPS, executeEvolution } from './evolution/forge.js';

export const name = 'weiyang-evolve';
export const inject = ['tools', 'workingDirectory'];

const DESCRIPTION = [
  '未央演化工坊：把 blueprint 生成为新的 DSH 插件、agent 预设与底层运行时契约，并按代演化。',
  'op ∈ map/plan/scaffold/evolve/verify；先调用 map 查 blueprint 字段、生成文件和边界。',
  '生成目录固定在当前 workspace 的 evolved/ 下；不覆盖已有代、不自动安装/重载、不修改 profile 默认模型或默认预设、不写凭据。',
  '生成的是可运行 starter 脚手架；verify 只做静态检查且不执行生成代码，不能替代真实安装与行为验证。',
].join('\n');

const PARAMETERS = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: [...EVOLVE_OPS], description: '操作名；先调用 op="map" 查字段。' },
    args: { type: 'object', description: '该 op 的参数对象。', additionalProperties: true },
  },
  required: ['op'],
  additionalProperties: false,
};

const OUTPUT = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    op: { type: 'string' },
    text: { type: 'string' },
    error: { type: 'string' },
    message: { type: 'string' },
    errors: { type: 'array', items: { type: 'string' } },
    directory: { type: 'string' },
    generation: { type: 'integer' },
    files: { type: 'array', items: { type: 'string' } },
    checks: { type: 'array', items: { type: 'object', additionalProperties: true } },
    issues: { type: 'array', items: { type: 'object', additionalProperties: true } },
  },
  required: ['ok', 'text'],
  additionalProperties: true,
};

const render = (_args, value) => [
  { type: 'text', text: typeof value?.text === 'string' ? value.text : JSON.stringify(value, null, 2) },
];

export function apply(ctx) {
  const workspaceOf = makeWorkspaceResolver(captureWorkingDirectory(ctx));
  const dispose = ctx.tools.register({
    name: 'weiyang_evolve',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    isConcurrencySafe: (args) => ['map', 'plan', 'verify'].includes(args?.op),
    execute: (args, exec) => executeEvolution(args, { workspace: workspaceOf(exec) }),
    host: 'bound',
    output: { schema: OUTPUT, render },
  });
  return () => {
    if (typeof dispose === 'function') dispose();
  };
}
