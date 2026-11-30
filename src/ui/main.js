import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

const ToggleResultSchema = z.object({ isError: z.boolean().optional() }).passthrough();

const state = {
  snapshot: null,
  filter: 'all',
  query: '',
  expanded: new Set(),
  editingWs: null,
  canUpdateContext: false,
};

const app = new App({ name: 'Workspace Radar', version: '0.1.0' }, {});

const el = {
  projectSelect: document.getElementById('project-select'),
  sessionSelect: document.getElementById('session-select'),
  openPathBtn: document.getElementById('open-path-btn'),
  pathDrawer: document.getElementById('path-drawer'),
  drawerPathInput: document.getElementById('drawer-path-input'),
  refreshBtn: document.getElementById('refresh-btn'),
  errorBanner: document.getElementById('error-banner'),
  metricsBar: document.getElementById('metrics-bar'),
  focusBanner: document.getElementById('focus-banner'),
  controlsBar: document.getElementById('controls-bar'),
  searchInput: document.getElementById('search-input'),
  emptyState: document.getElementById('empty-state'),
  scanPathForm: document.getElementById('scan-path-form'),
  scanPathInput: document.getElementById('scan-path-input'),
  workspacesSection: document.getElementById('workspaces-section'),
  workspacesList: document.getElementById('workspaces-list'),
  tasksSection: document.getElementById('tasks-section'),
  tasksSummary: document.getElementById('tasks-summary'),
  tasksList: document.getElementById('tasks-list'),
  addTaskForm: document.getElementById('add-task-form'),
  taskTitleInput: document.getElementById('task-title-input'),
  taskWsSelect: document.getElementById('task-ws-select'),
};

function applyHostContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toFileUri(absPath) {
  const normalized = absPath.startsWith('/') ? absPath : `/${absPath}`;
  return `file://${encodeURI(normalized)}`;
}

async function openFileInHost(absPath) {
  if (!absPath) return;
  try {
    await app.request(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri: toFileUri(absPath) },
      },
      ToggleResultSchema,
    );
  } catch {
    // Host does not support toggle-aux-pane (e.g., global view or non-Antigravity host)
  }
}

function showError(msg) {
  if (!el.errorBanner) return;
  el.errorBanner.textContent = msg;
  el.errorBanner.classList.remove('hidden');
}

function clearError() {
  if (!el.errorBanner) return;
  el.errorBanner.textContent = '';
  el.errorBanner.classList.add('hidden');
}

async function callAppTool(name, args) {
  clearError();
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res?.structuredContent) {
      setSnapshot(res.structuredContent);
    }
  } catch (err) {
    showError(err?.message || 'Failed to communicate with Workspace Radar server.');
  }
}

function setSnapshot(snapshot) {
  if (!snapshot) return;
  state.snapshot = snapshot;
  if (state.expanded.size === 0 && Array.isArray(snapshot.workspaces)) {
    const touched = snapshot.workspaces.filter((w) => w.touchedInSession);
    for (const ws of touched.slice(0, 4)) {
      state.expanded.add(ws.id);
    }
  }
  render();
}

function renderProjects(snapshot) {
  const recent = Array.isArray(snapshot.recentProjects) ? snapshot.recentProjects : [];
  const options = new Map();
  if (snapshot.projectRoot) {
    options.set(snapshot.projectRoot, snapshot.projectName || snapshot.projectRoot);
  }
  for (const item of recent) {
    if (item?.projectRoot && !options.has(item.projectRoot)) {
      options.set(item.projectRoot, item.projectName || item.projectRoot);
    }
  }
  el.projectSelect.innerHTML = '';
  if (options.size === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No projects';
    el.projectSelect.appendChild(opt);
    return;
  }
  for (const [root, name] of options.entries()) {
    const opt = document.createElement('option');
    opt.value = root;
    opt.textContent = name;
    if (root === snapshot.projectRoot) opt.selected = true;
    el.projectSelect.appendChild(opt);
  }
}

function renderSessions(snapshot) {
  const list = Array.isArray(snapshot.sessions) ? snapshot.sessions : [];
  const activeId = snapshot.session?.sessionId || 'default';
  const map = new Map();
  for (const s of list) {
    if (s?.sessionId) map.set(s.sessionId, s);
  }
  if (!map.has(activeId)) {
    map.set(activeId, { sessionId: activeId, touchedFileCount: snapshot.session?.touchedFileCount || 0 });
  }

  el.sessionSelect.innerHTML = '';
  for (const [sid, info] of map.entries()) {
    const opt = document.createElement('option');
    opt.value = sid;
    const shortId = sid.length > 10 ? `${sid.slice(0, 8)}` : sid;
    const count = info.touchedFileCount || 0;
    opt.textContent = count > 0 ? `${shortId} (${count})` : shortId;
    if (sid === activeId) opt.selected = true;
    el.sessionSelect.appendChild(opt);
  }
}

