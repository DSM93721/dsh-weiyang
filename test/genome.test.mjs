import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { GENOME_FILE, buildGenomeManifest, listGenomeFiles, verifyGenome } from '../lib/genome.js';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'weiyang-genome-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'lib', 'nested'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@example/dsh-test', version: '1.2.3' }), 'utf8');
  writeFileSync(join(root, 'cordis.patch.yml'), '- id: test\n  name: ./lib/index.js\n', 'utf8');
  writeFileSync(join(root, 'lib', 'index.js'), 'export const answer = 42;\n', 'utf8');
  writeFileSync(join(root, 'lib', 'nested', 'helper.js'), 'export const helper = true;\n', 'utf8');
  writeFileSync(join(root, 'README.md'), 'not part of the genome\n', 'utf8');
  const manifest = buildGenomeManifest(root);
  writeFileSync(join(root, GENOME_FILE), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { root, manifest };
}

test('genome manifest pins runtime files and excludes docs/tests', (t) => {
  const { root, manifest } = fixture(t);
  assert.deepEqual(listGenomeFiles(root), ['cordis.patch.yml', 'lib/index.js', 'lib/nested/helper.js', 'package.json']);
  assert.equal(manifest.files.some((file) => file.path === 'README.md'), false);
  assert.equal(manifest.preset, 'weiyang');
  assert.match(manifest.hash, /^[a-f0-9]{64}$/);
  const verified = verifyGenome(root);
  assert.equal(verified.ok, true);
  assert.equal(verified.hash, manifest.hash);
});

test('genome detects changed, extra, missing and unlisted code', (t) => {
  const { root } = fixture(t);
  writeFileSync(join(root, 'lib', 'index.js'), 'export const answer = 43;\n', 'utf8');
  let result = verifyGenome(root);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('; '), /hash 不匹配 lib\/index\.js/);

  const second = fixture(t);
  writeFileSync(join(second.root, 'lib', 'extra.js'), 'export const extra = true;\n', 'utf8');
  result = verifyGenome(second.root);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('; '), /未登记文件 lib\/extra\.js/);

  const third = fixture(t);
  rmSync(join(third.root, 'lib', 'nested', 'helper.js'));
  result = verifyGenome(third.root);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('; '), /缺少文件 lib\/nested\/helper\.js/);

  const fourth = fixture(t);
  writeFileSync(join(fourth.root, GENOME_FILE), '{bad', 'utf8');
  result = verifyGenome(fourth.root);
  assert.equal(result.ok, false);
});
