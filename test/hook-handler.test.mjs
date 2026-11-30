import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { handleHookEvent } from '../src/core/hook-handler.mjs';
import { extractStructuredSessionActivity } from '../src/core/session-sync.mjs';
import { backfillSessionFromTranscript, getProjectSnapshot, resolveDefaultProject } from '../src/core/tracker.mjs';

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

test('auto-syncs tasks and focus from update_steps, update_focus, and TodoWrite hooks', () => {
  const root = makeTempDir('workspace-radar-steps-');
  const dataDir = makeTempDir('workspace-radar-steps-data-');
  try {
    fs.mkdirSync(path.join(root, 'figures'), { recursive: true });
    fs.mkdirSync(path.join(root, 'sections'), { recursive: true });
    fs.writeFileSync(path.join(root, 'figures/fig1.py'), 'print(1)\n');
    fs.writeFileSync(path.join(root, 'sections/intro.tex'), '\\section{Intro}\n');

    const focusRes = handleHookEvent(
      {
        conversationId: 'conv-steps',
        workspacePaths: [root],
        hookEventName: 'PostToolUse',
        toolCall: {
          name: 'update_focus',
          args: { focus: 'Polishing figures and intro section' },
        },
      },
      dataDir,
    );
    assert.equal(focusRes.handled, true);
    assert.equal(focusRes.focusUpdated, true);

    const stepsRes = handleHookEvent(
      {
        conversationId: 'conv-steps',
        workspacePaths: [root],
        hookEventName: 'PostToolUse',
        toolCall: {
          name: 'update_steps',
          args: {
            steps: [
              { title: 'Regenerate figures for evaluation', status: 'done' },
              { title: 'Tighten sections/intro draft', status: 'in_progress' },
              { title: 'Compile final PDF', status: 'pending' },
            ],
          },
        },
      },
      dataDir,
    );
    assert.equal(stepsRes.handled, true);
    assert.equal(stepsRes.taskCount, 3);

    const snap1 = getProjectSnapshot(root, 'conv-steps', dataDir);
    assert.equal(snap1.session.summary, 'Polishing figures and intro section');
    assert.equal(snap1.counts.totalTasks, 3);
    assert.equal(snap1.counts.doneTasks, 1);
    assert.deepEqual(snap1.session.tasks[0].workspaces, ['figures']);
    assert.deepEqual(snap1.session.tasks[1].workspaces, ['sections']);
    assert.equal(snap1.session.tasks[2].status, 'todo');

    const codexTodoRes = handleHookEvent(
      {
        session_id: 'conv-codex',
        cwd: root,
        hook_event_name: 'PostToolUse',
        tool_name: 'TodoWrite',
        tool_input: {
          todos: [
            { content: 'Update figures', status: 'completed' },
            { content: 'Check sections', status: 'in_progress' },
          ],
        },
      },
      dataDir,
    );
    assert.equal(codexTodoRes.handled, true);
    assert.equal(codexTodoRes.taskCount, 2);

    const snap2 = getProjectSnapshot(root, 'conv-codex', dataDir);
    assert.equal(snap2.counts.doneTasks, 1);
    assert.equal(snap2.session.tasks[1].status, 'in_progress');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('parses JSON-stringified steps and backfills prior transcript activity without saving prompts', () => {
  const root = makeTempDir('workspace-radar-backfill-');
  const dataDir = makeTempDir('workspace-radar-backfill-data-');
  const transcriptDir = makeTempDir('workspace-radar-transcript-');
  try {
    fs.mkdirSync(path.join(root, 'figures'), { recursive: true });
    fs.mkdirSync(path.join(root, 'sections'), { recursive: true });
    fs.writeFileSync(path.join(root, 'figures/plot.py'), 'print(1)\n');
    fs.writeFileSync(path.join(root, 'sections/intro.tex'), '\\section{Intro}\n');

    const stringifiedRes = handleHookEvent(
      {
        conversationId: 'conv-str',
        workspacePaths: [root],
        hookEventName: 'PostToolUse',
        toolCall: {
          name: 'update_steps',
          args: {
            steps: JSON.stringify([{ title: 'Generate figures plot', status: 'in_progress' }]),
          },
        },
      },
      dataDir,
    );
    assert.equal(stringifiedRes.handled, true);
    assert.equal(stringifiedRes.taskCount, 1);

    const transcriptPath = path.join(transcriptDir, 'transcript.jsonl');
    const lines = [
      JSON.stringify({
        type: 'user',
        content: 'SECRET_USER_PROMPT_MUST_NOT_LEAK',
        model: 'SECRET_MODEL_MUST_NOT_LEAK',
      }),
      JSON.stringify({
        type: 'assistant',
        tool_calls: [
          {
            name: 'update_focus',
            args: { focus: JSON.stringify('Writing figures and intro') },
          },
          {
            name: 'edit_file',
            args: { Path: JSON.stringify(path.join(root, 'sections/intro.tex')) },
          },
          {
            name: 'update_steps',
            args: {
              steps: JSON.stringify([
                { title: 'Render figures chart', status: 'done' },
                { title: 'Revise sections/intro', status: 'in_progress' },
              ]),
            },
          },
        ],
      }),
    ];
    fs.writeFileSync(transcriptPath, `${lines.join('\n')}\n`);

    const backfilled = backfillSessionFromTranscript(root, 'conv-backfill-1234', transcriptPath, dataDir);
    assert.equal(backfilled, true);

    const snap = getProjectSnapshot(root, 'conv-backfill-1234', dataDir);
    assert.equal(snap.session.summary, 'Writing figures and intro');
    assert.equal(snap.counts.touchedWorkspaces, 1);
    assert.equal(snap.counts.totalTasks, 2);
    assert.equal(snap.counts.doneTasks, 1);
    assert.deepEqual(snap.session.tasks[0].workspaces, ['figures']);
    assert.deepEqual(snap.session.tasks[1].workspaces, ['sections']);

    const projectFiles = fs.readdirSync(path.join(dataDir, 'projects'));
    const rawSaved = fs.readFileSync(path.join(dataDir, 'projects', projectFiles[0]), 'utf8');
    assert.equal(rawSaved.includes('SECRET_USER_PROMPT_MUST_NOT_LEAK'), false);
    assert.equal(rawSaved.includes('SECRET_MODEL_MUST_NOT_LEAK'), false);
    assert.equal(rawSaved.includes(transcriptPath), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(transcriptDir, { recursive: true, force: true });
  }
});

test('reconciles stale tasks after exit_plan_mode + turn completion and handles Stop hook', () => {
  const root = makeTempDir('workspace-radar-reconcile-');
  const dataDir = makeTempDir('workspace-radar-reconcile-data-');
  const transcriptDir = makeTempDir('workspace-radar-reconcile-log-');
  try {
    fs.mkdirSync(path.join(root, 'sections'), { recursive: true });
    fs.mkdirSync(path.join(root, 'tables'), { recursive: true });
    fs.writeFileSync(path.join(root, 'sections/mot.tex'), 'x\n');
    fs.writeFileSync(path.join(root, 'tables/prof.tex'), 'y\n');

    const transcriptPath = path.join(transcriptDir, 'transcript.jsonl');
    const runningLines = [
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [
          {
            name: 'update_steps',
            args: {
              steps: JSON.stringify([
                { title: 'Bootstrap V100', status: 'done' },
                { title: 'Run 9 profiles', status: 'in_progress' },
                { title: 'Destroy ECS', status: 'pending' },
              ]),
            },
          },
        ],
      }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [{ name: 'exit_plan_mode', args: {} }],
      }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [
          { name: 'update_focus', args: { focus: JSON.stringify('Update motivation and profiling tables') } },
          { name: 'edit_file', args: { Path: JSON.stringify(path.join(root, 'sections/mot.tex')) } },
          { name: 'edit_file', args: { Path: JSON.stringify(path.join(root, 'tables/prof.tex')) } },
        ],
      }),
    ];
    fs.writeFileSync(transcriptPath, `${runningLines.join('\n')}\n`);

    const whileRunning = extractStructuredSessionActivity(transcriptPath, root);
    assert.equal(whileRunning.runState, 'running');
    assert.equal(whileRunning.tasks[1].status, 'in_progress');
    assert.equal(whileRunning.tasks[2].status, 'todo');

    const completedLines = [
      ...runningLines,
      JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [] }),
    ];
    fs.writeFileSync(transcriptPath, `${completedLines.join('\n')}\n`);

    const stopRes = handleHookEvent(
      {
        conversationId: 'conv-stop-1234',
        workspacePaths: [root],
        hookEventName: 'Stop',
        transcriptPath,
      },
      dataDir,
    );
    assert.equal(stopRes.handled, true);
    assert.equal(stopRes.eventName, 'Stop');

    const snap = getProjectSnapshot(root, 'conv-stop-1234', dataDir);
    assert.equal(snap.session.runState, 'completed');
    assert.equal(snap.counts.totalTasks, 4);
    assert.equal(snap.counts.doneTasks, 4);
    assert.deepEqual(snap.session.tasks[3].workspaces, ['sections', 'tables']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(transcriptDir, { recursive: true, force: true });
  }
});

