import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

const ToggleResultSchema = z.object({ isError: z.boolean().optional() }).passthrough();

const HUE_PALETTE = [
  'var(--hue-indigo)',
  'var(--hue-sky)',
  'var(--hue-teal)',
  'var(--hue-amber)',
  'var(--hue-violet)',
  'var(--hue-emerald)',
  'var(--hue-rose)',
];

const ICONS = {
  grid: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>',
  pulse: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
  branch: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>',
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  folder: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  pkg: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 9.4l-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>',
  file: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  chevDown: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  chevRight: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
};

const state = {
  snapshot: null,
  filter: 'all',
  query: '',
  expanded: new Set(),
  editingWs: null,
  canUpdateContext: false,
  hueMap: new Map(),
};

const app = new App({ name: 'Workspace Radar', version: '0.1.0' }, {});

const el = {
  projectSelect: document.getElementById('project-select'),
  sessionSelect: document.getElementById('session-select'),
  openPathBtn: document.getElementById('open-path-btn'),
  pathDrawer: document.getElementById('path-drawer'),
  drawerPathInput: document.getElementById('drawer-path-input'),
  refreshBtn: document.getElementById('refresh-btn'),
  projectPathBar: document.getElementById('project-path-bar'),
  projectPathText: document.getElementById('project-path-text'),
  copyProjectPathBtn: document.getElementById('copy-project-path-btn'),
  errorBanner: document.getElementById('error-banner'),
  metricsBar: document.getElementById('metrics-bar'),
  focusBanner: document.getElementById('focus-banner'),
  controlsBar: document.getElementById('controls-bar'),
  searchInput: document.getElementById('search-input'),
  emptyState: document.getElementById('empty-state'),
  scanPathForm: document.getElementById('scan-path-form'),
  scanPathInput: document.getElementById('scan-path-input'),
  workspacesSection: document.getElementById('workspaces-section'),
  workspacesSummary: document.getElementById('workspaces-summary'),
  workspacesList: document.getElementById('workspaces-list'),
  tasksSection: document.getElementById('tasks-section'),
  tasksSummary: document.getElementById('tasks-summary'),
  kanbanBoard: document.getElementById('kanban-board'),
  addTaskForm: document.getElementById('add-task-form'),
  taskTitleInput: document.getElementById('task-title-input'),
  taskWsSelect: document.getElementById('task-ws-select'),
  taskStatusSelect: document.getElementById('task-status-select'),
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

function getWorkspaceHue(wsId) {
  if (state.hueMap.has(wsId)) return state.hueMap.get(wsId);
  let hash = 0;
  for (let i = 0; i < wsId.length; i += 1) {
    hash = (hash * 31 + wsId.charCodeAt(i)) >>> 0;
  }
  return HUE_PALETTE[hash % HUE_PALETTE.length];
}

function rebuildHueMap(workspaces = []) {
  state.hueMap.clear();
  workspaces.forEach((ws, idx) => {
    state.hueMap.set(ws.id, HUE_PALETTE[idx % HUE_PALETTE.length]);
  });
}

async function copyText(text, btnEl) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (btnEl) {
      const prev = btnEl.textContent;
      btnEl.textContent = 'Copied';
      setTimeout(() => {
        btnEl.textContent = prev;
      }, 1200);
    }
  } catch {
    // Clipboard unavailable
  }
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
    // Host does not support toggle-aux-pane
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
  el.refreshBtn.classList.add('spinning');
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res?.structuredContent) {
      setSnapshot(res.structuredContent);
    }
  } catch (err) {
    showError(err?.message || 'Failed to communicate with Workspace Radar server.');
  } finally {
    el.refreshBtn.classList.remove('spinning');
  }
}

function setSnapshot(snapshot) {
  if (!snapshot) return;
  state.snapshot = snapshot;
  rebuildHueMap(snapshot.workspaces || []);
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
    const shortId = sid.length > 10 ? sid.slice(0, 8) : sid;
    const count = info.touchedFileCount || 0;
    opt.textContent = count > 0 ? `${shortId} (${count})` : shortId;
    if (sid === activeId) opt.selected = true;
    el.sessionSelect.appendChild(opt);
  }
}

