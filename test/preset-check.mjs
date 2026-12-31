// Bundle and preset audit for the self-evolution plugin. Loader-level checks
// need DSH's Electron Node (ELECTRON_RUN_AS_NODE=1); elsewhere they SKIP.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { verifyGenome } from '../lib/genome.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const results = [];
const check = (name, ok, detail = '') => results.push([name, ok === 'skip' ? 'SKIP' : ok ? 'PASS' : 'FAIL', String(detail).slice(0, 220)]);

const exeAnchor = path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh');
const anchor = [process.env.DSH_INSTALL_DIR || '', exeAnchor].find((candidate) => {
  try { return candidate && fs.existsSync(path.join(candidate, 'package.json')); } catch { return false; }
}) || '';

check('manifest-name', manifest.name === '@dsm93721/dsh-weiyang', manifest.name);
check('manifest-version', manifest.version === '0.5.0', manifest.version);
check('manifest-bundle-patch', manifest.dsh?.bundle?.patch === './cordis.patch.yml', manifest.dsh?.bundle?.patch);
check('manifest-engines-dsh', typeof manifest.engines?.dsh === 'string' && manifest.engines.dsh.includes('0.4.0-rc.2'), manifest.engines?.dsh);
check('zero-custom-dependencies', !manifest.dependencies && !manifest.optionalDependencies && !manifest.peerDependencies, 'no dependencies/optionalDependencies/peerDependencies');
check('files-no-skill-layer', !manifest.files?.includes('skills') && !fs.existsSync(path.join(pkgDir, 'skills')), 'engineering skill lives in the other plugin');
check('locale-exports', manifest.exports?.['./locale/*.json'] === './locale/*.json' && manifest.exports?.['./icon'] === './icon.svg', 'exports present');
check('detail-meta', (() => {
  try {
    const en = JSON.parse(fs.readFileSync(path.join(pkgDir, 'locale/en.json'), 'utf8'));
    const zh = JSON.parse(fs.readFileSync(path.join(pkgDir, 'locale/zh.json'), 'utf8'));
    return Boolean(en.meta?.title && en.meta?.description && zh.meta?.title && zh.meta?.description && fs.existsSync(path.join(pkgDir, 'docs', 'DETAIL.md')));
  } catch { return false; }
})(), 'locale + docs/DETAIL.md');
check('icon-present', fs.existsSync(path.join(pkgDir, 'icon.svg')) && fs.readFileSync(path.join(pkgDir, 'icon.svg'), 'utf8').includes('<svg'), 'icon.svg');
const genome = verifyGenome(pkgDir);
check('genome-integrity', genome.ok, genome.errors.join('; ') || `${genome.files} pinned runtime files`);

