import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import {
  EVOLVE_OPS,
  buildMapView,
  executeEvolution,
  verifyGeneration,
} from '../lib/evolution/forge.js';
import { HOST, blueprintHash, normalizeBlueprint } from '../lib/evolution/blueprint.js';
import { GENERATED_FILES } from '../lib/evolution/render.js';
import { apply } from '../lib/index.js';

function exampleBlueprint(overrides = {}) {
  return {
    id: 'atlas',
    packageName: '@example/dsh-atlas',
    name: 'Atlas',
    version: '0.1.0',
    description: 'A small example plugin generated for the evolution test.',
    preset: {
      id: 'atlas',
      name: 'Atlas',
      description: 'Atlas preset',
      persona: '你是 Atlas，一个处理示例任务的代理。先读取请求，再调用 atlas_status。',
    },
    runtime: {
      modelRoute: 'weiyang',
      model: 'auto',
      capabilities: ['tools'],
      notes: 'Example runtime contract.',
    },
    tools: [
      {
        name: 'atlas_status',
        description: 'Return the starter status payload.',
        parameters: {
          type: 'object',
          properties: { input: { type: 'string' } },
          additionalProperties: true,
        },
        response: { stage: 'starter' },
        text: 'atlas status: starter',
      },
    ],
    ...overrides,
  };
}

