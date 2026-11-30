import path from 'node:path';
import { loadWorkspaceConfig, saveWorkspaceConfig } from '../core/config.mjs';
import { scanProjectWorkspaces } from '../core/scanner.mjs';
import { getProjectSnapshot, resolveDataDir } from '../core/tracker.mjs';

function printHelp() {
  process.stdout.write(`workspace-radar <command> [dir]

Commands:
  scan [dir]     List discovered workspaces and git status
  status [dir]   Show workspaces touched in the latest session and tasks
  init [dir]     Create or update .workspace-map.json in dir
`);
}

function formatTable(rows, headers) {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length)));
  const fmt = (cols) => cols.map((c, i) => String(c ?? '').padEnd(widths[i])).join('  ');
  return [fmt(headers), fmt(widths.map((w) => '-'.repeat(w))), ...rows.map(fmt)].join('\n');
}

function cmdScan(targetDir) {
  const scan = scanProjectWorkspaces(targetDir);
  process.stdout.write(`Project: ${scan.projectName} (${scan.projectRoot})\n`);
  process.stdout.write(`Config:  ${scan.hasConfigFile ? scan.configPath : 'auto-discovered'}\n\n`);
  const rows = scan.workspaces.map((ws) => [
    ws.relPath,
    ws.name,
    ws.kind,
    ws.git.branch || '-',
    ws.git.dirtyCount > 0 ? String(ws.git.dirtyCount) : '0',
    ws.description || '',
  ]);
  process.stdout.write(`${formatTable(rows, ['Path', 'Name', 'Kind', 'Branch', 'Dirty', 'Description'])}\n`);
}

function cmdStatus(targetDir) {
  const snapshot = getProjectSnapshot(targetDir, undefined, resolveDataDir());
  process.stdout.write(`Project: ${snapshot.projectName} (${snapshot.projectRoot})\n`);
  process.stdout.write(
    `Session: ${snapshot.session.sessionId} | Touched: ${snapshot.counts.touchedWorkspaces}/${snapshot.counts.totalWorkspaces} | Files: ${snapshot.session.touchedFileCount} | Tasks: ${snapshot.counts.doneTasks}/${snapshot.counts.totalTasks}\n\n`,
  );

  const touched = snapshot.workspaces.filter((w) => w.touchedInSession);
  if (touched.length === 0) {
    process.stdout.write('No files recorded in the current session yet.\n');
  } else {
    for (const ws of touched) {
      process.stdout.write(`[${ws.relPath}] ${ws.name} (${ws.sessionFileCount} touched)\n`);
      for (const f of ws.sessionFiles) {
        process.stdout.write(`  - ${f.relPath} (${f.action})\n`);
      }
    }
  }

  if (snapshot.session.tasks.length > 0) {
    process.stdout.write('\nTasks:\n');
    for (const t of snapshot.session.tasks) {
      const mark = t.status === 'done' ? '[x]' : t.status === 'in_progress' ? '[-]' : '[ ]';
      const scope = t.workspaces.length ? ` (${t.workspaces.join(', ')})` : '';
      process.stdout.write(`  ${mark} ${t.title}${scope}\n`);
    }
  }
}

function cmdInit(targetDir) {
  const existing = loadWorkspaceConfig(targetDir);
  const scan = scanProjectWorkspaces(targetDir);
  const workspaces = { ...existing.config.workspaces };
  for (const ws of scan.workspaces) {
    if (!workspaces[ws.id]) {
      workspaces[ws.id] = {
        name: ws.name,
        group: ws.group,
        description: ws.description,
      };
    }
  }
  const saved = saveWorkspaceConfig(targetDir, { ...existing.config, workspaces });
  process.stdout.write(`Wrote ${saved.configPath} with ${Object.keys(saved.config.workspaces).length} workspace entries.\n`);
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const targetDir = path.resolve(args[1] || process.cwd());

  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    printHelp();
    return;
  }
  if (cmd === 'scan') return cmdScan(targetDir);
  if (cmd === 'status') return cmdStatus(targetDir);
  if (cmd === 'init') return cmdInit(targetDir);

  process.stderr.write(`Unknown command: ${cmd}\n`);
  printHelp();
  process.exit(1);
}

main();