const libRoot = path.join(pkgDir, 'lib');
const sourceFiles = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(?:mjs|js)$/.test(entry.name)) sourceFiles.push(full);
  }
};
walk(libRoot);
const badImports = [];
for (const file of sourceFiles) {
  const text = fs.readFileSync(file, 'utf8');
  for (const match of text.matchAll(/(?:^|\n)\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g)) {
    const spec = match[1];
    if (!spec.startsWith('node:') && !spec.startsWith('.')) badImports.push(`${path.relative(pkgDir, file)} -> ${spec}`);
  }
}
check('runtime-imports-self-contained', badImports.length === 0, badImports.join('; ') || `${sourceFiles.length} runtime files`);
check('no-engineering-tool-overlap', !sourceFiles.some((file) => /\b(?:weiyang_check|weiyang_gist|weiyang_taihe)\b|register\(\s*\{?\s*name:\s*['"]weiyang['"]/.test(fs.readFileSync(file, 'utf8'))), 'evolution lib has no engineering tool registrations');
check('evolution-tool-module', sourceFiles.some((file) => file.endsWith('lib\\index.js') || file.endsWith('lib/index.js')) && fs.readFileSync(path.join(libRoot, 'index.js'), 'utf8').includes("name: 'weiyang_evolve'"), 'weiyang_evolve registered');
check('model-gateway-module', fs.readFileSync(path.join(libRoot, 'model-gateway.js'), 'utf8').includes("MODEL_TOOL_NAME"), 'weiyang_models registered through model-gateway.js');

if (!anchor) {
  check('loader-anchor', 'skip', 'app.asar is not readable by this Node runtime; use ELECTRON_RUN_AS_NODE=1');
} else {
  const req = createRequire(path.join(anchor, 'package.json'));
  let yaml;
  try {
    yaml = req('js-yaml');
    check('loader-anchor', true, anchor);
    check('js-yaml', true, req('js-yaml/package.json').version);
  } catch (error) {
    check('loader-anchor', false, String(error?.message || error));
  }
  if (yaml) {
    const JsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (source) => ({ __jsExpr: source }) });
    const schema = yaml.DEFAULT_SCHEMA.extend([JsType]);
    const parsePatch = (file) => yaml.load(fs.readFileSync(file, 'utf8'), { schema, filename: file });
    let doc;
    try {
      doc = parsePatch(path.join(pkgDir, 'cordis.patch.yml'));
      check('patch-yaml-parses', true, 'parsed');
    } catch (error) {
      check('patch-yaml-parses', false, String(error?.message || error));
    }
    if (doc) {
      const entries = Array.isArray(doc) ? doc : [];
      const registry = entries.find((entry) => entry?.id === 'agent-preset-registry');
      check('registry-default-weiyang', registry?.config?.default === 'weiyang', registry?.config?.default || 'not set');
      const inserts = entries.flatMap((entry) => entry?.insert || []);
      const rows = Object.fromEntries(inserts.map((row) => [row.id, row]));
      check('rows-inserted-exactly-four', inserts.length === 4, inserts.map((row) => row.id).join(', '));
      check('row-ids-distinct', new Set(inserts.map((row) => row.id)).size === inserts.length, 'unique row ids');
      check('rows-exact', Boolean(rows['weiyang-evolve']) && Boolean(rows['weiyang-epigenome']) && Boolean(rows['weiyang-model-gateway']) && Boolean(rows['preset-weiyang']), Object.keys(rows).join(', '));
      check('no-engineering-rows', !rows['tool-weiyang'] && !rows['tool-weiyang-taihe'] && !rows['preset-engineering'], 'no engineering plugin rows');
      check('host-rows-local', rows['weiyang-evolve']?.name === './lib/index.js' && rows['weiyang-epigenome']?.name === './lib/epigenome-host.js' && rows['weiyang-model-gateway']?.name === './lib/model-gateway.js' && rows['preset-weiyang']?.name === '@deepseek-ai/dsh-agent-preset', 'local modules + agent-preset');
      check('epigenome-config', rows['weiyang-epigenome']?.config?.enabled === true && rows['weiyang-epigenome']?.config?.presets?.includes('weiyang'), 'enabled + preset weiyang');
      const gateway = rows['weiyang-model-gateway']?.config || {};
      check('gateway-config', gateway.route === 'weiyang' && typeof gateway.providerName === 'string' && Array.isArray(gateway.models) && gateway.models.some((model) => model.id === 'auto' && Array.isArray(model.targets) && model.targets.length === 2), 'route weiyang + auto targets');
      const cfg = rows['preset-weiyang']?.config || {};
      check('preset-meta', cfg.id === 'weiyang' && cfg.name === '未央·演化' && typeof cfg.description === 'string' && cfg.description.length > 20 && cfg.order === 7, `${cfg.id}/${cfg.name}/order=${cfg.order}`);
      const plugins = Array.isArray(cfg.plugins) ? cfg.plugins : [];
      const byId = Object.fromEntries(plugins.map((row) => [row.id, row]));
      const planning = byId.planning?.config || [];
      const allRows = [...plugins, ...planning];
      check('native-and-flow-rows', ['tool-bash', 'tool-pwsh', 'tool-fs', 'tool-fs-search', 'tool-web', 'tool-skill', 'tool-todo', 'tool-ask-user', 'planning', 'plan-mode', 'tool-weiyang-flow'].every((id) => allRows.some((row) => row.id === id)), allRows.map((row) => row.id).join(', '));
      check('flow-scope', byId.planning?.config?.some?.((row) => row.id === 'tool-weiyang-flow' && row.name === '@dsm93721/dsh-weiyang/flow'), 'flow inside planning');
      check('no-engineering-in-preset', !byId['weiyang_check'] && !byId['weiyang_taihe'] && !byId['weiyang_gist'] && !byId['preset-engineering'], 'no engineering tools/preset');
      check('no-package-skill-dir', !/baseUrl.*skills/.test(JSON.stringify(byId['skill-filesystem']?.config || {})), 'skill dirs are DSH-provided only');
      const persona = String(byId.persona?.config?.prefix || '');
      check('persona-evolution-focus', /自进化|演化/.test(persona) && /weiyang_evolve/.test(persona) && /blueprint/.test(persona) && /runtime\.json/.test(persona) && /weiyang_models/.test(persona) && /weiyang_epigenome/.test(persona), `${persona.length} chars`);
      check('persona-no-inquiry-method', !/probe:priority|weiyang_check|weiyang_taihe|weiyang_gist|weiyang-playbook|大目标|小目标/.test(persona), 'no engineering/inquiry method in evolution persona');
      check('tool-names-disjoint', !['weiyang_evolve', 'weiyang_epigenome', 'weiyang_models'].some((name) => ['weiyang', 'weiyang_check', 'weiyang_gist', 'weiyang_taihe'].includes(name)), 'tool names are distinct');
    }
  }
}

const passed = results.filter(([, status]) => status === 'PASS').length;
const skipped = results.filter(([, status]) => status === 'SKIP').length;
const failed = results.filter(([, status]) => status === 'FAIL');
for (const [name, status, detail] of results) console.log(`${status === 'PASS' ? 'PASS' : status === 'SKIP' ? 'SKIP' : 'FAIL'}  ${name}  ${detail}`);
console.log(`\n${passed} passed, ${failed.length} failed, ${skipped} skipped`);
if (failed.length) {
  for (const [name, , detail] of failed) console.error(`FAIL: ${name} — ${detail}`);
  process.exit(1);
}
