import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  addTask,
  deleteTask,
  getPreferences,
  getProjectSnapshot,
  recordSessionStart,
  recordTouchedFiles,
  setPreferences,
  syncSessionPlan,
  toggleTaskStatus,
} from '../src/core/tracker.mjs';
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