function renderMetrics(snapshot) {
  const c = snapshot.counts || {};
  const cards = [
    { val: c.totalWorkspaces ?? 0, lbl: 'Workspaces' },
    { val: c.touchedWorkspaces ?? 0, lbl: 'Session Touched' },
    { val: c.dirtyWorkspaces ?? 0, lbl: 'Git Dirty' },
    { val: `${c.doneTasks ?? 0}/${c.totalTasks ?? 0}`, lbl: 'Tasks Done' },
  ];
  el.metricsBar.innerHTML = cards
    .map(
      (item) =>
        `<div class="metric-card"><div class="metric-val">${escapeHtml(item.val)}</div><div class="metric-lbl">${escapeHtml(item.lbl)}</div></div>`,
    )
    .join('');
}

function filterWorkspaces(workspaces) {
  const q = state.query.trim().toLowerCase();
  return workspaces.filter((ws) => {
    if (state.filter === 'touched' && !ws.touchedInSession) return false;
    if (state.filter === 'dirty' && !(ws.git?.dirtyCount > 0)) return false;
    if (!q) return true;
    const inHeader =
      ws.name.toLowerCase().includes(q) ||
      ws.relPath.toLowerCase().includes(q) ||
      (ws.description || '').toLowerCase().includes(q);
    if (inHeader) return true;
    const inSessionFiles = (ws.sessionFiles || []).some((f) => f.relPath.toLowerCase().includes(q));
    const inDirtyFiles = (ws.git?.modifiedFiles || []).some((f) => f.relPath.toLowerCase().includes(q));
    return inSessionFiles || inDirtyFiles;
  });
}

