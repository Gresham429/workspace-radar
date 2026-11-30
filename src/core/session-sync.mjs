import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mapFileToWorkspace, scanProjectWorkspaces } from './scanner.mjs';

export const FILE_PATH_KEYS = [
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

export const MUTATING_FILE_TOOLS = new Set([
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

export const STEP_TOOLS = new Set(['update_steps', 'update_plan', 'todo_write', 'todowrite']);
export const FOCUS_TOOLS = new Set(['update_focus']);

/**
 * Safely unwrap JSON-encoded strings (such as serialized args in transcripts) up to 2 passes.
 */
export function parseMaybeJson(val) {
  let cur = val;
  for (let i = 0; i < 2; i += 1) {
    if (typeof cur !== 'string') break;
    const trimmed = cur.trim();
    if (!trimmed) break;
    const first = trimmed[0];
    if (first !== '[' && first !== '{' && first !== '"') break;
    try {
      cur = JSON.parse(trimmed);
    } catch {
      break;
    }
  }
  return cur;
}

export function normalizeStepStatus(raw) {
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

/**
 * Match task titles against non-root workspace IDs/names to tag relevant workspaces.
 */
export function inferTaskWorkspaces(title, workspaces) {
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

/**
 * Extract normalized task items from `update_steps`, `TodoWrite`, or `update_plan` args.
 */
export function extractTasksFromArgs(rawArgs, projectRoot, cachedWorkspaces = null) {
  const toolArgs = parseMaybeJson(rawArgs);
  if (!toolArgs || typeof toolArgs !== 'object') return null;

  const stepsVal = parseMaybeJson(toolArgs.steps);
  const todosVal = parseMaybeJson(toolArgs.todos);
  const planVal = parseMaybeJson(toolArgs.plan);

  const rawList = Array.isArray(stepsVal)
    ? stepsVal
    : Array.isArray(todosVal)
      ? todosVal
      : Array.isArray(planVal)
        ? planVal
        : null;
  if (!rawList) return null;

  const workspaces = cachedWorkspaces || (projectRoot ? scanProjectWorkspaces(projectRoot).workspaces : []);
  const tasks = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title ?? item.content ?? item.step ?? '').trim();
    if (!title) continue;
    const explicitWs = parseMaybeJson(item.workspaces);
    tasks.push({
      title,
      status: normalizeStepStatus(item.status),
      workspaces:
        Array.isArray(explicitWs) && explicitWs.length > 0
          ? explicitWs.map((w) => String(w).trim()).filter(Boolean)
          : inferTaskWorkspaces(title, workspaces),
    });
  }
  return tasks;
}

export function extractFocusFromArgs(rawArgs) {
  const toolArgs = parseMaybeJson(rawArgs);
  if (!toolArgs || typeof toolArgs !== 'object') return '';
  const focus = parseMaybeJson(toolArgs.focus);
  return typeof focus === 'string' ? focus.trim() : '';
}

export function extractFilePathsFromArgs(toolName, rawArgs) {
  const lowerName = String(toolName || '').trim().toLowerCase();
  const toolArgs = parseMaybeJson(rawArgs);
  if (!toolArgs || typeof toolArgs !== 'object') return [];

  const files = [];
  if (MUTATING_FILE_TOOLS.has(lowerName) || lowerName.includes('write') || lowerName.includes('edit')) {
    const action = lowerName.includes('write') || lowerName.includes('create') ? 'write' : 'edit';
    for (const key of FILE_PATH_KEYS) {
      const val = parseMaybeJson(toolArgs[key]);
      if (typeof val === 'string' && val.trim()) {
        files.push({ path: val.trim(), action });
      }
    }
    const filesVal = parseMaybeJson(toolArgs.files);
    if (Array.isArray(filesVal)) {
      for (const f of filesVal) {
        if (typeof f === 'string' && f.trim()) {
          files.push({ path: f.trim(), action });
        } else if (f && typeof f.path === 'string' && f.path.trim()) {
          files.push({ path: f.path.trim(), action });
        }
      }
    }
    const patchVal = parseMaybeJson(toolArgs.patch);
    if (typeof patchVal === 'string') {
      const matches = patchVal.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm);
      for (const match of matches) {
        files.push({ path: match[1].trim(), action });
      }
    }
  }
  return files;
}

/**
 * Locate the local session log file when running inside Antigravity.
 */
export function resolveSessionTranscriptPath(sessionId, explicitPath) {
  if (explicitPath && typeof explicitPath === 'string' && fs.existsSync(explicitPath)) {
    return explicitPath;
  }
  if (!sessionId || sessionId === 'default' || !/^[a-zA-Z0-9_-]{8,}$/.test(sessionId)) {
    return null;
  }
  const home = os.homedir();
  const appDirs = ['antigravity', 'antigravity-cli', 'antigravity-ide'];
  for (const appDir of appDirs) {
    const candidate = path.join(home, '.gemini', appDir, 'brain', sessionId, '.system_generated', 'logs', 'transcript.jsonl');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Extract ONLY structural tool-call activity (tasks, focus, modified file paths) from a transcript.
 * Never reads or returns user prompts, model names, thinking text, or transcript paths.
 */
export function extractStructuredSessionActivity(transcriptPath, projectRoot, extraRoots = []) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return null;
  }

  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    return null;
  }

  const resolvedRoot = path.resolve(projectRoot);
  const allRoots = Array.from(
    new Set(
      [resolvedRoot, ...(Array.isArray(extraRoots) ? extraRoots : [])]
        .filter((r) => typeof r === 'string' && r.trim())
        .map((r) => path.resolve(r)),
    ),
  );
  const workspaces = scanProjectWorkspaces(resolvedRoot, { extraRoots: allRoots.slice(1) }).workspaces;
  const content = fs.readFileSync(transcriptPath, 'utf8');
  const lines = content.split(/\r?\n/);

  let latestTasks = null;
  let latestFocus = '';
  let lastStepLine = -1;
  let lastPlanExitLine = -1;
  let lastFocusLine = -1;
  let postStepToolCount = 0;
  let lastRow = null;
  const files = [];
  const postPlanFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    lastRow = row;
    const calls = Array.isArray(row?.tool_calls) ? row.tool_calls : [];
    for (const tc of calls) {
      const name = String(tc?.name || '').trim().toLowerCase();
      if (!name) continue;
      const args = tc?.args || {};

      if (STEP_TOOLS.has(name)) {
        const parsedTasks = extractTasksFromArgs(args, resolvedRoot, workspaces);
        if (parsedTasks) {
          latestTasks = parsedTasks;
          lastStepLine = i;
          postStepToolCount = 0;
        }
      } else if (name === 'exit_plan_mode') {
        lastPlanExitLine = i;
        postPlanFiles.length = 0;
      } else if (FOCUS_TOOLS.has(name)) {
        const focus = extractFocusFromArgs(args);
        if (focus) {
          latestFocus = focus;
          lastFocusLine = i;
        }
        if (lastStepLine !== -1) postStepToolCount += 1;
      } else {
        if (lastStepLine !== -1) postStepToolCount += 1;
        const touched = extractFilePathsFromArgs(name, args);
        for (const item of touched) {
          const abs = path.isAbsolute(item.path) ? path.resolve(item.path) : path.resolve(resolvedRoot, item.path);
          const insideAnyRoot = allRoots.some((r) => abs === r || abs.startsWith(r + path.sep));
          if (insideAnyRoot) {
            const entry = { path: abs, action: item.action };
            files.push(entry);
            if (i > lastPlanExitLine || i > lastStepLine) {
              postPlanFiles.push(entry);
            }
          }
        }
      }
    }
  }

  const turnCompleted = Boolean(
    lastRow &&
      lastRow.type === 'PLANNER_RESPONSE' &&
      lastRow.status === 'DONE' &&
      (!Array.isArray(lastRow.tool_calls) || lastRow.tool_calls.length === 0),
  );

  if (Array.isArray(latestTasks) && latestTasks.length > 0 && turnCompleted) {
    if (lastPlanExitLine > lastStepLine) {
      latestTasks = latestTasks.map((t) => ({ ...t, status: 'done' }));
      if (latestFocus && lastFocusLine >= lastPlanExitLine) {
        const alreadyListed = latestTasks.some(
          (t) => t.title.toLowerCase() === latestFocus.toLowerCase(),
        );
        if (!alreadyListed) {
          const fileWs = Array.from(
            new Set(
              postPlanFiles
                .map((f) => mapFileToWorkspace(resolvedRoot, f.path, workspaces))
                .filter((id) => id !== '.'),
            ),
          );
          latestTasks.push({
            title: latestFocus,
            status: 'done',
            workspaces: fileWs.length > 0 ? fileWs : inferTaskWorkspaces(latestFocus, workspaces),
          });
        }
      }
    } else if (postStepToolCount >= 2) {
      latestTasks = latestTasks.map((t) =>
        t.status === 'in_progress' ? { ...t, status: 'done' } : t,
      );
    }
  }

  return {
    mtimeMs: stat.mtimeMs,
    tasks: latestTasks,
    focus: latestFocus,
    files,
    runState: turnCompleted ? 'completed' : 'running',
  };
}