function makeWorkspace(t) {
  const workspace = mkdtempSync(join(tmpdir(), 'weiyang-evolve-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  return workspace;
}

test('blueprint validation: defaults, limits, reserved names and tool prefixes', () => {
  const normalized = normalizeBlueprint({
    id: 'atlas',
    name: 'Atlas',
    description: 'An example.',
    tools: [{ name: 'atlas_status', description: 'Status.' }],
  });
  assert.equal(normalized.ok, true);
  assert.equal(normalized.blueprint.packageName, 'dsh-atlas');
  assert.equal(normalized.blueprint.version, '0.1.0');
  assert.equal(normalized.blueprint.runtime.modelRoute, 'weiyang');
  assert.equal(normalized.blueprint.runtime.model, 'auto');
  assert.equal(normalized.blueprint.preset.id, 'atlas');
  assert.equal(normalized.blueprint.tools[0].parameters.type, 'object');
  assert.deepEqual(normalized.blueprint.tools[0].response, {});

  const invalidId = normalizeBlueprint({
    id: 'Atlas',
    name: 'Atlas',
    description: 'x',
    version: '1.0',
    preset: { id: 'weiyang', persona: 'x' },
    tools: [
      { name: 'other_status', description: 'x' },
      { name: 'atlas_dup', description: 'x' },
      { name: 'atlas_dup', description: 'x' },
    ],
    extra: true,
  });
  assert.equal(invalidId.ok, false);
  const idText = invalidId.errors.join('\n');
  assert.match(idText, /id must match/);
  assert.match(idText, /version must be numeric semver/);
  assert.match(idText, /extra is not a supported field/);
  assert.match(idText, /reserved preset id/);

  const invalidTools = normalizeBlueprint({
    id: 'atlas',
    name: 'Atlas',
    description: 'x',
    tools: [
      { name: 'other_status', description: 'x' },
      { name: 'atlas_dup', description: 'x' },
      { name: 'atlas_dup', description: 'x' },
    ],
  });
  assert.equal(invalidTools.ok, false);
  const toolText = invalidTools.errors.join('\n');
  assert.match(toolText, /must start with "atlas_"/);
  assert.match(toolText, /duplicated/);
  assert.equal(normalizeBlueprint({ ...exampleBlueprint(), tools: [] }).ok, false);
  assert.equal(normalizeBlueprint({ ...exampleBlueprint(), tools: Array.from({ length: 9 }, (_, i) => ({ name: `atlas_t${i}`, description: 'x' })) }).ok, false);
  const reserved = normalizeBlueprint({ ...exampleBlueprint(), id: 'engineering', preset: { id: 'engineering', persona: 'x' }, tools: [{ name: 'engineering_status', description: 'x' }] });
  assert.equal(reserved.ok, false);
  assert.match(reserved.errors.join('\n'), /reserved plugin id|reserved preset id/);
});

test('map and plan are read-only; plan returns directory and planned files', async (t) => {
  const workspace = makeWorkspace(t);
  const mapped = await executeEvolution({ op: 'map' });
  assert.equal(mapped.ok, true);
  assert.equal(mapped.pattern.name, 'weiyang-evolved-plugin');
  assert.deepEqual(Object.keys(mapped.ops).sort(), [...EVOLVE_OPS].sort());
  assert.match(mapped.text, /blueprint → plan → scaffold/);

  const planned = await executeEvolution({ op: 'plan', args: { blueprint: exampleBlueprint() } }, { workspace });
  assert.equal(planned.ok, true);
  assert.equal(planned.planned.directory, 'evolved/atlas-v0.1.0');
  assert.deepEqual(planned.planned.files, [...GENERATED_FILES]);
  assert.equal(existsSync(join(workspace, 'evolved')), false);
  assert.equal(planned.planned.blueprintHash, blueprintHash(planned.planned.blueprint));
});

test('scaffold writes a complete, registered, importable starter bundle', async (t) => {
  const workspace = makeWorkspace(t);
  const result = await executeEvolution({ op: 'scaffold', args: { blueprint: exampleBlueprint() } }, { workspace });
  assert.equal(result.ok, true, result.text || result.message);
  assert.equal(result.directory, 'evolved/atlas-v0.1.0');
  assert.equal(result.generation, 1);
  assert.equal(result.preset, 'atlas');
  assert.deepEqual(result.tools, ['atlas_status']);
  const directory = join(workspace, 'evolved', 'atlas-v0.1.0');
  for (const file of GENERATED_FILES) assert.equal(existsSync(join(directory, ...file.split('/'))), true, file);

  const pkg = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@example/dsh-atlas');
  assert.equal(pkg.version, '0.1.0');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.engines.dsh, HOST.engines.dsh);
  const patch = readFileSync(join(directory, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /- id: atlas-plugin/);
  assert.match(patch, /- id: preset-atlas/);
  assert.match(patch, /atlas_status/);
  assert.match(patch, /@deepseek-ai\/dsh-agent-preset/);
  assert.equal(patch.includes('agent-preset-registry'), false);
  assert.match(patch, /disabled: !!js process\.platform === 'win32'/);

  const runtime = JSON.parse(readFileSync(join(directory, 'runtime.json'), 'utf8'));
  assert.equal(runtime.pattern, 'weiyang-evolved-plugin');
  assert.equal(runtime.modelRoute, 'weiyang');
  assert.equal(runtime.model, 'auto');
  assert.deepEqual(runtime.tools, ['atlas_status']);
  const evolution = JSON.parse(readFileSync(join(directory, 'evolution.json'), 'utf8'));
  assert.equal(evolution.generation, 1);
  assert.equal(evolution.previous, null);
  assert.deepEqual(evolution.origin, { package: HOST.name, version: HOST.version });
  assert.equal(evolution.blueprintHash, blueprintHash(JSON.parse(readFileSync(join(directory, 'blueprint.json'), 'utf8'))));

  const plugin = await import(pathToFileURL(join(directory, 'lib', 'index.js')).href);
  assert.equal(plugin.name, 'atlas-plugin');
  assert.deepEqual(plugin.inject, ['tools']);
  const registered = new Map();
  const dispose = plugin.apply({
    tools: {
      register(definition) {
        registered.set(definition.name, definition);
        return () => registered.delete(definition.name);
      },
    },
  });
  assert.deepEqual([...registered.keys()], ['atlas_status']);
  const response = await registered.get('atlas_status').execute({ input: 'hello' });
  assert.equal(response.ok, true);
  assert.equal(response.text, 'atlas status: starter');
  assert.deepEqual(response.response, { stage: 'starter' });
  assert.deepEqual(response.input, { input: 'hello' });
  assert.equal(response.runtime.model, 'auto');
  assert.equal(typeof dispose, 'function');
  dispose();

  const verified = await executeEvolution({ op: 'verify', args: { path: result.directory } }, { workspace });
  assert.equal(verified.ok, true, JSON.stringify(verified.issues));
  assert.equal(verified.staticOnly, true);
  assert.equal(verified.generation, 1);
  assert.ok(verified.checks.length >= 20);
});

test('scaffold refuses overwrite, path escape and secret-like content', async (t) => {
  const workspace = makeWorkspace(t);
  const first = await executeEvolution({ op: 'scaffold', args: { blueprint: exampleBlueprint() } }, { workspace });
  assert.equal(first.ok, true);
  const second = await executeEvolution({ op: 'scaffold', args: { blueprint: exampleBlueprint() } }, { workspace });
  assert.equal(second.ok, false);
  assert.equal(second.error, 'WEIYANG_EVOLVE_EXISTS');

  const escaped = await executeEvolution({ op: 'verify', args: { path: '../../outside' } }, { workspace });
  assert.equal(escaped.ok, false);
  assert.equal(escaped.error, 'WEIYANG_EVOLVE_PATH_ESCAPE');
  const absolute = await executeEvolution({ op: 'verify', args: { path: join(workspace, 'evolved', 'atlas-v0.1.0') } }, { workspace });
  assert.equal(absolute.ok, false);
  assert.equal(absolute.error, 'WEIYANG_EVOLVE_PATH_ESCAPE');

  const secret = await executeEvolution({
    op: 'plan',
    args: { blueprint: exampleBlueprint({ description: 'token=abcdefghijklmnopqrstuvwxyz' }) },
  }, { workspace });
  assert.equal(secret.ok, false);
  assert.equal(secret.error, 'WEIYANG_EVOLVE_SENSITIVE_INPUT');
  assert.equal(JSON.stringify(secret).includes('abcdefghijklmnopqrstuvwxyz'), false);
});

test('evolve creates generation+1 in a new directory and keeps the parent intact', async (t) => {
  const workspace = makeWorkspace(t);
  const first = await executeEvolution({ op: 'scaffold', args: { blueprint: exampleBlueprint() } }, { workspace });
  assert.equal(first.ok, true);
  const firstDir = join(workspace, 'evolved', 'atlas-v0.1.0');
  const firstBlueprint = readFileSync(join(firstDir, 'blueprint.json'), 'utf8');
  const firstEvolution = readFileSync(join(firstDir, 'evolution.json'), 'utf8');

  const second = await executeEvolution({
    op: 'evolve',
    args: {
      from: 'evolved/atlas-v0.1.0',
      changes: {
        description: 'Second generation of the example plugin.',
        preset: { persona: '你是 Atlas 第二代，只返回经过 runtime 声明的结果。' },
        runtime: { model: 'deepseek-v4-pro', capabilities: ['tools', 'images'] },
        tools: [
          { name: 'atlas_ping', description: 'Return pong.', text: 'pong', response: { pong: true } },
        ],
      },
    },
  }, { workspace });
  assert.equal(second.ok, true, second.text || second.message);
  assert.equal(second.directory, 'evolved/atlas-v0.1.1');
  assert.equal(second.version, '0.1.1');
  assert.equal(second.generation, 2);
  assert.equal(second.from, 'evolved/atlas-v0.1.0');
  assert.equal(second.previous.version, '0.1.0');
  assert.equal(second.previous.generation, 1);
  assert.deepEqual(second.tools, ['atlas_ping']);
  assert.equal(readFileSync(join(firstDir, 'blueprint.json'), 'utf8'), firstBlueprint);
  assert.equal(readFileSync(join(firstDir, 'evolution.json'), 'utf8'), firstEvolution);
  const evolution = JSON.parse(readFileSync(join(workspace, 'evolved', 'atlas-v0.1.1', 'evolution.json'), 'utf8'));
  assert.equal(evolution.generation, 2);
  assert.equal(evolution.previous.version, '0.1.0');
  assert.equal(evolution.previous.generation, 1);
  assert.equal(evolution.previous.blueprintHash, first.blueprintHash);
  assert.equal(evolution.origin.package, HOST.name);
  const patch = readFileSync(join(workspace, 'evolved', 'atlas-v0.1.1', 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /atlas_ping/);
  assert.equal(patch.includes('atlas_status'), false);
  const runtime = JSON.parse(readFileSync(join(workspace, 'evolved', 'atlas-v0.1.1', 'runtime.json'), 'utf8'));
  assert.equal(runtime.model, 'deepseek-v4-pro');
  assert.deepEqual(runtime.capabilities, ['tools', 'images']);
  assert.equal(runtime.preset, 'atlas');
  const verified = await executeEvolution({ op: 'verify', args: { path: 'evolved/atlas-v0.1.1' } }, { workspace });
  assert.equal(verified.ok, true, JSON.stringify(verified.issues));
  assert.equal(verified.generation, 2);
});

test('evolve validates changes, versions and lineage', async (t) => {
  const workspace = makeWorkspace(t);
  await executeEvolution({ op: 'scaffold', args: { blueprint: exampleBlueprint() } }, { workspace });
  const from = 'evolved/atlas-v0.1.0';
  const immutable = await executeEvolution({ op: 'evolve', args: { from, changes: { id: 'other' } } }, { workspace });
  assert.equal(immutable.ok, false);
  assert.equal(immutable.error, 'WEIYANG_EVOLVE_INVALID_CHANGES');
  const lower = await executeEvolution({ op: 'evolve', args: { from, changes: { version: '0.0.9' } } }, { workspace });
  assert.equal(lower.ok, false);
  assert.equal(lower.error, 'WEIYANG_EVOLVE_INVALID_CHANGES');
  const presetId = await executeEvolution({ op: 'evolve', args: { from, changes: { preset: { id: 'other' } } } }, { workspace });
  assert.equal(presetId.ok, false);
  assert.equal(presetId.error, 'WEIYANG_EVOLVE_INVALID_CHANGES');
  const missing = await executeEvolution({ op: 'evolve', args: { from: 'evolved/nope-v0.1.0', changes: {} } }, { workspace });
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'WEIYANG_EVOLVE_NOT_FOUND');
  assert.equal(existsSync(join(workspace, 'evolved', 'atlas-v0.1.1')), false);

  const explicit = await executeEvolution({ op: 'evolve', args: { from, changes: { version: '0.2.0' } } }, { workspace });
  assert.equal(explicit.ok, true);
  assert.equal(explicit.directory, 'evolved/atlas-v0.2.0');
  const third = await executeEvolution({ op: 'evolve', args: { from: 'evolved/atlas-v0.2.0', changes: {} } }, { workspace });
  assert.equal(third.ok, true);
  assert.equal(third.directory, 'evolved/atlas-v0.2.1');
  assert.equal(third.generation, 3);
  assert.equal(third.previous.version, '0.2.0');
});

test('verify detects tampered files and is static-only', async (t) => {
  const workspace = makeWorkspace(t);
  const result = await executeEvolution({ op: 'scaffold', args: { blueprint: exampleBlueprint() } }, { workspace });
  assert.equal(result.ok, true);
  const directory = join(workspace, 'evolved', 'atlas-v0.1.0');
  const pkgPath = join(directory, 'package.json');
  const original = readFileSync(pkgPath, 'utf8');
  const tampered = JSON.parse(original);
  tampered.version = '9.9.9';
  writeFileSync(pkgPath, JSON.stringify(tampered, null, 2));
  const verified = verifyGeneration(workspace, 'evolved/atlas-v0.1.0');
  assert.equal(verified.ok, false);
  assert.match(verified.issues.map((item) => item.name).join(' '), /package:version/);
  writeFileSync(pkgPath, original);
  assert.equal(verifyGeneration(workspace, 'evolved/atlas-v0.1.0').ok, true);
});

test('weiyang_evolve Host registration exposes the evolution tool', async (t) => {
  const workspace = makeWorkspace(t);
  const registered = new Map();
  const dispose = apply({
    tools: {
      register(definition) {
        registered.set(definition.name, definition);
        return () => registered.delete(definition.name);
      },
    },
  });
  assert.deepEqual([...registered.keys()], ['weiyang_evolve']);
  const definition = registered.get('weiyang_evolve');
  assert.equal(definition.isConcurrencySafe({ op: 'map' }), true);
  assert.equal(definition.isConcurrencySafe({ op: 'plan' }), true);
  assert.equal(definition.isConcurrencySafe({ op: 'verify' }), true);
  assert.equal(definition.isConcurrencySafe({ op: 'scaffold' }), false);
  assert.equal(definition.isConcurrencySafe({ op: 'evolve' }), false);
  assert.deepEqual(definition.parameters.properties.op.enum, ['map', 'plan', 'scaffold', 'evolve', 'verify']);
  const map = await definition.execute({ op: 'map' }, {});
  assert.equal(map.ok, true);
  const scaffold = await definition.execute(
    { op: 'scaffold', args: { blueprint: exampleBlueprint() } },
    { agent: { session: { header: { cwd: workspace } } } },
  );
  assert.equal(scaffold.ok, true, scaffold.text || scaffold.message);
  assert.equal(existsSync(join(workspace, 'evolved', 'atlas-v0.1.0', 'package.json')), true);
  dispose();
  assert.equal(registered.size, 0);
});
