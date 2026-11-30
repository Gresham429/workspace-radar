import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  extractFilePathsFromArgs,
  extractFocusFromArgs,
  extractTasksFromArgs,
  FOCUS_TOOLS,
  STEP_TOOLS,
} from './session-sync.mjs';
import {
  backfillSessionFromTranscript,
  consumeShellPreSnapshot,
  isPluginInstallDir,
  listOtherSessionsTouchedAbsPaths,
  recordSessionStart,
  recordTouchedFiles,
  saveShellPreSnapshot,
  syncSessionPlan,
} from './tracker.mjs';

const SHELL_TOOLS = new Set(['run_command', 'bash', 'shell', 'exec_command']);

function findGitTopLevel(dirPath) {
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: dirPath,
      encoding: 'utf8',
      timeout: 1200,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const top = out.trim();
    return top && fs.existsSync(top) ? top : null;
  } catch {
    return null;
  }
}

function findNearestExistingDir(filePath) {
  let cur = path.dirname(path.resolve(filePath));
  while (cur && cur !== path.dirname(cur)) {
    if (fs.existsSync(cur) && fs.statSync(cur).isDirectory()) {
      return cur;
    }
    cur = path.dirname(cur);
  }
  return null;
}

function resolveWorkspacePaths(payload) {
  const candidates = [
    ...(Array.isArray(payload.workspacePaths) ? payload.workspacePaths : []),
    ...(Array.isArray(payload.workspace_paths) ? payload.workspace_paths : []),
  ].filter((p) => typeof p === 'string' && p.trim());

  const resolvedList = [];
  const seen = new Set();
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (seen.has(resolved)) continue;
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory() && !isPluginInstallDir(resolved)) {
      seen.add(resolved);
      resolvedList.push(resolved);
    }
  }
  return resolvedList;
}

function resolveProjectRoot(payload, extractedFiles = []) {
  const workspacePaths = resolveWorkspacePaths(payload);
  if (workspacePaths.length > 0) {
    return workspacePaths[0];
  }

  if (typeof payload.cwd === 'string' && payload.cwd.trim()) {
    const resolved = path.resolve(payload.cwd);
    if (fs.existsSync(resolved) && !isPluginInstallDir(resolved)) {
      return resolved;
    }
  }

  for (const item of extractedFiles) {
    const rawPath = typeof item === 'string' ? item : item?.path;
    if (!rawPath || !path.isAbsolute(rawPath)) continue;
    const existingDir = findNearestExistingDir(rawPath);
    if (!existingDir || isPluginInstallDir(existingDir)) continue;
    const gitTop = findGitTopLevel(existingDir);
    if (gitTop && !isPluginInstallDir(gitTop)) {
      return gitTop;
    }
    return existingDir;
  }

  return null;
}

/**
 * Normalize Antigravity (camelCase) and Codex/Claude (snake_case) hook payloads.
 * Deliberately ignores prompt text, model names, and transcript paths for storage.
 */
export function normalizeHookPayload(raw = {}) {
  const eventName = raw.hookEventName || raw.hook_event_name || '';
  const sessionId = raw.conversationId || raw.session_id || raw.sessionId || 'default';
  const toolName = String(raw.toolCall?.name || raw.tool_name || '').trim();
  const toolArgs = raw.toolCall?.args || raw.tool_input || {};

  return {
    eventName,
    sessionId: String(sessionId),
    toolName,
    toolArgs: typeof toolArgs === 'object' && toolArgs !== null ? toolArgs : {},
    rawPayload: raw,
  };
}

