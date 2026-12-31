// Developmental / epigenetic layer for the frozen Weiyang genome.
//
// The genotype is the installed package verified by genome.js. This module
// owns only data: bounded, versioned, evidence-linked expression marks stored
// in the workspace. It never edits the package, executes mark text, installs
// bundles, changes DSH permissions, or contacts a model/provider. Strings are
// redacted before persistence and before context injection.

import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';

export const EPIGENOME_SCHEMA_VERSION = 1;
export const EPIGENOME_STATE_REL = '.weiyang/epigenome/state.json';
export const EPIGENOME_OPS = Object.freeze(['map', 'status', 'observe', 'propose', 'promote', 'retire', 'rollback', 'prune', 'phenotype']);
export const MARK_KINDS = Object.freeze(['focus', 'procedure', 'policy']);
export const MARK_SCOPES = Object.freeze(['somatic', 'germline']);
export const OBSERVATION_KINDS = Object.freeze(['result', 'error', 'verification', 'user_feedback', 'reflection']);
export const EPIGENOME_LIMITS = Object.freeze({
  maxMarks: 24,
  maxObservations: 32,
  maxMarkValue: 600,
  maxMarkTitle: 120,
  maxObservationSummary: 400,
  maxRef: 200,
  maxEvidence: 8,
  maxTtlSeconds: 30 * 24 * 60 * 60,
  defaultSomaticTtlSeconds: 24 * 60 * 60,
  maxStateBytes: 256 * 1024,
  lockStaleMs: 30 * 1000,
  lockTimeoutMs: 2 * 500,
});

