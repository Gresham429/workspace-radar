import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  ALL_SESSIONS_ID,
  addTask,
  addWorkspaceFolder,
  completeAllTasks,
  deleteTask,
  getPreferences,
  getProjectSnapshot,
  recordSessionStart,
  recordTouchedFiles,
  removeWorkspaceFolder,
  setPreferences,
  syncSessionPlan,
  toggleTaskStatus,
} from '../src/core/tracker.mjs';
import crypto from 'node:crypto';
import { expandUserPath } from '../src/core/config.mjs';
import { localizeEngineeringText } from '../src/core/i18n.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('tracks session touched files, tasks, and workspace attribution', () => {
  const root = makeTempDir('workspace-radar-proj-');
  const dataDir = makeTempDir('workspace-radar-data-');
  try {
    fs.mkdirSync(path.join(root, 'apps/frontend'), { recursive: true });
    fs.mkdirSync(path.join(root, 'apps/backend'), { recursive: true });
    fs.writeFileSync(path.join(root, 'apps/frontend/index.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(root, 'apps/backend/server.ts'), 'export const b = 2;\n');

    recordSessionStart(root, 'sess-1', dataDir);
    recordTouchedFiles(
      root,
      'sess-1',
      [{ path: path.join(root, 'apps/frontend/index.ts'), action: 'edit' }],
      dataDir,
    );

    const synced = syncSessionPlan(
      root,
      'sess-1',
      {
        summary: 'Wire frontend login to backend API',
        tasks: [
          { title: 'Add login form', status: 'done', workspaces: ['apps/frontend'] },
          { title: 'Implement token endpoint', status: 'todo', workspaces: ['apps/backend'] },
        ],
      },
      dataDir,
    );

    assert.equal(synced.counts.touchedWorkspaces, 1);
    assert.equal(synced.counts.totalTasks, 2);
    assert.equal(synced.counts.doneTasks, 1);

    const fe = synced.workspaces.find((w) => w.id === 'apps/frontend');
    assert.equal(fe.touchedInSession, true);
    assert.equal(fe.sessionFileCount, 1);
    assert.equal(fe.linkedTasks.length, 1);

    const added = addTask(root, 'sess-1', 'Run e2e smoke test', ['apps/frontend', 'apps/backend'], 'todo', dataDir);
    assert.equal(added.counts.totalTasks, 3);

    const backendTask = added.session.tasks.find((t) => t.title === 'Implement token endpoint');
    const toggled = toggleTaskStatus(root, 'sess-1', backendTask.id, 'done', dataDir);
    assert.equal(toggled.counts.doneTasks, 2);

    const deleted = deleteTask(root, 'sess-1', backendTask.id, dataDir);
    assert.equal(deleted.counts.totalTasks, 2);

    const snapshot = getProjectSnapshot(root, 'sess-1', dataDir);
    assert.equal(snapshot.session.summary, 'Wire frontend login to backend API');
    assert.ok(Array.isArray(snapshot.sessions));
    assert.equal(snapshot.sessions[0].sessionId, 'sess-1');
    assert.equal(snapshot.lang, 'zh');
    assert.match(snapshot.session.tasks[0].titleZh, /新增/);
    assert.equal(localizeEngineeringText('Fix script and DryRun V100 launch', 'zh'), '修复 脚本 并 预检 V100 启动');

    setPreferences({ lang: 'en' }, dataDir);
    assert.equal(getPreferences(dataDir).lang, 'en');
    assert.equal(getProjectSnapshot(root, 'sess-1', dataDir).lang, 'en');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('manages mounted workspace folders with addWorkspaceFolder, removeWorkspaceFolder, and exclusion persistence', () => {
  const parent = makeTempDir('workspace-radar-folders-');
  const dataDir = makeTempDir('workspace-radar-folders-data-');
  try {
    const rootA = path.join(parent, 'main-proj');
    const rootB = path.join(parent, 'extra-one');
    fs.mkdirSync(path.join(rootA, 'sub'), { recursive: true });
    fs.mkdirSync(rootB, { recursive: true });

    assert.equal(expandUserPath('~/demo'), path.join(os.homedir(), 'demo'));
    assert.equal(expandUserPath('~'), os.homedir());

    const addedSnap = addWorkspaceFolder(rootA, '../extra-one', 'sess-f', dataDir);
    assert.equal(addedSnap.workspaceRoots.length, 2);
    assert.deepEqual(
      addedSnap.workspaces.map((w) => w.id),
      ['main-proj', 'extra-one'],
    );

    const removedSnap = removeWorkspaceFolder(rootA, rootB, 'sess-f', dataDir);
    assert.equal(removedSnap.workspaceRoots.length, 1);

    // Excluded root stays excluded when hook reports both paths later
    recordSessionStart(rootA, 'sess-f', dataDir, { workspacePaths: [rootA, rootB] });
    const afterHook = getProjectSnapshot(rootA, 'sess-f', dataDir);
    assert.equal(afterHook.workspaceRoots.length, 1);

    // Explicit re-add clears exclusion
    const reAdded = addWorkspaceFolder(rootA, rootB, 'sess-f', dataDir);
    assert.equal(reAdded.workspaceRoots.length, 2);
    assert.throws(() => removeWorkspaceFolder(rootA, rootA, 'sess-f', dataDir), /primary project root/);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('isolates per-session files, migrates legacy project files, and aggregates All-Sessions view', () => {
  const root = makeTempDir('workspace-radar-concurrent-');
  const dataDir = makeTempDir('workspace-radar-concurrent-data-');
  try {
    fs.mkdirSync(path.join(root, 'packages/api'), { recursive: true });
    fs.mkdirSync(path.join(root, 'packages/web'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'conc-demo', workspaces: ['packages/*'] }));
    fs.writeFileSync(path.join(root, 'packages/api/server.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(root, 'packages/web/app.tsx'), 'export const b = 2;\n');

    // Seed legacy inline project file to verify lazy migration
    const projHash = crypto.createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 12);
    const legacyProjDir = path.join(dataDir, 'projects');
    fs.mkdirSync(legacyProjDir, { recursive: true });
    fs.writeFileSync(
      path.join(legacyProjDir, `${projHash}.json`),
      JSON.stringify({
        projectRoot: path.resolve(root),
        workspaceRoots: [path.resolve(root)],
        activeSessionId: 'legacy-1',
        sessions: {
          'legacy-1': {
            sessionId: 'legacy-1',
            startedAt: '2026-11-30T10:00:00.000Z',
            updatedAt: '2026-11-30T10:00:00.000Z',
            summary: 'Legacy session',
            touchedFiles: {},
            tasks: [{ id: 't_leg', title: 'Legacy task', status: 'todo', workspaces: ['packages/api'] }],
          },
        },
      }),
    );

    const migSnap = getProjectSnapshot(root, 'legacy-1', dataDir);
    assert.equal(migSnap.session.summary, 'Legacy session');
    const sessDir = path.join(dataDir, 'sessions', projHash);
    assert.ok(fs.existsSync(path.join(sessDir, 'legacy-1.json')));
    const cleanedMeta = JSON.parse(fs.readFileSync(path.join(legacyProjDir, `${projHash}.json`), 'utf8'));
    assert.equal('sessions' in cleanedMeta, false);

    // Concurrent updates across sess-a and sess-b stay isolated
    recordTouchedFiles(root, 'sess-a', [{ path: path.join(root, 'packages/api/server.ts'), action: 'edit' }], dataDir);
    syncSessionPlan(
      root,
      'sess-a',
      { summary: 'API work', tasks: [{ id: 't_a1', title: 'Build API', status: 'in_progress', workspaces: ['packages/api'] }] },
      dataDir,
    );

    recordTouchedFiles(root, 'sess-b', [{ path: path.join(root, 'packages/web/app.tsx'), action: 'edit' }], dataDir);
    syncSessionPlan(
      root,
      'sess-b',
      { summary: 'Web work', tasks: [{ id: 't_b1', title: 'Build Web', status: 'todo', workspaces: ['packages/web'] }] },
      dataDir,
    );

    assert.ok(fs.existsSync(path.join(sessDir, 'sess-a.json')));
    assert.ok(fs.existsSync(path.join(sessDir, 'sess-b.json')));

    const allSnap = getProjectSnapshot(root, ALL_SESSIONS_ID, dataDir);
    assert.equal(allSnap.session.sessionId, ALL_SESSIONS_ID);
    assert.equal(allSnap.counts.totalSessions, 3);
    assert.equal(allSnap.counts.touchedWorkspaces, 2);
    assert.equal(allSnap.counts.totalTasks, 3);
    assert.equal(allSnap.session.tasks.find((t) => t.id === 't_b1')?.sessionId, 'sess-b');

    const toggledAll = toggleTaskStatus(root, ALL_SESSIONS_ID, 't_b1', 'done', dataDir, { targetSessionId: 'sess-b' });
    assert.equal(toggledAll.session.sessionId, ALL_SESSIONS_ID);
    assert.equal(toggledAll.counts.doneTasks, 1);

    const completedAll = completeAllTasks(root, ALL_SESSIONS_ID, dataDir);
    assert.equal(completedAll.counts.doneTasks, 3);

    const deletedAll = deleteTask(root, ALL_SESSIONS_ID, 't_a1', dataDir, { targetSessionId: 'sess-a' });
    assert.equal(deletedAll.counts.totalTasks, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
