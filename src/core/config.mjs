import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CONFIG_FILENAME = '.workspace-map.json';

/**
 * Expand a leading `~` or `~/` to the current user's home directory.
 */
export function expandUserPath(inputPath) {
  const trimmed = String(inputPath ?? '').trim();
  if (!trimmed) return '';
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

export const DEFAULT_IGNORE = [
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.cache',
  'coverage',
];

/**
 * Normalize a relative workspace path to POSIX style ("." for root).
 */
export function normalizeWorkspaceId(relPath) {
  if (!relPath || relPath === '.' || relPath === './' || relPath === '/') {
    return '.';
  }
  const normalized = String(relPath)
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+|\/+$/g, '');
  return normalized || '.';
}

function sanitizeWorkspaceMeta(raw = {}) {
  const entry = {};
  if (typeof raw.name === 'string' && raw.name.trim()) {
    entry.name = raw.name.trim();
  }
  if (typeof raw.group === 'string' && raw.group.trim()) {
    entry.group = raw.group.trim();
  }
  if (typeof raw.description === 'string') {
    entry.description = raw.description.trim();
  }
  if (typeof raw.descriptionZh === 'string') {
    entry.descriptionZh = raw.descriptionZh.trim();
  }
  if (typeof raw.descriptionEn === 'string') {
    entry.descriptionEn = raw.descriptionEn.trim();
  }
  if (typeof raw.pinned === 'boolean') {
    entry.pinned = raw.pinned;
  }
  return entry;
}

/**
 * Load `.workspace-map.json` from projectRoot, returning defaults when absent.
 */
export function loadWorkspaceConfig(projectRoot) {
  const configPath = path.join(projectRoot, CONFIG_FILENAME);
  const base = {
    version: 1,
    folders: [],
    ignore: [...DEFAULT_IGNORE],
    groups: [],
    workspaces: {},
  };

  if (!fs.existsSync(configPath)) {
    return { config: base, configPath, hasConfigFile: false };
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const folders = Array.isArray(parsed.folders)
      ? Array.from(new Set(parsed.folders.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim())))
      : [];
    const ignore = Array.isArray(parsed.ignore)
      ? Array.from(new Set(parsed.ignore.filter((v) => typeof v === 'string' && v.trim())))
      : [...DEFAULT_IGNORE];
    const groups = Array.isArray(parsed.groups)
      ? Array.from(new Set(parsed.groups.filter((v) => typeof v === 'string' && v.trim())))
      : [];
    const workspaces = {};
    if (parsed.workspaces && typeof parsed.workspaces === 'object') {
      for (const [key, val] of Object.entries(parsed.workspaces)) {
        if (val && typeof val === 'object') {
          workspaces[normalizeWorkspaceId(key)] = sanitizeWorkspaceMeta(val);
        }
      }
    }
    return {
      config: {
        version: Number.isInteger(parsed.version) ? parsed.version : 1,
        folders,
        ignore,
        groups,
        workspaces,
      },
      configPath,
      hasConfigFile: true,
    };
  } catch {
    return { config: base, configPath, hasConfigFile: true };
  }
}

/**
 * Atomically write `.workspace-map.json` to disk.
 */
export function saveWorkspaceConfig(projectRoot, config) {
  const configPath = path.join(projectRoot, CONFIG_FILENAME);
  const cleanWorkspaces = {};
  for (const [key, val] of Object.entries(config.workspaces || {})) {
    if (val && typeof val === 'object') {
      cleanWorkspaces[normalizeWorkspaceId(key)] = sanitizeWorkspaceMeta(val);
    }
  }
  const cleanFolders = Array.isArray(config.folders)
    ? Array.from(new Set(config.folders.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim())))
    : [];
  const payload = {
    version: 1,
    ...(cleanFolders.length > 0 ? { folders: cleanFolders } : {}),
    ignore: Array.isArray(config.ignore) && config.ignore.length > 0 ? config.ignore : [...DEFAULT_IGNORE],
    groups: Array.isArray(config.groups) ? config.groups : [],
    workspaces: cleanWorkspaces,
  };
  const tmpPath = `${configPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, configPath);
  return { config: payload, configPath, hasConfigFile: true };
}

/**
 * Merge metadata changes for a single workspace into `.workspace-map.json`.
 */
export function upsertWorkspaceEntry(projectRoot, relPath, patch) {
  const { config } = loadWorkspaceConfig(projectRoot);
  const id = normalizeWorkspaceId(relPath);
  const existing = config.workspaces[id] || {};
  const merged = { ...existing };

  if (patch.name !== undefined) {
    if (patch.name && String(patch.name).trim()) merged.name = String(patch.name).trim();
    else delete merged.name;
  }
  if (patch.group !== undefined) {
    if (patch.group && String(patch.group).trim()) merged.group = String(patch.group).trim();
    else delete merged.group;
  }
  if (patch.description !== undefined) {
    merged.description = String(patch.description ?? '').trim();
  }
  if (patch.descriptionZh !== undefined) {
    merged.descriptionZh = String(patch.descriptionZh ?? '').trim();
  }
  if (patch.descriptionEn !== undefined) {
    merged.descriptionEn = String(patch.descriptionEn ?? '').trim();
  }
  if (patch.pinned !== undefined) {
    merged.pinned = Boolean(patch.pinned);
  }

  config.workspaces[id] = merged;
  if (merged.group && !config.groups.includes(merged.group)) {
    config.groups.push(merged.group);
  }
  return saveWorkspaceConfig(projectRoot, config);
}
