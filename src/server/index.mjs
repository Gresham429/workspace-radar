import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  expandUserPath,
  loadWorkspaceConfig,
  saveWorkspaceConfig,
  upsertWorkspaceEntry,
} from '../core/config.mjs';
import { scanProjectWorkspaces } from '../core/scanner.mjs';
import {
  ALL_SESSIONS_ID,
  addTask,
  addWorkspaceFolder,
  completeAllTasks,
  deleteTask,
  getPreferences,
  getProjectSnapshot,
  listRecentProjects,
  removeWorkspaceFolder,
  resolveDataDir,
  resolveDefaultProject,
  setPreferences,
  syncSessionPlan,
  toggleTaskStatus,
} from '../core/tracker.mjs';

const APP_RESOURCE_URI = 'ui://workspace-radar/app.html';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseCliArgs(argv) {
  let dataDir;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length);
    }
  }
  return { dataDir: resolveDataDir(dataDir) };
}

function loadUiHtml() {
  const candidates = [
    process.env.WORKSPACE_RADAR_UI_HTML,
    path.resolve(__dirname, 'ui.html'),
    path.resolve(__dirname, '../../dist/ui.html'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, 'utf8');
    }
  }
  return '<!doctype html><html><body><p>Workspace Radar UI bundle not found. Run npm run build.</p></body></html>';
}

function formatSnapshotMarkdown(snapshot) {
  const { projectName, projectRoot, counts, session, workspaces } = snapshot;
  const sessionLabel = session.sessionId === ALL_SESSIONS_ID ? 'All sessions' : session.sessionId;
  const lines = [
    `# Workspace Radar: ${projectName}`,
    `- Root: \`${projectRoot}\``,
    `- Session: \`${sessionLabel}\` (${counts.touchedWorkspaces}/${counts.totalWorkspaces} workspaces touched, ${session.touchedFileCount} files, ${counts.dirtyWorkspaces} git dirty, ${counts.doneTasks}/${counts.totalTasks} tasks done)`,
  ];

  if (session.summary) {
    lines.push(`- Focus: ${session.summary}`);
  }

  const touched = workspaces.filter((w) => w.touchedInSession);
  if (touched.length > 0) {
    lines.push('', '## Touched This Session');
    for (const ws of touched) {
      const filesPreview = ws.sessionFiles
        .slice(0, 5)
        .map((f) => `\`${f.relPath}\``)
        .join(', ');
      const more = ws.sessionFiles.length > 5 ? ` (+${ws.sessionFiles.length - 5} more)` : '';
      lines.push(`- **${ws.name}** (\`${ws.relPath}\`) — ${ws.sessionFileCount} file(s): ${filesPreview}${more}`);
    }
  }

  lines.push('', '## Workspaces');
  for (const ws of workspaces) {
    const branch = ws.git.branch ? ` [${ws.git.branch}]` : '';
    const dirty = ws.git.dirtyCount > 0 ? ` (${ws.git.dirtyCount} dirty)` : '';
    const desc = ws.description ? ` — ${ws.description}` : '';
    lines.push(`- **${ws.name}** (\`${ws.relPath}\`)${branch}${dirty}${desc}`);
  }

  if (session.tasks.length > 0) {
    lines.push('', '## Session Tasks');
    for (const task of session.tasks) {
      const mark = task.status === 'done' ? '[x]' : task.status === 'in_progress' ? '[-]' : '[ ]';
      const scope = task.workspaces?.length ? ` (${task.workspaces.join(', ')})` : '';
      lines.push(`- ${mark} ${task.title}${scope}`);
    }
  }

  return lines.join('\n');
}

function resolveTargetProject(requestedRoot, dataDir) {
  if (requestedRoot && String(requestedRoot).trim()) {
    const resolved = path.resolve(expandUserPath(requestedRoot));
    if (fs.existsSync(resolved)) return resolved;
  }
  return resolveDefaultProject(dataDir);
}

