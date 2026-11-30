import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { scanProjectWorkspaces } from './scanner.mjs';
import { isPluginInstallDir, recordSessionStart, recordTouchedFiles, syncSessionPlan } from './tracker.mjs';

const FILE_PATH_KEYS = [
  'Path',
  'path',
  'file_path',
  'filePath',
  'TargetFile',
  'targetFile',
  'AbsolutePath',
  'absolutePath',
  'TargetPath',
  'targetPath',
];

const MUTATING_FILE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content',
  'delete_file',
  'write',
  'edit',
  'multiedit',
  'apply_patch',
  'create_file',
]);

const SHELL_TOOLS = new Set(['run_command', 'bash', 'shell', 'exec_command']);
const STEP_TOOLS = new Set(['update_steps', 'update_plan', 'todo_write', 'todowrite']);
const FOCUS_TOOLS = new Set(['update_focus']);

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

function resolveProjectRoot(payload, extractedFiles = []) {
  const candidates = [
    ...(Array.isArray(payload.workspacePaths) ? payload.workspacePaths : []),
    ...(Array.isArray(payload.workspace_paths) ? payload.workspace_paths : []),
    payload.cwd,
  ].filter((p) => typeof p === 'string' && p.trim());

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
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
 * Deliberately ignores prompt text, model names, and transcript paths.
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

function collectModifiedFilesFromGit(projectRoot) {
  try {
    const out = execFileSync('git', ['status', '--porcelain=v1', '-uall'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 1200,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const files = [];
    for (const line of out.split(/\r?\n/)) {
      if (!line || line.length < 4) continue;
      let filePart = line.slice(3).trim();
      if (filePart.includes(' -> ')) {
        filePart = filePart.split(' -> ').pop().trim();
      }
      if (filePart.startsWith('"') && filePart.endsWith('"')) {
        filePart = filePart.slice(1, -1);
      }
      if (filePart) {
        files.push({ path: path.resolve(projectRoot, filePart), action: 'shell' });
      }
    }
    return files;
  } catch {
    return [];
  }
}

function extractFilesFromToolArgs(toolName, toolArgs, projectRoot) {
  const lowerName = toolName.toLowerCase();
  const files = [];

  if (MUTATING_FILE_TOOLS.has(lowerName) || lowerName.includes('write') || lowerName.includes('edit')) {
    const action = lowerName.includes('write') || lowerName.includes('create') ? 'write' : 'edit';
    for (const key of FILE_PATH_KEYS) {
      const val = toolArgs[key];
      if (typeof val === 'string' && val.trim()) {
        files.push({ path: val.trim(), action });
      }
    }
    if (Array.isArray(toolArgs.files)) {
      for (const f of toolArgs.files) {
        if (typeof f === 'string' && f.trim()) {
          files.push({ path: f.trim(), action });
        } else if (f && typeof f.path === 'string' && f.path.trim()) {
          files.push({ path: f.path.trim(), action });
        }
      }
    }
    if (typeof toolArgs.patch === 'string') {
      const matches = toolArgs.patch.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm);
      for (const match of matches) {
        files.push({ path: match[1].trim(), action });
      }
    }
  } else if (SHELL_TOOLS.has(lowerName) && projectRoot) {
    files.push(...collectModifiedFilesFromGit(projectRoot));
  }

  return files;
}

function normalizeStepStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'done' || s === 'completed' || s === 'complete') return 'done';
  if (s === 'in_progress' || s === 'doing' || s === 'active') return 'in_progress';
  return 'todo';
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWorkspaceTerm(titleLower, term) {
  const t = String(term || '').trim().toLowerCase();
  if (t.length < 2) return false;
  if (t.includes('/')) {
    return titleLower.includes(t);
  }
  if (/^[a-z0-9_-]+$/i.test(t)) {
    return new RegExp(`(^|[^a-z0-9_])${escapeRegex(t)}($|[^a-z0-9_])`, 'i').test(titleLower);
  }
  return titleLower.includes(t);
}

function inferTaskWorkspaces(title, workspaces) {
  const titleLower = String(title || '').toLowerCase();
  const matched = [];
  for (const ws of workspaces) {
    if (!ws || ws.id === '.') continue;
    const base = ws.id.split('/').pop();
    if (
      matchesWorkspaceTerm(titleLower, ws.id) ||
      matchesWorkspaceTerm(titleLower, base) ||
      matchesWorkspaceTerm(titleLower, ws.name)
    ) {
      matched.push(ws.id);
    }
  }
  return Array.from(new Set(matched));
}

function extractTasksFromToolArgs(toolArgs, projectRoot) {
  const rawList = Array.isArray(toolArgs.steps)
    ? toolArgs.steps
    : Array.isArray(toolArgs.todos)
      ? toolArgs.todos
      : Array.isArray(toolArgs.plan)
        ? toolArgs.plan
        : null;
  if (!rawList) return null;

  const workspaces = projectRoot ? scanProjectWorkspaces(projectRoot).workspaces : [];
  const tasks = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title ?? item.content ?? item.step ?? '').trim();
    if (!title) continue;
    tasks.push({
      title,
      status: normalizeStepStatus(item.status),
      workspaces: Array.isArray(item.workspaces) && item.workspaces.length > 0
        ? item.workspaces
        : inferTaskWorkspaces(title, workspaces),
    });
  }
  return tasks;
}

/**
 * Process a single hook payload and update session tracking state.
 */
export function handleHookEvent(rawPayload, dataDirInput) {
  const normalized = normalizeHookPayload(rawPayload);

  if (normalized.eventName === 'SessionStart' || normalized.eventName === 'PreInvocation') {
    const projectRoot = resolveProjectRoot(normalized.rawPayload);
    if (!projectRoot) {
      return { handled: false };
    }
    recordSessionStart(projectRoot, normalized.sessionId, dataDirInput);
    return { handled: true, eventName: normalized.eventName };
  }

  if (normalized.eventName === 'PostToolUse') {
    const lowerName = normalized.toolName.toLowerCase();
    const initialRoot = resolveProjectRoot(normalized.rawPayload);

    if (STEP_TOOLS.has(lowerName)) {
      if (!initialRoot) return { handled: false };
      const tasks = extractTasksFromToolArgs(normalized.toolArgs, initialRoot);
      if (tasks) {
        syncSessionPlan(initialRoot, normalized.sessionId, { tasks, replaceTasks: true }, dataDirInput);
        return { handled: true, eventName: 'PostToolUse', taskCount: tasks.length };
      }
      return { handled: false };
    }

    if (FOCUS_TOOLS.has(lowerName)) {
      if (!initialRoot) return { handled: false };
      const focus = typeof normalized.toolArgs.focus === 'string' ? normalized.toolArgs.focus.trim() : '';
      if (focus) {
        syncSessionPlan(initialRoot, normalized.sessionId, { summary: focus }, dataDirInput);
        return { handled: true, eventName: 'PostToolUse', focusUpdated: true };
      }
      return { handled: false };
    }

    const files = extractFilesFromToolArgs(
      normalized.toolName,
      normalized.toolArgs,
      initialRoot,
    );
    const projectRoot = initialRoot || resolveProjectRoot(normalized.rawPayload, files);
    if (!projectRoot) {
      return { handled: false };
    }
    if (files.length > 0) {
      recordTouchedFiles(projectRoot, normalized.sessionId, files, dataDirInput);
    }
    return { handled: true, eventName: 'PostToolUse', fileCount: files.length };
  }

  return { handled: false };
}
