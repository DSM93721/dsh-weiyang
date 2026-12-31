import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  EPIGENOME_LIMITS,
  EPIGENOME_STATE_REL,
  executeEpigenome,
  normalizeEpigenomeConfig,
  phenotypeOf,
  redactSensitiveText,
  renderEpigenomeContext,
  sha256Text,
} from '../lib/epigenome.js';

const genome = Object.freeze({ ok: true, hash: sha256Text('test-genome') });

function makeWorkspace(t) {
  const workspace = mkdtempSync(join(tmpdir(), 'weiyang-epigenome-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  return workspace;
}

function hasUndefined(value) {
  if (value === undefined) return true;
  if (Array.isArray(value)) return value.some(hasUndefined);
  if (value && typeof value === 'object') return Object.values(value).some(hasUndefined);
  return false;
}

async function run(workspace, op, args, options = {}) {
  return executeEpigenome(args === undefined ? { op } : { op, args }, { workspace, genome, nowMs: 1_800_000_000_000, ...options });
}

test('epigenome config is strict and defaults to the weiyang preset', () => {
  assert.deepEqual(normalizeEpigenomeConfig({}), { enabled: true, presets: ['weiyang'], includeSubagents: true });
  assert.deepEqual(normalizeEpigenomeConfig({ enabled: false, presets: ['a', 'a', '*'], includeSubagents: false }), { enabled: false, presets: ['a', '*'], includeSubagents: false });
  assert.throws(() => normalizeEpigenomeConfig({ quota: 1 }), /unknown config key/);
  assert.throws(() => normalizeEpigenomeConfig({ presets: [] }), /non-empty array/);
  assert.throws(() => normalizeEpigenomeConfig({ enabled: 'yes' }), /boolean/);
});

test('epigenome lifecycle: observe, propose, evidence gate, promote, phenotype, rollback and prune', async (t) => {
  const workspace = makeWorkspace(t);
  const initial = await run(workspace, 'status');
  assert.equal(initial.ok, true);
  assert.equal(initial.stage, 'seed');
  assert.equal(initial.activeCount, 0);
  assert.equal(initial.stateExists, false);
  assert.equal(hasUndefined(initial), false);

  const observed = await run(workspace, 'observe', { kind: 'verification', summary: 'smoke test passed for the starter package', ref: 'evolved/atlas-v0.1.0' });
  assert.equal(observed.ok, true);
  assert.match(observed.observation.id, /^obs-/);
  const observationId = observed.observation.id;

  const proposed = await run(workspace, 'propose', { kind: 'focus', title: 'Evidence first', value: 'Record a verification observation before promoting a mark.', evidence: [observationId] });
  assert.equal(proposed.ok, true);
  assert.equal(proposed.mark.status, 'proposed');
  assert.equal(hasUndefined(proposed), false);

  const withoutEvidence = await run(workspace, 'propose', { kind: 'policy', value: 'No evidence yet' });
  assert.equal(withoutEvidence.ok, true);
  const blocked = await run(workspace, 'promote', { id: withoutEvidence.mark.id });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error, 'WEIYANG_EPIGENOME_EVIDENCE_REQUIRED');

  const promoted = await run(workspace, 'promote', { id: proposed.mark.id });
  assert.equal(promoted.ok, true);
  assert.equal(promoted.mark.status, 'active');
  const phenotype = await run(workspace, 'phenotype');
  assert.equal(phenotype.ok, true);
  assert.equal(phenotype.stage, 'expressed');
  assert.equal(phenotype.activeCount, 1);
  assert.equal(phenotype.marks[0].id, proposed.mark.id);
  assert.equal(hasUndefined(phenotype), false);
  assert.match(phenotype.text, /\[EPIGENOME\]/);

  const rolled = await run(workspace, 'rollback');
  assert.equal(rolled.ok, true);
  const afterRollback = await run(workspace, 'status');
  assert.equal(afterRollback.activeCount, 0);
  assert.equal(afterRollback.stage, 'seed');
  assert.equal(afterRollback.marks.find((mark) => mark.id === proposed.mark.id).status, 'proposed');

  const retired = await run(workspace, 'retire', { id: proposed.mark.id, reason: 'test cleanup' });
  assert.equal(retired.ok, true);
  const pruned = await run(workspace, 'prune');
  assert.equal(pruned.ok, true);
  assert.equal(pruned.removed, 1);
  const finalStatus = await run(workspace, 'status');
  assert.equal(finalStatus.marks.some((mark) => mark.id === proposed.mark.id), false);
});

test('germline activation requires explicit user approval; somatic marks expire by TTL', async (t) => {
  const workspace = makeWorkspace(t);
  const observed = await run(workspace, 'observe', { kind: 'user_feedback', summary: 'user requested durable validation-first behavior' });
  const obsId = observed.observation.id;
  const germ = await run(workspace, 'propose', { kind: 'policy', value: 'Always run the verification gate first.', scope: 'germline', evidence: [obsId] });
  const denied = await run(workspace, 'promote', { id: germ.mark.id });
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'WEIYANG_EPIGENOME_USER_APPROVAL_REQUIRED');
  const approved = await run(workspace, 'promote', { id: germ.mark.id, userApproved: true });
  assert.equal(approved.ok, true);
  assert.equal(approved.mark.status, 'active');
  assert.equal(approved.mark.userApproved, true);
  const differentiated = await run(workspace, 'phenotype');
  assert.equal(differentiated.stage, 'differentiated');
  assert.equal(differentiated.germlineCount, 1);

  const somatic = await run(workspace, 'propose', { kind: 'focus', value: 'Short-lived hint', evidence: [obsId], ttlSeconds: 60 });
  const promoted = await run(workspace, 'promote', { id: somatic.mark.id });
  assert.equal(promoted.ok, true);
  const later = await run(workspace, 'phenotype', undefined, { nowMs: 1_800_000_000_000 + 61_000 });
  assert.equal(later.activeCount, 1);
  assert.equal(later.marks.some((mark) => mark.id === somatic.mark.id), false);
  assert.equal(later.germlineCount, 1);
});

