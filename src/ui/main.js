import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

const ALL_SESSIONS_ID = '__all__';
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

const UI_TEXT = {
  zh: {
    noProjects: '暂无项目',
    allSessions: (n) => `全部会话 (${n})`,
    allSessionsShort: (n) => `全部 (${n})`,
    openPathTitle: '打开其他项目目录',
    refreshTitle: '刷新工作区与进度',
    drawerPlaceholder: '输入项目绝对路径，例如 /Users/...',
    openBtn: '打开',
    copy: '复制',
    copied: '已复制',
    copyLocalPath: '复制本地路径',
    stateRunning: '运行中',
    stateCompleted: '已完成',
    stateIdle: '空闲',
    syncedAt: (hms) => `已同步 ${hms}`,
    extraRoots: (n) => `+${n} 目录`,
    completeAll: '全部完成',
    kpiWorkspaces: '工作区',
    kpiTouched: '本会话改动',
    kpiDirty: 'Git 未提交',
    kpiDone: '已完成任务',
    focusTag: '当前焦点',
    tabAll: '全部',
    tabTouched: '本会话改动',
    tabDirty: 'Git 脏文件',
    searchPlaceholder: '搜索工作区、路径或文件名...',
    emptyTitle: '尚未加载项目',
    emptyDesc: '输入项目根目录路径即可扫描子工作区并追踪当前会话改动。',
    emptyScanPlaceholder: '/path/to/your/project',
    scanBtn: '扫描',
    workspacesHeading: '工作区总览',
    addFolderBtn: '+ 添加目录',
    addFolderPlaceholder: '输入要挂载的目录路径，例如 ~/Work/braid',
    removeFolderTitle: '从当前项目移除该目录',
    tasksHeading: '进度看板',
    noFilterMatch: '没有符合当前筛选条件的工作区。',
    sessionBadge: (n) => `${n} 处改动`,
    dirtyBadge: (n) => `${n} 未提交`,
    taskBadge: (n) => `${n} 项任务`,
    tagNote: '备注',
    tagAuto: '自动',
    focusBtn: '聚焦',
    focusBtnTitle: '将该工作区路径附加到下一条消息',
    noteBtn: '备注',
    closeBtn: '收起',
    notePlaceholder: '输入一行工作区职责说明，将保存到 .workspace-map.json',
    saveBtn: '保存',
    touchedSection: '本会话改动文件',
    dirtySection: 'Git 未提交文件',
    cleanHint: '工作区干净，本次会话暂无改动记录。',
    kanbanEmptyBanner: '任务会自动从 Agent 步骤（update_steps / workspace_radar_sync_plan）同步，也可在下方手动添加。',
    laneDoing: '进行中',
    laneNext: '下一步',
    laneDone: '已完成',
    laneEmpty: '暂无事项',
    moveStart: '开始',
    moveDone: '完成',
    moveNext: '待办',
    moveReopen: '重开',
    removeTaskTitle: '删除任务',
    taskPlaceholder: '添加任务或下一步计划...',
    anyWorkspace: '不限工作区',
    statusNext: '下一步',
    statusDoing: '进行中',
    statusDone: '已完成',
    addBtn: '添加',
    errServer: '与 Workspace Radar 服务通信失败。',
    errConnect: 'Workspace Radar 连接宿主失败。',
  },
  en: {
    noProjects: 'No projects',
    allSessions: (n) => `All sessions (${n})`,
    allSessionsShort: (n) => `All (${n})`,
    openPathTitle: 'Open another project folder',
    refreshTitle: 'Refresh workspaces',
    drawerPlaceholder: '/path/to/another/project',
    openBtn: 'Open',
    copy: 'Copy',
    copied: 'Copied',
    copyLocalPath: 'Copy local path',
    stateRunning: 'Running',
    stateCompleted: 'Completed',
    stateIdle: 'Idle',
    syncedAt: (hms) => `Synced ${hms}`,
    extraRoots: (n) => `+${n} folders`,
    completeAll: 'Complete all',
    kpiWorkspaces: 'Workspaces',
    kpiTouched: 'Session Touched',
    kpiDirty: 'Git Dirty',
    kpiDone: 'Tasks Done',
    focusTag: 'Focus',
    tabAll: 'All',
    tabTouched: 'Touched',
    tabDirty: 'Git Dirty',
    searchPlaceholder: 'Filter workspaces, paths, or files...',
    emptyTitle: 'No project loaded',
    emptyDesc: 'Enter a project folder path to scan its workspaces and track session changes.',
    emptyScanPlaceholder: '/path/to/your/project',
    scanBtn: 'Scan',
    workspacesHeading: 'Workspaces',
    addFolderBtn: '+ Add Folder',
    addFolderPlaceholder: 'Folder path to mount, e.g. ~/Work/braid',
    removeFolderTitle: 'Remove folder from project',
    tasksHeading: 'Progress Kanban',
    noFilterMatch: 'No workspaces match current filter.',
    sessionBadge: (n) => `${n} session`,
    dirtyBadge: (n) => `${n} dirty`,
    taskBadge: (n) => `${n} task${n > 1 ? 's' : ''}`,
    tagNote: 'note',
    tagAuto: 'auto',
    focusBtn: 'Focus',
    focusBtnTitle: 'Attach workspace scope to your next message',
    noteBtn: 'Note',
    closeBtn: 'Close',
    notePlaceholder: '1-line workspace note saved to .workspace-map.json',
    saveBtn: 'Save',
    touchedSection: 'Touched This Session',
    dirtySection: 'Git Uncommitted',
    cleanHint: 'Clean working tree, no changes recorded in this session.',
    kanbanEmptyBanner: 'Tasks auto-sync from agent steps (update_steps / workspace_radar_sync_plan), or add one below.',
    laneDoing: 'Doing',
    laneNext: 'Next',
    laneDone: 'Done',
    laneEmpty: 'No items',
    moveStart: 'Start',
    moveDone: 'Done',
    moveNext: 'Next',
    moveReopen: 'Reopen',
    removeTaskTitle: 'Remove task',
    taskPlaceholder: 'Add task or next step...',
    anyWorkspace: 'Any workspace',
    statusNext: 'Next',
    statusDoing: 'Doing',
    statusDone: 'Done',
    addBtn: 'Add',
    errServer: 'Failed to communicate with Workspace Radar server.',
    errConnect: 'Workspace Radar failed to connect to host.',
  },
};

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
  lang: 'zh',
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
  langToggle: document.getElementById('lang-toggle'),
  openPathBtn: document.getElementById('open-path-btn'),
  pathDrawer: document.getElementById('path-drawer'),
  drawerPathInput: document.getElementById('drawer-path-input'),
  drawerOpenBtn: document.getElementById('drawer-open-btn'),
  refreshBtn: document.getElementById('refresh-btn'),
  projectPathBar: document.getElementById('project-path-bar'),
  projectPathText: document.getElementById('project-path-text'),
  sessionStrip: document.getElementById('session-strip'),
  rootsCountPill: document.getElementById('roots-count-pill'),
  sessionStatePill: document.getElementById('session-state-pill'),
  syncedTime: document.getElementById('synced-time'),
  copyProjectPathBtn: document.getElementById('copy-project-path-btn'),
  errorBanner: document.getElementById('error-banner'),
  metricsBar: document.getElementById('metrics-bar'),
  focusBanner: document.getElementById('focus-banner'),
  controlsBar: document.getElementById('controls-bar'),
  searchInput: document.getElementById('search-input'),
  emptyState: document.getElementById('empty-state'),
  emptyTitle: document.getElementById('empty-title'),
  emptyDesc: document.getElementById('empty-desc'),
  scanPathForm: document.getElementById('scan-path-form'),
  scanPathInput: document.getElementById('scan-path-input'),
  emptyScanBtn: document.getElementById('empty-scan-btn'),
  workspacesSection: document.getElementById('workspaces-section'),
  workspacesHeading: document.getElementById('workspaces-heading'),
  addFolderBtn: document.getElementById('add-folder-btn'),
  addFolderForm: document.getElementById('add-folder-form'),
  addFolderInput: document.getElementById('add-folder-input'),
  addFolderSubmitBtn: document.getElementById('add-folder-submit-btn'),
  workspacesSummary: document.getElementById('workspaces-summary'),
  workspacesList: document.getElementById('workspaces-list'),
  tasksSection: document.getElementById('tasks-section'),
  tasksHeading: document.getElementById('tasks-heading'),
  completeAllBtn: document.getElementById('complete-all-btn'),
  tasksSummary: document.getElementById('tasks-summary'),
  kanbanBoard: document.getElementById('kanban-board'),
  addTaskForm: document.getElementById('add-task-form'),
  taskTitleInput: document.getElementById('task-title-input'),
  taskWsSelect: document.getElementById('task-ws-select'),
  taskStatusSelect: document.getElementById('task-status-select'),
  addTaskBtn: document.getElementById('add-task-btn'),
};

