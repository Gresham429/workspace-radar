import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { recordSessionStart, recordTouchedFiles } from './tracker.mjs';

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

function resolveProjectRoot(payload) {
  const candidates = [
    ...(Array.isArray(payload.workspacePaths) ? payload.workspacePaths : []),
    ...(Array.isArray(payload.workspace_paths) ? payload.workspace_paths : []),
    payload.cwd,
  ].filter((p) => typeof p === 'string' && p.trim());

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved)) {
      return resolved;
    }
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
  const projectRoot = resolveProjectRoot(raw);

  return {
    eventName,
    sessionId: String(sessionId),
    toolName,
    toolArgs: typeof toolArgs === 'object' && toolArgs !== null ? toolArgs : {},
    projectRoot,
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

/**
 * Process a single hook payload and update session tracking state.
 */
export function handleHookEvent(rawPayload, dataDirInput) {
  const normalized = normalizeHookPayload(rawPayload);
  if (!normalized.projectRoot) {
    return { handled: false };
  }

  if (normalized.eventName === 'SessionStart') {
    recordSessionStart(normalized.projectRoot, normalized.sessionId, dataDirInput);
    return { handled: true, eventName: 'SessionStart' };
  }

  if (normalized.eventName === 'PostToolUse') {
    const files = extractFilesFromToolArgs(
      normalized.toolName,
      normalized.toolArgs,
      normalized.projectRoot,
    );
    if (files.length > 0) {
      recordTouchedFiles(normalized.projectRoot, normalized.sessionId, files, dataDirInput);
    }
    return { handled: true, eventName: 'PostToolUse', fileCount: files.length };
  }

  return { handled: false };
}
