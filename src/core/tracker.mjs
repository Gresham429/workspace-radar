import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expandUserPath } from './config.mjs';
import { hasChinese, localizeEngineeringText } from './i18n.mjs';
import { mapFileToWorkspace, scanProjectWorkspaces } from './scanner.mjs';
import { extractStructuredSessionActivity, resolveSessionTranscriptPath } from './session-sync.mjs';

export const ALL_SESSIONS_ID = '__all__';

function toPosix(p) {
  return p.split(path.sep).join('/');
}

/**
 * Resolve persistent data directory for workspace-radar state files.
 */
export function resolveDataDir(explicitDir) {
  if (explicitDir && String(explicitDir).trim()) {
    return path.resolve(String(explicitDir).trim());
  }
  if (process.env.WORKSPACE_RADAR_DATA_DIR?.trim()) {
    return path.resolve(process.env.WORKSPACE_RADAR_DATA_DIR.trim());
  }
  if (process.env.PLUGIN_DATA?.trim()) {
    return path.resolve(process.env.PLUGIN_DATA.trim());
  }
  return path.join(os.homedir(), '.workspace-radar', 'data');
}

function projectKey(projectRoot) {
  return crypto.createHash('sha256').update(path.resolve(projectRoot)).digest('hex').slice(0, 12);
}