function t() {
  return UI_TEXT[state.lang] || UI_TEXT.zh;
}

function pickLocalized(zhVal, enVal, fallback = '') {
  if (state.lang === 'zh') {
    return zhVal || fallback || enVal || '';
  }
  return enVal || fallback || zhVal || '';
}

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
      btnEl.textContent = t().copied;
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
    showError(err?.message || t().errServer);
  } finally {
    el.refreshBtn.classList.remove('spinning');
  }
}

function setSnapshot(snapshot) {
  if (!snapshot) return;
  if (snapshot.lang === 'zh' || snapshot.lang === 'en') {
    state.lang = snapshot.lang;
  }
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

function applyStaticLabels() {
  const txt = t();
  for (const btn of el.langToggle.querySelectorAll('.lang-btn')) {
    btn.classList.toggle('active', btn.dataset.lang === state.lang);
  }
  el.openPathBtn.title = txt.openPathTitle;
  el.refreshBtn.title = txt.refreshTitle;
  el.drawerPathInput.placeholder = txt.drawerPlaceholder;
  el.drawerOpenBtn.textContent = txt.openBtn;
  el.copyProjectPathBtn.textContent = txt.copy;
  el.copyProjectPathBtn.title = txt.copyLocalPath;
  el.searchInput.placeholder = txt.searchPlaceholder;

  const filterLabels = { all: txt.tabAll, touched: txt.tabTouched, dirty: txt.tabDirty };
  for (const btn of document.querySelectorAll('.tab')) {
    const key = btn.dataset.filter;
    if (filterLabels[key]) btn.textContent = filterLabels[key];
  }

  el.emptyTitle.textContent = txt.emptyTitle;
  el.emptyDesc.textContent = txt.emptyDesc;
  el.scanPathInput.placeholder = txt.emptyScanPlaceholder;
  el.emptyScanBtn.textContent = txt.scanBtn;
  el.workspacesHeading.textContent = txt.workspacesHeading;
  el.addFolderBtn.textContent = txt.addFolderBtn;
  el.addFolderInput.placeholder = txt.addFolderPlaceholder;
  el.addFolderSubmitBtn.textContent = txt.addBtn;
  el.tasksHeading.textContent = txt.tasksHeading;
  el.taskTitleInput.placeholder = txt.taskPlaceholder;
  el.addTaskBtn.textContent = txt.addBtn;

  const statusOpts = el.taskStatusSelect.options;
  if (statusOpts.length >= 3) {
    statusOpts[0].textContent = txt.statusNext;
    statusOpts[1].textContent = txt.statusDoing;
    statusOpts[2].textContent = txt.statusDone;
  }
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
    opt.textContent = t().noProjects;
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
  const txt = t();
  const list = Array.isArray(snapshot.sessions) ? snapshot.sessions : [];
  const activeId = snapshot.session?.sessionId || 'default';
  const map = new Map();
  for (const s of list) {
    if (s?.sessionId && s.sessionId !== ALL_SESSIONS_ID) map.set(s.sessionId, s);
  }
  if (activeId !== ALL_SESSIONS_ID && !map.has(activeId)) {
    map.set(activeId, {
      sessionId: activeId,
      runState: snapshot.session?.runState || 'idle',
      touchedFileCount: snapshot.session?.touchedFileCount || 0,
    });
  }

  el.sessionSelect.innerHTML = '';
  if (map.size > 1) {
    const allOpt = document.createElement('option');
    allOpt.value = ALL_SESSIONS_ID;
    allOpt.textContent = txt.allSessions(map.size);
    if (activeId === ALL_SESSIONS_ID) allOpt.selected = true;
    el.sessionSelect.appendChild(allOpt);
  }

  for (const [sid, info] of map.entries()) {
    const opt = document.createElement('option');
    opt.value = sid;
    const shortId = sid.length > 10 ? sid.slice(0, 8) : sid;
    const count = info.touchedFileCount || 0;
    opt.textContent = count > 0 ? `${shortId} (${count})` : shortId;
    if (sid === activeId) opt.selected = true;
    el.sessionSelect.appendChild(opt);
  }

  if (snapshot.empty || !snapshot.projectRoot || map.size <= 1) {
    el.sessionStrip.innerHTML = '';
    el.sessionStrip.classList.add('hidden');
    return;
  }

  el.sessionStrip.innerHTML = '';
  const switchSession = (targetId) => {
    if (targetId === activeId) return;
    state.expanded.clear();
    callAppTool('workspace_radar_ui_refresh', {
      projectRoot: snapshot.projectRoot,
      sessionId: targetId,
    });
  };

  const allPill = document.createElement('button');
  allPill.type = 'button';
  allPill.className = `session-pill${activeId === ALL_SESSIONS_ID ? ' active' : ''}`;
  allPill.innerHTML = `<span>${escapeHtml(txt.allSessionsShort(map.size))}</span>`;
  allPill.addEventListener('click', () => switchSession(ALL_SESSIONS_ID));
  el.sessionStrip.appendChild(allPill);

  for (const [sid, info] of Array.from(map.entries()).slice(0, 6)) {
    const pill = document.createElement('button');
    pill.type = 'button';
    const rs = info.runState || 'idle';
    const shortId = sid.length > 10 ? sid.slice(0, 8) : sid;
    const count = info.touchedFileCount || 0;
    pill.className = `session-pill${sid === activeId ? ' active' : ''}`;
    pill.title = info.summaryZh || info.summaryEn || info.summary || sid;
    pill.innerHTML = `<span class="session-dot ${escapeHtml(rs)}"></span><span>${escapeHtml(shortId)}</span>${
      count > 0 ? `<span class="session-pill-count">${count}</span>` : ''
    }`;
    pill.addEventListener('click', () => switchSession(sid));
    el.sessionStrip.appendChild(pill);
  }

  el.sessionStrip.classList.remove('hidden');
}

function renderMetrics(snapshot) {
  const c = snapshot.counts || {};
  const txt = t();
  const totalTasks = c.totalTasks ?? 0;
  const doneTasks = c.doneTasks ?? 0;
  const pct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const cards = [
    {
      val: c.totalWorkspaces ?? 0,
      lbl: txt.kpiWorkspaces,
      icon: ICONS.grid,
      tone: 'tone-indigo',
      cardClass: 'tone-indigo',
    },
    {
      val: c.touchedWorkspaces ?? 0,
      lbl: txt.kpiTouched,
      icon: ICONS.pulse,
      tone: 'tone-sky',
      cardClass: `tone-sky${(c.touchedWorkspaces ?? 0) > 0 ? ' active-accent' : ''}`,
    },
    {
      val: c.dirtyWorkspaces ?? 0,
      lbl: txt.kpiDirty,
      icon: ICONS.branch,
      tone: 'tone-amber',
      cardClass: `tone-amber${(c.dirtyWorkspaces ?? 0) > 0 ? ' active-warn' : ''}`,
    },
    {
      val: `${doneTasks}/${totalTasks}`,
      lbl: txt.kpiDone,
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
      (ws.descriptionZh || '').toLowerCase().includes(q) ||
      (ws.descriptionEn || '').toLowerCase().includes(q) ||
      (ws.description || '').toLowerCase().includes(q);
    if (inHeader) return true;
    const inSessionFiles = (ws.sessionFiles || []).some((f) => f.relPath.toLowerCase().includes(q));
    const inDirtyFiles = (ws.git?.modifiedFiles || []).some((f) => f.relPath.toLowerCase().includes(q));
    return inSessionFiles || inDirtyFiles;
  });
}

function createFileRows(files, badgeClass, labelFn, wsSectionTitle, isAllSessions = false) {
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

    const metaWrap = document.createElement('div');
    metaWrap.className = 'file-row-meta';
    if (isAllSessions && Array.isArray(f.sessionIds)) {
      for (const sid of f.sessionIds.slice(0, 3)) {
        const sTag = document.createElement('span');
        sTag.className = 'session-tag';
        sTag.textContent = sid.length > 10 ? sid.slice(0, 8) : sid;
        sTag.title = sid;
        metaWrap.appendChild(sTag);
      }
    }
    const tag = document.createElement('span');
    tag.className = `badge ${badgeClass}`;
    tag.textContent = labelFn(f);
    metaWrap.appendChild(tag);

    row.appendChild(btn);
    row.appendChild(metaWrap);
    list.appendChild(row);
  }
  wrap.appendChild(list);
  return wrap;
}