test('sensitive values are redacted before storage and context injection', async (t) => {
  const workspace = makeWorkspace(t);
  const secretText = 'api_key=sk-FAKE1234567890 user@example.com Bearer abcdefghijklmnop and password=hunter2';
  const pathText = 'C:\\Users\\alice\\secret.txt /home/alice/.ssh/id_rsa \\\\server\\share\\file.txt';
  assert.match(redactSensitiveText(secretText), /\[redacted/);
  assert.equal(redactSensitiveText(pathText).includes('alice'), false);
  assert.equal(redactSensitiveText(pathText).includes('server'), false);
  const observed = await run(workspace, 'observe', { kind: 'result', summary: `${secretText} ${pathText}`, ref: secretText });
  assert.equal(observed.ok, true);
  assert.equal(observed.observation.redacted, true);
  const stateRaw = readFileSync(join(workspace, EPIGENOME_STATE_REL), 'utf8');
  assert.equal(stateRaw.includes('sk-FAKE1234567890'), false);
  assert.equal(stateRaw.includes('user@example.com'), false);
  assert.equal(stateRaw.includes('abcdefghijklmnop'), false);
  assert.equal(stateRaw.includes('hunter2'), false);
  assert.equal(stateRaw.includes('alice'), false);
  assert.equal(stateRaw.includes('secret.txt'), false);

  const proposed = await run(workspace, 'propose', { kind: 'focus', value: `Do not store ${secretText}`, evidence: [observed.observation.id] });
  assert.equal(proposed.ok, true);
  const promoted = await run(workspace, 'promote', { id: proposed.mark.id });
  assert.equal(promoted.ok, true);
  const context = renderEpigenomeContext(workspace, genome, 1_800_000_000_000);
  assert.match(context, /\[EPIGENOME\]/);
  assert.equal(context.includes('sk-FAKE1234567890'), false);
  assert.equal(context.includes('user@example.com'), false);
  const stateAfter = readFileSync(join(workspace, EPIGENOME_STATE_REL), 'utf8');
  assert.equal(stateAfter.includes('sk-FAKE1234567890'), false);
});

test('state bounds, corrupt state, path safety and genotype mismatch fail closed', async (t) => {
  const workspace = makeWorkspace(t);
  const observed = await run(workspace, 'observe', { kind: 'result', summary: 'bounded lifecycle' });
  for (let index = 0; index < EPIGENOME_LIMITS.maxObservations + 2; index += 1) {
    const item = await run(workspace, 'observe', { kind: 'reflection', summary: `observation ${index}` });
    assert.equal(item.ok, true);
  }
  const status = await run(workspace, 'status');
  assert.equal(status.ok, true);
  assert.equal(status.observations.length, EPIGENOME_LIMITS.maxObservations);
  assert.equal(status.counters.observationsDropped, 3);

  const observedId = observed.observation.id;
  for (let index = 0; index < EPIGENOME_LIMITS.maxMarks; index += 1) {
    const proposal = await run(workspace, 'propose', { kind: 'focus', value: `bounded mark ${index}` });
    assert.equal(proposal.ok, true);
  }
  const full = await run(workspace, 'propose', { kind: 'focus', value: 'one too many' });
  assert.equal(full.ok, false);
  assert.equal(full.error, 'WEIYANG_EPIGENOME_MARK_LIMIT');
  assert.equal(observedId.startsWith('obs-'), true);

  const corrupt = makeWorkspace(t);
  mkdirSync(join(corrupt, '.weiyang', 'epigenome'), { recursive: true });
  writeFileSync(join(corrupt, EPIGENOME_STATE_REL), '{not json', 'utf8');
  const corruptStatus = await run(corrupt, 'status');
  assert.equal(corruptStatus.ok, false);
  assert.equal(corruptStatus.error, 'WEIYANG_EPIGENOME_STATE_CORRUPT');

  const unsafe = makeWorkspace(t);
  writeFileSync(join(unsafe, '.weiyang'), 'not a directory', 'utf8');
  const unsafeStatus = await run(unsafe, 'status');
  assert.equal(unsafeStatus.ok, false);
  assert.equal(unsafeStatus.error, 'WEIYANG_EPIGENOME_PATH_UNSAFE');

  const mismatched = makeWorkspace(t);
  await run(mismatched, 'observe', { kind: 'result', summary: 'for genotype A' });
  const mismatch = await run(mismatched, 'status', undefined, { genome: { ok: true, hash: sha256Text('other-genome') } });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.error, 'WEIYANG_EPIGENOME_GENOTYPE_MISMATCH');

  const unknown = await run(mismatched, 'status', undefined, { genome: { ok: false, errors: ['tampered'] } });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error, 'WEIYANG_EPIGENOME_GENOTYPE_UNVERIFIED');
});

test('phenotype rendering is deterministic, compact and baseline-silent for injection', async (t) => {
  const workspace = makeWorkspace(t);
  assert.equal(renderEpigenomeContext(workspace, genome, 1_800_000_000_000), '');
  assert.match(renderEpigenomeContext(workspace, { ok: false }, 1_800_000_000_000), /genotype=unverified/);
  const observed = await run(workspace, 'observe', { kind: 'result', summary: 'a result' });
  const proposed = await run(workspace, 'propose', { kind: 'procedure', value: 'prefer small reversible steps', title: 'Small steps', evidence: [observed.observation.id] });
  await run(workspace, 'promote', { id: proposed.mark.id });
  const context = renderEpigenomeContext(workspace, genome, 1_800_000_000_000);
  assert.match(context, /^\[EPIGENOME\] genotype=/);
  assert.match(context, /procedure\/somatic/);
  assert.equal(context, renderEpigenomeContext(workspace, genome, 1_800_000_000_000));
  const loaded = await run(workspace, 'status');
  assert.equal(loaded.stage, 'expressed');
  assert.equal(loaded.phenotype.stage, 'expressed');
});
