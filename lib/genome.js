// Frozen genotype for the self-developing plugin. The manifest pins the
// runtime code, preset and package metadata. Docs/tests/locale are not part of
// the genotype; the epigenome state lives outside the package in the workspace.

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const GENOME_SCHEMA_VERSION = 1;
export const GENOME_FILE = 'genome.json';
export const GENOME_PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

function toPosix(file) {
  return file.split(sep).join('/');
}

/** Runtime files pinned by the manifest; adding an unlisted lib JS file fails verification. */
export function listGenomeFiles(root) {
  const files = ['cordis.patch.yml', 'package.json'];
  const lib = join(root, 'lib');
  const walk = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = join(dir, entry.name);
      const st = lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (st.isFile() && entry.name.endsWith('.js')) files.push(toPosix(relative(root, full)));
    }
  };
  walk(lib);
  return [...new Set(files)].sort();
}

function canonicalManifest(manifest) {
  return JSON.stringify({
    schemaVersion: manifest.schemaVersion,
    package: manifest.package,
    version: manifest.version,
    preset: manifest.preset,
    files: manifest.files.map((file) => ({ path: file.path, sha256: file.sha256 })),
  });
}

export function buildGenomeManifest(root = GENOME_PACKAGE_ROOT) {
  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const files = listGenomeFiles(root).map((path) => ({
    path,
    sha256: sha256Hex(readFileSync(join(root, ...path.split('/')))),
  }));
  const manifest = {
    schemaVersion: GENOME_SCHEMA_VERSION,
    package: packageJson.name,
    version: packageJson.version,
    preset: 'weiyang',
    files,
  };
  manifest.hash = sha256Hex(canonicalManifest(manifest));
  return manifest;
}

/**
 * Verify the installed/runtime package against the checked-in manifest.
 * Never throws; a missing/tampered genotype is reported and callers fail closed.
 */
export function verifyGenome(root = GENOME_PACKAGE_ROOT) {
  const errors = [];
  try {
    const manifestPath = join(root, GENOME_FILE);
    if (!existsSync(manifestPath)) return { ok: false, hash: null, files: 0, errors: ['genome.json 缺失'] };
    const st = lstatSync(manifestPath);
    if (st.isSymbolicLink() || !st.isFile()) return { ok: false, hash: null, files: 0, errors: ['genome.json 不是普通文件'] };
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    if (manifest?.schemaVersion !== GENOME_SCHEMA_VERSION) errors.push('genome schemaVersion 不匹配');
    if (manifest?.package !== packageJson.name) errors.push('genome package 不匹配');
    if (manifest?.version !== packageJson.version) errors.push('genome version 不匹配');
    if (manifest?.preset !== 'weiyang') errors.push('genome preset 不匹配');
    if (!Array.isArray(manifest?.files)) errors.push('genome files 缺失');
    const actualFiles = new Set(listGenomeFiles(root));
    const listed = Array.isArray(manifest?.files) ? manifest.files : [];
    const listedPaths = listed.map((file) => file?.path);
    if (new Set(listedPaths).size !== listedPaths.length) errors.push('genome files 有重复');
    for (const file of listed) {
      if (typeof file?.path !== 'string' || !/^(?:package\.json|cordis\.patch\.yml|lib\/.+\.js)$/.test(file.path)) {
        errors.push('genome files 含未允许路径');
        continue;
      }
      if (!actualFiles.has(file.path)) {
        errors.push(`genome 缺少文件 ${file.path}`);
        continue;
      }
      try {
        const actual = sha256Hex(readFileSync(join(root, ...file.path.split('/'))));
        if (actual !== file.sha256) errors.push(`genome hash 不匹配 ${file.path}`);
      } catch {
        errors.push(`genome 无法读取 ${file.path}`);
      }
    }
    for (const file of actualFiles) {
      if (!listedPaths.includes(file)) errors.push(`genome 未登记文件 ${file}`);
    }
    if (manifest?.hash !== sha256Hex(canonicalManifest(manifest))) errors.push('genome manifest hash 不匹配');
    if (errors.length > 0) return { ok: false, hash: null, files: listed.length, errors };
    return { ok: true, hash: manifest.hash, files: listed.length, errors: [] };
  } catch (error) {
    return { ok: false, hash: null, files: 0, errors: [`genome 校验失败：${String(error?.message || error)}`] };
  }
}