const TOOL_DEFINITIONS = [
  {
    name: 'workspace_radar_open',
    title: 'Workspace Radar',
    description:
      'Open the Workspace Radar interactive panel showing project workspaces, files modified in the current session, git status, and workspace-linked tasks.',
    inputSchema: {
      type: 'object',
      properties: {
        projectRoot: { type: 'string', description: 'Optional absolute project root path.' },
        workspacePaths: { type: 'array', items: { type: 'string' }, description: 'Optional additional mounted project roots.' },
        sessionId: { type: 'string', description: 'Optional session identifier.' },
      },
    },
    _meta: {
      ui: { resourceUri: APP_RESOURCE_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Workspace Radar' },
          { type: 'global', title: 'Workspace Radar' },
        ],
      },
    },
  },
  {
    name: 'workspace_radar_scan',
    title: 'Scan Project Workspaces',
    description:
      'Scan a multi-folder project to list workspaces, git branch/dirty counts, and current session change attribution.',
    inputSchema: {
      type: 'object',
      properties: {
        projectRoot: { type: 'string', description: 'Absolute path to the project root.' },
        workspacePaths: { type: 'array', items: { type: 'string' }, description: 'Optional additional mounted project roots.' },
        sessionId: { type: 'string', description: 'Optional session identifier.' },
      },
    },
  },
  {
    name: 'workspace_radar_sync_plan',
    title: 'Sync Session Plan & Progress',
    description:
      'Update what was done, what is in progress, and what comes next, linking each item to affected workspaces and optionally recording touched files.',
    inputSchema: {
      type: 'object',
      required: ['projectRoot'],
      properties: {
        projectRoot: { type: 'string', description: 'Absolute path to the project root.' },
        sessionId: { type: 'string', description: 'Optional session identifier.' },
        summary: { type: 'string', description: 'Concise 1-line summary of the session focus.' },
        summaryZh: { type: 'string', description: 'Optional Chinese summary of the session focus.' },
        summaryEn: { type: 'string', description: 'Optional English summary of the session focus.' },
        replaceTasks: { type: 'boolean', description: 'If true, replace existing session tasks.' },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            required: ['title'],
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              titleZh: { type: 'string' },
              titleEn: { type: 'string' },
              status: { type: 'string', enum: ['done', 'in_progress', 'todo'] },
              workspaces: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        touchedFiles: {
          type: 'array',
          items: {
            type: 'object',
            required: ['path'],
            properties: {
              path: { type: 'string' },
              action: { type: 'string' },
            },
          },
        },
      },
    },
    _meta: {
      ui: { resourceUri: APP_RESOURCE_URI },
    },
  },
  {
    name: 'workspace_radar_config',
    title: 'Configure Workspace Map',
    description: 'Read, initialize, or update `.workspace-map.json` metadata for project workspaces.',
    inputSchema: {
      type: 'object',
      required: ['projectRoot', 'action'],
      properties: {
        projectRoot: { type: 'string' },
        action: { type: 'string', enum: ['get', 'init', 'upsert_workspace'] },
        workspaceId: { type: 'string' },
        name: { type: 'string' },
        group: { type: 'string' },
        description: { type: 'string' },
        pinned: { type: 'boolean' },
      },
    },
  },
  {
    name: 'workspace_radar_ui_refresh',
    title: 'Refresh Workspace Radar UI',
    description: 'App-only refresh for the Workspace Radar view.',
    inputSchema: {
      type: 'object',
      properties: {
        projectRoot: { type: 'string' },
        sessionId: { type: 'string' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'workspace_radar_ui_task',
    title: 'Update Workspace Task',
    description: 'App-only task CRUD for the Workspace Radar UI.',
    inputSchema: {
      type: 'object',
      required: ['projectRoot', 'op'],
      properties: {
        projectRoot: { type: 'string' },
        sessionId: { type: 'string' },
        targetSessionId: { type: 'string' },
        op: { type: 'string', enum: ['add', 'toggle', 'delete', 'complete_all'] },
        id: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string', enum: ['done', 'in_progress', 'todo'] },
        workspaces: { type: 'array', items: { type: 'string' } },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'workspace_radar_ui_workspace',
    title: 'Edit Workspace Metadata',
    description: 'App-only metadata update saved to .workspace-map.json.',
    inputSchema: {
      type: 'object',
      required: ['projectRoot', 'workspaceId'],
      properties: {
        projectRoot: { type: 'string' },
        sessionId: { type: 'string' },
        workspaceId: { type: 'string' },
        name: { type: 'string' },
        group: { type: 'string' },
        description: { type: 'string' },
        descriptionZh: { type: 'string' },
        descriptionEn: { type: 'string' },
        pinned: { type: 'boolean' },
        lang: { type: 'string', enum: ['zh', 'en'] },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'workspace_radar_ui_prefs',
    title: 'Update UI Preferences',
    description: 'App-only UI language preference update.',
    inputSchema: {
      type: 'object',
      required: ['lang'],
      properties: {
        lang: { type: 'string', enum: ['zh', 'en'] },
        projectRoot: { type: 'string' },
        sessionId: { type: 'string' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'workspace_radar_ui_projects',
    title: 'List Tracked Projects',
    description: 'App-only list of recent projects.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'workspace_radar_ui_folders',
    title: 'Manage Mounted Folders',
    description: 'App-only add or remove mounted folder roots for the current project.',
    inputSchema: {
      type: 'object',
      required: ['projectRoot', 'op', 'folderPath'],
      properties: {
        projectRoot: { type: 'string' },
        sessionId: { type: 'string' },
        op: { type: 'string', enum: ['add', 'remove'] },
        folderPath: { type: 'string' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
];

function emptySnapshotResponse(dataDir) {
  const recentProjects = listRecentProjects(dataDir);
  const prefs = getPreferences(dataDir);
  const structured = {
    empty: true,
    lang: prefs.lang,
    projectRoot: null,
    projectName: 'No Project Selected',
    counts: { totalWorkspaces: 0, touchedWorkspaces: 0, dirtyWorkspaces: 0, totalTasks: 0, doneTasks: 0 },
    session: { sessionId: 'default', summary: '', touchedFileCount: 0, tasks: [] },
    workspaces: [],
    recentProjects,
  };
  return {
    content: [
      {
        type: 'text',
        text: 'No active project found yet. Provide a `projectRoot` path or edit a file in a workspace to start tracking.',
      },
    ],
    structuredContent: structured,
  };
}

function snapshotResponse(snapshot) {
  return {
    content: [{ type: 'text', text: formatSnapshotMarkdown(snapshot) }],
    structuredContent: snapshot,
  };
}

export function createRadarServer({ dataDir }) {
  const server = new Server(
    { name: 'workspace-radar', version: '0.1.0' },
    { capabilities: { tools: {}, resources: {} } },
  );

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: APP_RESOURCE_URI,
        name: 'Workspace Radar UI',
        description: 'Interactive workspace map and session change attribution panel.',
        mimeType: 'text/html;profile=mcp-app',
        _meta: { ui: { prefersBorder: false } },
      },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    if (req.params.uri !== APP_RESOURCE_URI) {
      throw new Error(`Unknown resource URI: ${req.params.uri}`);
    }
    return {
      contents: [
        {
          uri: APP_RESOURCE_URI,
          mimeType: 'text/html;profile=mcp-app',
          text: loadUiHtml(),
        },
      ],
    };
  });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOL_DEFINITIONS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const name = req.params.name;
    const args = req.params.arguments || {};

    if (name === 'workspace_radar_open' || name === 'workspace_radar_scan' || name === 'workspace_radar_ui_refresh') {
      const projectRoot = resolveTargetProject(args.projectRoot, dataDir);
      if (!projectRoot) return emptySnapshotResponse(dataDir);
      const force = name === 'workspace_radar_ui_refresh' || name === 'workspace_radar_open';
      const workspacePaths = Array.isArray(args.workspacePaths) ? args.workspacePaths : undefined;
      const snapshot = getProjectSnapshot(projectRoot, args.sessionId, dataDir, { force, workspacePaths });
      return snapshotResponse(snapshot);
    }

    if (name === 'workspace_radar_sync_plan') {
      const parsed = z
        .object({
          projectRoot: z.string().min(1),
          sessionId: z.string().optional(),
          summary: z.string().optional(),
          summaryZh: z.string().optional(),
          summaryEn: z.string().optional(),
          replaceTasks: z.boolean().optional(),
          tasks: z
            .array(
              z.object({
                id: z.string().optional(),
                title: z.string().min(1),
                titleZh: z.string().optional(),
                titleEn: z.string().optional(),
                status: z.enum(['done', 'in_progress', 'todo']).optional(),
                workspaces: z.array(z.string()).optional(),
              }),
            )
            .optional(),
          touchedFiles: z
            .array(
              z.object({
                path: z.string().min(1),
                action: z.string().optional(),
              }),
            )
            .optional(),
        })
        .parse(args);

      const snapshot = syncSessionPlan(
        parsed.projectRoot,
        parsed.sessionId,
        {
          summary: parsed.summary,
          summaryZh: parsed.summaryZh,
          summaryEn: parsed.summaryEn,
          replaceTasks: parsed.replaceTasks,
          tasks: parsed.tasks,
          touchedFiles: parsed.touchedFiles,
        },
        dataDir,
      );
      return snapshotResponse(snapshot);
    }

    if (name === 'workspace_radar_config') {
      const parsed = z
        .object({
          projectRoot: z.string().min(1),
          action: z.enum(['get', 'init', 'upsert_workspace']),
          workspaceId: z.string().optional(),
          name: z.string().optional(),
          group: z.string().optional(),
          description: z.string().optional(),
          pinned: z.boolean().optional(),
        })
        .parse(args);

      const resolvedRoot = path.resolve(parsed.projectRoot);
      if (parsed.action === 'get') {
        const res = loadWorkspaceConfig(resolvedRoot);
        return {
          content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
          structuredContent: res,
        };
      }
      if (parsed.action === 'init') {
        const existing = loadWorkspaceConfig(resolvedRoot);
        const scan = scanProjectWorkspaces(resolvedRoot);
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
        const saved = saveWorkspaceConfig(resolvedRoot, { ...existing.config, workspaces });
        return {
          content: [{ type: 'text', text: `Initialized ${saved.configPath}` }],
          structuredContent: saved,
        };
      }
      if (!parsed.workspaceId) {
        throw new Error('workspaceId is required for upsert_workspace');
      }
      const saved = upsertWorkspaceEntry(resolvedRoot, parsed.workspaceId, {
        name: parsed.name,
        group: parsed.group,
        description: parsed.description,
        pinned: parsed.pinned,
      });
      return {
        content: [{ type: 'text', text: `Updated ${parsed.workspaceId} in ${saved.configPath}` }],
        structuredContent: saved,
      };
    }

    if (name === 'workspace_radar_ui_task') {
      const parsed = z
        .object({
          projectRoot: z.string().min(1),
          sessionId: z.string().optional(),
          targetSessionId: z.string().optional(),
          op: z.enum(['add', 'toggle', 'delete', 'complete_all']),
          id: z.string().optional(),
          title: z.string().optional(),
          status: z.enum(['done', 'in_progress', 'todo']).optional(),
          workspaces: z.array(z.string()).optional(),
        })
        .parse(args);

      let snapshot;
      if (parsed.op === 'add') {
        snapshot = addTask(
          parsed.projectRoot,
          parsed.sessionId,
          parsed.title || '',
          parsed.workspaces || [],
          parsed.status || 'todo',
          dataDir,
        );
      } else if (parsed.op === 'toggle') {
        snapshot = toggleTaskStatus(parsed.projectRoot, parsed.sessionId, parsed.id, parsed.status, dataDir, {
          targetSessionId: parsed.targetSessionId,
        });
      } else if (parsed.op === 'complete_all') {
        snapshot = completeAllTasks(parsed.projectRoot, parsed.sessionId, dataDir);
      } else {
        snapshot = deleteTask(parsed.projectRoot, parsed.sessionId, parsed.id, dataDir, {
          targetSessionId: parsed.targetSessionId,
        });
      }
      return snapshotResponse(snapshot);
    }

    if (name === 'workspace_radar_ui_workspace') {
      const parsed = z
        .object({
          projectRoot: z.string().min(1),
          sessionId: z.string().optional(),
          workspaceId: z.string().min(1),
          name: z.string().optional(),
          group: z.string().optional(),
          description: z.string().optional(),
          descriptionZh: z.string().optional(),
          descriptionEn: z.string().optional(),
          pinned: z.boolean().optional(),
          lang: z.enum(['zh', 'en']).optional(),
        })
        .parse(args);

      const patch = {
        name: parsed.name,
        group: parsed.group,
        description: parsed.description,
        descriptionZh: parsed.descriptionZh,
        descriptionEn: parsed.descriptionEn,
        pinned: parsed.pinned,
      };
      if (parsed.description !== undefined) {
        if (parsed.lang === 'zh' && parsed.descriptionZh === undefined) {
          patch.descriptionZh = parsed.description;
          delete patch.description;
        } else if (parsed.lang === 'en' && parsed.descriptionEn === undefined) {
          patch.descriptionEn = parsed.description;
          delete patch.description;
        }
      }

      upsertWorkspaceEntry(parsed.projectRoot, parsed.workspaceId, patch);
      const snapshot = getProjectSnapshot(parsed.projectRoot, parsed.sessionId, dataDir);
      return snapshotResponse(snapshot);
    }

    if (name === 'workspace_radar_ui_prefs') {
      const parsed = z
        .object({
          lang: z.enum(['zh', 'en']),
          projectRoot: z.string().optional(),
          sessionId: z.string().optional(),
        })
        .parse(args);

      setPreferences({ lang: parsed.lang }, dataDir);
      const projectRoot = resolveTargetProject(parsed.projectRoot, dataDir);
      if (!projectRoot) return emptySnapshotResponse(dataDir);
      const snapshot = getProjectSnapshot(projectRoot, parsed.sessionId, dataDir);
      return snapshotResponse(snapshot);
    }

    if (name === 'workspace_radar_ui_projects') {
      const recentProjects = listRecentProjects(dataDir);
      return {
        content: [{ type: 'text', text: JSON.stringify(recentProjects, null, 2) }],
        structuredContent: { recentProjects },
      };
    }

    if (name === 'workspace_radar_ui_folders') {
      const parsed = z
        .object({
          projectRoot: z.string().min(1),
          sessionId: z.string().optional(),
          op: z.enum(['add', 'remove']),
          folderPath: z.string().min(1),
        })
        .parse(args);

      const snapshot =
        parsed.op === 'add'
          ? addWorkspaceFolder(parsed.projectRoot, parsed.folderPath, parsed.sessionId, dataDir)
          : removeWorkspaceFolder(parsed.projectRoot, parsed.folderPath, parsed.sessionId, dataDir);
      return snapshotResponse(snapshot);
    }

    throw new Error(`Unknown tool: ${name}`);
  });

  return server;
}

async function main() {
  const { dataDir } = parseCliArgs(process.argv.slice(2));
  const server = createRadarServer({ dataDir });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().catch((err) => {
    process.stderr.write(`${err?.stack || err}\n`);
    process.exit(1);
  });
}
