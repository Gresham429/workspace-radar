import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expandUserPath } from './config.mjs';
import { mapFileToWorkspace, scanProjectWorkspaces } from './scanner.mjs';
import { hasChinese, localizeEngineeringText } from './i18n.mjs';
import { extractStructuredSessionActivity, resolveSessionTranscriptPath } from './session-sync.mjs';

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

function loadProjectState(dataDir, projectRoot) {
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  return readJsonSafe(projectFilePath(dataDir, resolvedRoot), {
    projectRoot: resolvedRoot,
    workspaceRoots: [resolvedRoot],
    excludedWorkspaceRoots: [],
    activeSessionId: null,
    sessions: {},
  });
}

function mergeWorkspaceRoots(state, projectRoot, incomingRoots = []) {
  const resolvedPrimary = path.resolve(expandUserPath(projectRoot));
  const excludedSet = new Set(
    (Array.isArray(state.excludedWorkspaceRoots) ? state.excludedWorkspaceRoots : [])
      .filter((r) => typeof r === 'string' && r.trim())
      .map((r) => path.resolve(expandUserPath(r)))
      .filter((r) => r !== resolvedPrimary),
  );
  const candidates = [
    resolvedPrimary,
    ...(Array.isArray(state.workspaceRoots) ? state.workspaceRoots : []),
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
  state.workspaceRoots = merged.length > 0 ? merged : [resolvedPrimary];
  return state.workspaceRoots;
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
  const state = loadProjectState(dataDir, resolvedRoot);
  state.excludedWorkspaceRoots = (Array.isArray(state.excludedWorkspaceRoots) ? state.excludedWorkspaceRoots : []).filter(
    (r) => path.resolve(expandUserPath(r)) !== target,
  );
  const current = Array.isArray(state.workspaceRoots) ? state.workspaceRoots : [resolvedRoot];
  state.workspaceRoots = Array.from(new Set([...current.map((r) => path.resolve(expandUserPath(r))), target]));
  saveProjectState(dataDir, resolvedRoot, state);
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
  const state = loadProjectState(dataDir, resolvedRoot);
  state.workspaceRoots = (Array.isArray(state.workspaceRoots) ? state.workspaceRoots : [resolvedRoot])
    .map((r) => path.resolve(expandUserPath(r)))
    .filter((r) => r !== target);
  if (!state.workspaceRoots.includes(resolvedRoot)) {
    state.workspaceRoots.unshift(resolvedRoot);
  }
  const excluded = Array.isArray(state.excludedWorkspaceRoots) ? state.excludedWorkspaceRoots : [];
  state.excludedWorkspaceRoots = Array.from(new Set([...excluded.map((r) => path.resolve(expandUserPath(r))), target]));
  saveProjectState(dataDir, resolvedRoot, state);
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

  const filtered = list.filter((p) => path.resolve(p.projectRoot) !== resolvedRoot);
  filtered.unshift({
    projectRoot: resolvedRoot,
    projectName,
    lastActiveAt: now,
    activeSessionId: sessionId || null,
  });

  atomicWriteJson(idxPath, {
    recentProjects: filtered.slice(0, 30),
    preferences: { lang: normalizeLang(index?.preferences?.lang) },
  });
}

function saveProjectState(dataDir, projectRoot, state) {
  atomicWriteJson(projectFilePath(dataDir, projectRoot), state);
  touchProjectIndex(dataDir, projectRoot, state.activeSessionId);
}

function ensureSession(state, sessionId) {
  const sid = sessionId || state.activeSessionId || 'default';
  const now = new Date().toISOString();
  if (!state.sessions[sid]) {
    state.sessions[sid] = {
      sessionId: sid,
      startedAt: now,
      updatedAt: now,
      summary: '',
      touchedFiles: {},
      tasks: [],
    };
  }
  state.activeSessionId = sid;
  return state.sessions[sid];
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
  const resolvedRoot = path.resolve(projectRoot);
  const state = loadProjectState(dataDir, resolvedRoot);
  mergeWorkspaceRoots(state, resolvedRoot, options.workspacePaths);
  const session = ensureSession(state, sessionId);
  session.updatedAt = new Date().toISOString();
  saveProjectState(dataDir, resolvedRoot, state);
  return session;
}

/**
 * Record file modifications under a session, attributing each file to a workspace.
 */
export function recordTouchedFiles(projectRoot, sessionId, files, dataDirInput, options = {}) {
  if (!Array.isArray(files) || files.length === 0) return null;
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(projectRoot);
  const state = loadProjectState(dataDir, resolvedRoot);
  const roots = mergeWorkspaceRoots(state, resolvedRoot, options.workspacePaths);
  const scan = scanProjectWorkspaces(resolvedRoot, { extraRoots: roots.slice(1) });
  const session = ensureSession(state, sessionId);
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
    saveProjectState(dataDir, resolvedRoot, state);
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
  const state = loadProjectState(dataDir, resolvedRoot);
  if (Array.isArray(updates.workspacePaths) && updates.workspacePaths.length > 0) {
    mergeWorkspaceRoots(state, resolvedRoot, updates.workspacePaths);
  }
  const session = ensureSession(state, sessionId);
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
  saveProjectState(dataDir, resolvedRoot, state);

  if (Array.isArray(updates.touchedFiles) && updates.touchedFiles.length > 0) {
    recordTouchedFiles(resolvedRoot, session.sessionId, updates.touchedFiles, dataDir);
  }

  return getProjectSnapshot(resolvedRoot, session.sessionId, dataDir);
}

export function addTask(projectRoot, sessionId, title, workspaces = [], status = 'todo', dataDirInput) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return getProjectSnapshot(projectRoot, sessionId, dataDirInput);

  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(projectRoot);
  const state = loadProjectState(dataDir, resolvedRoot);
  const session = ensureSession(state, sessionId);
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
  saveProjectState(dataDir, resolvedRoot, state);
  return getProjectSnapshot(resolvedRoot, session.sessionId, dataDir);
}

