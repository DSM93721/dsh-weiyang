// Lightweight registration smoke for the self-evolution plugin. No Host, model
// or network is involved. Engineering tools are intentionally absent here.
import assert from 'node:assert/strict';
import { apply as applyEvolution, inject, name } from '../lib/index.js';
import { apply as applyEpigenome, inject as epiInject, name as epiName } from '../lib/epigenome-host.js';
import { apply as applyGateway } from '../lib/model-gateway.js';

const tools = new Map();
const disposers = [];
const contexts = [];
const makeCtx = (extra = {}) => ({
  tools: {
    register(definition) {
      tools.set(definition.name, definition);
      const dispose = () => tools.delete(definition.name);
      disposers.push(dispose);
      return dispose;
    },
  },
  systemPrompt: {
    context(definition) {
      contexts.push(definition);
      return () => {
        const index = contexts.indexOf(definition);
        if (index >= 0) contexts.splice(index, 1);
      };
    },
  },
  ...extra,
});

const disposeEvolution = applyEvolution(makeCtx());
assert.equal(name, 'weiyang-evolve');
assert.deepEqual([...inject].sort(), ['tools', 'workingDirectory']);
assert.deepEqual([...tools.keys()], ['weiyang_evolve']);

const disposeEpigenome = applyEpigenome(makeCtx());
assert.equal(epiName, 'weiyang-epigenome');
assert.deepEqual([...epiInject].sort(), ['systemPrompt', 'tools', 'workingDirectory']);
assert.deepEqual([...tools.keys()].sort(), ['weiyang_epigenome', 'weiyang_evolve']);
assert.equal(contexts.length, 1);
assert.equal(contexts[0].name, 'weiyang:epigenome');
const epiMap = await tools.get('weiyang_epigenome').execute({ op: 'map' }, {});
assert.equal(epiMap.ok, true);
assert.match(epiMap.text, /observe/);
assert.match(epiMap.text, /\.weiyang\/epigenome/);
const denied = await tools.get('weiyang_epigenome').execute(
  { op: 'observe', kind: 'focus', title: 'subagent write attempt', text: 'must be rejected' },
  { agent: { session: { header: { origin: 'subagent' } } } },
);
assert.equal(denied.ok, false);
assert.equal(denied.error, 'WEIYANG_EPIGENOME_LEAD_ONLY');

let route = null;
const disposeGateway = applyGateway(makeCtx({
  llm: {
    registerAdapter(registeredRoute, adapter) {
      route = Array.isArray(registeredRoute) ? registeredRoute[0] : registeredRoute;
      assert.equal(typeof adapter.stream, 'function');
      assert.equal(typeof adapter.prepareCall, 'function');
      assert.equal(typeof adapter.resolveModel, 'function');
      return () => { route = null; };
    },
  },
}));
assert.equal(route, 'weiyang');
assert.deepEqual([...tools.keys()].sort(), ['weiyang_epigenome', 'weiyang_evolve', 'weiyang_models']);
const map = await tools.get('weiyang_evolve').execute({ op: 'map' }, {});
assert.equal(map.ok, true);
assert.match(map.text, /blueprint/);
const models = await tools.get('weiyang_models').execute({ op: 'list' });
assert.equal(models.ok, true);
assert.equal(models.network, false);

disposeGateway();
assert.equal(route, null);
assert.deepEqual([...tools.keys()].sort(), ['weiyang_epigenome', 'weiyang_evolve']);
disposeEpigenome();
assert.equal(contexts.length, 0);
assert.deepEqual([...tools.keys()], ['weiyang_evolve']);
disposeEvolution();
assert.equal(tools.size, 0);
for (const dispose of disposers) dispose();
console.log('registration-smoke PASS: weiyang_evolve + weiyang_epigenome + weiyang_models, model route, clean disposal');