function safeSessionKey(sessionId) {
  const sid = String(sessionId || 'default').trim() || 'default';
  if (/^[a-zA-Z0-9_-]{1,80}$/.test(sid) && sid !== ALL_SESSIONS_ID) {
    return sid;
  }
  const prefix =
    sid
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'sess';
  const hash = crypto.createHash('sha256').update(sid).digest('hex').slice(0, 12);
  return `${prefix}_${hash}`;
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function atomicWriteJson(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function indexFilePath(dataDir) {
  return path.join(dataDir, 'index.json');
}

function projectFilePath(dataDir, projectRoot) {
  return path.join(dataDir, 'projects', `${projectKey(projectRoot)}.json`);
}

function sessionsDirPath(dataDir, projectRoot) {
  return path.join(dataDir, 'sessions', projectKey(projectRoot));
}

function sessionFilePath(dataDir, projectRoot, sessionId) {
  return path.join(sessionsDirPath(dataDir, projectRoot), `${safeSessionKey(sessionId)}.json`);
}

function createEmptySession(sessionId, now = new Date().toISOString()) {
  return {
    sessionId,
    startedAt: now,
    updatedAt: now,
    summary: '',
    touchedFiles: {},
    tasks: [],
  };
}

function saveSession(dataDir, projectRoot, session) {
  if (!session?.sessionId || session.sessionId === ALL_SESSIONS_ID) return;
  atomicWriteJson(sessionFilePath(dataDir, projectRoot, session.sessionId), session);
}

function loadProjectMeta(dataDir, projectRoot) {
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const metaPath = projectFilePath(dataDir, resolvedRoot);
  const existed = fs.existsSync(metaPath);
  const raw = readJsonSafe(metaPath, null);

  const meta = {
    projectRoot: resolvedRoot,
    workspaceRoots: Array.isArray(raw?.workspaceRoots) ? raw.workspaceRoots : [resolvedRoot],
    excludedWorkspaceRoots: Array.isArray(raw?.excludedWorkspaceRoots) ? raw.excludedWorkspaceRoots : [],
    activeSessionId: raw?.activeSessionId || null,
  };

  // Seamless one-time migration from legacy inline `sessions` map to per-session files
  if (raw && raw.sessions && typeof raw.sessions === 'object') {
    for (const [sid, legacySession] of Object.entries(raw.sessions)) {
      if (!legacySession || sid === ALL_SESSIONS_ID) continue;
      const targetPath = sessionFilePath(dataDir, resolvedRoot, sid);
      if (!fs.existsSync(targetPath)) {
        saveSession(dataDir, resolvedRoot, {
          ...createEmptySession(sid),
          ...legacySession,
          sessionId: sid,
        });
      }
    }
    atomicWriteJson(metaPath, meta);
  }

  return { meta, existed };
}

function saveProjectMeta(dataDir, projectRoot, meta, touchIdx = true) {
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const cleanMeta = {
    projectRoot: resolvedRoot,
    workspaceRoots: Array.isArray(meta.workspaceRoots) ? meta.workspaceRoots : [resolvedRoot],
    excludedWorkspaceRoots: Array.isArray(meta.excludedWorkspaceRoots) ? meta.excludedWorkspaceRoots : [],
    activeSessionId: meta.activeSessionId && meta.activeSessionId !== ALL_SESSIONS_ID ? meta.activeSessionId : null,
  };
  atomicWriteJson(projectFilePath(dataDir, resolvedRoot), cleanMeta);
  if (touchIdx) {
    touchProjectIndex(dataDir, resolvedRoot, cleanMeta.activeSessionId);
  }
}

function mergeWorkspaceRoots(meta, projectRoot, incomingRoots = []) {
  const resolvedPrimary = path.resolve(expandUserPath(projectRoot));
  const excludedSet = new Set(
    (Array.isArray(meta.excludedWorkspaceRoots) ? meta.excludedWorkspaceRoots : [])
      .filter((r) => typeof r === 'string' && r.trim())
      .map((r) => path.resolve(expandUserPath(r)))
      .filter((r) => r !== resolvedPrimary),
  );
  const candidates = [
    resolvedPrimary,
    ...(Array.isArray(meta.workspaceRoots) ? meta.workspaceRoots : []),
    ...(Array.isArray(incomingRoots) ? incomingRoots : []),
  ]
    .filter((r) => typeof r === 'string' && r.trim())
    .map((r) => path.resolve(expandUserPath(r)))
    .filter(
      (r) =>
        (r === resolvedPrimary || !excludedSet.has(r)) &&
        fs.existsSync(r) &&
        fs.statSync(r).isDirectory() &&
        !isPluginInstallDir(r),
    );

  const merged = Array.from(new Set(candidates));
  meta.workspaceRoots = merged.length > 0 ? merged : [resolvedPrimary];
  return meta.workspaceRoots;
}

function updateMetaForSession(dataDir, resolvedRoot, meta, existed, workspacePaths, sessionId) {
  const prevRoots = JSON.stringify(meta.workspaceRoots || []);
  const prevActive = meta.activeSessionId || null;
  const roots = mergeWorkspaceRoots(meta, resolvedRoot, workspacePaths);
  if (sessionId && sessionId !== ALL_SESSIONS_ID) {
    meta.activeSessionId = sessionId;
  }
  const changed = !existed || prevRoots !== JSON.stringify(roots) || prevActive !== (meta.activeSessionId || null);
  if (changed) {
    saveProjectMeta(dataDir, resolvedRoot, meta, true);
  }
  return roots;
}

function loadSession(dataDir, projectRoot, sessionId) {
  if (!sessionId || sessionId === ALL_SESSIONS_ID) return null;
  const data = readJsonSafe(sessionFilePath(dataDir, projectRoot, sessionId), null);
  if (!data || typeof data !== 'object') return null;
  return {
    ...createEmptySession(sessionId),
    ...data,
    sessionId: data.sessionId || sessionId,
  };
}

function loadOrCreateSession(dataDir, projectRoot, sessionId) {
  const sid = !sessionId || sessionId === ALL_SESSIONS_ID ? 'default' : String(sessionId);
  return loadSession(dataDir, projectRoot, sid) || createEmptySession(sid);
}

function loadAllSessions(dataDir, projectRoot) {
  const dir = sessionsDirPath(dataDir, projectRoot);
  if (!fs.existsSync(dir)) return [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const list = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const data = readJsonSafe(path.join(dir, entry.name), null);
    if (!data || typeof data !== 'object' || !data.sessionId || data.sessionId === ALL_SESSIONS_ID) continue;
    list.push({
      ...createEmptySession(data.sessionId),
      ...data,
    });
  }
  return list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export function addWorkspaceFolder(projectRoot, folderPath, sessionId, dataDirInput) {
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const expandedFolder = expandUserPath(folderPath);
  if (!expandedFolder) {
    throw new Error(`Folder not found: ${folderPath}`);
  }
  const target = path.isAbsolute(expandedFolder)
    ? path.resolve(expandedFolder)
    : path.resolve(resolvedRoot, expandedFolder);

  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error(`Folder not found: ${folderPath}`);
  }
  if (isPluginInstallDir(target)) {
    throw new Error(`Cannot mount plugin install directory: ${folderPath}`);
  }

  const dataDir = resolveDataDir(dataDirInput);
  const { meta } = loadProjectMeta(dataDir, resolvedRoot);
  meta.excludedWorkspaceRoots = (Array.isArray(meta.excludedWorkspaceRoots) ? meta.excludedWorkspaceRoots : []).filter(
    (r) => path.resolve(expandUserPath(r)) !== target,
  );
  const current = Array.isArray(meta.workspaceRoots) ? meta.workspaceRoots : [resolvedRoot];
  meta.workspaceRoots = Array.from(new Set([...current.map((r) => path.resolve(expandUserPath(r))), target]));
  saveProjectMeta(dataDir, resolvedRoot, meta);
  return getProjectSnapshot(resolvedRoot, sessionId, dataDir, { force: true });
}

export function removeWorkspaceFolder(projectRoot, folderPath, sessionId, dataDirInput) {
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const expandedFolder = expandUserPath(folderPath);
  const target = path.isAbsolute(expandedFolder)
    ? path.resolve(expandedFolder)
    : path.resolve(resolvedRoot, expandedFolder);

  if (target === resolvedRoot) {
    throw new Error('Cannot remove primary project root folder.');
  }

  const dataDir = resolveDataDir(dataDirInput);
  const { meta } = loadProjectMeta(dataDir, resolvedRoot);
  meta.workspaceRoots = (Array.isArray(meta.workspaceRoots) ? meta.workspaceRoots : [resolvedRoot])
    .map((r) => path.resolve(expandUserPath(r)))
    .filter((r) => r !== target);
  if (!meta.workspaceRoots.includes(resolvedRoot)) {
    meta.workspaceRoots.unshift(resolvedRoot);
  }
  const excluded = Array.isArray(meta.excludedWorkspaceRoots) ? meta.excludedWorkspaceRoots : [];
  meta.excludedWorkspaceRoots = Array.from(new Set([...excluded.map((r) => path.resolve(expandUserPath(r))), target]));
  saveProjectMeta(dataDir, resolvedRoot, meta);
  return getProjectSnapshot(resolvedRoot, sessionId, dataDir, { force: true });
}

function normalizeLang(lang) {
  return lang === 'en' ? 'en' : 'zh';
}

export function getPreferences(dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const index = readJsonSafe(indexFilePath(dataDir), {});
  const lang = normalizeLang(index?.preferences?.lang);
  return { lang };
}

export function setPreferences(patch = {}, dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const idxPath = indexFilePath(dataDir);
  const index = readJsonSafe(idxPath, { recentProjects: [] });
  const prevPrefs = index.preferences || {};
  const nextPrefs = {
    ...prevPrefs,
    lang: patch.lang !== undefined ? normalizeLang(patch.lang) : normalizeLang(prevPrefs.lang),
  };
  atomicWriteJson(idxPath, {
    recentProjects: Array.isArray(index.recentProjects) ? index.recentProjects : [],
    preferences: nextPrefs,
  });
  return nextPrefs;
}

function touchProjectIndex(dataDir, projectRoot, sessionId) {
  const resolvedRoot = path.resolve(projectRoot);
  const idxPath = indexFilePath(dataDir);
  const index = readJsonSafe(idxPath, { recentProjects: [] });
  const list = Array.isArray(index.recentProjects) ? index.recentProjects : [];
  const now = new Date().toISOString();
  const projectName = path.basename(resolvedRoot) || resolvedRoot;
  const cleanSessionId = sessionId && sessionId !== ALL_SESSIONS_ID ? sessionId : null;

  const filtered = list.filter((p) => path.resolve(p.projectRoot) !== resolvedRoot);
  filtered.unshift({
    projectRoot: resolvedRoot,
    projectName,
    lastActiveAt: now,
    activeSessionId: cleanSessionId,
  });

  atomicWriteJson(idxPath, {
    recentProjects: filtered.slice(0, 30),
    preferences: { lang: normalizeLang(index?.preferences?.lang) },
  });
}

function normalizeRelativeFile(projectRoot, filePath, workspaceRoots = []) {
  const resolvedRoot = path.resolve(projectRoot);
  const absPath = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(resolvedRoot, filePath);

  const rel = toPosix(path.relative(resolvedRoot, absPath));
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return { relPath: rel, absPath };
  }

  for (const root of workspaceRoots) {
    const resolvedSec = path.resolve(root);
    if (resolvedSec === resolvedRoot) continue;
    const secRel = toPosix(path.relative(resolvedSec, absPath));
    if (secRel && !secRel.startsWith('..') && !path.isAbsolute(secRel)) {
      return { relPath: `${path.basename(resolvedSec)}/${secRel}`, absPath };
    }
  }
  return null;
}

/**
 * Initialize or activate a session record for `projectRoot`.
 */
export function recordSessionStart(projectRoot, sessionId, dataDirInput, options = {}) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta, existed } = loadProjectMeta(dataDir, resolvedRoot);
  const sid = sessionId && sessionId !== ALL_SESSIONS_ID ? String(sessionId) : meta.activeSessionId || 'default';
  updateMetaForSession(dataDir, resolvedRoot, meta, existed, options.workspacePaths, sid);

  const session = loadOrCreateSession(dataDir, resolvedRoot, sid);
  session.updatedAt = new Date().toISOString();
  saveSession(dataDir, resolvedRoot, session);
  return session;
}