function renderWorkspaces(snapshot) {
  const filtered = filterWorkspaces(snapshot.workspaces || []);
  el.workspacesList.innerHTML = '';

  if (filtered.length === 0) {
    el.workspacesList.innerHTML = `<div class="ws-card"><div class="ws-header"><span class="ws-desc">No workspaces match current filter.</span></div></div>`;
    return;
  }

  for (const ws of filtered) {
    const card = document.createElement('div');
    card.className = `ws-card${ws.touchedInSession ? ' touched' : ''}`;
    const isExpanded = state.expanded.has(ws.id);

    const header = document.createElement('div');
    header.className = 'ws-header';
    header.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      if (state.expanded.has(ws.id)) state.expanded.delete(ws.id);
      else state.expanded.add(ws.id);
      renderWorkspaces(snapshot);
    });

    const left = document.createElement('div');
    const branchBadge = ws.git?.branch
      ? `<span class="badge badge-muted">${escapeHtml(ws.git.branch)}</span>`
      : '';
    const touchedBadge = ws.touchedInSession
      ? `<span class="badge badge-accent">${ws.sessionFileCount} session</span>`
      : '';
    const dirtyBadge =
      ws.git?.dirtyCount > 0
        ? `<span class="badge badge-warn">${ws.git.dirtyCount} dirty</span>`
        : '';

    left.innerHTML = `
      <div class="ws-title-row">
        <span class="ws-name">${escapeHtml(ws.name)}</span>
        <span class="ws-path">${escapeHtml(ws.relPath)}</span>
        ${touchedBadge}${dirtyBadge}${branchBadge}
      </div>
      ${ws.description ? `<div class="ws-desc">${escapeHtml(ws.description)}</div>` : ''}
    `;

    const actions = document.createElement('div');
    actions.className = 'ws-actions';

    if (state.canUpdateContext) {
      const attachBtn = document.createElement('button');
      attachBtn.className = 'ghost-btn';
      attachBtn.textContent = 'Focus';
      attachBtn.title = 'Attach workspace scope to your next message';
      attachBtn.addEventListener('click', async () => {
        await app.updateModelContext({
          content: [
            {
              type: 'text',
              text: `Workspace focus: ${ws.name} (${ws.absPath})`,
            },
          ],
        });
      });
      actions.appendChild(attachBtn);
    }

    const editBtn = document.createElement('button');
    editBtn.className = 'ghost-btn';
    editBtn.textContent = state.editingWs === ws.id ? 'Close' : 'Note';
    editBtn.addEventListener('click', () => {
      state.editingWs = state.editingWs === ws.id ? null : ws.id;
      if (!state.expanded.has(ws.id)) state.expanded.add(ws.id);
      renderWorkspaces(snapshot);
    });
    actions.appendChild(editBtn);

    header.appendChild(left);
    header.appendChild(actions);
    card.appendChild(header);

    if (isExpanded) {
      const body = document.createElement('div');
      body.className = 'ws-body';

      if (state.editingWs === ws.id) {
        const form = document.createElement('form');
        form.className = 'ws-edit-row';
        const input = document.createElement('input');
        input.className = 'ws-edit-input';
        input.placeholder = '1-line workspace note saved to .workspace-map.json';
        input.value = ws.description || '';
        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'primary-btn';
        saveBtn.textContent = 'Save';
        form.appendChild(input);
        form.appendChild(saveBtn);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          state.editingWs = null;
          await callAppTool('workspace_radar_ui_workspace', {
            projectRoot: snapshot.projectRoot,
            sessionId: snapshot.session?.sessionId,
            workspaceId: ws.id,
            description: input.value,
          });
        });
        body.appendChild(form);
      }

      if (ws.sessionFiles?.length > 0) {
        const sec = document.createElement('div');
        sec.className = 'file-list';
        for (const f of ws.sessionFiles) {
          const row = document.createElement('div');
          row.className = 'file-row';
          const btn = document.createElement('button');
          btn.className = 'file-link';
          btn.textContent = f.relPath;
          btn.title = f.absPath;
          btn.addEventListener('click', () => openFileInHost(f.absPath));
          const tag = document.createElement('span');
          tag.className = 'badge badge-accent';
          tag.textContent = f.action || 'edit';
          row.appendChild(btn);
          row.appendChild(tag);
          sec.appendChild(row);
        }
        body.appendChild(sec);
      }

      const sessionRelSet = new Set((ws.sessionFiles || []).map((f) => f.absPath));
      const extraDirty = (ws.git?.modifiedFiles || []).filter((f) => !sessionRelSet.has(f.absPath));
      if (extraDirty.length > 0) {
        const sec = document.createElement('div');
        sec.className = 'file-list';
        for (const f of extraDirty.slice(0, 12)) {
          const row = document.createElement('div');
          row.className = 'file-row';
          const btn = document.createElement('button');
          btn.className = 'file-link';
          btn.textContent = f.relPath;
          btn.addEventListener('click', () => openFileInHost(f.absPath));
          const tag = document.createElement('span');
          tag.className = 'badge badge-warn';
          tag.textContent = f.status;
          row.appendChild(btn);
          row.appendChild(tag);
          sec.appendChild(row);
        }
        body.appendChild(sec);
      }

      if ((ws.sessionFiles?.length || 0) === 0 && extraDirty.length === 0 && state.editingWs !== ws.id) {
        const hint = document.createElement('div');
        hint.className = 'ws-desc';
        hint.textContent = 'Clean working tree, no changes recorded in this session.';
        body.appendChild(hint);
      }

      card.appendChild(body);
    }

    el.workspacesList.appendChild(card);
  }
}

function renderTasks(snapshot) {
  const tasks = snapshot.session?.tasks || [];
  el.tasksSummary.textContent = `${snapshot.counts?.doneTasks ?? 0}/${snapshot.counts?.totalTasks ?? 0}`;
  el.tasksList.innerHTML = '';

  el.taskWsSelect.innerHTML = '<option value="">Any workspace</option>';
  for (const ws of snapshot.workspaces || []) {
    const opt = document.createElement('option');
    opt.value = ws.id;
    opt.textContent = ws.name;
    el.taskWsSelect.appendChild(opt);
  }

  for (const task of tasks) {
    const row = document.createElement('div');
    row.className = 'task-row';

    const left = document.createElement('div');
    left.className = 'task-left';

    const statusBtn = document.createElement('button');
    statusBtn.className = `task-status-btn ${task.status}`;
    statusBtn.textContent = task.status === 'done' ? '✓' : task.status === 'in_progress' ? '•' : '';
    statusBtn.title = `Status: ${task.status} (click to cycle)`;
    statusBtn.addEventListener('click', () =>
      callAppTool('workspace_radar_ui_task', {
        projectRoot: snapshot.projectRoot,
        sessionId: snapshot.session?.sessionId,
        op: 'toggle',
        id: task.id,
      }),
    );

    const title = document.createElement('span');
    title.className = `task-title ${task.status === 'done' ? 'done' : ''}`;
    title.textContent = task.title;
    left.appendChild(statusBtn);
    left.appendChild(title);

    for (const wsId of task.workspaces || []) {
      const chip = document.createElement('span');
      chip.className = 'badge badge-muted';
      chip.textContent = wsId;
      left.appendChild(chip);
    }

    const delBtn = document.createElement('button');
    delBtn.className = 'ghost-btn';
    delBtn.textContent = '×';
    delBtn.title = 'Remove task';
    delBtn.addEventListener('click', () =>
      callAppTool('workspace_radar_ui_task', {
        projectRoot: snapshot.projectRoot,
        sessionId: snapshot.session?.sessionId,
        op: 'delete',
        id: task.id,
      }),
    );

    row.appendChild(left);
    row.appendChild(delBtn);
    el.tasksList.appendChild(row);
  }
}

