import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  addTask,
  addWorkspaceFolder,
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