/**
 * Persist a transient Git dirty-file snapshot before running a Shell command for diffing on PostToolUse.
 */
export function saveShellPreSnapshot(projectRoot, sessionId, filesSnapshot = {}, dataDirInput, options = {}) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta, existed } = loadProjectMeta(dataDir, resolvedRoot);
  const sid = sessionId && sessionId !== ALL_SESSIONS_ID ? String(sessionId) : meta.activeSessionId || 'default';
  updateMetaForSession(dataDir, resolvedRoot, meta, existed, options.workspacePaths, sid);

  const session = loadOrCreateSession(dataDir, resolvedRoot, sid);
  session.pendingShellSnapshot = {
    capturedAt: Date.now(),
    files: filesSnapshot && typeof filesSnapshot === 'object' ? filesSnapshot : {},
  };
  session.updatedAt = new Date().toISOString();
  saveSession(dataDir, resolvedRoot, session);
  return session.pendingShellSnapshot;
}

/**
 * Read and clear the pending pre-shell Git snapshot for `sessionId`.
 */
export function consumeShellPreSnapshot(projectRoot, sessionId, dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta } = loadProjectMeta(dataDir, resolvedRoot);
  const sid = sessionId && sessionId !== ALL_SESSIONS_ID ? String(sessionId) : meta.activeSessionId || 'default';
  const session = loadSession(dataDir, resolvedRoot, sid);
  if (!session || !session.pendingShellSnapshot) return null;

  const snap = session.pendingShellSnapshot;
  delete session.pendingShellSnapshot;
  saveSession(dataDir, resolvedRoot, session);
  return snap;
}