function collectModifiedEntriesFromGit(rootPath) {
  try {
    const out = execFileSync('git', ['status', '--porcelain=v1', '-uall'], {
      cwd: rootPath,
      encoding: 'utf8',
      timeout: 1200,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const entries = {};
    for (const line of out.split(/\r?\n/)) {
      if (!line || line.length < 4) continue;
      const xy = line.slice(0, 2);
      let filePart = line.slice(3).trim();
      if (filePart.includes(' -> ')) {
        filePart = filePart.split(' -> ').pop().trim();
      }
      if (filePart.startsWith('"') && filePart.endsWith('"')) {
        filePart = filePart.slice(1, -1);
      }
      if (!filePart) continue;
      const absPath = path.resolve(rootPath, filePart);
      let mtimeMs = 0;
      try {
        mtimeMs = fs.statSync(absPath).mtimeMs;
      } catch {
        mtimeMs = 0;
      }
      entries[absPath] = { status: xy, mtimeMs };
    }
    return entries;
  } catch {
    return {};
  }
}

function captureGitDirtySnapshot(roots) {
  const combined = {};
  for (const root of roots) {
    if (!root || !fs.existsSync(root)) continue;
    Object.assign(combined, collectModifiedEntriesFromGit(root));
  }
  return combined;
}

function diffGitSnapshots(beforeMap = {}, afterMap = {}) {
  const changed = [];
  for (const [absPath, afterInfo] of Object.entries(afterMap)) {
    const prev = beforeMap[absPath];
    if (!prev || prev.status !== afterInfo.status || prev.mtimeMs !== afterInfo.mtimeMs) {
      changed.push({ path: absPath, action: 'shell' });
    }
  }
  return changed;
}

/**
 * Process a single hook payload and update session tracking state.
 */
export function handleHookEvent(rawPayload, dataDirInput) {
  const normalized = normalizeHookPayload(rawPayload);
  const workspacePaths = resolveWorkspacePaths(normalized.rawPayload);

  if (normalized.eventName === 'SessionStart' || normalized.eventName === 'PreInvocation' || normalized.eventName === 'Stop') {
    const projectRoot = resolveProjectRoot(normalized.rawPayload);
    if (!projectRoot) {
      return { handled: false };
    }
    recordSessionStart(projectRoot, normalized.sessionId, dataDirInput, { workspacePaths });
    backfillSessionFromTranscript(
      projectRoot,
      normalized.sessionId,
      normalized.rawPayload.transcriptPath,
      dataDirInput,
      { force: normalized.eventName === 'Stop', workspacePaths },
    );
    return { handled: true, eventName: normalized.eventName };
  }

  if (normalized.eventName === 'PreToolUse') {
    const lowerName = normalized.toolName.toLowerCase();
    if (!SHELL_TOOLS.has(lowerName)) {
      return { handled: false };
    }
    const projectRoot = resolveProjectRoot(normalized.rawPayload);
    if (!projectRoot) {
      return { handled: false };
    }
    const roots = workspacePaths.length > 0 ? workspacePaths : [projectRoot];
    const snapshot = captureGitDirtySnapshot(roots);
    saveShellPreSnapshot(projectRoot, normalized.sessionId, snapshot, dataDirInput, { workspacePaths });
    return { handled: true, eventName: 'PreToolUse', fileCount: Object.keys(snapshot).length };
  }

  if (normalized.eventName === 'PostToolUse') {
    const lowerName = normalized.toolName.toLowerCase();
    const initialRoot = resolveProjectRoot(normalized.rawPayload);

    if (STEP_TOOLS.has(lowerName)) {
      if (!initialRoot) return { handled: false };
      const tasks = extractTasksFromArgs(normalized.toolArgs, initialRoot);
      if (tasks) {
        syncSessionPlan(initialRoot, normalized.sessionId, { tasks, replaceTasks: true, workspacePaths }, dataDirInput);
        return { handled: true, eventName: 'PostToolUse', taskCount: tasks.length };
      }
      return { handled: false };
    }

    if (FOCUS_TOOLS.has(lowerName)) {
      if (!initialRoot) return { handled: false };
      const focus = extractFocusFromArgs(normalized.toolArgs);
      if (focus) {
        syncSessionPlan(initialRoot, normalized.sessionId, { summary: focus, workspacePaths }, dataDirInput);
        return { handled: true, eventName: 'PostToolUse', focusUpdated: true };
      }
      return { handled: false };
    }

    const files = extractFilePathsFromArgs(normalized.toolName, normalized.toolArgs);
    if (files.length === 0 && SHELL_TOOLS.has(lowerName) && initialRoot) {
      const roots = workspacePaths.length > 0 ? workspacePaths : [initialRoot];
      const afterSnapshot = captureGitDirtySnapshot(roots);
      const preSnapshot = consumeShellPreSnapshot(initialRoot, normalized.sessionId, dataDirInput);
      if (preSnapshot) {
        files.push(...diffGitSnapshots(preSnapshot.files || {}, afterSnapshot));
      } else {
        const otherOwned = listOtherSessionsTouchedAbsPaths(initialRoot, normalized.sessionId, dataDirInput);
        for (const absPath of Object.keys(afterSnapshot)) {
          if (!otherOwned.has(path.resolve(absPath))) {
            files.push({ path: absPath, action: 'shell' });
          }
        }
      }
    }
    const projectRoot = initialRoot || resolveProjectRoot(normalized.rawPayload, files);
    if (!projectRoot) {
      return { handled: false };
    }
    if (files.length > 0) {
      recordTouchedFiles(projectRoot, normalized.sessionId, files, dataDirInput, { workspacePaths });
    }
    return { handled: true, eventName: 'PostToolUse', fileCount: files.length };
  }

  return { handled: false };
}
