// Host row for the frozen-epigenome development layer. It registers a read/
// write tool and a compact, non-required runtime context. All persistence,
// redaction and limits live in epigenome.js; this module only adapts DSH.

import { captureWorkingDirectory, makeWorkspaceResolver } from './workspace.js';
import { GENOME_PACKAGE_ROOT, verifyGenome } from './genome.js';
import {
  EPIGENOME_OPS,
  executeEpigenome,
  normalizeEpigenomeConfig,
  renderEpigenomeContext,
} from './epigenome.js';

export const name = 'weiyang-epigenome';
export const inject = ['tools', 'workingDirectory', 'systemPrompt'];

const DESCRIPTION = [
  '未央表观层（发育）：在冻结的基因型之外，维护有界、可继承、可回滚的表达标记；不修改包源码、不自动安装/重载、不改 DSH 权限。',
  'op ∈ map/status/observe/propose/promote/retire/rollback/prune/phenotype；先 map 查看字段。',
  '状态在 workspace 的 .weiyang/epigenome/state.json；写入前脱敏。体细胞标记有 TTL；germline 激活必须由用户明确同意（userApproved:true）。',
  '证据是自报的 observation 记录，不是独立验证；用户可删除状态、卸载插件并删除代码。',
].join('\n');

const PARAMETERS = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: [...EPIGENOME_OPS], description: '操作名；先调用 map 查看字段。' },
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
    observation: { type: 'object', additionalProperties: true },
    mark: { type: 'object', additionalProperties: true },
    phenotype: { type: 'object', additionalProperties: true },
    marks: { type: 'array', items: { type: 'object', additionalProperties: true } },
    observations: { type: 'array', items: { type: 'object', additionalProperties: true } },
  },
  required: ['ok', 'text'],
  additionalProperties: true,
};

function isSubagent(session) {
  return session?.header?.origin === 'subagent';
}

function matchesPreset(session, presets) {
  if (presets.includes('*')) return true;
  const preset = session?.header?.agentPreset;
  return typeof preset === 'string' && presets.includes(preset);
}

export function apply(ctx, rawConfig = {}) {
  const settings = normalizeEpigenomeConfig(rawConfig);
  if (!settings.enabled) return () => {};
  if (!ctx?.tools || typeof ctx.tools.register !== 'function') {
    throw new Error('WEIYANG_EPIGENOME_NO_TOOLS: weiyang-epigenome requires ctx.tools.register');
  }
  const genome = verifyGenome(GENOME_PACKAGE_ROOT);
  const workspaceOf = makeWorkspaceResolver(captureWorkingDirectory(ctx));
  const disposers = [];
  const disposeTool = ctx.tools.register({
    name: 'weiyang_epigenome',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    isConcurrencySafe: (args) => ['map', 'status', 'phenotype'].includes(args?.op),
    execute: (args, exec) => {
      const readOnlyOps = ['map', 'status', 'phenotype'];
      if (exec?.agent?.session?.header?.origin === 'subagent' && !readOnlyOps.includes(args?.op)) {
        return { ok: false, error: 'WEIYANG_EPIGENOME_LEAD_ONLY', text: '只有顶层 lead 可以写入表观层；subagent 只能读取。' };
      }
      return executeEpigenome(args, {
        workspace: workspaceOf(exec),
        genome,
        nowMs: Date.now(),
      });
    },
    host: 'bound',
    output: {
      schema: OUTPUT,
      render: (_args, value) => [{ type: 'text', text: typeof value?.text === 'string' ? value.text : JSON.stringify(value, null, 2) }],
    },
  });
  if (typeof disposeTool === 'function') disposers.push(disposeTool);

  if (ctx.systemPrompt && typeof ctx.systemPrompt.context === 'function') {
    const disposeContext = ctx.systemPrompt.context({
      name: 'weiyang:epigenome',
      order: 245,
      required: false,
      interpolate: false,
      text: ({ session }) => {
        try {
          if (!session) return '';
          if (!matchesPreset(session, settings.presets)) return '';
          if (!settings.includeSubagents && isSubagent(session)) return '';
          const workspace = workspaceOf({ agent: { session } });
          if (!workspace) return '';
          return renderEpigenomeContext(workspace, genome, Date.now());
        } catch {
          return '';
        }
      },
    });
    if (typeof disposeContext === 'function') disposers.push(disposeContext);
  }

  return () => {
    for (const dispose of disposers.reverse()) {
      try { dispose(); } catch { /* continue cleanup */ }
    }
  };
}