/**
 * Collect absolute file paths already attributed to OTHER sessions in the same project.
 */
export function listOtherSessionsTouchedAbsPaths(projectRoot, excludeSessionId, dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  loadProjectMeta(dataDir, resolvedRoot);
  const excludeSid = String(excludeSessionId || 'default');
  const sessions = loadAllSessions(dataDir, resolvedRoot);
  const owned = new Set();
  for (const s of sessions) {
    if (s.sessionId === excludeSid) continue;
    for (const entry of Object.values(s.touchedFiles || {})) {
      if (entry?.absPath) owned.add(path.resolve(entry.absPath));
    }
  }
  return owned;
}

/**
 * Record file modifications under a session, attributing each file to a workspace.
 */
export function recordTouchedFiles(projectRoot, sessionId, files, dataDirInput, options = {}) {
  if (!Array.isArray(files) || files.length === 0) return null;
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta, existed } = loadProjectMeta(dataDir, resolvedRoot);
  const sid = sessionId && sessionId !== ALL_SESSIONS_ID ? String(sessionId) : meta.activeSessionId || 'default';
  const roots = updateMetaForSession(dataDir, resolvedRoot, meta, existed, options.workspacePaths, sid);
  const scan = scanProjectWorkspaces(resolvedRoot, { extraRoots: roots.slice(1) });
  const session = loadOrCreateSession(dataDir, resolvedRoot, sid);
  const now = new Date().toISOString();

  let changed = false;
  for (const item of files) {
    const rawPath = typeof item === 'string' ? item : item?.path;
    if (!rawPath) continue;
    const norm = normalizeRelativeFile(resolvedRoot, rawPath, roots);
    if (!norm) continue;

    const action = typeof item === 'object' && item?.action ? String(item.action) : 'edit';
    const workspaceId = mapFileToWorkspace(resolvedRoot, norm.absPath, scan.workspaces);
    const existing = session.touchedFiles[norm.relPath];
    session.touchedFiles[norm.relPath] = {
      relPath: norm.relPath,
      absPath: norm.absPath,
      workspaceId,
      action,
      touchCount: existing ? existing.touchCount + 1 : 1,
      firstTouchedAt: existing ? existing.firstTouchedAt : now,
      lastTouchedAt: now,
    };
    changed = true;
  }

  if (changed) {
    session.updatedAt = now;
    saveSession(dataDir, resolvedRoot, session);
  }
  return session;
}

function makeTaskId() {
  return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeTaskStatus(status) {
  if (status === 'done' || status === 'in_progress' || status === 'todo') {
    return status;
  }
  return 'todo';
}

/**
 * Sync session summary, tasks, and optional touched files.
 */
export function syncSessionPlan(projectRoot, sessionId, updates = {}, dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta, existed } = loadProjectMeta(dataDir, resolvedRoot);
  const sid = sessionId && sessionId !== ALL_SESSIONS_ID ? String(sessionId) : meta.activeSessionId || 'default';
  updateMetaForSession(dataDir, resolvedRoot, meta, existed, updates.workspacePaths, sid);
  const session = loadOrCreateSession(dataDir, resolvedRoot, sid);
  const now = new Date().toISOString();

  if (typeof updates.summary === 'string') {
    session.summary = updates.summary.trim();
  }
  if (typeof updates.summaryZh === 'string') {
    session.summaryZh = updates.summaryZh.trim();
  }
  if (typeof updates.summaryEn === 'string') {
    session.summaryEn = updates.summaryEn.trim();
  }

  if (Array.isArray(updates.tasks)) {
    const incoming = updates.tasks
      .filter((t) => t && typeof t.title === 'string' && t.title.trim())
      .map((t) => {
        const cleanTitle = t.title.trim();
        const item = {
          id: t.id ? String(t.id) : makeTaskId(),
          title: cleanTitle,
          status: normalizeTaskStatus(t.status),
          workspaces: Array.isArray(t.workspaces)
            ? Array.from(new Set(t.workspaces.map((w) => String(w).trim()).filter(Boolean)))
            : [],
          updatedAt: now,
        };
        if (typeof t.titleZh === 'string' && t.titleZh.trim()) item.titleZh = t.titleZh.trim();
        if (typeof t.titleEn === 'string' && t.titleEn.trim()) item.titleEn = t.titleEn.trim();
        return item;
      });

    if (updates.replaceTasks) {
      session.tasks = incoming;
    } else {
      const byId = new Map(session.tasks.map((t) => [t.id, t]));
      for (const task of incoming) {
        const existingByTitle = !byId.has(task.id)
          ? session.tasks.find((t) => t.title.toLowerCase() === task.title.toLowerCase())
          : null;
        if (existingByTitle) {
          existingByTitle.status = task.status;
          existingByTitle.workspaces = task.workspaces.length ? task.workspaces : existingByTitle.workspaces;
          if (task.titleZh) existingByTitle.titleZh = task.titleZh;
          if (task.titleEn) existingByTitle.titleEn = task.titleEn;
          existingByTitle.updatedAt = now;
        } else if (byId.has(task.id)) {
          const target = byId.get(task.id);
          target.title = task.title;
          target.status = task.status;
          target.workspaces = task.workspaces;
          if (task.titleZh) target.titleZh = task.titleZh;
          if (task.titleEn) target.titleEn = task.titleEn;
          target.updatedAt = now;
        } else {
          session.tasks.push(task);
        }
      }
    }
  }

  session.updatedAt = now;
  saveSession(dataDir, resolvedRoot, session);

  if (Array.isArray(updates.touchedFiles) && updates.touchedFiles.length > 0) {
    recordTouchedFiles(resolvedRoot, session.sessionId, updates.touchedFiles, dataDir);
  }

  return getProjectSnapshot(resolvedRoot, session.sessionId, dataDir);
}

