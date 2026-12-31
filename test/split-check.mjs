// Cross-plugin non-overlap audit. Runs when the sibling engineering plugin is
// present next to this package and loader YAML is available; otherwise SKIP.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const sibling = path.resolve(pkgDir, '..', 'dsh-weiyang-engineering');
const results = [];
const check = (name, ok, detail = '') => results.push([name, ok === 'skip' ? 'SKIP' : ok ? 'PASS' : 'FAIL', String(detail).slice(0, 220)]);

if (!fs.existsSync(path.join(sibling, 'cordis.patch.yml'))) {
  check('sibling-present', 'skip', 'dsh-weiyang-engineering is not beside this package');
} else {
  const exeAnchor = path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh');
  const anchor = [process.env.DSH_INSTALL_DIR || '', exeAnchor].find((candidate) => {
    try { return candidate && fs.existsSync(path.join(candidate, 'package.json')); } catch { return false; }
  }) || '';
  if (!anchor) {
    check('loader-anchor', 'skip', 'run with ELECTRON_RUN_AS_NODE=1 for YAML parsing');
  } else {
    const req = createRequire(path.join(anchor, 'package.json'));
    const yaml = req('js-yaml');
    const JsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (source) => ({ __jsExpr: source }) });
    const schema = yaml.DEFAULT_SCHEMA.extend([JsType]);
    const parse = (file) => yaml.load(fs.readFileSync(file, 'utf8'), { schema, filename: file });
    const own = parse(path.join(pkgDir, 'cordis.patch.yml'));
    const eng = parse(path.join(sibling, 'cordis.patch.yml'));
    const insertsOf = (doc) => (Array.isArray(doc) ? doc.flatMap((entry) => entry?.insert || []) : []);
    const ownRows = insertsOf(own);
    const engRows = insertsOf(eng);
    const ownRowIds = ownRows.map((row) => row.id);
    const engRowIds = engRows.map((row) => row.id);
    check('row-ids-disjoint', !ownRowIds.some((id) => engRowIds.includes(id)), `${ownRowIds.join(',')} | ${engRowIds.join(',')}`);
    const presetIdOf = (rows) => rows.find((row) => row.id.startsWith('preset-'))?.config?.id;
    const ownPreset = presetIdOf(ownRows);
    const engPreset = presetIdOf(engRows);
    check('preset-ids-disjoint', ownPreset && engPreset && ownPreset !== engPreset, `${ownPreset} | ${engPreset}`);
    check('presets-both-selectable', ownPreset === 'weiyang' && engPreset === 'engineering', `${ownPreset} / ${engPreset}`);
    check('only-evolution-sets-default', own.some((entry) => entry?.id === 'agent-preset-registry' && entry.config?.default === 'weiyang') && !eng.some((entry) => entry?.id === 'agent-preset-registry'), 'engineering does not override the default preset');
    check('engineering-tools-not-in-evolution', !ownRowIds.includes('tool-weiyang') && !ownRowIds.includes('tool-weiyang-taihe') && !ownRowIds.includes('preset-engineering'), ownRowIds.join(', '));
    check('evolution-tools-not-in-engineering', !engRowIds.includes('weiyang-evolve') && !engRowIds.includes('weiyang-model-gateway') && !engRowIds.includes('preset-weiyang'), engRowIds.join(', '));
    const ownTools = ['weiyang_evolve', 'weiyang_models'];
    const engTools = ['weiyang', 'weiyang_check', 'weiyang_gist', 'weiyang_taihe'];
    check('tool-names-disjoint', !ownTools.some((name) => engTools.includes(name)), `${ownTools.join(',')} | ${engTools.join(',')}`);
  }
}

for (const [name, status, detail] of results) console.log(`${status === 'PASS' ? 'PASS' : status === 'SKIP' ? 'SKIP' : 'FAIL'}  ${name}  ${detail}`);
if (results.some(([, status]) => status === 'FAIL')) process.exit(1);
console.log(`\n${results.filter(([, s]) => s === 'PASS').length} passed, ${results.filter(([, s]) => s === 'SKIP').length} skipped`);