export function toggleTaskStatus(projectRoot, sessionId, taskId, nextStatus, dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(projectRoot);
  const state = loadProjectState(dataDir, resolvedRoot);
  const session = ensureSession(state, sessionId);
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
    saveProjectState(dataDir, resolvedRoot, state);
  }
  return getProjectSnapshot(resolvedRoot, session.sessionId, dataDir);
}

export function deleteTask(projectRoot, sessionId, taskId, dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(projectRoot);
  const state = loadProjectState(dataDir, resolvedRoot);
  const session = ensureSession(state, sessionId);
  session.tasks = session.tasks.filter((t) => t.id !== taskId);
  session.manualTaskEditAt = Date.now();
  session.updatedAt = new Date().toISOString();
  saveProjectState(dataDir, resolvedRoot, state);
  return getProjectSnapshot(resolvedRoot, session.sessionId, dataDir);
}

export function completeAllTasks(projectRoot, sessionId, dataDirInput) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(projectRoot);
  const state = loadProjectState(dataDir, resolvedRoot);
  const session = ensureSession(state, sessionId);
  const now = new Date().toISOString();
  session.tasks = (session.tasks || []).map((t) => ({
    ...t,
    status: 'done',
    updatedAt: now,
  }));
  session.manualTaskEditAt = Date.now();
  session.updatedAt = now;
  saveProjectState(dataDir, resolvedRoot, state);
  return getProjectSnapshot(resolvedRoot, session.sessionId, dataDir);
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
  if (!projectRoot || !sessionId || sessionId === 'default') return false;
  const transcriptPath = resolveSessionTranscriptPath(sessionId, explicitTranscriptPath);
  if (!transcriptPath) return false;

  const force = Boolean(options?.force);
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(projectRoot);
  const state = loadProjectState(dataDir, resolvedRoot);
  const roots = mergeWorkspaceRoots(state, resolvedRoot, options.workspacePaths);
  const existingSession = state.sessions[sessionId];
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

  const session = ensureSession(state, sessionId);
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
  saveProjectState(dataDir, resolvedRoot, state);
  return true;
}

/**
 * Build the combined workspace + current-session change + task snapshot.
 */
