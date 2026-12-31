// File-system side of the evolution pattern. All generated bundles live under
// <workspace>/evolved/. Writes never overwrite an existing generation; evolve
// always writes a new directory and links it to its parent generation.

import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import {
  EVOLUTION_PATTERN,
  EVOLUTION_SCHEMA_VERSION,
  HOST,
  LIMITS,
  blueprintHash,
  bumpPatch,
  compareVersions,
  describeBlueprintSchema,
  normalizeBlueprint,
  normalizeVersion,
} from './blueprint.js';
import { GENERATED_FILES, renderGeneration } from './render.js';

export const EVOLVE_OPS = Object.freeze(['map', 'plan', 'scaffold', 'evolve', 'verify']);
export const EVOLUTION_BUDGET_DEFAULTS = Object.freeze({
  maxDirectories: 64,
  maxGeneration: 32,
  maxTotalBytes: 32 * 1024 * 1024,
});

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function fail(error, message, extra = {}) {
  return { ok: false, error, message, ...extra };
}

function findSecretLike(value, depth = 0) {
  if (depth > 16) return false;
  if (typeof value === 'string') {
    const variants = new Set([
      value,
      value.normalize('NFKC'),
      value.normalize('NFKC').replace(/[\p{Cf}\u2800]/gu, ''),
    ]);
    for (const text of variants) {
      if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(text)) return true;
      if (/(?:^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{10,}/.test(text)) return true;
      if (/(?:^|[^A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{20,}/.test(text)) return true;
      if (/(?:^|[^A-Za-z0-9])xox[baprs]-[A-Za-z0-9-]{10,}/.test(text)) return true;
      if (/AIza[0-9A-Za-z_-]{20,}/.test(text)) return true;
      if (/eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(text)) return true;
      if (/AKIA[0-9A-Z]{16}/.test(text)) return true;
      if (/Bearer\s+[A-Za-z0-9._~+/-]{20,}=*/i.test(text)) return true;
      if (/(?:password|passwd)\s*[:=]\s*["']?\S{6,}/i.test(text)) return true;
      if (/(?:secret)\s*[:=]\s*["']?\S{8,}/i.test(text)) return true;
      if (/(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|token)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{12,}/i.test(text)) return true;
      if (/[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i.test(text)) return true;
    }
    return false;
  }
  if (Array.isArray(value)) return value.some((item) => findSecretLike(item, depth + 1));
  if (value && typeof value === 'object') return Object.values(value).some((item) => findSecretLike(item, depth + 1));
  return false;
}

function requireWorkspace(workspace) {
  if (typeof workspace !== 'string' || !workspace.trim()) {
    return fail('WEIYANG_EVOLVE_NO_WORKSPACE', '当前调用没有可解析的工作目录；没有写入任何文件。');
  }
  const root = resolve(workspace.trim());
  try {
    if (!statSync(root).isDirectory()) return fail('WEIYANG_EVOLVE_NO_WORKSPACE', '工作目录不是目录；没有写入任何文件。');
  } catch {
    return fail('WEIYANG_EVOLVE_NO_WORKSPACE', '工作目录不存在或不可访问；没有写入任何文件。');
  }
  return { ok: true, root };
}

function ensureEvolvedRoot(root) {
  const evolved = join(root, 'evolved');
  if (existsSync(evolved)) {
    const st = lstatSync(evolved);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      return fail('WEIYANG_EVOLVE_PATH_UNSAFE', 'workspace/evolved 不是普通目录；拒绝读取或写入。');
    }
    return { ok: true, root: evolved };
  }
  try {
    mkdirSync(evolved);
  } catch (error) {
    return fail('WEIYANG_EVOLVE_WRITE_FAILED', `无法创建 evolved/：${String(error?.message || error)}`);
  }
  return { ok: true, root: evolved };
}

function resolveEvolvedPath(root, relative, { mustExist = false } = {}) {
  if (typeof relative !== 'string' || !relative.trim()) {
    return fail('WEIYANG_EVOLVE_INVALID_PATH', 'path/from 必须是非空的 workspace 相对路径，例如 evolved/atlas-v0.1.0。');
  }
  const normalized = relative.replace(/\\/g, '/').replace(/\/+$/, '');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.includes('\0')) {
    return fail('WEIYANG_EVOLVE_PATH_ESCAPE', '只接受 workspace 内 evolved/ 下的相对路径。');
  }
  const segments = normalized.split('/');
  if (segments.length < 2 || segments[0] !== 'evolved' || segments.some((part) => part === '' || part === '.' || part === '..')) {
    return fail('WEIYANG_EVOLVE_PATH_ESCAPE', '只接受 workspace 内 evolved/<目录> 形式的相对路径。');
  }
  const evolvedRoot = resolve(root, 'evolved');
  const full = resolve(root, ...segments);
  if (!full.startsWith(evolvedRoot + sep)) {
    return fail('WEIYANG_EVOLVE_PATH_ESCAPE', '目标不在 workspace/evolved/ 内。');
  }
  let cursor = root;
  for (const segment of segments) {
    cursor = join(cursor, segment);
    try {
      const st = lstatSync(cursor);
      if (st.isSymbolicLink()) return fail('WEIYANG_EVOLVE_PATH_UNSAFE', '目标路径包含符号链接；拒绝读取或写入。');
    } catch (error) {
      if (error?.code === 'ENOENT') break;
      return fail('WEIYANG_EVOLVE_READ_FAILED', `无法检查路径：${String(error?.message || error)}`);
    }
  }
  if (mustExist) {
    try {
      const st = lstatSync(full);
      if (!st.isDirectory()) return fail('WEIYANG_EVOLVE_NOT_FOUND', '目标不是已生成的插件目录。');
    } catch {
      return fail('WEIYANG_EVOLVE_NOT_FOUND', `找不到已生成的插件目录：${normalized}。`);
    }
  }
  return { ok: true, full, relative: normalized };
}

function readJsonFile(full, label) {
  if (!existsSync(full) || lstatSync(full).isSymbolicLink() || !lstatSync(full).isFile()) {
    return fail('WEIYANG_EVOLVE_NOT_FOUND', `缺少普通文件 ${label}。`);
  }
  try {
    return { ok: true, value: JSON.parse(readFileSync(full, 'utf8')) };
  } catch (error) {
    return fail('WEIYANG_EVOLVE_READ_FAILED', `${label} 无法解析：${String(error?.message || error)}`);
  }
}

function measureEvolved(root) {
  const evolved = join(root, 'evolved');
  if (!existsSync(evolved)) return { ok: true, directories: 0, bytes: 0 };
  try {
    const st = lstatSync(evolved);
    if (st.isSymbolicLink() || !st.isDirectory()) return fail('WEIYANG_EVOLVE_PATH_UNSAFE', 'workspace/evolved 不是普通目录；拒绝读取或写入。');
    let directories = 0;
    let bytes = 0;
    for (const entry of readdirSync(evolved, { withFileTypes: true })) {
      const entryPath = join(evolved, entry.name);
      try {
        const entryStat = lstatSync(entryPath);
        if (entryStat.isSymbolicLink()) continue;
        if (entryStat.isDirectory()) directories += 1;
      } catch {
        // A disappeared entry is not counted; the caller rechecks the target below.
      }
    }
    const walk = (dir) => {
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const full = join(dir, entry.name);
        let st;
        try { st = lstatSync(full); } catch { continue; }
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) walk(full);
        else if (st.isFile()) bytes += st.size;
      }
    };
    walk(evolved);
    return { ok: true, directories, bytes };
  } catch (error) {
    return fail('WEIYANG_EVOLVE_READ_FAILED', `无法统计 evolved/ 占用：${String(error?.message || error)}`);
  }
}

function checkEvolutionBudget(root, { generation, files, budget } = {}) {
  const limits = { ...EVOLUTION_BUDGET_DEFAULTS, ...(budget || {}) };
  for (const key of Object.keys(EVOLUTION_BUDGET_DEFAULTS)) {
    if (!Number.isSafeInteger(limits[key]) || limits[key] < 1) return fail('WEIYANG_EVOLVE_INVALID_BUDGET', `budget.${key} 必须是正整数。`);
  }
  const measured = measureEvolved(root);
  if (!measured.ok) return measured;
  if (measured.directories + 1 > limits.maxDirectories) {
    return fail('WEIYANG_EVOLVE_BUDGET', `evolved/ 已有 ${measured.directories} 个顶层目录，上限 ${limits.maxDirectories}；不会自动删除旧代，请由用户删除或归档旧目录后再生成。`, { budget: limits, usage: measured });
  }
  if (Number.isInteger(generation) && generation > limits.maxGeneration) {
    return fail('WEIYANG_EVOLVE_BUDGET', `目标代 generation=${generation} 超过上限 ${limits.maxGeneration}；请由用户归档旧谱系或开始新谱系。`, { budget: limits, usage: measured });
  }
  const newBytes = Array.isArray(files) ? files.reduce((sum, file) => sum + Buffer.byteLength(String(file.content), 'utf8'), 0) : 0;
  if (measured.bytes + newBytes > limits.maxTotalBytes) {
    return fail('WEIYANG_EVOLVE_BUDGET', `evolved/ 已占用 ${measured.bytes} 字节，加上本次 ${newBytes} 字节超过上限 ${limits.maxTotalBytes}；不会自动删除旧代，请由用户清理。`, { budget: limits, usage: measured });
  }
  return { ok: true, budget: limits, usage: measured };
}

function writeGeneration(root, result, { budget } = {}) {
  const evolved = ensureEvolvedRoot(root);
  if (!evolved.ok) return evolved;
  const out = resolveEvolvedPath(root, result.relativeDir);
  if (!out.ok) return out;
  try {
    lstatSync(out.full);
    return fail('WEIYANG_EVOLVE_EXISTS', `${result.relativeDir} 已存在；不会覆盖已有代。请提升版本或使用 evolve。`);
  } catch (error) {
      if (error?.code !== 'ENOENT') return fail('WEIYANG_EVOLVE_WRITE_FAILED', String(error?.message || error));
  }
  const checked = checkEvolutionBudget(root, { generation: result.evolution?.generation, files: result.files, budget });
  if (!checked.ok) return checked;
  let staging = null;
  try {
    staging = mkdtempSync(join(evolved.root, '.staging-'));
    for (const file of result.files) {
      const target = join(staging, ...file.path.split('/'));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, file.content, { encoding: 'utf8', mode: 0o644 });
    }
    try {
      renameSync(staging, out.full);
    } catch (error) {
      if (error?.code === 'EEXIST' || error?.code === 'ENOTEMPTY') {
        return fail('WEIYANG_EVOLVE_EXISTS', `${result.relativeDir} 已存在；不会覆盖已有代。`);
      }
      throw error;
    }
    return { ok: true, directory: result.relativeDir, files: result.files.map((file) => file.path) };
  } catch (error) {
    if (staging) {
      try { rmSync(staging, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    return fail('WEIYANG_EVOLVE_WRITE_FAILED', `写入 ${result.relativeDir} 失败：${String(error?.message || error)}`);
  }
}

function renderPlan(input, extra = {}) {
  const normalized = normalizeBlueprint(input);
  if (!normalized.ok) {
    return fail('WEIYANG_EVOLVE_INVALID_BLUEPRINT', 'blueprint 校验失败。', { errors: normalized.errors });
  }
  const blueprint = normalized.blueprint;
  if (findSecretLike(blueprint)) {
    return fail('WEIYANG_EVOLVE_SENSITIVE_INPUT', 'blueprint 命中凭据/密钥形态，拒绝生成且不回显原文。');
  }
  const relativeDir = `evolved/${blueprint.id}-v${blueprint.version}`;
  return {
    ok: true,
    blueprint,
    blueprintHash: blueprintHash(blueprint),
    directory: relativeDir,
    files: [...GENERATED_FILES],
    ...extra,
  };
}

function mergeForNextGeneration(previous, changes) {
  const errors = [];
  if (!isPlainObject(changes)) return { ok: false, errors: ['changes must be a JSON object'] };
  for (const key of Object.keys(changes)) {
    if (!['version', 'name', 'description', 'preset', 'runtime', 'tools'].includes(key)) {
      errors.push(`changes.${key} is immutable or unsupported; only version/name/description/preset/runtime/tools may change`);
    }
  }
  let preset = previous.preset;
  if (changes.preset !== undefined) {
    if (!isPlainObject(changes.preset)) errors.push('changes.preset must be an object');
    else {
      for (const key of Object.keys(changes.preset)) {
        if (key === 'id') errors.push('changes.preset.id is immutable');
        else if (!['name', 'description', 'persona'].includes(key)) errors.push(`changes.preset.${key} is not supported`);
      }
      preset = { ...previous.preset, ...changes.preset, id: previous.preset.id };
    }
  }
  let runtime = previous.runtime;
  if (changes.runtime !== undefined) {
    if (!isPlainObject(changes.runtime)) errors.push('changes.runtime must be an object');
    else {
      for (const key of Object.keys(changes.runtime)) {
        if (!['modelRoute', 'model', 'capabilities', 'notes'].includes(key)) errors.push(`changes.runtime.${key} is not supported`);
      }
      runtime = { ...previous.runtime, ...changes.runtime };
    }
  }
  let version;
  if (changes.version === undefined) version = bumpPatch(previous.version);
  else if (typeof changes.version !== 'string' || !normalizeVersion(changes.version)) {
    errors.push('changes.version must be numeric semver x.y.z');
  } else version = changes.version;
  if (version && compareVersions(version, previous.version) <= 0) {
    errors.push(`changes.version must be greater than ${previous.version}`);
  }
  if (errors.length) return { ok: false, errors };
  const candidate = {
    id: previous.id,
    packageName: previous.packageName,
    name: changes.name !== undefined ? changes.name : previous.name,
    version,
    description: changes.description !== undefined ? changes.description : previous.description,
    preset,
    runtime,
    tools: changes.tools !== undefined ? changes.tools : previous.tools,
  };
  return { ok: true, blueprint: candidate };
}

function loadGeneration(root, relative) {
  const resolved = resolveEvolvedPath(root, relative, { mustExist: true });
  if (!resolved.ok) return resolved;
  const blueprintOpened = readJsonFile(join(resolved.full, 'blueprint.json'), 'blueprint.json');
  if (!blueprintOpened.ok) return blueprintOpened;
  const normalized = normalizeBlueprint(blueprintOpened.value);
  if (!normalized.ok) {
    return fail('WEIYANG_EVOLVE_INVALID_BLUEPRINT', 'blueprint.json 不再通过校验。', { errors: normalized.errors });
  }
  const evolutionOpened = readJsonFile(join(resolved.full, 'evolution.json'), 'evolution.json');
  if (!evolutionOpened.ok) return evolutionOpened;
  const evolution = evolutionOpened.value;
  if (!isPlainObject(evolution) || evolution.pattern !== EVOLUTION_PATTERN || evolution.schemaVersion !== EVOLUTION_SCHEMA_VERSION) {
    return fail('WEIYANG_EVOLVE_READ_FAILED', 'evolution.json 不是未央演化谱系。');
  }
  const blueprint = normalized.blueprint;
  const hash = blueprintHash(blueprint);
  if (evolution.package !== blueprint.packageName || evolution.version !== blueprint.version || evolution.blueprintHash !== hash) {
    return fail('WEIYANG_EVOLVE_INVALID_LINEAGE', 'evolution.json 与 blueprint.json 不一致；拒绝演化损坏的包。');
  }
  if (!Number.isInteger(evolution.generation) || evolution.generation < 1) {
    return fail('WEIYANG_EVOLVE_INVALID_LINEAGE', 'evolution.generation 无效。');
  }
  return { ok: true, ...resolved, blueprint, evolution };
}

function normalizeArgs(op, args) {
  if (op === 'map') return { ok: true };
  if (op === 'plan' || op === 'scaffold') {
    for (const key of Object.keys(args)) if (key !== 'blueprint') return { ok: false, error: `args.${key} 不受支持；只接受 blueprint。` };
    if (!Object.hasOwn(args, 'blueprint')) return { ok: false, error: '缺少 args.blueprint。' };
    return { ok: true };
  }
  if (op === 'evolve') {
    for (const key of Object.keys(args)) if (!['from', 'changes'].includes(key)) return { ok: false, error: `args.${key} 不受支持；只接受 from 与 changes。` };
    if (typeof args.from !== 'string') return { ok: false, error: '缺少 args.from（已生成插件的 workspace 相对路径）。' };
    if (!Object.hasOwn(args, 'changes')) return { ok: false, error: '缺少 args.changes。' };
    return { ok: true };
  }
  if (op === 'verify') {
    for (const key of Object.keys(args)) if (key !== 'path') return { ok: false, error: `args.${key} 不受支持；只接受 path。` };
    if (typeof args.path !== 'string') return { ok: false, error: '缺少 args.path（已生成插件的 workspace 相对路径）。' };
    return { ok: true };
  }
  return { ok: false, error: `未知 op ${op}；可用：${EVOLVE_OPS.join(', ')}。` };
}

/**
 * Execute one evolution-tool call. `workspace` is resolved by the Host plugin.
 */
export async function executeEvolution(rawArgs, { workspace, budget } = {}) {
  const raw = isPlainObject(rawArgs) ? rawArgs : {};
  for (const key of Object.keys(raw)) {
    if (key !== 'op' && key !== 'args') {
      return fail('WEIYANG_EVOLVE_INVALID_INPUT', `未知顶层字段 ${key}；只接受 op 与 args。`);
    }
  }
  const op = raw.op;
  if (typeof op !== 'string' || !EVOLVE_OPS.includes(op)) {
    return fail('WEIYANG_EVOLVE_INVALID_INPUT', `无效 op。可用：${EVOLVE_OPS.join(', ')}。`);
  }
  const args = raw.args === undefined ? {} : raw.args;
  if (!isPlainObject(args)) return fail('WEIYANG_EVOLVE_INVALID_INPUT', 'args 必须是对象。');
  const checked = normalizeArgs(op, args);
  if (!checked.ok) return fail('WEIYANG_EVOLVE_INVALID_INPUT', checked.error);

  if (op === 'map') {
    return { ok: true, op, ...buildMapView(), text: renderMapText() };
  }
  const ws = requireWorkspace(workspace);
  if (!ws.ok) return { ...ws, op };

  if (op === 'plan') {
    const planned = renderPlan(args.blueprint);
    if (!planned.ok) return { ...planned, op };
    return {
      ok: true,
      op,
      planned: {
        directory: planned.directory,
        files: planned.files,
        blueprintHash: planned.blueprintHash,
        blueprint: planned.blueprint,
      },
      text: `blueprint 有效。若执行 scaffold，将写入 ${planned.directory}（${planned.files.length} 个文件）；本次为 dry-run，没有写入任何文件。`,
    };
  }

  if (op === 'scaffold') {
    const planned = renderPlan(args.blueprint, { generation: 1 });
    if (!planned.ok) return { ...planned, op };
    const origin = { package: HOST.name, version: HOST.version };
    const rendered = renderGeneration({
      blueprint: planned.blueprint,
      generation: 1,
      origin,
      previous: null,
      relativeDir: planned.directory,
    });
    const written = writeGeneration(ws.root, rendered, { budget });
    if (!written.ok) return { ...written, op, directory: planned.directory };
    return {
      ok: true,
      op,
      action: 'scaffold',
      directory: written.directory,
      package: planned.blueprint.packageName,
      version: planned.blueprint.version,
      generation: 1,
      preset: planned.blueprint.preset.id,
      tools: planned.blueprint.tools.map((tool) => tool.name),
      blueprintHash: planned.blueprintHash,
      files: written.files,
      blueprint: planned.blueprint,
      text: [
        `已生成 ${planned.blueprint.name} 的第 1 代插件：${written.directory}`,
        `- 插件：${planned.blueprint.id}-plugin；预设：${planned.blueprint.preset.id}；工具：${planned.blueprint.tools.map((tool) => tool.name).join('、')}`,
        `- 运行时契约：${planned.blueprint.runtime.modelRoute}/${planned.blueprint.runtime.model}（由 runtime.json 声明，实际模型由 DSH 选择）`,
        '- 下一步：weiyang_evolve{op:"verify",args:{path}}；安装/重载由用户通过 DSH 插件机制完成；修改后可用 evolve 生成下一代。',
      ].join('\n'),
    };
  }

  if (op === 'evolve') {
    const previous = loadGeneration(ws.root, args.from);
    if (!previous.ok) return { ...previous, op };
    const merged = mergeForNextGeneration(previous.blueprint, args.changes);
    if (!merged.ok) {
      return fail('WEIYANG_EVOLVE_INVALID_CHANGES', 'changes 校验失败。', { op, errors: merged.errors });
    }
    const planned = renderPlan(merged.blueprint, { generation: previous.evolution.generation + 1 });
    if (!planned.ok) return { ...planned, op };
    const origin = isPlainObject(previous.evolution.origin) ? previous.evolution.origin : { package: HOST.name, version: HOST.version };
    const previousEntry = {
      package: previous.evolution.package,
      version: previous.evolution.version,
      generation: previous.evolution.generation,
      blueprintHash: previous.evolution.blueprintHash,
    };
    const rendered = renderGeneration({
      blueprint: planned.blueprint,
      generation: previous.evolution.generation + 1,
      origin,
      previous: previousEntry,
      relativeDir: planned.directory,
    });
    const written = writeGeneration(ws.root, rendered, { budget });
    if (!written.ok) return { ...written, op, directory: planned.directory };
    return {
      ok: true,
      op,
      action: 'evolve',
      directory: written.directory,
      from: previous.relative,
      package: planned.blueprint.packageName,
      version: planned.blueprint.version,
      generation: previous.evolution.generation + 1,
      preset: planned.blueprint.preset.id,
      tools: planned.blueprint.tools.map((tool) => tool.name),
      blueprintHash: planned.blueprintHash,
      previous: previousEntry,
      files: written.files,
      blueprint: planned.blueprint,
      text: [
        `已从 ${previous.relative} 演化出第 ${previous.evolution.generation + 1} 代：${written.directory}`,
        `- 版本：${previous.evolution.version} → ${planned.blueprint.version}；旧目录保持不变，可用于回滚。`,
        `- 下一代：weiyang_evolve{op:"verify",args:{path:"${written.directory}"}}`,
      ].join('\n'),
    };
  }

  if (op === 'verify') {
    const verified = verifyGeneration(ws.root, args.path);
    return { ...verified, op };
  }
  return fail('WEIYANG_EVOLVE_INVALID_INPUT', 'unreachable');
}

function regularFile(full) {
  try {
    const st = lstatSync(full);
    return !st.isSymbolicLink() && st.isFile();
  } catch {
    return false;
  }
}

/**
 * Static verification of a generated package. Never imports or executes the
 * generated code; checks structure, contract consistency, and lineage only.
 */
export function verifyGeneration(root, relative) {
  const resolved = resolveEvolvedPath(root, relative, { mustExist: true });
  if (!resolved.ok) return resolved;
  const checks = [];
  const issues = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok: Boolean(ok), ...(detail ? { detail } : {}) });
    if (!ok) issues.push({ name, detail: detail || 'failed' });
  };
  for (const file of GENERATED_FILES) {
    check(`file:${file}`, regularFile(join(resolved.full, ...file.split('/'))), 'required regular file');
  }
  const evolutionOpened = readJsonFile(join(resolved.full, 'evolution.json'), 'evolution.json');
  const blueprintOpened = readJsonFile(join(resolved.full, 'blueprint.json'), 'blueprint.json');
  const runtimeOpened = readJsonFile(join(resolved.full, 'runtime.json'), 'runtime.json');
  const packageOpened = readJsonFile(join(resolved.full, 'package.json'), 'package.json');
  if (!evolutionOpened.ok || !blueprintOpened.ok || !runtimeOpened.ok || !packageOpened.ok) {
    for (const item of [evolutionOpened, blueprintOpened, runtimeOpened, packageOpened]) {
      if (!item.ok) issues.push({ name: 'json', detail: item.message });
    }
    return { ok: false, path: resolved.relative, checks, issues, staticOnly: true };
  }
  const evolution = evolutionOpened.value;
  const blueprintInput = blueprintOpened.value;
  const runtime = runtimeOpened.value;
  const pkg = packageOpened.value;
  const normalized = normalizeBlueprint(blueprintInput);
  check('blueprint:schema', normalized.ok, normalized.ok ? 'normalized' : normalized.errors.join('; '));
  const blueprint = normalized.ok ? normalized.blueprint : null;
  check('evolution:pattern', evolution?.pattern === EVOLUTION_PATTERN && evolution?.schemaVersion === EVOLUTION_SCHEMA_VERSION, 'weiyang-evolved-plugin / schemaVersion 1');
  check('evolution:generation', Number.isInteger(evolution?.generation) && evolution.generation >= 1, 'positive integer');
  check('evolution:origin', isPlainObject(evolution?.origin) && typeof evolution.origin.package === 'string' && typeof evolution.origin.version === 'string', 'origin package/version');
  check('evolution:previous', evolution?.previous === null || (isPlainObject(evolution?.previous) && Number.isInteger(evolution.previous.generation) && typeof evolution.previous.package === 'string' && typeof evolution.previous.version === 'string'), 'null or parent generation');
  if (blueprint) {
    const hash = blueprintHash(blueprint);
    check('evolution:hash', evolution?.blueprintHash === hash, 'blueprintHash matches canonical blueprint');
    check('package:name', pkg?.name === blueprint.packageName, 'package.json name matches blueprint.packageName');
    check('package:version', pkg?.version === blueprint.version, 'package.json version matches blueprint.version');
    check('package:bundle', pkg?.dsh?.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch');
    check('package:engines', pkg?.engines?.dsh === HOST.engines.dsh && pkg?.engines?.node === HOST.engines.node, 'inherits host engine range');
    check('evolution:package', evolution?.package === blueprint.packageName && evolution?.version === blueprint.version, 'evolution package/version match');
    check('runtime:shape', runtime?.schemaVersion === EVOLUTION_SCHEMA_VERSION && runtime?.pattern === EVOLUTION_PATTERN, 'runtime pattern');
    check('runtime:model', runtime?.modelRoute === blueprint.runtime.modelRoute && runtime?.model === blueprint.runtime.model, 'runtime model route/model match');
    check('runtime:tools', Array.isArray(runtime?.tools) && runtime.tools.join('|') === blueprint.tools.map((tool) => tool.name).join('|'), 'runtime tools match');
    check('runtime:preset', runtime?.preset === blueprint.preset.id, 'runtime preset matches');
    const patch = regularFile(join(resolved.full, 'cordis.patch.yml')) ? readFileSync(join(resolved.full, 'cordis.patch.yml'), 'utf8') : '';
    check('preset:row', patch.includes(`- id: preset-${blueprint.preset.id}`), 'cordis.patch.yml preset row');
    check('plugin:row', patch.includes(`- id: ${blueprint.id}-plugin`), 'cordis.patch.yml Host plugin row');
    check('preset:tools', blueprint.tools.every((tool) => patch.includes(tool.name)), 'all generated tool names appear in cordis.patch.yml');
    const index = regularFile(join(resolved.full, 'lib/index.js')) ? readFileSync(join(resolved.full, 'lib/index.js'), 'utf8') : '';
    check('plugin:handler', index.includes('export function apply') && blueprint.tools.every((tool) => index.includes(tool.name)), 'Host plugin registers declared tools');
    check('plugin:runtime', index.includes("from './runtime.js'"), 'Host plugin imports runtime contract');
  }
  return {
    ok: issues.length === 0,
    path: resolved.relative,
    package: pkg?.name ?? null,
    version: pkg?.version ?? null,
    generation: evolution?.generation ?? null,
    blueprintHash: evolution?.blueprintHash ?? null,
    checks,
    issues,
    staticOnly: true,
    text: issues.length === 0
      ? `verify 通过（静态）：${resolved.relative}，${pkg.name}@${pkg.version}，第 ${evolution.generation} 代，${blueprint?.tools.length ?? 0} 个工具。只检查文件/契约/谱系，未执行生成的代码，也未验证真实安装或模型能力。`
      : `verify 未通过：${resolved.relative} 有 ${issues.length} 项问题：${issues.map((item) => item.name).join('、')}。`,
  };
}

export function buildMapView() {
  return {
    tool: 'weiyang_evolve',
    host: { package: HOST.name, version: HOST.version },
    pattern: {
      name: EVOLUTION_PATTERN,
      stages: ['plan', 'scaffold', 'verify', 'install/reload by user', 'observe', 'evolve'],
      description: 'blueprint 是一代的唯一输入；生成一个 Host 插件、一个 agent 预设和一个运行时契约。evolve 读取上一代的 blueprint.json 与 evolution.json，生成 generation+1 的新目录，不覆盖旧代。',
    },
    ops: {
      map: '查看 blueprint 字段、生成文件与边界（只读）。',
      plan: 'args.blueprint；校验并返回 planned directory / files（不写文件）。',
      scaffold: 'args.blueprint；生成第 1 代到 evolved/<id>-v<version>/。',
      evolve: 'args.from（已生成目录）+ args.changes；生成下一代到新版本目录，保留父代。',
      verify: 'args.path；静态检查生成目录的文件、契约、工具注册与谱系。',
    },
    blueprint: describeBlueprintSchema(),
    output: { directory: 'evolved/<id>-v<version>/', generatedFiles: [...GENERATED_FILES] },
    runtime: {
      modelRouteDefault: 'weiyang',
      modelDefault: 'auto',
      note: 'runtime.json 是底层运作契约，声明建议路由、模型与能力标签；它不绑定 DSH 会话模型，也不会自动修改默认模型。',
    },
    limits: {
      tools: LIMITS.tools,
      personaChars: LIMITS.persona,
      toolDescriptionChars: LIMITS.toolDescription,
      responseBytes: LIMITS.responseBytes,
      generationBudget: { ...EVOLUTION_BUDGET_DEFAULTS },
    },
    boundaries: [
      '只生成可运行的 starter 脚手架；领域行为需要在生成后用代码实现并在下一代固化。',
      '生成/verify 不执行生成代码，不证明安装、模型能力、真实工具调用或领域正确性。',
      '不覆盖已有目录；不自动安装/重载/卸载插件；不修改 profile 默认模型或默认预设。',
      'blueprint 不得包含凭据、密钥或第三人隐私；生成包不包含供应商 wire protocol、base URL 或凭据。',
      'evolved/ 受物理上限约束（目录数/代数/总字节）；超限时拒绝生成，不会自动删除旧代，由用户清理。',
    ],
  };
}

export function renderMapText() {
  return [
    '未央演化工坊（weiyang_evolve）',
    '模式：blueprint → plan → scaffold → verify →（用户安装/重载）→ 观察 → evolve → 下一代。',
    '',
    '操作：',
    '- map：查看 blueprint 字段、生成文件和边界（当前调用）。',
    '- plan {blueprint}：校验并 dry-run，不写文件。',
    '- scaffold {blueprint}：生成第 1 代到 evolved/<id>-v<version>/。',
    '- verify {path}：静态检查文件、契约、工具注册与谱系。',
    '- evolve {from, changes}：基于上一代生成 generation+1 的新版本目录，不覆盖旧目录。',
    '',
    'blueprint 字段：',
    '- id（必填）、packageName、name（必填）、version、description（必填）；',
    '- preset{id,name,description,persona}：默认生成的预设；不会替换 profile 默认预设；',
    '- runtime{modelRoute,model,capabilities,notes}：写入 runtime.json 的底层运作契约；默认 weiyang/auto；',
    '- tools[1–8]{name,description,parameters,response,text}：名字必须以 <id 把 - 换成 _>_ 开头；生成静态 starter handler。',
    '',
    '生成文件：package.json、cordis.patch.yml、lib/index.js、lib/runtime.js、runtime.json、blueprint.json、evolution.json、locale、README、docs/DETAIL.md、test/smoke.mjs。',
    '边界：生成的是 starter 脚手架；verify 只做静态检查，不执行生成代码，不验证安装或模型能力；不覆盖已有代；不自动安装/重载；不修改默认模型或默认预设；不接受凭据。',
    '物理上限：evolved/ 顶层目录最多 64 个、代数最多 32、总字节最多 32 MiB；超限时拒绝生成，不会自动删除旧代，需用户清理。',
  ].join('\n');
}
