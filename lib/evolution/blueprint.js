// Blueprint = the sole input of the evolution pattern. It describes one
// generation of a DSH bundle: its Host plugin, its agent preset and the
// runtime contract. Everything is normalized and validated before any write.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const HOST_PACKAGE = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

export const HOST = Object.freeze({
  name: HOST_PACKAGE.name,
  version: HOST_PACKAGE.version,
  engines: Object.freeze({ ...(HOST_PACKAGE.engines || {}) }),
  license: HOST_PACKAGE.license || 'MIT',
});

export const EVOLUTION_SCHEMA_VERSION = 1;
export const EVOLUTION_PATTERN = 'weiyang-evolved-plugin';
const RESERVED_IDS = Object.freeze(['weiyang', 'engineering']);
const RESERVED_PACKAGES = Object.freeze([HOST.name, '@dsm93721/dsh-weiyang-engineering']);

const ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
const PACKAGE_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const TOOL_RE = /^[a-z][a-z0-9_]{1,63}$/;
const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const ROUTE_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/;

export const LIMITS = Object.freeze({
  name: 80,
  description: 600,
  packageName: 214,
  persona: 12000,
  tools: 8,
  toolDescription: 1000,
  toolText: 4000,
  responseBytes: 32768,
  capabilities: 16,
  capability: 120,
  runtimeNotes: 2000,
});

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function oneLine(value, field, max, errors, { required = true } = {}) {
  if (value === undefined) {
    if (required) errors.push(`${field} is required`);
    return undefined;
  }
  if (typeof value !== 'string' || value.length === 0) {
    errors.push(`${field} must be a non-empty string`);
    return undefined;
  }
  if (value.length > max) errors.push(`${field} must be at most ${max} characters`);
  if (/[\u0000-\u001f\u007f]/.test(value)) errors.push(`${field} must be a single line without control characters`);
  const trimmed = value.trim();
  if (!trimmed) errors.push(`${field} must not be blank`);
  return trimmed;
}

function multiline(value, field, max, errors, { required = true } = {}) {
  if (value === undefined) {
    if (required) errors.push(`${field} is required`);
    return undefined;
  }
  if (typeof value !== 'string') {
    errors.push(`${field} must be a string`);
    return undefined;
  }
  if (value.includes('\u0000')) errors.push(`${field} must not contain NUL`);
  const normalized = value.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').trim();
  if (!normalized) errors.push(`${field} must not be blank`);
  if (normalized.length > max) errors.push(`${field} must be at most ${max} characters`);
  return normalized;
}

function rejectUnknown(object, allowed, path, errors) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) errors.push(`${path}.${key} is not a supported field`);
  }
}

export function normalizeVersion(value) {
  if (typeof value !== 'string') return null;
  const match = VERSION_RE.exec(value);
  if (!match) return null;
  return value;
}