test('tracks and backfills edits across all mounted workspacePaths roots', () => {
  const parent = makeTempDir('workspace-radar-multihook-');
  const dataDir = makeTempDir('workspace-radar-multihook-data-');
  const transcriptDir = makeTempDir('workspace-radar-multihook-log-');
  try {
    const rootA = path.join(parent, 'paper');
    const rootB = path.join(parent, 'engine');
    fs.mkdirSync(rootA, { recursive: true });
    fs.mkdirSync(rootB, { recursive: true });
    fs.writeFileSync(path.join(rootA, 'main.tex'), '% paper\n');
    fs.writeFileSync(path.join(rootB, 'search.cu'), '// engine\n');

    handleHookEvent(
      {
        conversationId: 'conv-multi-1',
        workspacePaths: [rootA, rootB],
        hookEventName: 'PreInvocation',
      },
      dataDir,
    );

    const postRes = handleHookEvent(
      {
        conversationId: 'conv-multi-1',
        workspacePaths: [rootA, rootB],
        hookEventName: 'PostToolUse',
        toolCall: {
          name: 'edit_file',
          args: { Path: path.join(rootB, 'search.cu') },
        },
      },
      dataDir,
    );
    assert.equal(postRes.handled, true);
    assert.equal(postRes.fileCount, 1);

    const transcriptPath = path.join(transcriptDir, 'transcript.jsonl');
    fs.writeFileSync(
      transcriptPath,
      `${JSON.stringify({
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [{ name: 'edit_file', args: { Path: JSON.stringify(path.join(rootA, 'main.tex')) } }],
      })}\n`,
    );

    handleHookEvent(
      {
        conversationId: 'conv-multi-1',
        workspacePaths: [rootA, rootB],
        hookEventName: 'Stop',
        transcriptPath,
      },
      dataDir,
    );

    const snap = getProjectSnapshot(rootA, 'conv-multi-1', dataDir);
    assert.equal(snap.workspaceRoots.length, 2);
    assert.equal(snap.counts.totalWorkspaces, 2);
    assert.equal(snap.counts.touchedWorkspaces, 2);
    const engineWs = snap.workspaces.find((w) => w.id === 'engine');
    assert.equal(engineWs.touchedInSession, true);
    assert.equal(engineWs.sessionFileCount, 1);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(transcriptDir, { recursive: true, force: true });
  }
});
