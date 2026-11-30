import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createRpcClient(proc) {
  let buffer = '';
  const pending = new Map();

  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    }
  });

  let nextId = 1;
  return {
    request(method, params = {}) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    },
    notify(method, params = {}) {
      proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    },
  };
}

test('MCP server exposes UI resource, tools, and workspace/task operations over stdio', async () => {
  const projectRoot = makeTempDir('workspace-radar-mcp-proj-');
  const dataDir = makeTempDir('workspace-radar-mcp-data-');

  fs.mkdirSync(path.join(projectRoot, 'packages/web'), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, 'packages/api'), { recursive: true });
  fs.writeFileSync(
    path.join(projectRoot, 'package.json'),
    JSON.stringify({ name: 'mcp-demo', workspaces: ['packages/*'] }),
  );
  fs.writeFileSync(path.join(projectRoot, 'packages/web/app.tsx'), 'export default function App() { return null; }\n');

  const serverBin = path.join(repoRoot, 'bin/workspace-radar-mcp');
  const proc = spawn('bash', [serverBin, '--data-dir', dataDir], {
    cwd: repoRoot,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  try {
    const rpc = createRpcClient(proc);
    const init = await rpc.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(init.serverInfo.name, 'workspace-radar');
    rpc.notify('notifications/initialized');

    const toolsList = await rpc.request('tools/list');
    const openTool = toolsList.tools.find((t) => t.name === 'workspace_radar_open');
    assert.ok(openTool);
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://workspace-radar/app.html');
    assert.equal(openTool._meta?.['com.google.antigravity/ui']?.entrypoints?.length, 2);

    const uiTaskTool = toolsList.tools.find((t) => t.name === 'workspace_radar_ui_task');
    assert.deepEqual(uiTaskTool._meta?.ui?.visibility, ['app']);

    const resource = await rpc.request('resources/read', { uri: 'ui://workspace-radar/app.html' });
    assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app');
    const html = resource.contents[0].text;
    assert.ok(html.includes('<div id="app"'));
    assert.equal((html.match(/<html\b/gi) || []).length, 1);
    const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
    assert.ok(scriptMatch);
    assert.doesNotThrow(() => new Function(scriptMatch[1]));

    const openRes = await rpc.request('tools/call', {
      name: 'workspace_radar_open',
      arguments: { projectRoot, sessionId: 'sess-mcp' },
    });
    assert.equal(openRes.structuredContent.projectRoot, projectRoot);
    assert.equal(openRes.structuredContent.counts.totalWorkspaces, 3);

    const syncRes = await rpc.request('tools/call', {
      name: 'workspace_radar_sync_plan',
      arguments: {
        projectRoot,
        sessionId: 'sess-mcp',
        summary: 'Add dashboard route',
        touchedFiles: [{ path: 'packages/web/app.tsx', action: 'edit' }],
        tasks: [{ title: 'Create dashboard route', status: 'in_progress', workspaces: ['packages/web'] }],
      },
    });
    assert.equal(syncRes.structuredContent.counts.touchedWorkspaces, 1);
    assert.equal(syncRes.structuredContent.counts.totalTasks, 1);

    const taskId = syncRes.structuredContent.session.tasks[0].id;
    const toggleRes = await rpc.request('tools/call', {
      name: 'workspace_radar_ui_task',
      arguments: { projectRoot, sessionId: 'sess-mcp', op: 'toggle', id: taskId, status: 'done' },
    });
    assert.equal(toggleRes.structuredContent.counts.doneTasks, 1);

    const prefsRes = await rpc.request('tools/call', {
      name: 'workspace_radar_ui_prefs',
      arguments: { projectRoot, sessionId: 'sess-mcp', lang: 'en' },
    });
    assert.equal(prefsRes.structuredContent.lang, 'en');
    assert.match(prefsRes.structuredContent.session.tasks[0].titleZh, /看板/);

    const syncPending = await rpc.request('tools/call', {
      name: 'workspace_radar_sync_plan',
      arguments: {
        projectRoot,
        sessionId: 'sess-mcp',
        replaceTasks: true,
        tasks: [
          { title: 'Task A', status: 'todo', workspaces: ['packages/web'] },
          { title: 'Task B', status: 'in_progress', workspaces: ['packages/api'] },
        ],
      },
    });
    assert.equal(syncPending.structuredContent.counts.doneTasks, 0);

    const completeAllRes = await rpc.request('tools/call', {
      name: 'workspace_radar_ui_task',
      arguments: { projectRoot, sessionId: 'sess-mcp', op: 'complete_all' },
    });
    assert.equal(completeAllRes.structuredContent.counts.doneTasks, 2);
    assert.equal(completeAllRes.structuredContent.counts.totalTasks, 2);

    const extraFolder = makeTempDir('workspace-radar-mcp-extra-');
    try {
      const addFolderRes = await rpc.request('tools/call', {
        name: 'workspace_radar_ui_folders',
        arguments: { projectRoot, sessionId: 'sess-mcp', op: 'add', folderPath: extraFolder },
      });
      assert.equal(addFolderRes.structuredContent.workspaceRoots.length, 2);
      assert.equal(addFolderRes.structuredContent.counts.totalWorkspaces, 2);

      const remFolderRes = await rpc.request('tools/call', {
        name: 'workspace_radar_ui_folders',
        arguments: { projectRoot, sessionId: 'sess-mcp', op: 'remove', folderPath: extraFolder },
      });
      assert.equal(remFolderRes.structuredContent.workspaceRoots.length, 1);
      assert.equal(remFolderRes.structuredContent.counts.totalWorkspaces, 3);
    } finally {
      fs.rmSync(extraFolder, { recursive: true, force: true });
    }

    await rpc.request('tools/call', {
      name: 'workspace_radar_sync_plan',
      arguments: {
        projectRoot,
        sessionId: 'sess-mcp-2',
        summary: 'Second parallel session',
        touchedFiles: [{ path: 'packages/api/index.ts', action: 'edit' }],
        tasks: [{ title: 'Parallel API task', status: 'todo', workspaces: ['packages/api'] }],
      },
    });

    const allViewRes = await rpc.request('tools/call', {
      name: 'workspace_radar_ui_refresh',
      arguments: { projectRoot, sessionId: '__all__' },
    });
    assert.equal(allViewRes.structuredContent.session.sessionId, '__all__');
    assert.equal(allViewRes.structuredContent.counts.totalSessions, 2);
    assert.equal(allViewRes.structuredContent.counts.touchedWorkspaces, 2);

    const taskFromSess2 = allViewRes.structuredContent.session.tasks.find((t) => t.sessionId === 'sess-mcp-2');
    assert.ok(taskFromSess2);
    const toggledFromAll = await rpc.request('tools/call', {
      name: 'workspace_radar_ui_task',
      arguments: {
        projectRoot,
        sessionId: '__all__',
        targetSessionId: 'sess-mcp-2',
        op: 'toggle',
        id: taskFromSess2.id,
        status: 'done',
      },
    });
    assert.equal(toggledFromAll.structuredContent.session.sessionId, '__all__');
    assert.equal(toggledFromAll.structuredContent.counts.doneTasks, 3);
  } finally {
    proc.kill();
    fs.rmSync(projectRoot, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