function renderMetrics(snapshot) {
  const c = snapshot.counts || {};
  const totalTasks = c.totalTasks ?? 0;
  const doneTasks = c.doneTasks ?? 0;
  const pct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const cards = [
    {
      val: c.totalWorkspaces ?? 0,
      lbl: 'Workspaces',
      icon: ICONS.grid,
      tone: 'tone-indigo',
      cardClass: 'tone-indigo',
    },
    {
      val: c.touchedWorkspaces ?? 0,
      lbl: 'Session Touched',
      icon: ICONS.pulse,
      tone: 'tone-sky',
      cardClass: `tone-sky${(c.touchedWorkspaces ?? 0) > 0 ? ' active-accent' : ''}`,
    },
    {
      val: c.dirtyWorkspaces ?? 0,
      lbl: 'Git Dirty',
      icon: ICONS.branch,
      tone: 'tone-amber',
      cardClass: `tone-amber${(c.dirtyWorkspaces ?? 0) > 0 ? ' active-warn' : ''}`,
    },
    {
      val: `${doneTasks}/${totalTasks}`,
      lbl: 'Tasks Done',
      icon: ICONS.check,
      tone: 'tone-emerald',
      cardClass: 'tone-emerald',
      progress: totalTasks > 0 ? pct : null,
    },
  ];

  el.metricsBar.innerHTML = cards
    .map(
      (item) => `
      <div class="metric-card ${item.cardClass}">
        <span class="metric-icon ${item.tone}" aria-hidden="true">${item.icon}</span>
        <div class="metric-meta">
          <div class="metric-val">${escapeHtml(item.val)}</div>
          <div class="metric-lbl">${escapeHtml(item.lbl)}</div>
          ${
            item.progress !== null && item.progress !== undefined
              ? `<div class="metric-progress"><div class="metric-progress-fill" style="width:${item.progress}%"></div></div>`
              : ''
          }
        </div>
      </div>`,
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
      (ws.displayPath || '').toLowerCase().includes(q) ||
      (ws.description || '').toLowerCase().includes(q);
    if (inHeader) return true;
    const inSessionFiles = (ws.sessionFiles || []).some((f) => f.relPath.toLowerCase().includes(q));
    const inDirtyFiles = (ws.git?.modifiedFiles || []).some((f) => f.relPath.toLowerCase().includes(q));
    return inSessionFiles || inDirtyFiles;
  });
}

function createFileRows(files, badgeClass, labelFn, wsSectionTitle) {
  const wrap = document.createElement('div');
  const title = document.createElement('div');
  title.className = 'ws-subhead';
  title.textContent = wsSectionTitle;
  wrap.appendChild(title);

  const list = document.createElement('div');
  list.className = 'file-list';
  for (const f of files) {
    const row = document.createElement('div');
    row.className = 'file-row';
    const btn = document.createElement('button');
    btn.className = 'file-link';
    btn.innerHTML = `${ICONS.file}<span>${escapeHtml(f.relPath)}</span>`;
    btn.title = f.absPath;
    btn.addEventListener('click', () => openFileInHost(f.absPath));
    const tag = document.createElement('span');
    tag.className = `badge ${badgeClass}`;
    tag.textContent = labelFn(f);
    row.appendChild(btn);
    row.appendChild(tag);
    list.appendChild(row);
  }
  wrap.appendChild(list);
  return wrap;
}