function renderWorkspaces(snapshot) {
  const txt = t();
  const filtered = filterWorkspaces(snapshot.workspaces || []);
  el.workspacesSummary.textContent = String(filtered.length);
  el.workspacesList.innerHTML = '';

  if (filtered.length === 0) {
    el.workspacesList.innerHTML = `<div class="ws-card"><div class="ws-header"><span class="ws-desc">${escapeHtml(txt.noFilterMatch)}</span></div></div>`;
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
      ? `<span class="badge badge-accent">${escapeHtml(txt.sessionBadge(ws.sessionFileCount))}</span>`
      : '';
    const dirtyBadge =
      ws.git?.dirtyCount > 0
        ? `<span class="badge badge-warn">${escapeHtml(txt.dirtyBadge(ws.git.dirtyCount))}</span>`
        : '';
    const taskCountBadge =
      ws.linkedTasks?.length > 0
        ? `<span class="badge badge-ok">${escapeHtml(txt.taskBadge(ws.linkedTasks.length))}</span>`
        : '';

    const pathText = ws.displayPath || ws.absPath || ws.relPath;
    const descText = pickLocalized(ws.descriptionZh, ws.descriptionEn, ws.description);
    const descTag =
      ws.descriptionSource === 'config'
        ? txt.tagNote
        : ws.descriptionSource === 'auto'
          ? txt.tagAuto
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
        descText
          ? `<div class="ws-desc-row">${descTag ? `<span class="ws-desc-tag">${escapeHtml(descTag)}</span>` : ''}<span class="ws-desc">${escapeHtml(descText)}</span></div>`
          : ''
      }
    `;

    const pathRow = info.querySelector('.ws-local-path-row');
    if (pathRow && ws.absPath) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'ws-copy-btn';
      copyBtn.textContent = txt.copy;
      copyBtn.title = `${txt.copyLocalPath}: ${ws.absPath}`;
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
      attachBtn.textContent = txt.focusBtn;
      attachBtn.title = txt.focusBtnTitle;
      attachBtn.addEventListener('click', async () => {
        await app.updateModelContext({
          content: [{ type: 'text', text: `Workspace focus: ${ws.name} (${ws.absPath})` }],
        });
      });
      actions.appendChild(attachBtn);
    }

    const editBtn = document.createElement('button');
    editBtn.className = 'ghost-btn';
    editBtn.textContent = state.editingWs === ws.id ? txt.closeBtn : txt.noteBtn;
    editBtn.addEventListener('click', () => {
      state.editingWs = state.editingWs === ws.id ? null : ws.id;
      if (!state.expanded.has(ws.id)) state.expanded.add(ws.id);
      renderWorkspaces(snapshot);
    });
    actions.appendChild(editBtn);

    if (ws.isMountedRoot && !ws.isPrimaryRoot) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'ghost-btn ws-remove-btn';
      removeBtn.textContent = '×';
      removeBtn.title = txt.removeFolderTitle;
      removeBtn.addEventListener('click', () =>
        callAppTool('workspace_radar_ui_folders', {
          projectRoot: snapshot.projectRoot,
          sessionId: snapshot.session?.sessionId,
          op: 'remove',
          folderPath: ws.absPath,
        }),
      );
      actions.appendChild(removeBtn);
    }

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
        input.placeholder = txt.notePlaceholder;
        input.value = descText;
        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'primary-btn';
        saveBtn.textContent = txt.saveBtn;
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
            lang: state.lang,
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
            txt.touchedSection,
            snapshot.session?.sessionId === ALL_SESSIONS_ID,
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
            txt.dirtySection,
          ),
        );
      }

      if ((ws.sessionFiles?.length || 0) === 0 && extraDirty.length === 0 && state.editingWs !== ws.id) {
        const hint = document.createElement('div');
        hint.className = 'ws-desc';
        hint.textContent = txt.cleanHint;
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
      targetSessionId: task.sessionId,
      op: 'toggle',
      id: task.id,
      status: nextStatus,
    }),
  );
  return btn;
}

function renderKanban(snapshot) {
  const txt = t();
  const tasks = snapshot.session?.tasks || [];
  const totalTasks = snapshot.counts?.totalTasks ?? 0;
  const doneTasks = snapshot.counts?.doneTasks ?? 0;
  el.tasksSummary.textContent = `${doneTasks}/${totalTasks}`;
  el.completeAllBtn.textContent = txt.completeAll;
  el.completeAllBtn.classList.toggle('hidden', totalTasks === 0 || doneTasks >= totalTasks);
  el.kanbanBoard.innerHTML = '';

  el.taskWsSelect.innerHTML = `<option value="">${escapeHtml(txt.anyWorkspace)}</option>`;
  for (const ws of snapshot.workspaces || []) {
    const opt = document.createElement('option');
    opt.value = ws.id;
    opt.textContent = ws.name;
    el.taskWsSelect.appendChild(opt);
  }

  if (tasks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'kanban-empty-banner';
    empty.textContent = txt.kanbanEmptyBanner;
    el.kanbanBoard.appendChild(empty);
    return;
  }

  const lanes = [
    { key: 'in_progress', title: txt.laneDoing, laneClass: 'lane-doing' },
    { key: 'todo', title: txt.laneNext, laneClass: 'lane-next' },
    { key: 'done', title: txt.laneDone, laneClass: 'lane-done' },
  ];

  for (const lane of lanes) {
    const laneTasks = tasks.filter((tItem) => tItem.status === lane.key);
    const col = document.createElement('div');
    col.className = `kanban-col ${lane.laneClass}`;

    const head = document.createElement('div');
    head.className = 'kanban-col-head';
    head.innerHTML = `
      <span class="kanban-col-title"><span class="lane-dot"></span>${escapeHtml(lane.title)}</span>
      <span class="lane-count">${laneTasks.length}</span>
    `;
    col.appendChild(head);

    const cardsWrap = document.createElement('div');
    cardsWrap.className = 'kanban-cards';

    if (laneTasks.length === 0) {
      const emptyLane = document.createElement('div');
      emptyLane.className = 'kanban-empty';
      emptyLane.textContent = txt.laneEmpty;
      cardsWrap.appendChild(emptyLane);
    } else {
      for (const task of laneTasks) {
        const card = document.createElement('div');
        card.className = 'kanban-card';

        const top = document.createElement('div');
        top.className = 'kanban-card-top';
        const title = document.createElement('span');
        title.className = `kanban-card-title${task.status === 'done' ? ' done' : ''}`;
        title.textContent = pickLocalized(task.titleZh, task.titleEn, task.title);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'kanban-card-del';
        delBtn.textContent = '×';
        delBtn.title = txt.removeTaskTitle;
        delBtn.addEventListener('click', () =>
          callAppTool('workspace_radar_ui_task', {
            projectRoot: snapshot.projectRoot,
            sessionId: snapshot.session?.sessionId,
            targetSessionId: task.sessionId,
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
        if (snapshot.session?.sessionId === ALL_SESSIONS_ID && task.sessionId) {
          const sTag = document.createElement('span');
          sTag.className = 'session-tag';
          sTag.textContent = task.sessionId.length > 10 ? task.sessionId.slice(0, 8) : task.sessionId;
          sTag.title = task.sessionId;
          tags.appendChild(sTag);
        }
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
          moves.appendChild(makeMoveButton(txt.moveStart, 'in_progress', task, snapshot));
          moves.appendChild(makeMoveButton(txt.moveDone, 'done', task, snapshot));
        } else if (lane.key === 'in_progress') {
          moves.appendChild(makeMoveButton(txt.moveNext, 'todo', task, snapshot));
          moves.appendChild(makeMoveButton(txt.moveDone, 'done', task, snapshot));
        } else {
          moves.appendChild(makeMoveButton(txt.moveReopen, 'todo', task, snapshot));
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
  applyStaticLabels();
  const snapshot = state.snapshot;
  if (!snapshot) return;

  renderProjects(snapshot);
  renderSessions(snapshot);
  renderMetrics(snapshot);

  const focusText = pickLocalized(snapshot.session?.summaryZh, snapshot.session?.summaryEn, snapshot.session?.summary);
  if (focusText) {
    el.focusBanner.innerHTML = `<span class="focus-tag">${escapeHtml(t().focusTag)}</span><span>${escapeHtml(focusText)}</span>`;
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

  const extraRootCount = Array.isArray(snapshot.workspaceRoots) && snapshot.workspaceRoots.length > 1
    ? snapshot.workspaceRoots.length - 1
    : 0;
  if (extraRootCount > 0) {
    el.rootsCountPill.textContent = t().extraRoots(extraRootCount);
    el.rootsCountPill.title = snapshot.workspaceRoots.join('\n');
    el.rootsCountPill.classList.remove('hidden');
  } else {
    el.rootsCountPill.classList.add('hidden');
  }

  const runState = snapshot.session?.runState || 'idle';
  const txt = t();
  el.sessionStatePill.className = `badge ${runState === 'completed' ? 'badge-ok' : runState === 'running' ? 'badge-accent' : 'badge-muted'}`;
  el.sessionStatePill.textContent =
    runState === 'completed' ? txt.stateCompleted : runState === 'running' ? txt.stateRunning : txt.stateIdle;

  if (snapshot.syncedAt) {
    const dt = new Date(snapshot.syncedAt);
    const pad = (n) => String(n).padStart(2, '0');
    const hms = `${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
    el.syncedTime.textContent = txt.syncedAt(hms);
  } else {
    el.syncedTime.textContent = '';
  }

  el.metricsBar.classList.remove('hidden');
  el.controlsBar.classList.remove('hidden');
  el.workspacesSection.classList.remove('hidden');
  el.tasksSection.classList.remove('hidden');

  renderWorkspaces(snapshot);
  renderKanban(snapshot);
}