function render() {
  const snapshot = state.snapshot;
  if (!snapshot) return;

  renderProjects(snapshot);
  renderSessions(snapshot);
  renderMetrics(snapshot);

  if (snapshot.session?.summary) {
    el.focusBanner.textContent = snapshot.session.summary;
    el.focusBanner.classList.remove('hidden');
  } else {
    el.focusBanner.classList.add('hidden');
  }

  if (snapshot.empty || !snapshot.projectRoot) {
    el.emptyState.classList.remove('hidden');
    el.metricsBar.classList.add('hidden');
    el.controlsBar.classList.add('hidden');
    el.workspacesSection.classList.add('hidden');
    el.tasksSection.classList.add('hidden');
    return;
  }

  el.emptyState.classList.add('hidden');
  el.metricsBar.classList.remove('hidden');
  el.controlsBar.classList.remove('hidden');
  el.workspacesSection.classList.remove('hidden');
  el.tasksSection.classList.remove('hidden');

  renderWorkspaces(snapshot);
  renderTasks(snapshot);
}

for (const btn of document.querySelectorAll('.tab')) {
  btn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('.tab')) b.classList.remove('active');
    btn.classList.add('active');
    state.filter = btn.dataset.filter || 'all';
    render();
  });
}

el.searchInput.addEventListener('input', (e) => {
  state.query = e.target.value || '';
  render();
});

el.refreshBtn.addEventListener('click', () =>
  callAppTool('workspace_radar_ui_refresh', {
    projectRoot: state.snapshot?.projectRoot || undefined,
    sessionId: state.snapshot?.session?.sessionId || undefined,
  }),
);

el.projectSelect.addEventListener('change', (e) => {
  if (!e.target.value) return;
  state.expanded.clear();
  callAppTool('workspace_radar_ui_refresh', { projectRoot: e.target.value });
});

el.sessionSelect.addEventListener('change', (e) => {
  if (!e.target.value || !state.snapshot?.projectRoot) return;
  state.expanded.clear();
  callAppTool('workspace_radar_ui_refresh', {
    projectRoot: state.snapshot.projectRoot,
    sessionId: e.target.value,
  });
});

el.openPathBtn.addEventListener('click', () => {
  el.pathDrawer.classList.toggle('hidden');
  if (!el.pathDrawer.classList.contains('hidden')) {
    el.drawerPathInput.focus();
  }
});

el.pathDrawer.addEventListener('submit', async (e) => {
  e.preventDefault();
  const val = el.drawerPathInput.value.trim();
  if (!val) return;
  el.pathDrawer.classList.add('hidden');
  el.drawerPathInput.value = '';
  state.expanded.clear();
  await callAppTool('workspace_radar_ui_refresh', { projectRoot: val });
});

el.scanPathForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const val = el.scanPathInput.value.trim();
  if (!val) return;
  state.expanded.clear();
  await callAppTool('workspace_radar_ui_refresh', { projectRoot: val });
});

el.addTaskForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = el.taskTitleInput.value.trim();
  if (!title || !state.snapshot?.projectRoot) return;
  const wsId = el.taskWsSelect.value;
  el.taskTitleInput.value = '';
  await callAppTool('workspace_radar_ui_task', {
    projectRoot: state.snapshot.projectRoot,
    sessionId: state.snapshot.session?.sessionId,
    op: 'add',
    title,
    workspaces: wsId ? [wsId] : [],
    status: 'todo',
  });
});

// Register handlers before connect()
app.ontoolinput = () => {};
app.ontoolresult = (result) => {
  if (result?.structuredContent) {
    setSnapshot(result.structuredContent);
  }
};
app.onhostcontextchanged = applyHostContext;

async function boot() {
  await app.connect();
  applyHostContext(app.getHostContext());
  const caps = app.getHostCapabilities();
  state.canUpdateContext = Boolean(caps?.updateModelContext);
  setTimeout(() => {
    if (!state.snapshot) {
      callAppTool('workspace_radar_ui_refresh', {});
    }
  }, 300);
}

boot().catch((err) => {
  showError(err?.message || 'Workspace Radar failed to connect to host.');
});
