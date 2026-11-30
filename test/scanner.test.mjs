import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { saveWorkspaceConfig, upsertWorkspaceEntry } from '../src/core/config.mjs';
import { mapFileToWorkspace, scanProjectWorkspaces } from '../src/core/scanner.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('discovers nested git repos and monorepo packages with overrides', () => {
  const root = makeTempDir('workspace-radar-scan-');
  try {
    fs.mkdirSync(path.join(root, 'packages/api'), { recursive: true });
    fs.mkdirSync(path.join(root, 'packages/web'), { recursive: true });
    fs.mkdirSync(path.join(root, 'services/worker'), { recursive: true });

    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ name: 'demo-root', workspaces: ['packages/*'] }),
    );
    fs.writeFileSync(
      path.join(root, 'packages/api/package.json'),
      JSON.stringify({ name: '@demo/api', description: 'HTTP API service' }),
    );
    fs.writeFileSync(path.join(root, 'packages/web/README.md'), '# Web\n\nFrontend portal application.\n');

    execFileSync('git', ['init', '-b', 'main'], { cwd: path.join(root, 'services/worker'), stdio: 'ignore' });
    fs.writeFileSync(path.join(root, 'services/worker/README.md'), '# Worker\n\nBackground job runner.\n');

    upsertWorkspaceEntry(root, 'packages/api', {
      name: 'Core API',
      group: 'Backend',
      description: 'Gateway and auth handlers',
      pinned: true,
    });

    const scan = scanProjectWorkspaces(root);
    const ids = scan.workspaces.map((w) => w.id);

    assert.ok(ids.includes('packages/api'));
    assert.ok(ids.includes('packages/web'));
    assert.ok(ids.includes('services/worker'));
    assert.ok(ids.includes('.'));

    const api = scan.workspaces.find((w) => w.id === 'packages/api');
    assert.equal(api.name, 'Core API');
    assert.equal(api.group, 'Backend');
    assert.equal(api.description, 'Gateway and auth handlers');
    assert.equal(api.pinned, true);

    const web = scan.workspaces.find((w) => w.id === 'packages/web');
    assert.equal(web.description, 'Frontend portal application.');

    const worker = scan.workspaces.find((w) => w.id === 'services/worker');
    assert.equal(worker.kind, 'git-repo');
    assert.equal(worker.git.isRepo, true);
    assert.equal(worker.git.dirtyCount, 1);

    assert.equal(
      mapFileToWorkspace(root, path.join(root, 'packages/api/src/index.ts'), scan.workspaces),
      'packages/api',
    );
    assert.equal(mapFileToWorkspace(root, path.join(root, 'README.md'), scan.workspaces), '.');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('skips language switcher lines when reading README summary', () => {
  const root = makeTempDir('workspace-radar-readme-');
  try {
    fs.writeFileSync(
      path.join(root, 'README.md'),
      '[English](README.md) | [简体中文](README.zh-CN.md)\n\n# Demo\n\nConcise workspace overview tool.\n',
    );
    const scan = scanProjectWorkspaces(root);
    const rootWs = scan.workspaces.find((w) => w.id === '.');
    assert.equal(rootWs.description, 'Concise workspace overview tool.');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('infers role-aware folder descriptions and local displayPath when README is absent', () => {
  const root = makeTempDir('workspace-radar-infer-');
  try {
    fs.mkdirSync(path.join(root, 'figures'), { recursive: true });
    fs.mkdirSync(path.join(root, 'sections'), { recursive: true });
    fs.mkdirSync(path.join(root, 'tables'), { recursive: true });
    fs.writeFileSync(path.join(root, 'figures/a800-qps.tex'), '% fig\n');
    fs.writeFileSync(path.join(root, 'figures/build.pdf'), 'pdf\n');
    fs.writeFileSync(path.join(root, 'sections/01-intro.tex'), '\\section{Intro}\n');
    fs.writeFileSync(path.join(root, 'tables/profiling.tex'), '\\begin{tabular}\n');

    const scan = scanProjectWorkspaces(root);
    const figs = scan.workspaces.find((w) => w.id === 'figures');
    const secs = scan.workspaces.find((w) => w.id === 'sections');
    const tbls = scan.workspaces.find((w) => w.id === 'tables');

    assert.equal(figs.descriptionSource, 'auto');
    assert.match(figs.descriptionEn, /Figures & charts/);
    assert.match(figs.descriptionZh, /图表与可视化/);
    assert.match(figs.descriptionEn, /a800-qps\.tex/);
    assert.ok(figs.displayPath.endsWith('/figures'));

    assert.match(secs.descriptionEn, /Document sections/);
    assert.match(secs.descriptionZh, /论文章节/);
    assert.match(tbls.descriptionEn, /Data & LaTeX tables/);
    assert.match(tbls.descriptionZh, /数据与 LaTeX 表格/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('does not double-count dirty files owned by child workspaces in Root', () => {
  const root = makeTempDir('workspace-radar-rootdedup-');
  try {
    execFileSync('git', ['init', '-b', 'main'], { cwd: root, stdio: 'ignore' });
    fs.mkdirSync(path.join(root, 'sections'), { recursive: true });
    fs.mkdirSync(path.join(root, 'tables'), { recursive: true });
    fs.writeFileSync(path.join(root, 'sections/a.tex'), 'sec\n');
    fs.writeFileSync(path.join(root, 'tables/t.tex'), 'tbl\n');

    const scan = scanProjectWorkspaces(root);
    const rootWs = scan.workspaces.find((w) => w.id === '.');
    const secs = scan.workspaces.find((w) => w.id === 'sections');
    const tbls = scan.workspaces.find((w) => w.id === 'tables');

    assert.equal(secs.git.dirtyCount, 1);
    assert.equal(tbls.git.dirtyCount, 1);
    assert.equal(rootWs.git.dirtyCount, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scans multiple mounted project roots 1-to-1 without internal subfolder clutter and supports config folders', () => {
  const parent = makeTempDir('workspace-radar-multi-');
  try {
    const rootA = path.join(parent, 'paper-repo');
    const rootB = path.join(parent, 'code-repo');
    const rootC = path.join(parent, 'bench-repo');
    fs.mkdirSync(path.join(rootA, 'sections'), { recursive: true });
    fs.mkdirSync(path.join(rootB, 'packages/core'), { recursive: true });
    fs.mkdirSync(rootC, { recursive: true });
    execFileSync('git', ['init', '-b', 'main'], { cwd: rootA, stdio: 'ignore' });
    execFileSync('git', ['init', '-b', 'dev'], { cwd: rootB, stdio: 'ignore' });
    fs.writeFileSync(path.join(rootA, 'main.tex'), '\\documentclass{article}\n');
    fs.writeFileSync(path.join(rootA, 'sections/intro.tex'), '\\section{Intro}\n');
    fs.writeFileSync(path.join(rootB, 'kernel.cu'), '// gpu kernel\n');
    fs.writeFileSync(path.join(rootB, 'package.json'), JSON.stringify({ name: 'code', workspaces: ['packages/*'] }));
    fs.writeFileSync(path.join(rootC, 'bench.py'), 'print(1)\n');

    saveWorkspaceConfig(rootA, { folders: ['../bench-repo'] });

    const scan = scanProjectWorkspaces(rootA, { extraRoots: [rootB] });
    assert.equal(scan.workspaceRoots.length, 3);
    assert.deepEqual(
      scan.workspaces.map((w) => w.id),
      ['paper-repo', 'bench-repo', 'code-repo'],
    );

    const wsA = scan.workspaces.find((w) => w.id === 'paper-repo');
    const wsB = scan.workspaces.find((w) => w.id === 'code-repo');
    const wsC = scan.workspaces.find((w) => w.id === 'bench-repo');
    assert.ok(wsA);
    assert.ok(wsB);
    assert.ok(wsC);
    assert.equal(wsA.isMountedRoot, true);
    assert.equal(wsA.isPrimaryRoot, true);
    assert.equal(wsB.isPrimaryRoot, false);
    assert.equal(wsA.git.dirtyCount, 3);
    assert.equal(wsB.git.dirtyCount, 2);
    assert.equal(wsB.git.branch, 'dev');

    assert.equal(mapFileToWorkspace(rootA, path.join(rootB, 'packages/core/a.js'), scan.workspaces), 'code-repo');
    assert.equal(mapFileToWorkspace(rootA, path.join(rootA, 'sections/intro.tex'), scan.workspaces), 'paper-repo');
    assert.equal(mapFileToWorkspace(rootA, path.join(rootC, 'bench.py'), scan.workspaces), 'bench-repo');
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});