export function addTask(projectRoot, sessionId, title, workspaces = [], status = 'todo', dataDirInput) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return getProjectSnapshot(projectRoot, sessionId, dataDirInput);

  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta, existed } = loadProjectMeta(dataDir, resolvedRoot);
  const isAll = sessionId === ALL_SESSIONS_ID;
  const targetSid = isAll ? meta.activeSessionId || 'default' : sessionId || meta.activeSessionId || 'default';
  updateMetaForSession(dataDir, resolvedRoot, meta, existed, [], targetSid);

  const session = loadOrCreateSession(dataDir, resolvedRoot, targetSid);
  const now = new Date().toISOString();

  session.tasks.push({
    id: makeTaskId(),
    title: cleanTitle,
    status: normalizeTaskStatus(status),
    workspaces: Array.isArray(workspaces)
      ? Array.from(new Set(workspaces.map((w) => String(w).trim()).filter(Boolean)))
      : [],
    updatedAt: now,
  });
  session.manualTaskEditAt = Date.now();
  session.updatedAt = now;
  saveSession(dataDir, resolvedRoot, session);
  return getProjectSnapshot(resolvedRoot, isAll ? ALL_SESSIONS_ID : targetSid, dataDir);
}

function findSessionOwningTask(dataDir, resolvedRoot, taskId, hintedSessionId) {
  if (hintedSessionId && hintedSessionId !== ALL_SESSIONS_ID) {
    const hinted = loadSession(dataDir, resolvedRoot, hintedSessionId);
    if (hinted && hinted.tasks.some((t) => t.id === taskId)) return hinted;
  }
  const all = loadAllSessions(dataDir, resolvedRoot);
  return all.find((s) => Array.isArray(s.tasks) && s.tasks.some((t) => t.id === taskId)) || null;
}

export function toggleTaskStatus(projectRoot, sessionId, taskId, nextStatus, dataDirInput, options = {}) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta } = loadProjectMeta(dataDir, resolvedRoot);
  const isAll = sessionId === ALL_SESSIONS_ID;
  const targetSid = isAll
    ? options.targetSessionId || meta.activeSessionId || 'default'
    : sessionId || meta.activeSessionId || 'default';

  const session = isAll
    ? findSessionOwningTask(dataDir, resolvedRoot, taskId, options.targetSessionId)
    : loadSession(dataDir, resolvedRoot, targetSid);

  if (session) {
    const task = session.tasks.find((t) => t.id === taskId);
    if (task) {
      if (nextStatus) {
        task.status = normalizeTaskStatus(nextStatus);
      } else {
        task.status = task.status === 'done' ? 'todo' : task.status === 'todo' ? 'in_progress' : 'done';
      }
      task.updatedAt = new Date().toISOString();
      session.manualTaskEditAt = Date.now();
      session.updatedAt = task.updatedAt;
      saveSession(dataDir, resolvedRoot, session);
    }
  }
  return getProjectSnapshot(resolvedRoot, isAll ? ALL_SESSIONS_ID : targetSid, dataDir);
}

export function deleteTask(projectRoot, sessionId, taskId, dataDirInput, options = {}) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta } = loadProjectMeta(dataDir, resolvedRoot);
  const isAll = sessionId === ALL_SESSIONS_ID;
  const targetSid = isAll
    ? options.targetSessionId || meta.activeSessionId || 'default'
    : sessionId || meta.activeSessionId || 'default';

  const session = isAll
    ? findSessionOwningTask(dataDir, resolvedRoot, taskId, options.targetSessionId)
    : loadSession(dataDir, resolvedRoot, targetSid);

  if (session) {
    session.tasks = session.tasks.filter((t) => t.id !== taskId);
    session.manualTaskEditAt = Date.now();
    session.updatedAt = new Date().toISOString();
    saveSession(dataDir, resolvedRoot, session);
  }
  return getProjectSnapshot(resolvedRoot, isAll ? ALL_SESSIONS_ID : targetSid, dataDir);
}