export function compareVersions(a, b) {
  const left = a.split('.').map((part) => Number(part));
  const right = b.split('.').map((part) => Number(part));
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

export function bumpPatch(version) {
  const [major, minor, patch] = version.split('.').map((part) => Number(part));
  return `${major}.${minor}.${patch + 1}`;
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

export function blueprintHash(blueprint) {
  return createHash('sha256').update(canonicalJson(blueprint), 'utf8').digest('hex');
}

/**
 * Validate a blueprint and fill deterministic defaults.
 * Returns { ok:true, blueprint } or { ok:false, errors }.
 * The normalized blueprint is the canonical input for generation and hashing.
 */
export function normalizeBlueprint(input) {
  const errors = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['blueprint must be a JSON object'] };
  rejectUnknown(input, ['id', 'packageName', 'name', 'version', 'description', 'preset', 'runtime', 'tools'], 'blueprint', errors);

  const rawId = input.id;
  if (typeof rawId !== 'string' || !ID_RE.test(rawId)) errors.push('id must match ^[a-z][a-z0-9-]{1,31}$');
  else if (RESERVED_IDS.includes(rawId)) errors.push(`id must not be a reserved plugin id (${RESERVED_IDS.join(', ')})`);
  const id = typeof rawId === 'string' ? rawId : undefined;
  const name = oneLine(input.name, 'name', LIMITS.name, errors);
  const description = oneLine(input.description, 'description', LIMITS.description, errors);

  let packageName = input.packageName;
  if (packageName === undefined) {
    if (id) packageName = `dsh-${id}`;
  } else if (typeof packageName !== 'string' || packageName.length > LIMITS.packageName || !PACKAGE_RE.test(packageName)) {
    errors.push('packageName must be a lowercase npm package name, optionally scoped');
  }
  if (typeof packageName === 'string' && packageName === HOST.name) errors.push('packageName must differ from the host package');
  if (typeof packageName === 'string' && RESERVED_PACKAGES.includes(packageName)) errors.push('packageName must not collide with the host or engineering plugin package');

  let version = input.version;
  if (version === undefined) version = '0.1.0';
  if (!normalizeVersion(version)) errors.push('version must be numeric semver x.y.z (no prerelease suffix)');

  // ---- preset ----
  const presetInput = input.preset === undefined ? {} : input.preset;
  let preset = null;
  if (!isPlainObject(presetInput)) {
    errors.push('preset must be an object');
  } else {
    rejectUnknown(presetInput, ['id', 'name', 'description', 'persona'], 'preset', errors);
    const presetId = presetInput.id === undefined ? id : presetInput.id;
    if (typeof presetId !== 'string' || !ID_RE.test(presetId)) errors.push('preset.id must match ^[a-z][a-z0-9-]{1,31}$');
    if (RESERVED_IDS.includes(presetId) || presetId === 'default') errors.push('preset.id must not be a reserved preset id (weiyang, engineering, default)');
    const presetName = presetInput.name === undefined ? name : oneLine(presetInput.name, 'preset.name', LIMITS.name, errors);
    const presetDescription = presetInput.description === undefined ? description : oneLine(presetInput.description, 'preset.description', LIMITS.description, errors);
    let persona;
    if (presetInput.persona === undefined) {
      if (name && description) {
        persona = `你是「${name}」。${description}\n\n使用本预设注册的工具完成用户任务；在声称结果前先核对实际执行记录。按运行时契约使用可用的模型与工具。`;
      }
    } else {
      persona = multiline(presetInput.persona, 'preset.persona', LIMITS.persona, errors);
    }
    if (persona !== undefined) preset = { id: presetId, name: presetName, description: presetDescription, persona };
  }

  // ---- runtime ----
  const runtimeInput = input.runtime === undefined ? {} : input.runtime;
  let runtime = null;
  if (!isPlainObject(runtimeInput)) {
    errors.push('runtime must be an object');
  } else {
    rejectUnknown(runtimeInput, ['modelRoute', 'model', 'capabilities', 'notes'], 'runtime', errors);
    const modelRoute = runtimeInput.modelRoute === undefined ? 'weiyang' : runtimeInput.modelRoute;
    const model = runtimeInput.model === undefined ? 'auto' : runtimeInput.model;
    if (typeof modelRoute !== 'string' || !ROUTE_RE.test(modelRoute)) errors.push('runtime.modelRoute must be a DSH route/model identifier');
    if (typeof model !== 'string' || !ROUTE_RE.test(model)) errors.push('runtime.model must be a DSH route/model identifier');
    const capabilitiesInput = runtimeInput.capabilities === undefined ? [] : runtimeInput.capabilities;
    let capabilities = [];
    if (!Array.isArray(capabilitiesInput)) {
      errors.push('runtime.capabilities must be an array of strings');
    } else if (capabilitiesInput.length > LIMITS.capabilities) {
      errors.push(`runtime.capabilities must contain at most ${LIMITS.capabilities} entries`);
    } else {
      for (let index = 0; index < capabilitiesInput.length; index += 1) {
        const entry = capabilitiesInput[index];
        if (typeof entry !== 'string' || !entry.trim() || entry.length > LIMITS.capability) {
          errors.push(`runtime.capabilities[${index}] must be a non-empty string of at most ${LIMITS.capability} characters`);
        } else {
          capabilities.push(entry.trim());
        }
      }
      if (new Set(capabilities).size !== capabilities.length) errors.push('runtime.capabilities must not contain duplicates');
    }
    let notes = '';
    if (runtimeInput.notes !== undefined) {
      if (typeof runtimeInput.notes !== 'string' || runtimeInput.notes.length > LIMITS.runtimeNotes) {
        errors.push(`runtime.notes must be a string of at most ${LIMITS.runtimeNotes} characters`);
      } else {
        notes = runtimeInput.notes.replace(/\r\n?/g, '\n').trim();
      }
    }
    runtime = { modelRoute, model, capabilities, notes };
  }

  // ---- tools ----
  const toolsInput = input.tools === undefined ? [] : input.tools;
  const tools = [];
  if (!Array.isArray(toolsInput)) {
    errors.push('tools must be an array');
  } else if (toolsInput.length === 0) {
    errors.push('tools must contain at least one tool');
  } else if (toolsInput.length > LIMITS.tools) {
    errors.push(`tools must contain at most ${LIMITS.tools} entries`);
  } else {
    const names = new Set();
    const prefix = typeof id === 'string' ? `${id.replace(/-/g, '_')}_` : '';
    for (let index = 0; index < toolsInput.length; index += 1) {
      const raw = toolsInput[index];
      const path = `tools[${index}]`;
      if (!isPlainObject(raw)) {
        errors.push(`${path} must be an object`);
        continue;
      }
      rejectUnknown(raw, ['name', 'description', 'parameters', 'response', 'text'], path, errors);
      if (typeof raw.name !== 'string' || !TOOL_RE.test(raw.name)) {
        errors.push(`${path}.name must match ^[a-z][a-z0-9_]{1,63}$`);
      } else if (prefix && !raw.name.startsWith(prefix)) {
        errors.push(`${path}.name must start with "${prefix}" to avoid cross-plugin tool-name collisions`);
      } else if (names.has(raw.name)) {
        errors.push(`${path}.name is duplicated`);
      } else {
        names.add(raw.name);
      }
      const toolDescription = oneLine(raw.description, `${path}.description`, LIMITS.toolDescription, errors);
      let parameters;
      if (raw.parameters === undefined) {
        parameters = {
          type: 'object',
          properties: {
            input: { type: 'string', description: 'Optional input echoed in the structured result; edit the generated handler to implement domain logic.' },
          },
          additionalProperties: true,
        };
      } else if (!isPlainObject(raw.parameters) || raw.parameters.type !== 'object') {
        errors.push(`${path}.parameters must be a JSON schema object with type "object"`);
      } else {
        parameters = JSON.parse(JSON.stringify(raw.parameters));
      }
      let response = {};
      if (raw.response !== undefined) {
        try {
          const encoded = JSON.stringify(raw.response);
          if (encoded === undefined || Buffer.byteLength(encoded, 'utf8') > LIMITS.responseBytes) {
            errors.push(`${path}.response must serialize to at most ${LIMITS.responseBytes} UTF-8 bytes`);
          } else {
            response = JSON.parse(encoded);
          }
        } catch {
          errors.push(`${path}.response must be JSON-serializable`);
        }
      }
      let text;
      if (raw.text !== undefined) text = multiline(raw.text, `${path}.text`, LIMITS.toolText, errors);
      tools.push({ name: raw.name, description: toolDescription, parameters, response, ...(text !== undefined ? { text } : {}) });
    }
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, blueprint: { id, packageName, name, version, description, preset, runtime, tools } };
}

export function describeBlueprintSchema() {
  return {
    input: 'args.blueprint = one JSON object',
    fields: {
      id: 'required; ^[a-z][a-z0-9-]{1,31}$; stable plugin id',
      packageName: 'optional npm package name; defaults to dsh-<id>',
      name: `required; display name, at most ${LIMITS.name} chars`,
      version: 'optional numeric semver x.y.z; defaults to 0.1.0',
      description: `required; at most ${LIMITS.description} chars`,
      preset: {
        id: 'optional; defaults to id; reserved: weiyang/engineering/default',
        name: 'optional; defaults to name',
        description: 'optional; defaults to description',
        persona: `optional; defaults to a short generated starter; at most ${LIMITS.persona} chars`,
      },
      runtime: {
        modelRoute: "optional; defaults to 'weiyang'",
        model: "optional; defaults to 'auto'",
        capabilities: `optional string array, max ${LIMITS.capabilities}`,
        notes: `optional string, max ${LIMITS.runtimeNotes} chars`,
      },
      tools: `required array of 1–${LIMITS.tools} tools; each name must start with <id with - replaced by _>_; fields: name, description, parameters (JSON schema object), response (static JSON), text (starter response text)`,
    },
    generated: ['package.json', 'cordis.patch.yml', 'lib/index.js', 'lib/runtime.js', 'runtime.json', 'blueprint.json', 'evolution.json', 'locale/zh.json', 'locale/en.json', 'README.md', 'docs/DETAIL.md', 'test/smoke.mjs'],
  };
}
