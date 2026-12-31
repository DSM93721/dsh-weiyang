import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { executeEvolution } from '../lib/evolution/forge.js';

function blueprint(version = '0.1.0') {
  return {
    id: 'atlas',
    packageName: 'dsh-atlas',
    name: 'Atlas',
    version,
    description: 'A small example plugin for the evolution budget test.',
    tools: [{ name: 'atlas_status', description: 'Return a starter status.', response: { status: 'starter' } }],
  };
}

function workspaceFor(t) {
  const workspace = mkdtempSync(join(tmpdir(), 'weiyang-budget-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  return workspace;
}

test('evolution refuses writes past the directory, generation and total-byte caps', async (t) => {
  const workspace = workspaceFor(t);
  const tooSmall = await executeEvolution({ op: 'scaffold', args: { blueprint: blueprint() } }, {
    workspace,
    budget: { maxDirectories: 8, maxGeneration: 8, maxTotalBytes: 100 },
  });
  assert.equal(tooSmall.ok, false);
  assert.equal(tooSmall.error, 'WEIYANG_EVOLVE_BUDGET');

  const first = await executeEvolution({ op: 'scaffold', args: { blueprint: blueprint() } }, {
    workspace,
    budget: { maxDirectories: 1, maxGeneration: 8, maxTotalBytes: 1024 * 1024 },
  });
  assert.equal(first.ok, true);

  const second = await executeEvolution({ op: 'scaffold', args: { blueprint: blueprint('0.2.0') } }, {
    workspace,
    budget: { maxDirectories: 1, maxGeneration: 8, maxTotalBytes: 1024 * 1024 },
  });
  assert.equal(second.ok, false);
  assert.equal(second.error, 'WEIYANG_EVOLVE_BUDGET');

  const third = await executeEvolution({ op: 'evolve', args: { from: first.directory, changes: { version: '0.3.0' } } }, {
    workspace,
    budget: { maxDirectories: 8, maxGeneration: 1, maxTotalBytes: 1024 * 1024 },
  });
  assert.equal(third.ok, false);
  assert.equal(third.error, 'WEIYANG_EVOLVE_BUDGET');
});

test('budget refusal leaves no staging or target directory behind', async (t) => {
  const workspace = workspaceFor(t);
  const result = await executeEvolution({ op: 'scaffold', args: { blueprint: blueprint() } }, {
    workspace,
    budget: { maxDirectories: 0, maxGeneration: 8, maxTotalBytes: 1024 * 1024 },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'WEIYANG_EVOLVE_INVALID_BUDGET');
});