export function completeAllTasks(projectRoot, sessionId, dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta } = loadProjectMeta(dataDir, resolvedRoot);
  const isAll = sessionId === ALL_SESSIONS_ID;
  const now = new Date().toISOString();

  if (isAll) {
    for (const s of loadAllSessions(dataDir, resolvedRoot)) {
      if (!Array.isArray(s.tasks) || s.tasks.length === 0) continue;
      s.tasks = s.tasks.map((t) => ({ ...t, status: 'done', updatedAt: now }));
      s.manualTaskEditAt = Date.now();
      s.updatedAt = now;
      saveSession(dataDir, resolvedRoot, s);
    }
    return getProjectSnapshot(resolvedRoot, ALL_SESSIONS_ID, dataDir);
  }

  const targetSid = sessionId || meta.activeSessionId || 'default';
  const session = loadOrCreateSession(dataDir, resolvedRoot, targetSid);
  session.tasks = (session.tasks || []).map((t) => ({
    ...t,
    status: 'done',
    updatedAt: now,
  }));
  session.manualTaskEditAt = Date.now();
  session.updatedAt = now;
  saveSession(dataDir, resolvedRoot, session);
  return getProjectSnapshot(resolvedRoot, targetSid, dataDir);
}

export function listRecentProjects(dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const index = readJsonSafe(indexFilePath(dataDir), { recentProjects: [] });
  return Array.isArray(index.recentProjects) ? index.recentProjects : [];
}

export function isPluginInstallDir(dirPath) {
  const resolved = path.resolve(dirPath);
  const pluginRoot = process.env.PLUGIN_ROOT ? path.resolve(process.env.PLUGIN_ROOT) : null;
  if (pluginRoot && (resolved === pluginRoot || resolved.startsWith(pluginRoot + path.sep))) {
    return true;
  }
  const normalized = toPosix(resolved);
  return normalized.includes('/.gemini/config/plugins/') || normalized.includes('/.codex/plugins/');
}

export function resolveDefaultProject(dataDirInput) {
  const recent = listRecentProjects(dataDirInput);
  for (const item of recent) {
    if (item?.projectRoot && fs.existsSync(item.projectRoot)) {
      return item.projectRoot;
    }
  }
  const cwd = process.cwd();
  if (cwd && fs.existsSync(cwd) && !isPluginInstallDir(cwd)) {
    return cwd;
  }
  return null;
}

/**
 * Backfill prior steps, focus, and edited files for already-running sessions from local logs.
 * Only stores numeric mtimeMs and structured file/task items; never stores transcript paths.
 */
export function backfillSessionFromTranscript(
  projectRoot,
  sessionId,
  explicitTranscriptPath,
  dataDirInput,
  options = {},
) {
  if (!projectRoot || !sessionId || sessionId === 'default' || sessionId === ALL_SESSIONS_ID) return false;
  const transcriptPath = resolveSessionTranscriptPath(sessionId, explicitTranscriptPath);
  if (!transcriptPath) return false;

  const force = Boolean(options?.force);
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { meta, existed } = loadProjectMeta(dataDir, resolvedRoot);
  const roots = updateMetaForSession(dataDir, resolvedRoot, meta, existed, options.workspacePaths, sessionId);
  const existingSession = loadSession(dataDir, resolvedRoot, sessionId);
  const lastSyncedMtimeMs = existingSession?.lastSyncedMtimeMs || 0;

  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    return false;
  }
  if (!force && stat.mtimeMs <= lastSyncedMtimeMs) {
    return false;
  }

  const activity = extractStructuredSessionActivity(transcriptPath, resolvedRoot, roots.slice(1));
  if (!activity) return false;

  const session = existingSession || createEmptySession(sessionId);
  const now = new Date().toISOString();
  const scan = scanProjectWorkspaces(resolvedRoot, { extraRoots: roots.slice(1) });

  for (const item of activity.files) {
    const norm = normalizeRelativeFile(resolvedRoot, item.path, roots);
    if (!norm) continue;
    const workspaceId = mapFileToWorkspace(resolvedRoot, norm.absPath, scan.workspaces);
    const existing = session.touchedFiles[norm.relPath];
    if (!existing) {
      session.touchedFiles[norm.relPath] = {
        relPath: norm.relPath,
        absPath: norm.absPath,
        workspaceId,
        action: item.action || 'edit',
        touchCount: 1,
        firstTouchedAt: now,
        lastTouchedAt: now,
      };
    }
  }

  if (activity.focus) {
    session.summary = activity.focus;
  }
  if (activity.runState) {
    session.runState = activity.runState;
  }

  const manualEditAt = session.manualTaskEditAt || 0;
  if (
    Array.isArray(activity.tasks) &&
    activity.tasks.length > 0 &&
    (activity.mtimeMs > manualEditAt || session.tasks.length === 0)
  ) {
    session.tasks = activity.tasks.map((t) => ({
      id: makeTaskId(),
      title: t.title,
      status: normalizeTaskStatus(t.status),
      workspaces: Array.isArray(t.workspaces) ? t.workspaces : [],
      updatedAt: now,
    }));
  }

  session.lastSyncedMtimeMs = activity.mtimeMs;
  session.updatedAt = now;
  saveSession(dataDir, resolvedRoot, session);
  return true;
}