for (const btn of el.langToggle.querySelectorAll('.lang-btn')) {
  btn.addEventListener('click', () => {
    const nextLang = btn.dataset.lang === 'en' ? 'en' : 'zh';
    if (nextLang === state.lang) return;
    state.lang = nextLang;
    render();
    callAppTool('workspace_radar_ui_prefs', {
      lang: nextLang,
      projectRoot: state.snapshot?.projectRoot || undefined,
      sessionId: state.snapshot?.session?.sessionId || undefined,
    });
  });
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

el.completeAllBtn.addEventListener('click', () => {
  if (!state.snapshot?.projectRoot) return;
  callAppTool('workspace_radar_ui_task', {
    projectRoot: state.snapshot.projectRoot,
    sessionId: state.snapshot.session?.sessionId,
    op: 'complete_all',
  });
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

el.addFolderBtn.addEventListener('click', () => {
  el.addFolderForm.classList.toggle('hidden');
  if (!el.addFolderForm.classList.contains('hidden')) {
    el.addFolderInput.focus();
  }
});

el.addFolderForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const folderPath = el.addFolderInput.value.trim();
  if (!folderPath || !state.snapshot?.projectRoot) return;
  el.addFolderForm.classList.add('hidden');
  el.addFolderInput.value = '';
  await callAppTool('workspace_radar_ui_folders', {
    projectRoot: state.snapshot.projectRoot,
    sessionId: state.snapshot.session?.sessionId,
    op: 'add',
    folderPath,
  });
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
  applyStaticLabels();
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
  showError(err?.message || t().errConnect);
});
