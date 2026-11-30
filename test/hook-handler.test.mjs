import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { handleHookEvent } from '../src/core/hook-handler.mjs';
import { getProjectSnapshot, resolveDefaultProject } from '../src/core/tracker.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('handles Antigravity and Codex hook payloads without storing prompts or model metadata', () => {
  const root = makeTempDir('workspace-radar-hook-');
  const dataDir = makeTempDir('workspace-radar-hook-data-');
  try {
    fs.mkdirSync(path.join(root, 'packages/core'), { recursive: true });
    fs.mkdirSync(path.join(root, 'packages/cli'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ name: 'hook-demo', workspaces: ['packages/*'] }),
    );

    // Antigravity camelCase payload
    const agyRes = handleHookEvent(
      {
        conversationId: 'conv-abc',
        workspacePaths: [root],
        hookEventName: 'PostToolUse',
        lastUserInput: 'SECRET_PROMPT_SHOULD_NOT_BE_SAVED',
        modelName: 'SECRET_MODEL_NAME',
        transcriptPath: '/tmp/secret-transcript.jsonl',
        toolCall: {
          name: 'edit_file',
          args: { Path: path.join(root, 'packages/core/index.js') },
        },
      },
      dataDir,
    );
    assert.equal(agyRes.handled, true);
    assert.equal(agyRes.fileCount, 1);

    // Codex / Claude snake_case payload
    const codexRes = handleHookEvent(
      {
        session_id: 'conv-abc',
        cwd: root,
        hook_event_name: 'PostToolUse',
        tool_name: 'Write',
        tool_input: { file_path: path.join(root, 'packages/cli/main.js') },
      },
      dataDir,
    );
    assert.equal(codexRes.handled, true);
    assert.equal(codexRes.fileCount, 1);

    const snapshot = getProjectSnapshot(root, 'conv-abc', dataDir);
    assert.equal(snapshot.counts.touchedWorkspaces, 2);
    assert.equal(snapshot.session.touchedFileCount, 2);

    // Verify no prompt/model/transcript fields exist anywhere in persisted dataDir
    const projectFiles = fs.readdirSync(path.join(dataDir, 'projects'));
    const rawSaved = fs.readFileSync(path.join(dataDir, 'projects', projectFiles[0]), 'utf8');
    assert.equal(rawSaved.includes('SECRET_PROMPT_SHOULD_NOT_BE_SAVED'), false);
    assert.equal(rawSaved.includes('SECRET_MODEL_NAME'), false);
    assert.equal(rawSaved.includes('secret-transcript'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('registers running session on PreInvocation and infers git root when workspacePaths is empty', () => {
  const root = makeTempDir('workspace-radar-gitroot-');
  const dataDir = makeTempDir('workspace-radar-gitroot-data-');
  try {
    const realRoot = fs.realpathSync(root);
    execFileSync('git', ['init', '-b', 'main'], { cwd: realRoot, stdio: 'ignore' });
    fs.mkdirSync(path.join(realRoot, 'packages/app'), { recursive: true });
    fs.writeFileSync(
      path.join(realRoot, 'package.json'),
      JSON.stringify({ name: 'gitroot-demo', workspaces: ['packages/*'] }),
    );
    fs.writeFileSync(path.join(realRoot, 'packages/app/index.js'), 'export const x = 1;\n');

    const preRes = handleHookEvent(
      {
        conversationId: 'conv-live-1',
        workspacePaths: [realRoot],
        hookEventName: 'PreInvocation',
      },
      dataDir,
    );
    assert.equal(preRes.handled, true);
    assert.equal(preRes.eventName, 'PreInvocation');
    assert.equal(resolveDefaultProject(dataDir), realRoot);

    const postRes = handleHookEvent(
      {
        conversationId: 'conv-live-2',
        workspacePaths: [],
        hookEventName: 'PostToolUse',
        toolCall: {
          name: 'edit_file',
          args: { Path: path.join(realRoot, 'packages/app/index.js') },
        },
      },
      dataDir,
    );
    assert.equal(postRes.handled, true);
    assert.equal(postRes.fileCount, 1);

    const snapshot = getProjectSnapshot(realRoot, 'conv-live-2', dataDir);
    assert.equal(snapshot.counts.touchedWorkspaces, 1);
    assert.ok(snapshot.sessions.some((s) => s.sessionId === 'conv-live-1'));
    assert.ok(snapshot.sessions.some((s) => s.sessionId === 'conv-live-2'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
