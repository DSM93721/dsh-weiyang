// Host row for the model-access control plane. It registers one DSH LLM
// provider route (default `weiyang`) whose model aliases are declared in the
// row config, plus the read-only `weiyang_models` introspection tool.

import { ModelGatewayAdapter } from './model/adapter.js';
import {
  MODEL_OUTPUT,
  MODEL_PARAMETERS,
  MODEL_TOOL_NAME,
  executeModels,
} from './model/tool.js';

export const name = 'weiyang-model-gateway';
export const inject = ['llm', 'tools'];

const TOOL_DESCRIPTION = [
  'Read-only inspect the Weiyang model gateway: configured model aliases, upstream provider/model targets, capability declarations, local availability and static check findings.',
  'It never sends a model request and never proves a capability. Use op="list" to inspect and op="check" for static diagnostics.',
  'Model onboarding is declarative: add an upstream DSH route first, then add a target in the weiyang-model-gateway row config; no preset or tool rewrite is required.',
].join(' ');

export function apply(ctx, config = {}) {
  if (!ctx?.llm || typeof ctx.llm.registerAdapter !== 'function') {
    throw new Error('WEIYANG_MODEL_NO_LLM: weiyang-model-gateway requires the DSH llm service');
  }
  const adapter = new ModelGatewayAdapter({ ctx, config });
  const disposers = [];
  const adapterDisposer = ctx.llm.registerAdapter([adapter.route], adapter);
  disposers.push(typeof adapterDisposer === 'function' ? adapterDisposer : () => {});
  try {
    if (ctx.tools && typeof ctx.tools.register === 'function') {
      const disposeTool = ctx.tools.register({
        name: MODEL_TOOL_NAME,
        description: TOOL_DESCRIPTION,
        parameters: MODEL_PARAMETERS,
        isConcurrencySafe: () => true,
        execute: (args) => executeModels(adapter, args),
        host: 'bound',
        output: {
          schema: MODEL_OUTPUT,
          render: (_args, value) => [{ type: 'text', text: typeof value?.text === 'string' ? value.text : JSON.stringify(value, null, 2) }],
        },
      });
      if (typeof disposeTool === 'function') disposers.push(disposeTool);
    }
  } catch (error) {
    for (let index = disposers.length - 1; index >= 0; index -= 1) {
      try { disposers[index](); } catch { /* continue cleanup */ }
    }
    throw error;
  }
  return () => {
    for (let index = disposers.length - 1; index >= 0; index -= 1) {
      try { disposers[index](); } catch { /* continue cleanup */ }
    }
  };
}