function renderWorkspaces(snapshot) {
  const filtered = filterWorkspaces(snapshot.workspaces || []);
  el.workspacesSummary.textContent = String(filtered.length);
  el.workspacesList.innerHTML = '';

  if (filtered.length === 0) {
    el.workspacesList.innerHTML = `<div class="ws-card"><div class="ws-header"><span class="ws-desc">No workspaces match current filter.</span></div></div>`;
    return;
  }

  for (const ws of filtered) {
    const hue = getWorkspaceHue(ws.id);
    const card = document.createElement('div');
    card.className = `ws-card${ws.touchedInSession ? ' touched' : ''}`;
    card.style.setProperty('--ws-hue', hue);
    const isExpanded = state.expanded.has(ws.id);

    const header = document.createElement('div');
    header.className = 'ws-header';
    header.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      if (state.expanded.has(ws.id)) state.expanded.delete(ws.id);
      else state.expanded.add(ws.id);
      renderWorkspaces(snapshot);
    });

    const main = document.createElement('div');
    main.className = 'ws-main';

    const chev = document.createElement('span');
    chev.className = 'ws-chevron';
    chev.innerHTML = isExpanded ? ICONS.chevDown : ICONS.chevRight;

    const kindIcon = document.createElement('span');
    kindIcon.className = 'ws-kind-icon';
    kindIcon.innerHTML = ws.kind === 'package' ? ICONS.pkg : ICONS.folder;

    const info = document.createElement('div');
    info.className = 'ws-info';

    const branchBadge = ws.git?.branch
      ? `<span class="badge badge-branch">${ICONS.branch}${escapeHtml(ws.git.branch)}</span>`
      : '';
    const touchedBadge = ws.touchedInSession
      ? `<span class="badge badge-accent">${ws.sessionFileCount} session</span>`
      : '';
    const dirtyBadge =
      ws.git?.dirtyCount > 0
        ? `<span class="badge badge-warn">${ws.git.dirtyCount} dirty</span>`
        : '';
    const taskCountBadge =
      ws.linkedTasks?.length > 0
        ? `<span class="badge badge-ok">${ws.linkedTasks.length} task${ws.linkedTasks.length > 1 ? 's' : ''}</span>`
        : '';

    const pathText = ws.displayPath || ws.absPath || ws.relPath;
    const descTag =
      ws.descriptionSource === 'config'
        ? 'note'
        : ws.descriptionSource === 'auto'
          ? 'auto'
          : '';

    info.innerHTML = `
      <div class="ws-title-row">
        <span class="ws-name">${escapeHtml(ws.name)}</span>
        ${touchedBadge}${dirtyBadge}${branchBadge}${taskCountBadge}
      </div>
      <div class="ws-local-path-row">
        <code class="ws-local-path" title="${escapeHtml(ws.absPath || pathText)}">${escapeHtml(pathText)}</code>
      </div>
      ${
        ws.description
          ? `<div class="ws-desc-row">${descTag ? `<span class="ws-desc-tag">${descTag}</span>` : ''}<span class="ws-desc">${escapeHtml(ws.description)}</span></div>`
          : ''
      }
    `;

    const pathRow = info.querySelector('.ws-local-path-row');
    if (pathRow && ws.absPath) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'ws-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.title = `Copy ${ws.absPath}`;
      copyBtn.addEventListener('click', () => copyText(ws.absPath, copyBtn));
      pathRow.appendChild(copyBtn);
    }

    main.appendChild(chev);
    main.appendChild(kindIcon);
    main.appendChild(info);

    const actions = document.createElement('div');
    actions.className = 'ws-actions';

    if (state.canUpdateContext) {
      const attachBtn = document.createElement('button');
      attachBtn.className = 'ghost-btn';
      attachBtn.textContent = 'Focus';
      attachBtn.title = 'Attach workspace scope to your next message';
      attachBtn.addEventListener('click', async () => {
        await app.updateModelContext({
          content: [{ type: 'text', text: `Workspace focus: ${ws.name} (${ws.absPath})` }],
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

    header.appendChild(main);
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
        body.appendChild(
          createFileRows(
            ws.sessionFiles,
            'badge-accent',
            (f) => f.action || 'edit',
            'Touched This Session',
          ),
        );
      }

      const sessionAbsSet = new Set((ws.sessionFiles || []).map((f) => f.absPath));
      const extraDirty = (ws.git?.modifiedFiles || []).filter((f) => !sessionAbsSet.has(f.absPath));
      if (extraDirty.length > 0) {
        body.appendChild(
          createFileRows(
            extraDirty.slice(0, 12),
            'badge-warn',
            (f) => f.status,
            'Git Uncommitted',
          ),
        );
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

function makeMoveButton(label, nextStatus, task, snapshot) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mini-btn';
  btn.textContent = label;
  btn.addEventListener('click', () =>
    callAppTool('workspace_radar_ui_task', {
      projectRoot: snapshot.projectRoot,
      sessionId: snapshot.session?.sessionId,
      op: 'toggle',
      id: task.id,
      status: nextStatus,
    }),
  );
  return btn;
}

function renderKanban(snapshot) {
  const tasks = snapshot.session?.tasks || [];
  el.tasksSummary.textContent = `${snapshot.counts?.doneTasks ?? 0}/${snapshot.counts?.totalTasks ?? 0}`;
  el.kanbanBoard.innerHTML = '';

  el.taskWsSelect.innerHTML = '<option value="">Any workspace</option>';
  for (const ws of snapshot.workspaces || []) {
    const opt = document.createElement('option');
    opt.value = ws.id;
    opt.textContent = ws.name;
    el.taskWsSelect.appendChild(opt);
  }

  if (tasks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'kanban-empty-banner';
    empty.textContent =
      'Tasks auto-sync from agent steps (update_steps / workspace_radar_sync_plan), or add one below.';
    el.kanbanBoard.appendChild(empty);
    return;
  }

  const lanes = [
    { key: 'in_progress', title: 'Doing', laneClass: 'lane-doing' },
    { key: 'todo', title: 'Next', laneClass: 'lane-next' },
    { key: 'done', title: 'Done', laneClass: 'lane-done' },
  ];

  for (const lane of lanes) {
    const laneTasks = tasks.filter((t) => t.status === lane.key);
    const col = document.createElement('div');
    col.className = `kanban-col ${lane.laneClass}`;

    const head = document.createElement('div');
    head.className = 'kanban-col-head';
    head.innerHTML = `
      <span class="kanban-col-title"><span class="lane-dot"></span>${lane.title}</span>
      <span class="lane-count">${laneTasks.length}</span>
    `;
    col.appendChild(head);

    const cardsWrap = document.createElement('div');
    cardsWrap.className = 'kanban-cards';

    if (laneTasks.length === 0) {
      const emptyLane = document.createElement('div');
      emptyLane.className = 'kanban-empty';
      emptyLane.textContent = 'No items';
      cardsWrap.appendChild(emptyLane);
    } else {
      for (const task of laneTasks) {
        const card = document.createElement('div');
        card.className = 'kanban-card';

        const top = document.createElement('div');
        top.className = 'kanban-card-top';
        const title = document.createElement('span');
        title.className = `kanban-card-title${task.status === 'done' ? ' done' : ''}`;
        title.textContent = task.title;

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'kanban-card-del';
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

        top.appendChild(title);
        top.appendChild(delBtn);
        card.appendChild(top);

        const foot = document.createElement('div');
        foot.className = 'kanban-card-foot';

        const tags = document.createElement('div');
        tags.className = 'kanban-tags';
        for (const wsId of task.workspaces || []) {
          const chip = document.createElement('span');
          chip.className = 'ws-chip';
          chip.style.setProperty('--chip-hue', getWorkspaceHue(wsId));
          chip.textContent = wsId;
          tags.appendChild(chip);
        }

        const moves = document.createElement('div');
        moves.className = 'kanban-move-btns';
        if (lane.key === 'todo') {
          moves.appendChild(makeMoveButton('Start', 'in_progress', task, snapshot));
          moves.appendChild(makeMoveButton('Done', 'done', task, snapshot));
        } else if (lane.key === 'in_progress') {
          moves.appendChild(makeMoveButton('Next', 'todo', task, snapshot));
          moves.appendChild(makeMoveButton('Done', 'done', task, snapshot));
        } else {
          moves.appendChild(makeMoveButton('Reopen', 'todo', task, snapshot));
        }

        foot.appendChild(tags);
        foot.appendChild(moves);
        card.appendChild(foot);
        cardsWrap.appendChild(card);
      }
    }

    col.appendChild(cardsWrap);
    el.kanbanBoard.appendChild(col);
  }
}

function render() {
  const snapshot = state.snapshot;
  if (!snapshot) return;

  renderProjects(snapshot);
  renderSessions(snapshot);
  renderMetrics(snapshot);

  if (snapshot.session?.summary) {
    el.focusBanner.innerHTML = `<span class="focus-tag">Focus</span><span>${escapeHtml(snapshot.session.summary)}</span>`;
    el.focusBanner.classList.remove('hidden');
  } else {
    el.focusBanner.classList.add('hidden');
  }

  if (snapshot.empty || !snapshot.projectRoot) {
    el.emptyState.classList.remove('hidden');
    el.projectPathBar.classList.add('hidden');
    el.metricsBar.classList.add('hidden');
    el.controlsBar.classList.add('hidden');
    el.workspacesSection.classList.add('hidden');
    el.tasksSection.classList.add('hidden');
    return;
  }

  el.emptyState.classList.add('hidden');
  el.projectPathBar.classList.remove('hidden');
  el.projectPathText.textContent = snapshot.displayPath || snapshot.projectRoot;
  el.projectPathText.title = snapshot.projectRoot;
  el.metricsBar.classList.remove('hidden');
  el.controlsBar.classList.remove('hidden');
  el.workspacesSection.classList.remove('hidden');
  el.tasksSection.classList.remove('hidden');

  renderWorkspaces(snapshot);
  renderKanban(snapshot);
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

el.copyProjectPathBtn.addEventListener('click', () => {
  if (state.snapshot?.projectRoot) {
    copyText(state.snapshot.projectRoot, el.copyProjectPathBtn);
  }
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
  const status = el.taskStatusSelect.value || 'todo';
  el.taskTitleInput.value = '';
  await callAppTool('workspace_radar_ui_task', {
    projectRoot: state.snapshot.projectRoot,
    sessionId: state.snapshot.session?.sessionId,
    op: 'add',
    title,
    workspaces: wsId ? [wsId] : [],
    status,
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