export function getProjectSnapshot(projectRoot, sessionId, dataDirInput, options = {}) {
  const dataDir = resolveDataDir(dataDirInput);
  const resolvedRoot = path.resolve(projectRoot);
  const preState = loadProjectState(dataDir, resolvedRoot);
  const effectiveSessionId = sessionId || preState.activeSessionId || 'default';
  const mergedPreRoots = mergeWorkspaceRoots(preState, resolvedRoot, options.workspacePaths);
  if (Array.isArray(options.workspacePaths) && options.workspacePaths.length > 0) {
    saveProjectState(dataDir, resolvedRoot, preState);
  }

  backfillSessionFromTranscript(resolvedRoot, effectiveSessionId, null, dataDir, {
    ...options,
    workspacePaths: mergedPreRoots,
  });

  const state = loadProjectState(dataDir, resolvedRoot);
  const roots = mergeWorkspaceRoots(state, resolvedRoot, options.workspacePaths);
  const scan = scanProjectWorkspaces(resolvedRoot, { extraRoots: roots.slice(1) });
  const session = state.sessions[effectiveSessionId] || {
    sessionId: effectiveSessionId,
    startedAt: null,
    updatedAt: null,
    summary: '',
    touchedFiles: {},
    tasks: [],
  };

  // Re-map touched files against current workspace layout
  const filesByWorkspace = new Map();
  for (const ws of scan.workspaces) {
    filesByWorkspace.set(ws.id, []);
  }

  for (const entry of Object.values(session.touchedFiles || {})) {
    const wsId = mapFileToWorkspace(resolvedRoot, entry.absPath || entry.relPath, scan.workspaces);
    const list = filesByWorkspace.get(wsId) || [];
    list.push({
      ...entry,
      workspaceId: wsId,
    });
    filesByWorkspace.set(wsId, list);
  }

  const rawTasks = Array.isArray(session.tasks) ? session.tasks : [];
  const tasks = rawTasks.map((t) => {
    const baseTitle = String(t.title || '').trim();
    const titleZh = t.titleZh || (hasChinese(baseTitle) ? baseTitle : localizeEngineeringText(baseTitle, 'zh'));
    const titleEn = t.titleEn || baseTitle;
    return {
      ...t,
      title: baseTitle,
      titleZh,
      titleEn,
    };
  });

  const workspaces = scan.workspaces.map((ws) => {
    const sessionFiles = (filesByWorkspace.get(ws.id) || []).sort((a, b) =>
      b.lastTouchedAt.localeCompare(a.lastTouchedAt),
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

  // Register this project in recent list if not already present
  touchProjectIndex(dataDir, resolvedRoot, effectiveSessionId);

  const sessions = Object.values(state.sessions || {})
    .map((s) => ({
      sessionId: s.sessionId,
      startedAt: s.startedAt || null,
      updatedAt: s.updatedAt || null,
      touchedFileCount: Object.keys(s.touchedFiles || {}).length,
      taskCount: Array.isArray(s.tasks) ? s.tasks.length : 0,
    }))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

  if (!sessions.some((s) => s.sessionId === effectiveSessionId)) {
    sessions.unshift({
      sessionId: effectiveSessionId,
      startedAt: session.startedAt,
      updatedAt: session.updatedAt,
      touchedFileCount: Object.keys(session.touchedFiles || {}).length,
      taskCount: tasks.length,
    });
  }

  const prefs = getPreferences(dataDir);
  const rawSummary = session.summary || '';
  const summaryZh = session.summaryZh || (hasChinese(rawSummary) ? rawSummary : localizeEngineeringText(rawSummary, 'zh'));
  const summaryEn = session.summaryEn || rawSummary;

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
      startedAt: session.startedAt,
      updatedAt: session.updatedAt,
      runState: session.runState || (effectiveSessionId === 'default' ? 'idle' : 'running'),
      summary: rawSummary,
      summaryZh,
      summaryEn,
      touchedFileCount: Object.keys(session.touchedFiles || {}).length,
      tasks,
    },
    sessions,
    counts: {
      totalWorkspaces: workspaces.length,
      touchedWorkspaces: touchedWorkspaces.length,
      dirtyWorkspaces: dirtyWorkspaces.length,
      totalTasks: tasks.length,
      doneTasks,
    },
    workspaces,
    recentProjects: listRecentProjects(dataDir),
  };
}
