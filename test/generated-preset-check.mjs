// Loader-level check of a freshly generated bundle. SKIPs without DSH's YAML
// loader; run with ELECTRON_RUN_AS_NODE=1 for the full check.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { executeEvolution } from '../lib/evolution/forge.js';

const exeAnchor = join(process.execPath, '..', 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh');
const anchor = process.env.DSH_INSTALL_DIR || exeAnchor;
let yaml = null;
try {
  const req = createRequire(join(anchor, 'package.json'));
  yaml = req('js-yaml');
} catch {
  console.log('SKIP  loader-anchor  run with ELECTRON_RUN_AS_NODE=1 for generated YAML parsing');
  process.exit(0);
}
const JsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (source) => ({ __jsExpr: source }) });
const schema = yaml.DEFAULT_SCHEMA.extend([JsType]);
const ws = mkdtempSync(join(tmpdir(), 'weiyang-generated-'));
try {
  const blueprint = {
    id: 'atlas',
    name: 'Atlas',
    description: 'Generated YAML check.',
    tools: [{ name: 'atlas_status', description: 'Starter status.' }],
  };
  const out = await executeEvolution({ op: 'scaffold', args: { blueprint } }, { workspace: ws });
  if (!out.ok) throw new Error(out.text || out.message);
  const dir = join(ws, 'evolved', 'atlas-v0.1.0');
  const doc = yaml.load(readFileSync(join(dir, 'cordis.patch.yml'), 'utf8'), { schema, filename: 'cordis.patch.yml' });
  const rows = Array.isArray(doc) ? doc.flatMap((entry) => entry?.insert || []) : [];
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  if (!byId['atlas-plugin'] || !byId['preset-atlas']) throw new Error('generated insert rows missing');
  if (byId['preset-atlas'].config.id !== 'atlas') throw new Error('generated preset id mismatch');
  if (JSON.stringify(doc).includes('agent-preset-registry')) throw new Error('generated patch must not set default preset');
  if (!JSON.stringify(byId['preset-atlas']).includes('atlas_status')) throw new Error('generated tool missing from preset');
  console.log('PASS  generated-yaml  rows, preset, tool and no default override');
} finally {
  rmSync(ws, { recursive: true, force: true });
}