const DEFAULT_CONFIG = Object.freeze({ enabled: true, presets: ['weiyang'], includeSubagents: true });
const SECRET_PATTERNS = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[redacted-private-key]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted-token]'],
  [/\bsk-[A-Za-z0-9_-]{10,}\b/g, '[redacted-key]'],
  [/\b(?:gh[pousr]_|xox[baprs]-|AIza|AKIA)[A-Za-z0-9_-]{8,}\b/g, '[redacted-key]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]'],
  [/\b((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|password|passwd|secret|credential|token)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|\S+)/gi, '$1[redacted]'],
  [/[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/gi, '[redacted-url]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]'],
  [/\b[A-Za-z]:[\\/][^\s"'<>|]+/g, '[redacted-path]'],
  [/\\\\[A-Za-z0-9._-]+\\[^\s"'<>|]+/g, '[redacted-path]'],
  [/(?<![\w:])\/(?:home|Users|root)\/[^\s"'<>|]+/g, '[redacted-path]'],
  [/\bfile:\/\/\/[^\s"'<>|]+/gi, '[redacted-path]'],
];

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function fail(error, text, extra = {}) {
  return { ok: false, error, text, ...extra };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function nowIso(nowMs) {
  return new Date(nowMs).toISOString();
}

export function sha256Text(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** Redact credentials and common personal identifiers before any storage/echo. */
export function redactSensitiveText(input) {
  let text = String(input ?? '');
  for (const [pattern, replacement] of SECRET_PATTERNS) text = text.replace(pattern, replacement);
  return text;
}

function sanitizeText(raw, max, label, { required = true } = {}) {
  if (typeof raw !== 'string') return { ok: false, error: `${label} 必须是字符串。` };
  const trimmed = raw.replace(/\r\n/g, '\n').trim();
  if (required && trimmed.length === 0) return { ok: false, error: `${label} 不能为空。` };
  if (trimmed.length > max) return { ok: false, error: `${label} 超过 ${max} 字符。` };
  const redacted = redactSensitiveText(trimmed);
  return { ok: true, text: redacted, redacted: redacted !== trimmed };
}

function oneLine(value, limit = 220) {
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

export function normalizeEpigenomeConfig(raw = {}) {
  if (!isPlainObject(raw)) throw new TypeError('weiyang-epigenome: config must be an object');
  const allowed = new Set(['enabled', 'presets', 'includeSubagents']);
  for (const key of Object.keys(raw)) if (!allowed.has(key)) throw new TypeError(`weiyang-epigenome: unknown config key ${key}`);
  const enabled = raw.enabled === undefined ? DEFAULT_CONFIG.enabled : raw.enabled;
  if (typeof enabled !== 'boolean') throw new TypeError('weiyang-epigenome: enabled must be boolean');
  const presets = raw.presets === undefined ? [...DEFAULT_CONFIG.presets] : raw.presets;
  if (!Array.isArray(presets) || presets.length === 0 || !presets.every((preset) => typeof preset === 'string' && preset.trim().length > 0 && preset.length <= 80)) {
    throw new TypeError('weiyang-epigenome: presets must be a non-empty array of preset ids or "*"');
  }
  const includeSubagents = raw.includeSubagents === undefined ? DEFAULT_CONFIG.includeSubagents : raw.includeSubagents;
  if (typeof includeSubagents !== 'boolean') throw new TypeError('weiyang-epigenome: includeSubagents must be boolean');
  return { enabled, presets: [...new Set(presets.map((preset) => preset.trim()))], includeSubagents };
}

function newState(genotypeHash, nowMs) {
  const at = nowIso(nowMs);
  return {
    schemaVersion: EPIGENOME_SCHEMA_VERSION,
    genotypeHash,
    createdAt: at,
    updatedAt: at,
    revision: 0,
    marks: [],
    observations: [],
    counters: { observationsDropped: 0 },
    previous: null,
  };
}

function normalizeSnapshot(raw, genotypeHash) {
  if (!isPlainObject(raw)) throw new Error('previous snapshot must be an object');
  const normalized = normalizeStateCore(raw, genotypeHash, { allowPrevious: false });
  return normalized;
}

function normalizeLoadedMark(raw) {
  if (!isPlainObject(raw)) throw new Error('mark must be an object');
  if (typeof raw.id !== 'string' || !/^[A-Za-z0-9_-]{3,64}$/.test(raw.id)) throw new Error('mark id invalid');
  if (!MARK_KINDS.includes(raw.kind)) throw new Error('mark kind invalid');
  if (!MARK_SCOPES.includes(raw.scope)) throw new Error('mark scope invalid');
  if (!['proposed', 'active', 'retired', 'quarantined'].includes(raw.status)) throw new Error('mark status invalid');
  const value = sanitizeText(raw.value, EPIGENOME_LIMITS.maxMarkValue, 'mark.value');
  if (!value.ok) throw new Error(value.error);
  let title = { text: '', redacted: false };
  if (raw.title !== undefined && raw.title !== '') {
    title = sanitizeText(raw.title, EPIGENOME_LIMITS.maxMarkTitle, 'mark.title');
    if (!title.ok) throw new Error(title.error);
  }
  const evidence = raw.evidence === undefined ? [] : raw.evidence;
  if (!Array.isArray(evidence) || evidence.length > EPIGENOME_LIMITS.maxEvidence || !evidence.every((id) => typeof id === 'string' && /^obs-[A-Za-z0-9_-]{3,64}$/.test(id))) {
    throw new Error('mark evidence invalid');
  }
  const ttl = raw.ttlSeconds === undefined || raw.ttlSeconds === null ? null : raw.ttlSeconds;
  if (ttl !== null && (!Number.isInteger(ttl) || ttl < 1 || ttl > EPIGENOME_LIMITS.maxTtlSeconds)) throw new Error('mark ttl invalid');
  const expiresAt = raw.expiresAt === undefined || raw.expiresAt === null ? null : raw.expiresAt;
  if (expiresAt !== null && typeof expiresAt !== 'string') throw new Error('mark expiresAt invalid');
  let reason = { text: '', redacted: false };
  if (raw.reason !== undefined && raw.reason !== '') {
    reason = sanitizeText(raw.reason, 200, 'mark.reason');
    if (!reason.ok) throw new Error(reason.error);
  }
  return {
    id: raw.id,
    kind: raw.kind,
    title: title.text,
    value: value.text,
    scope: raw.scope,
    status: raw.status,
    evidence: [...new Set(evidence)],
    ttlSeconds: ttl,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    activatedAt: typeof raw.activatedAt === 'string' ? raw.activatedAt : null,
    expiresAt,
    userApproved: raw.userApproved === true,
    redacted: raw.redacted === true || value.redacted || title.redacted || reason.redacted,
    reason: reason.text,
  };
}

function normalizeLoadedObservation(raw) {
  if (!isPlainObject(raw)) throw new Error('observation must be an object');
  if (typeof raw.id !== 'string' || !/^obs-[A-Za-z0-9_-]{3,64}$/.test(raw.id)) throw new Error('observation id invalid');
  if (!OBSERVATION_KINDS.includes(raw.kind)) throw new Error('observation kind invalid');
  const summary = sanitizeText(raw.summary, EPIGENOME_LIMITS.maxObservationSummary, 'observation.summary');
  if (!summary.ok) throw new Error(summary.error);
  let ref = { text: '', redacted: false };
  if (raw.ref !== undefined && raw.ref !== '') {
    ref = sanitizeText(raw.ref, EPIGENOME_LIMITS.maxRef, 'observation.ref');
    if (!ref.ok) throw new Error(ref.error);
  }
  return {
    id: raw.id,
    kind: raw.kind,
    summary: summary.text,
    ref: ref.text,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    redacted: raw.redacted === true || summary.redacted || ref.redacted,
  };
}

function normalizeStateCore(raw, genotypeHash, { allowPrevious = true } = {}) {
  if (!isPlainObject(raw)) throw new Error('state must be an object');
  if (raw.schemaVersion !== EPIGENOME_SCHEMA_VERSION) throw new Error('state schemaVersion mismatch');
  if (raw.genotypeHash !== genotypeHash) throw new Error('state genotypeHash mismatch');
  if (!Number.isSafeInteger(raw.revision) || raw.revision < 0) throw new Error('state revision invalid');
  if (!Array.isArray(raw.marks) || raw.marks.length > EPIGENOME_LIMITS.maxMarks) throw new Error('state marks invalid');
  if (!Array.isArray(raw.observations) || raw.observations.length > EPIGENOME_LIMITS.maxObservations) throw new Error('state observations invalid');
  const marks = raw.marks.map(normalizeLoadedMark);
  const observations = raw.observations.map(normalizeLoadedObservation);
  const counters = isPlainObject(raw.counters) ? raw.counters : {};
  const observationsDropped = Number.isSafeInteger(counters.observationsDropped) && counters.observationsDropped >= 0 ? counters.observationsDropped : 0;
  let previous = null;
  if (allowPrevious && raw.previous !== null && raw.previous !== undefined) {
    previous = normalizeSnapshot(raw.previous, genotypeHash);
  }
  const state = {
    schemaVersion: EPIGENOME_SCHEMA_VERSION,
    genotypeHash,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    revision: raw.revision,
    marks,
    observations,
    counters: { observationsDropped },
    previous,
  };
  // Keep the one-step rollback snapshot from duplicating another snapshot.
  if (previous) previous.previous = null;
  return state;
}

function snapshotState(state) {
  const snap = clone(state);
  snap.previous = null;
  return snap;
}

function statePaths(workspace) {
  if (typeof workspace !== 'string' || !workspace.trim()) return { ok: false, error: 'WEIYANG_EPIGENOME_NO_WORKSPACE', text: '没有可解析的工作目录。' };
  const root = resolve(workspace.trim());
  try {
    if (!statSync(root).isDirectory()) return { ok: false, error: 'WEIYANG_EPIGENOME_NO_WORKSPACE', text: '工作目录不是目录。' };
  } catch {
    return { ok: false, error: 'WEIYANG_EPIGENOME_NO_WORKSPACE', text: '工作目录不存在或不可访问。' };
  }
  return { ok: true, root, dir: join(root, '.weiyang', 'epigenome'), file: join(root, '.weiyang', 'epigenome', 'state.json'), lock: join(root, '.weiyang', 'epigenome', 'state.lock') };
}

/** Guard .weiyang/epigenome against symlinks and non-directory components. */
function ensureSafeDirectory(paths, { create }) {
  for (const [name, target] of [['.weiyang', join(paths.root, '.weiyang')], ['.weiyang/epigenome', paths.dir]]) {
    try {
      const st = lstatSync(target);
      if (st.isSymbolicLink() || !st.isDirectory()) return { ok: false, error: 'WEIYANG_EPIGENOME_PATH_UNSAFE', text: `${name} 不是普通目录；拒绝读写。` };
    } catch (error) {
      if (error?.code !== 'ENOENT') return { ok: false, error: 'WEIYANG_EPIGENOME_READ_FAILED', text: '无法检查表观状态目录。' };
      if (!create) return { ok: true, exists: false };
      try {
        mkdirSync(target);
      } catch (mkdirError) {
        return { ok: false, error: 'WEIYANG_EPIGENOME_WRITE_FAILED', text: `无法创建表观状态目录：${String(mkdirError?.message || mkdirError)}` };
      }
    }
  }
  return { ok: true, exists: true };
}

function parseStateText(text, genotypeHash) {
  const raw = JSON.parse(text);
  return normalizeStateCore(raw, genotypeHash);
}

/** Load state synchronously (for read paths and under the mutation lock). Never writes. */
export function loadEpigenomeState(workspace, genotypeHash, { nowMs = Date.now() } = {}) {
  if (typeof genotypeHash !== 'string' || !/^[a-f0-9]{64}$/.test(genotypeHash)) {
    return fail('WEIYANG_EPIGENOME_GENOTYPE_UNVERIFIED', '基因型尚未通过校验；表观层只读。');
  }
  const paths = statePaths(workspace);
  if (!paths.ok) return paths;
  const safe = ensureSafeDirectory(paths, { create: false });
  if (!safe.ok) return safe;
  if (!safe.exists || !existsSync(paths.file)) {
    return { ok: true, state: newState(genotypeHash, nowMs), exists: false, paths };
  }
  try {
    const st = lstatSync(paths.file);
    if (st.isSymbolicLink() || !st.isFile()) return fail('WEIYANG_EPIGENOME_PATH_UNSAFE', '表观状态不是普通文件；拒绝读取。');
    if (st.size > EPIGENOME_LIMITS.maxStateBytes) return fail('WEIYANG_EPIGENOME_STATE_TOO_LARGE', '表观状态超过大小上限；拒绝读取。');
    const state = parseStateText(readFileSync(paths.file, 'utf8'), genotypeHash);
    return { ok: true, state, exists: true, paths };
  } catch (error) {
    const message = String(error?.message || error);
    if (message.includes('genotypeHash mismatch')) return fail('WEIYANG_EPIGENOME_GENOTYPE_MISMATCH', '表观状态属于另一份基因型；现有标记未加载，需要用户处理状态文件。');
    return fail('WEIYANG_EPIGENOME_STATE_CORRUPT', `表观状态无法解析或校验失败：${message}`);
  }
}

function writeStateFile(paths, state) {
  const data = `${JSON.stringify(state, null, 2)}\n`;
  if (Buffer.byteLength(data, 'utf8') > EPIGENOME_LIMITS.maxStateBytes) {
    return fail('WEIYANG_EPIGENOME_STATE_TOO_LARGE', '表观状态将超过大小上限；未写入。请先 prune 或清除旧标记。');
  }
  const safe = ensureSafeDirectory(paths, { create: true });
  if (!safe.ok) return safe;
  try {
    if (existsSync(paths.file)) {
      const st = lstatSync(paths.file);
      if (st.isSymbolicLink() || !st.isFile()) return fail('WEIYANG_EPIGENOME_PATH_UNSAFE', '表观状态不是普通文件；拒绝写入。');
    }
    const tmp = join(paths.dir, `.state-${process.pid}-${randomUUID()}.tmp`);
    writeFileSync(tmp, data, { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, paths.file);
    return { ok: true };
  } catch (error) {
    return fail('WEIYANG_EPIGENOME_WRITE_FAILED', `无法写入表观状态：${String(error?.message || error)}`);
  }
}

async function acquireStateLock(paths) {
  const token = randomUUID();
  const started = Date.now();
  while (true) {
    try {
      mkdirSync(paths.lock, { mode: 0o700 });
      writeFileSync(join(paths.lock, 'owner.json'), JSON.stringify({ token, pid: process.pid, createdAt: Date.now() }), { mode: 0o600 });
      return { ok: true, token };
    } catch (error) {
      if (error?.code !== 'EEXIST') return fail('WEIYANG_EPIGENOME_WRITE_FAILED', `无法建立状态锁：${String(error?.message || error)}`);
      try {
        const st = lstatSync(paths.lock);
        if (Date.now() - st.mtimeMs > EPIGENOME_LIMITS.lockStaleMs) {
          rmSync(paths.lock, { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - started > EPIGENOME_LIMITS.lockTimeoutMs) {
        return fail('WEIYANG_EPIGENOME_BUSY', '表观状态正被另一个写入占用；请稍后重试。');
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 25));
    }
  }
}

function releaseStateLock(paths, token) {
  try {
    const owner = JSON.parse(readFileSync(join(paths.lock, 'owner.json'), 'utf8'));
    if (owner?.token === token) rmSync(paths.lock, { recursive: true, force: true });
  } catch {
    // A stale or already replaced lock is not ours to remove.
  }
}

async function withStateLock(paths, task) {
  const safe = ensureSafeDirectory(paths, { create: true });
  if (!safe.ok) return safe;
  const lock = await acquireStateLock(paths);
  if (!lock.ok) return lock;
  try {
    return await task();
  } finally {
    releaseStateLock(paths, lock.token);
  }
}

function effectiveMarks(state, nowMs) {
  const now = new Date(nowMs).getTime();
  return state.marks.filter((mark) => {
    if (mark.status !== 'active') return false;
    if (mark.expiresAt && Number.isFinite(Date.parse(mark.expiresAt)) && Date.parse(mark.expiresAt) <= now) return false;
    return true;
  }).sort((a, b) => (a.scope === b.scope ? a.id.localeCompare(b.id) : a.scope === 'germline' ? -1 : 1));
}

export function phenotypeOf(state, nowMs = Date.now()) {
  const active = effectiveMarks(state, nowMs);
  const germlineCount = active.filter((mark) => mark.scope === 'germline').length;
  const somaticCount = active.length - germlineCount;
  const stage = active.length === 0 ? 'seed' : germlineCount > 0 ? 'differentiated' : 'expressed';
  const marks = active.map((mark) => ({
    id: mark.id,
    kind: mark.kind,
    title: mark.title,
    value: mark.value,
    scope: mark.scope,
    evidenceCount: mark.evidence.length,
    expiresAt: mark.expiresAt,
  }));
  const hash = sha256Text(JSON.stringify({ genotypeHash: state.genotypeHash, stage, marks: marks.map((mark) => ({ id: mark.id, kind: mark.kind, value: mark.value, scope: mark.scope })) }));
  return {
    genotypeHash: state.genotypeHash,
    revision: state.revision,
    stage,
    activeCount: active.length,
    germlineCount,
    somaticCount,
    marks,
    hash,
  };
}

export function renderPhenotype(phenotype, { maxMarks = 6, maxChars = 1200 } = {}) {
  if (!phenotype) return '';
  const header = `[EPIGENOME] genotype=${phenotype.genotypeHash.slice(0, 12)} stage=${phenotype.stage} active=${phenotype.activeCount} (germline=${phenotype.germlineCount},somatic=${phenotype.somaticCount}) revision=${phenotype.revision} phenotype=${phenotype.hash.slice(0, 12)}`;
  if (phenotype.activeCount === 0) return header;
  const lines = [header];
  let included = 0;
  for (const mark of phenotype.marks) {
    if (included >= maxMarks) break;
    const title = mark.title ? `${oneLine(mark.title, 80)}: ` : '';
    const line = `- ${mark.kind}/${mark.scope} ${mark.id}: ${title}${oneLine(mark.value)}`;
    if (lines.join('\n').length + 1 + line.length > maxChars) break;
    lines.push(line);
    included += 1;
  }
  if (phenotype.marks.length > included) lines.push(`- ... ${phenotype.marks.length - included} more active mark(s); use weiyang_epigenome status`);
  return lines.join('\n');
}

function renderStatus(state, phenotype, { exists }) {
  const lines = [
    `未央表观层：${phenotype.activeCount === 0 ? '基线（无有效标记）' : `${phenotype.activeCount} 个有效标记`}；stage=${phenotype.stage}；revision=${state.revision}；state=${EPIGENOME_STATE_REL}${exists ? '' : '（尚未写入）'}`,
    `- genotype=${phenotype.genotypeHash.slice(0, 16)}；表型哈希=${phenotype.hash.slice(0, 16)}；可回滚=${state.previous ? '是' : '否'}`,
    `- 计数：marks=${state.marks.length}/${EPIGENOME_LIMITS.maxMarks}，observations=${state.observations.length}/${EPIGENOME_LIMITS.maxObservations}，已丢弃观测=${state.counters.observationsDropped}；状态上限=${EPIGENOME_LIMITS.maxStateBytes} 字节`,
    `- 用户控制：可删除 ${EPIGENOME_STATE_REL}（或整个 .weiyang/epigenome）重置表观层；本工具不会修改包源码或自动安装/重载。`,
  ];
  if (state.marks.length > 0) {
    lines.push('标记：');
    for (const mark of state.marks) {
      const active = mark.status === 'active' && (!mark.expiresAt || Date.parse(mark.expiresAt) > Date.now());
      const shownStatus = mark.status === 'active' && !active ? 'expired' : mark.status;
      lines.push(`- ${mark.id} [${mark.kind}/${mark.scope}] ${shownStatus}：${oneLine(mark.title || mark.value, 140)}${mark.redacted ? '（已脱敏）' : ''}`);
    }
  }
  return lines.join('\n');
}

function validateEvidence(state, list, label = 'evidence') {
  if (list === undefined) return { ok: true, ids: [] };
  if (!Array.isArray(list) || list.length > EPIGENOME_LIMITS.maxEvidence) return { ok: false, error: `${label} 必须是最多 ${EPIGENOME_LIMITS.maxEvidence} 个 observation id 的数组。` };
  const ids = [];
  for (const id of list) {
    if (typeof id !== 'string' || !/^obs-[A-Za-z0-9_-]{3,64}$/.test(id)) return { ok: false, error: `${label} 只能引用 observation id（例如 obs-...）。` };
    if (!state.observations.some((observation) => observation.id === id)) return { ok: false, error: `${label} 引用了不存在的观测 ${id}。` };
    if (!ids.includes(id)) ids.push(id);
  }
  return { ok: true, ids };
}

function normalizeArgs(op, args) {
  const keys = {
    map: [], status: [], phenotype: [], rollback: [], prune: [],
    observe: ['kind', 'summary', 'ref'],
    propose: ['kind', 'value', 'scope', 'title', 'evidence', 'ttlSeconds'],
    promote: ['id', 'userApproved', 'evidence'],
    retire: ['id', 'reason'],
  }[op];
  if (!keys) return { ok: false, error: `未知 op：${op}。可用：${EPIGENOME_OPS.join(', ')}。` };
  for (const key of Object.keys(args)) if (!keys.includes(key)) return { ok: false, error: `args.${key} 不受支持。` };
  return { ok: true };
}

function mapText() {
  return [
    '未央表观层（发育）工具：在冻结的基因型之外，维护有界、可回滚的表达标记；不修改包源码、不自动安装/重载、不改 DSH 权限。',
    'ops：',
    '- map：查看本次操作字段与边界（本调用）。',
    '- status：查看基因型/状态/标记/表型/上限。',
    '- phenotype：查看当前由有效标记推导出的表型。',
    '- observe：记录一条脱敏观测（kind=result|error|verification|user_feedback|reflection，summary，ref?），获得 obs id。',
    '- propose：提出标记（kind=focus|procedure|policy，value，scope=somatic|germline，title?，evidence?=obs ids，ttlSeconds?）。',
    '- promote：仅有非空证据的 proposed 标记可激活；germline 必须带 userApproved:true（须用户明确同意）。',
    '- retire：退役一个标记；rollback：撤销上一次状态修改（单步）；prune：移除 retired 标记。',
    '边界：状态在 workspace 的 .weiyang/epigenome/state.json；密钥/令牌/邮箱/本机路径等写入前脱敏；不保存原始长对话；有界标记/观测/状态大小；用户可随时删除状态或卸载/删除插件代码。',
  ].join('\n');
}

/**
 * Tool execution. `genome` is the result of verifyGenome(); writes fail closed
 * when genotype is unverified or state belongs to another genotype.
 */
export async function executeEpigenome(rawArgs, { workspace, genome, nowMs = Date.now() } = {}) {
  const raw = isPlainObject(rawArgs) ? rawArgs : {};
  for (const key of Object.keys(raw)) if (key !== 'op' && key !== 'args') return fail('WEIYANG_EPIGENOME_INVALID_INPUT', `未知顶层字段 ${key}；只接受 op 与 args。`);
  const op = raw.op;
  if (typeof op !== 'string' || !EPIGENOME_OPS.includes(op)) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', `无效 op。可用：${EPIGENOME_OPS.join(', ')}。`);
  const args = raw.args === undefined ? {} : raw.args;
  if (!isPlainObject(args)) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', 'args 必须是对象。');
  const checked = normalizeArgs(op, args);
  if (!checked.ok) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', checked.error);
  if (op === 'map') return { ok: true, op, text: mapText() };
  if (!genome || genome.ok !== true || typeof genome.hash !== 'string') {
    return fail('WEIYANG_EPIGENOME_GENOTYPE_UNVERIFIED', '基因型校验未通过或被改动；表观层拒绝读写。请由用户检查包完整性。');
  }
  const paths = statePaths(workspace);
  if (!paths.ok) return { ...paths, op };

  if (op === 'status' || op === 'phenotype') {
    const loaded = loadEpigenomeState(workspace, genome.hash, { nowMs });
    if (!loaded.ok) return { ...loaded, op };
    const phenotype = phenotypeOf(loaded.state, nowMs);
    const common = {
      ok: true,
      op,
      genotypeHash: genome.hash,
      statePath: EPIGENOME_STATE_REL,
      stateExists: loaded.exists,
      revision: loaded.state.revision,
      stage: phenotype.stage,
      activeCount: phenotype.activeCount,
      germlineCount: phenotype.germlineCount,
      somaticCount: phenotype.somaticCount,
      phenotype,
      marks: phenotype.marks,
      phenotypeHash: phenotype.hash,
      limits: { ...EPIGENOME_LIMITS },
    };
    if (op === 'status') {
      return {
        ...common,
        marks: clone(loaded.state.marks),
        observations: clone(loaded.state.observations),
        counters: clone(loaded.state.counters),
        canRollback: Boolean(loaded.state.previous),
        text: renderStatus(loaded.state, phenotype, { exists: loaded.exists }),
      };
    }
    return { ...common, text: renderPhenotype(phenotype, { maxMarks: 24, maxChars: 20000 }) };
  }

  const saved = await withStateLock(paths, async () => {
    const lockedPaths = statePaths(workspace);
    const loaded = loadEpigenomeState(workspace, genome.hash, { nowMs });
    if (!loaded.ok) return loaded;
    const current = loaded.state;
    const at = nowIso(nowMs);
    const mutate = (next) => {
      next.previous = snapshotState(current);
      next.revision = current.revision + 1;
      next.updatedAt = at;
      return next;
    };
    if (op === 'observe') {
      const kind = args.kind;
      if (!OBSERVATION_KINDS.includes(kind)) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', `observe.kind 必须是 ${OBSERVATION_KINDS.join(', ')}。`);
      const summary = sanitizeText(args.summary, EPIGENOME_LIMITS.maxObservationSummary, 'observe.summary');
      if (!summary.ok) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', summary.error);
      let ref = { text: '', redacted: false };
      if (args.ref !== undefined) {
        const checkedRef = sanitizeText(args.ref, EPIGENOME_LIMITS.maxRef, 'observe.ref', { required: false });
        if (!checkedRef.ok) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', checkedRef.error);
        ref = checkedRef;
      }
      const next = clone(current);
      const observation = { id: `obs-${randomUUID().replace(/-/g, '').slice(0, 12)}`, kind, summary: summary.text, ref: ref.text, createdAt: at, redacted: summary.redacted || ref.redacted };
      next.observations.push(observation);
      if (next.observations.length > EPIGENOME_LIMITS.maxObservations) {
        next.observations.splice(0, next.observations.length - EPIGENOME_LIMITS.maxObservations);
        next.counters.observationsDropped += 1;
      }
      mutate(next);
      const written = writeStateFile(paths, next);
      if (!written.ok) return written;
      return { ok: true, op, observation, revision: next.revision, text: `已记录观测 ${observation.id}（${kind}${observation.redacted ? '，已脱敏' : ''}）；当前 ${next.observations.length}/${EPIGENOME_LIMITS.maxObservations} 条。证据仍是自报记录，不是独立验证。` };
    }
    if (op === 'propose') {
      if (!MARK_KINDS.includes(args.kind)) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', `propose.kind 必须是 ${MARK_KINDS.join(', ')}。`);
      const value = sanitizeText(args.value, EPIGENOME_LIMITS.maxMarkValue, 'propose.value');
      if (!value.ok) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', value.error);
      let title = { text: '', redacted: false };
      if (args.title !== undefined) {
        const checkedTitle = sanitizeText(args.title, EPIGENOME_LIMITS.maxMarkTitle, 'propose.title', { required: false });
        if (!checkedTitle.ok) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', checkedTitle.error);
        title = checkedTitle;
      }
      const scope = args.scope === undefined ? 'somatic' : args.scope;
      if (!MARK_SCOPES.includes(scope)) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', 'propose.scope 必须是 somatic 或 germline。');
      const evidence = validateEvidence(current, args.evidence, 'propose.evidence');
      if (!evidence.ok) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', evidence.error);
      let ttlSeconds;
      if (args.ttlSeconds === undefined) ttlSeconds = scope === 'somatic' ? EPIGENOME_LIMITS.defaultSomaticTtlSeconds : null;
      else if (args.ttlSeconds === null) ttlSeconds = null;
      else if (!Number.isInteger(args.ttlSeconds) || args.ttlSeconds < 1 || args.ttlSeconds > EPIGENOME_LIMITS.maxTtlSeconds) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', `propose.ttlSeconds 必须是 1..${EPIGENOME_LIMITS.maxTtlSeconds} 的整数或 null。`);
      else ttlSeconds = args.ttlSeconds;
      if (current.marks.length >= EPIGENOME_LIMITS.maxMarks) return fail('WEIYANG_EPIGENOME_MARK_LIMIT', `标记数已达到 ${EPIGENOME_LIMITS.maxMarks}；请先 prune 或由用户清理。`);
      const next = clone(current);
      const mark = {
        id: `mark-${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        kind: args.kind,
        title: title.text,
        value: value.text,
        scope,
        status: 'proposed',
        evidence: evidence.ids,
        ttlSeconds,
        createdAt: at,
        updatedAt: at,
        activatedAt: null,
        expiresAt: null,
        userApproved: false,
        redacted: value.redacted || title.redacted,
        reason: '',
      };
      next.marks.push(mark);
      mutate(next);
      const written = writeStateFile(paths, next);
      if (!written.ok) return written;
      return { ok: true, op, mark, revision: next.revision, text: `已提出标记 ${mark.id}（${mark.kind}/${mark.scope}${mark.redacted ? '，已脱敏' : ''}）；状态 proposed。使用 promote 在有证据且满足权限条件时激活。` };
    }
    if (op === 'promote') {
      if (typeof args.id !== 'string') return fail('WEIYANG_EPIGENOME_INVALID_INPUT', 'promote.id 必须是字符串。');
      const mark = current.marks.find((entry) => entry.id === args.id);
      if (!mark) return fail('WEIYANG_EPIGENOME_MARK_NOT_FOUND', `找不到标记 ${args.id}。`);
      if (mark.status !== 'proposed') return fail('WEIYANG_EPIGENOME_INVALID_STATE', '只有 proposed 标记可 promote。');
      const extra = validateEvidence(current, args.evidence, 'promote.evidence');
      if (!extra.ok) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', extra.error);
      const evidence = [...new Set([...mark.evidence, ...extra.ids])];
      if (evidence.length === 0) return fail('WEIYANG_EPIGENOME_EVIDENCE_REQUIRED', '激活标记至少需要一条 observation 证据；先 observe 并在 propose/promote 中引用。');
      if (args.userApproved !== undefined && typeof args.userApproved !== 'boolean') return fail('WEIYANG_EPIGENOME_INVALID_INPUT', 'promote.userApproved 必须是布尔值。');
      if (mark.scope === 'germline' && args.userApproved !== true) return fail('WEIYANG_EPIGENOME_USER_APPROVAL_REQUIRED', 'germline 标记只有在用户明确同意后才能激活（userApproved:true）。');
      if (evidence.length > EPIGENOME_LIMITS.maxEvidence) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', `证据最多 ${EPIGENOME_LIMITS.maxEvidence} 条。`);
      const next = clone(current);
      const target = next.marks.find((entry) => entry.id === mark.id);
      target.evidence = evidence;
      target.status = 'active';
      target.updatedAt = at;
      target.activatedAt = at;
      target.expiresAt = target.ttlSeconds === null ? null : new Date(nowMs + target.ttlSeconds * 1000).toISOString();
      target.userApproved = args.userApproved === true;
      mutate(next);
      const written = writeStateFile(paths, next);
      if (!written.ok) return written;
      const phenotype = phenotypeOf(next, nowMs);
      return { ok: true, op, mark: target, revision: next.revision, phenotype, text: `已激活 ${target.id}（${target.scope}）；stage=${phenotype.stage}；active=${phenotype.activeCount}。${target.scope === 'germline' ? '用户已批准。' : '体细胞标记会按 TTL 过期。'}` };
    }
    if (op === 'retire') {
      if (typeof args.id !== 'string') return fail('WEIYANG_EPIGENOME_INVALID_INPUT', 'retire.id 必须是字符串。');
      const mark = current.marks.find((entry) => entry.id === args.id);
      if (!mark) return fail('WEIYANG_EPIGENOME_MARK_NOT_FOUND', `找不到标记 ${args.id}。`);
      if (mark.status === 'retired') return fail('WEIYANG_EPIGENOME_INVALID_STATE', '标记已经 retired。');
      let reason = { text: '', redacted: false };
      if (args.reason !== undefined) {
        const checkedReason = sanitizeText(args.reason, 200, 'retire.reason', { required: false });
        if (!checkedReason.ok) return fail('WEIYANG_EPIGENOME_INVALID_INPUT', checkedReason.error);
        reason = checkedReason;
      }
      const next = clone(current);
      const target = next.marks.find((entry) => entry.id === mark.id);
      target.status = 'retired';
      target.updatedAt = at;
      target.reason = reason.text;
      target.redacted = target.redacted || reason.redacted;
      mutate(next);
      const written = writeStateFile(paths, next);
      if (!written.ok) return written;
      return { ok: true, op, mark: target, revision: next.revision, text: `已退役 ${target.id}；可用 rollback 撤销本次状态修改，或由用户清除状态。` };
    }
    if (op === 'prune') {
      const retired = current.marks.filter((entry) => entry.status === 'retired');
      if (retired.length === 0) return { ok: true, op, removed: 0, revision: current.revision, text: '没有 retired 标记可清理；未写入。' };
      const next = clone(current);
      next.marks = next.marks.filter((entry) => entry.status !== 'retired');
      mutate(next);
      const written = writeStateFile(paths, next);
      if (!written.ok) return written;
      return { ok: true, op, removed: retired.length, revision: next.revision, text: `已清理 ${retired.length} 个 retired 标记；可用 rollback 撤销本次状态修改。` };
    }
    if (op === 'rollback') {
      if (!current.previous) return fail('WEIYANG_EPIGENOME_NO_ROLLBACK', '没有可回滚的上一次状态。');
      const next = clone(current.previous);
      next.previous = snapshotState(current);
      next.revision = current.revision + 1;
      next.updatedAt = at;
      const written = writeStateFile(paths, next);
      if (!written.ok) return written;
      return { ok: true, op, revision: next.revision, text: `已回滚到上一次状态（新 revision=${next.revision}）；再次 rollback 可撤销这次回滚。` };
    }
    return fail('WEIYANG_EPIGENOME_INVALID_INPUT', 'unreachable');
  });
  return { ...saved, op };
}

/**
 * Read-only phenotype text for the Host context row. Returns '' when there is
 * nothing to express. Never writes or exposes raw secret-shaped content.
 */
export function renderEpigenomeContext(workspace, genome, nowMs = Date.now()) {
  if (!genome || genome.ok !== true || typeof genome.hash !== 'string') return '[EPIGENOME] genotype=unverified; phenotype=baseline; mutations=disabled';
  const loaded = loadEpigenomeState(workspace, genome.hash, { nowMs });
  if (!loaded.ok) return '[EPIGENOME] state=unavailable; phenotype=baseline';
  const phenotype = phenotypeOf(loaded.state, nowMs);
  if (phenotype.activeCount === 0) return '';
  return renderPhenotype(phenotype);
}