function localizeTaskList(rawTasks = [], ownerSessionId = null) {
  return rawTasks.map((t) => {
    const baseTitle = String(t.title || '').trim();
    const titleZh = t.titleZh || (hasChinese(baseTitle) ? baseTitle : localizeEngineeringText(baseTitle, 'zh'));
    const titleEn = t.titleEn || baseTitle;
    return {
      ...t,
      ...(ownerSessionId && !t.sessionId ? { sessionId: ownerSessionId } : {}),
      title: baseTitle,
      titleZh,
      titleEn,
    };
  });
}

/**
 * Build the combined workspace + current-session (or all-sessions) change + task snapshot.
 */
export function getProjectSnapshot(projectRoot, sessionId, dataDirInput, options = {}) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const preLoaded = loadProjectMeta(dataDir, resolvedRoot);
  const meta = preLoaded.meta;
  const effectiveSessionId =
    sessionId === ALL_SESSIONS_ID ? ALL_SESSIONS_ID : sessionId || meta.activeSessionId || 'default';
  const roots = mergeWorkspaceRoots(meta, resolvedRoot, options.workspacePaths);
  if (Array.isArray(options.workspacePaths) && options.workspacePaths.length > 0) {
    saveProjectMeta(dataDir, resolvedRoot, meta, false);
  }

  if (effectiveSessionId === ALL_SESSIONS_ID) {
    const existingList = loadAllSessions(dataDir, resolvedRoot)
      .filter((s) => s.sessionId && s.sessionId !== 'default')
      .slice(0, 5);
    for (const s of existingList) {
      backfillSessionFromTranscript(resolvedRoot, s.sessionId, null, dataDir, {
        ...options,
        workspacePaths: roots,
      });
    }
  } else {
    backfillSessionFromTranscript(resolvedRoot, effectiveSessionId, null, dataDir, {
      ...options,
      workspacePaths: roots,
    });
  }

  const finalMeta = loadProjectMeta(dataDir, resolvedRoot).meta;
  const finalRoots = mergeWorkspaceRoots(finalMeta, resolvedRoot, options.workspacePaths);
  const scan = scanProjectWorkspaces(resolvedRoot, { extraRoots: finalRoots.slice(1) });
  const allSessions = loadAllSessions(dataDir, resolvedRoot);

  let activeRecord;
  let mergedFilesList = [];
  let tasks = [];

  if (effectiveSessionId === ALL_SESSIONS_ID) {
    const mergedByKey = new Map();
    const mergedTasks = [];

    for (const s of allSessions) {
      for (const entry of Object.values(s.touchedFiles || {})) {
        const key = entry.absPath || entry.relPath;
        const prev = mergedByKey.get(key);
        if (!prev) {
          mergedByKey.set(key, {
            ...entry,
            sessionIds: [s.sessionId],
          });
        } else {
          const latest =
            String(entry.lastTouchedAt || '') >= String(prev.lastTouchedAt || '') ? entry : prev;
          const earliestFirst =
            String(entry.firstTouchedAt || '') <= String(prev.firstTouchedAt || '')
              ? entry.firstTouchedAt
              : prev.firstTouchedAt;
          mergedByKey.set(key, {
            ...latest,
            firstTouchedAt: earliestFirst || latest.firstTouchedAt,
            touchCount: (prev.touchCount || 0) + (entry.touchCount || 0),
            sessionIds: Array.from(new Set([...(prev.sessionIds || []), s.sessionId])),
          });
        }
      }
      mergedTasks.push(...localizeTaskList(Array.isArray(s.tasks) ? s.tasks : [], s.sessionId));
    }

    mergedFilesList = Array.from(mergedByKey.values());
    tasks = mergedTasks;

    const runningCount = allSessions.filter(
      (s) => (s.runState || (s.sessionId === 'default' ? 'idle' : 'running')) === 'running',
    ).length;
    const completedCount = allSessions.filter((s) => s.runState === 'completed').length;
    const aggState = runningCount > 0 ? 'running' : completedCount > 0 ? 'completed' : 'idle';
    const summaryZh =
      allSessions.length === 0
        ? '暂无会话记录'
        : `${runningCount} 个会话运行中 · 共 ${allSessions.length} 个会话`;
    const summaryEn =
      allSessions.length === 0
        ? 'No recorded sessions yet'
        : `${runningCount} running · ${allSessions.length} session${allSessions.length === 1 ? '' : 's'}`;

    activeRecord = {
      sessionId: ALL_SESSIONS_ID,
      startedAt: allSessions.length > 0 ? allSessions[allSessions.length - 1].startedAt : null,
      updatedAt: allSessions.length > 0 ? allSessions[0].updatedAt : null,
      runState: aggState,
      summary: summaryEn,
      summaryZh,
      summaryEn,
    };
  } else {
    const single = loadSession(dataDir, resolvedRoot, effectiveSessionId) || {
      sessionId: effectiveSessionId,
      startedAt: null,
      updatedAt: null,
      summary: '',
      touchedFiles: {},
      tasks: [],
    };
    activeRecord = single;
    mergedFilesList = Object.values(single.touchedFiles || {});
    tasks = localizeTaskList(Array.isArray(single.tasks) ? single.tasks : []);
  }

  // Re-map touched files against current workspace layout
  const filesByWorkspace = new Map();
  for (const ws of scan.workspaces) {
    filesByWorkspace.set(ws.id, []);
  }

  for (const entry of mergedFilesList) {
    const wsId = mapFileToWorkspace(resolvedRoot, entry.absPath || entry.relPath, scan.workspaces);
    const list = filesByWorkspace.get(wsId) || [];
    list.push({
      ...entry,
      workspaceId: wsId,
    });
    filesByWorkspace.set(wsId, list);
  }

  const workspaces = scan.workspaces.map((ws) => {
    const sessionFiles = (filesByWorkspace.get(ws.id) || []).sort((a, b) =>
      String(b.lastTouchedAt || '').localeCompare(String(a.lastTouchedAt || '')),
    );
    const linkedTasks = tasks.filter((t) => Array.isArray(t.workspaces) && t.workspaces.includes(ws.id));
    return {
      ...ws,
      touchedInSession: sessionFiles.length > 0,
      sessionFileCount: sessionFiles.length,
      sessionFiles,
      linkedTasks,
    };
  });

  // Sort: touched in session first, then pinned, then dirty, then mount order / relPath
  workspaces.sort((a, b) => {
    if (a.touchedInSession !== b.touchedInSession) return a.touchedInSession ? -1 : 1;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if ((a.git.dirtyCount > 0) !== (b.git.dirtyCount > 0)) return a.git.dirtyCount > 0 ? -1 : 1;
    if (Number.isInteger(a.mountOrder) && Number.isInteger(b.mountOrder)) {
      return a.mountOrder - b.mountOrder;
    }
    if (a.id === '.' && b.id !== '.') return 1;
    if (b.id === '.' && a.id !== '.') return -1;
    return a.relPath.localeCompare(b.relPath);
  });

  const touchedWorkspaces = workspaces.filter((w) => w.touchedInSession);
  const dirtyWorkspaces = workspaces.filter((w) => w.git.dirtyCount > 0);
  const doneTasks = tasks.filter((t) => t.status === 'done').length;

  touchProjectIndex(
    dataDir,
    resolvedRoot,
    effectiveSessionId === ALL_SESSIONS_ID ? finalMeta.activeSessionId : effectiveSessionId,
  );

  const sessions = allSessions.map((s) => {
    const sTasks = Array.isArray(s.tasks) ? s.tasks : [];
    const sRawSummary = s.summary || '';
    return {
      sessionId: s.sessionId,
      startedAt: s.startedAt || null,
      updatedAt: s.updatedAt || null,
      runState: s.runState || (s.sessionId === 'default' ? 'idle' : 'running'),
      touchedFileCount: Object.keys(s.touchedFiles || {}).length,
      taskCount: sTasks.length,
      doneTaskCount: sTasks.filter((t) => t.status === 'done').length,
      summary: sRawSummary,
      summaryZh: s.summaryZh || (hasChinese(sRawSummary) ? sRawSummary : localizeEngineeringText(sRawSummary, 'zh')),
      summaryEn: s.summaryEn || sRawSummary,
    };
  });

  if (effectiveSessionId !== ALL_SESSIONS_ID && !sessions.some((s) => s.sessionId === effectiveSessionId)) {
    sessions.unshift({
      sessionId: effectiveSessionId,
      startedAt: activeRecord.startedAt,
      updatedAt: activeRecord.updatedAt,
      runState: activeRecord.runState || (effectiveSessionId === 'default' ? 'idle' : 'running'),
      touchedFileCount: mergedFilesList.length,
      taskCount: tasks.length,
      doneTaskCount: doneTasks,
      summary: activeRecord.summary || '',
      summaryZh: '',
      summaryEn: '',
    });
  }

  const activeSessions = sessions.filter((s) => s.runState === 'running').length;
  const prefs = getPreferences(dataDir);
  const rawSummary = activeRecord.summary || '';
  const summaryZh =
    activeRecord.summaryZh || (hasChinese(rawSummary) ? rawSummary : localizeEngineeringText(rawSummary, 'zh'));
  const summaryEn = activeRecord.summaryEn || rawSummary;

  return {
    lang: prefs.lang,
    syncedAt: new Date().toISOString(),
    projectRoot: scan.projectRoot,
    workspaceRoots: scan.workspaceRoots,
    displayPath: scan.displayPath,
    projectName: scan.projectName,
    generatedAt: scan.generatedAt,
    configPath: scan.configPath,
    hasConfigFile: scan.hasConfigFile,
    session: {
      sessionId: effectiveSessionId,
      startedAt: activeRecord.startedAt,
      updatedAt: activeRecord.updatedAt,
      runState: activeRecord.runState || (effectiveSessionId === 'default' ? 'idle' : 'running'),
      summary: rawSummary,
      summaryZh,
      summaryEn,
      touchedFileCount: mergedFilesList.length,
      tasks,
    },
    sessions,
    counts: {
      totalWorkspaces: workspaces.length,
      touchedWorkspaces: touchedWorkspaces.length,
      dirtyWorkspaces: dirtyWorkspaces.length,
      totalTasks: tasks.length,
      doneTasks,
      activeSessions,
      totalSessions: sessions.length,
    },
    workspaces,
    recentProjects: listRecentProjects(dataDir),
  };
}
