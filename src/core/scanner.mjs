import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DEFAULT_IGNORE, expandUserPath, loadWorkspaceConfig, normalizeWorkspaceId } from './config.mjs';
import { buildBilingualFolderDescription, hasChinese, localizeEngineeringText } from './i18n.mjs';

const CONTAINER_DIRS = ['packages', 'apps', 'services', 'libs', 'modules', 'crates', 'projects'];
const PROJECT_MARKERS = [
  'package.json',
  'pyproject.toml',
  'setup.py',
  'Cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'Makefile',
  'CMakeLists.txt',
  'README.md',
  'README',
];

function safeReadJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function safeReaddir(dirPath) {
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function isIgnored(name, ignoreSet) {
  if (!name) return true;
  if (name.startsWith('.') && name !== '.') return true;
  return ignoreSet.has(name);
}

export function formatDisplayPath(absPath) {
  const resolved = path.resolve(absPath);
  const home = os.homedir();
  if (resolved === home) return '~';
  if (resolved.startsWith(home + path.sep)) {
    return `~/${toPosix(resolved.slice(home.length + 1))}`;
  }
  return resolved;
}

function readFirstSummaryLine(dirPath) {
  const pkg = safeReadJson(path.join(dirPath, 'package.json'));
  if (pkg && typeof pkg.description === 'string' && pkg.description.trim()) {
    return { text: pkg.description.trim().slice(0, 140), source: 'package' };
  }

  for (const readmeName of ['README.md', 'README.MD', 'readme.md', 'README']) {
    const readmePath = path.join(dirPath, readmeName);
    if (!fs.existsSync(readmePath)) continue;
    try {
      const lines = fs.readFileSync(readmePath, 'utf8').split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('#') || line.startsWith('![') || line.startsWith('[!') || line.startsWith('<')) {
          continue;
        }
        if (line.startsWith('---') || line.startsWith('```')) continue;
        const clean = line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`]/g, '').trim();
        if (clean.includes('|') && !/[.!?。！？]/.test(clean) && clean.split('|').every((s) => s.trim().length <= 24)) {
          continue;
        }
        if (clean.length >= 6) {
          return { text: clean.length > 140 ? `${clean.slice(0, 137)}...` : clean, source: 'readme' };
        }
      }
    } catch {
      // Ignore unreadable README
    }
  }
  return { text: '', source: 'none' };
}

function inferFolderDescription(absPath, relPath, kind, ignoreSet) {
  const entries = safeReaddir(absPath).filter((e) => !isIgnored(e.name, ignoreSet));
  const files = entries.filter((e) => e.isFile()).sort((a, b) => a.name.localeCompare(b.name));
  const dirs = entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));

  const extCounts = new Map();
  for (const f of files) {
    const ext = path.extname(f.name).toLowerCase() || 'file';
    extCounts.set(ext, (extCounts.get(ext) || 0) + 1);
  }
  const topExt = [...extCounts.entries()].sort((a, b) => b[1] - a[1])[0];

  const baseName = relPath === '.' ? '' : path.basename(relPath).toLowerCase();
  const samples = [...files.slice(0, 3).map((f) => f.name)];
  if (samples.length < 3 && dirs.length > 0) {
    samples.push(...dirs.slice(0, 3 - samples.length).map((d) => `${d.name}/`));
  }

  const bilingual = buildBilingualFolderDescription({
    baseName,
    kind,
    fileCount: files.length,
    dirCount: dirs.length,
    topExt,
    samples,
  });

  return {
    en: bilingual.en,
    zh: bilingual.zh,
    fileCount: files.length,
  };
}

function runGit(cwd, args) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function collectGitInfo(wsAbsPath) {
  const gitMarker = path.join(wsAbsPath, '.git');
  const hasDirectGit = fs.existsSync(gitMarker);
  const topLevel = runGit(wsAbsPath, ['rev-parse', '--show-toplevel']);
  if (!topLevel) {
    return {
      isRepo: false,
      branch: null,
      dirtyCount: 0,
      stagedCount: 0,
      untrackedCount: 0,
      modifiedFiles: [],
    };
  }

  const branchRaw =
    runGit(wsAbsPath, ['symbolic-ref', '--short', 'HEAD']) ||
    runGit(wsAbsPath, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = branchRaw ? branchRaw.trim() : null;

  // Scope status to this workspace directory when inside a parent repo
  const statusOut = runGit(wsAbsPath, ['status', '--porcelain=v1', '-uall', '--', '.']);
  const modifiedFiles = [];
  let stagedCount = 0;
  let untrackedCount = 0;

  const realWsPath = fs.existsSync(wsAbsPath) ? fs.realpathSync(wsAbsPath) : wsAbsPath;
  const realTopLevel = fs.existsSync(topLevel.trim()) ? fs.realpathSync(topLevel.trim()) : topLevel.trim();

  if (statusOut) {
    for (const line of statusOut.split(/\r?\n/)) {
      if (!line || line.length < 4) continue;
      const xy = line.slice(0, 2);
      let filePart = line.slice(3).trim();
      if (filePart.includes(' -> ')) {
        filePart = filePart.split(' -> ').pop().trim();
      }
      if (filePart.startsWith('"') && filePart.endsWith('"')) {
        filePart = filePart.slice(1, -1);
      }

      const absFromReal = path.resolve(realTopLevel, filePart);
      if (!absFromReal.startsWith(realWsPath + path.sep) && absFromReal !== realWsPath) {
        continue;
      }

      if (xy === '??') {
        untrackedCount += 1;
      } else if (xy[0] !== ' ' && xy[0] !== '?') {
        stagedCount += 1;
      }

      const relPath = toPosix(path.relative(realWsPath, absFromReal));
      modifiedFiles.push({
        relPath,
        absPath: path.join(wsAbsPath, relPath),
        status: xy.trim() || 'M',
      });
    }
  }

  return {
    isRepo: hasDirectGit,
    branch,
    dirtyCount: modifiedFiles.length,
    stagedCount,
    untrackedCount,
    modifiedFiles,
  };
}

function expandWorkspacePattern(projectRoot, pattern, ignoreSet) {
  const clean = String(pattern || '').trim().replace(/^\.\//, '').replace(/\/+$/, '');
  if (!clean || clean.startsWith('!')) return [];

  if (clean.endsWith('/*') || clean.endsWith('/**')) {
    const baseRel = clean.replace(/\/\*+$/, '');
    const baseAbs = path.join(projectRoot, baseRel);
    if (!fs.existsSync(baseAbs)) return [];
    return safeReaddir(baseAbs)
      .filter((entry) => entry.isDirectory() && !isIgnored(entry.name, ignoreSet))
      .map((entry) => normalizeWorkspaceId(path.posix.join(baseRel, entry.name)));
  }

  if (!clean.includes('*')) {
    const target = path.join(projectRoot, clean);
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      return [normalizeWorkspaceId(clean)];
    }
  }
  return [];
}

function detectMonorepoPatterns(projectRoot) {
  const patterns = [];
  const rootPkg = safeReadJson(path.join(projectRoot, 'package.json'));
  if (rootPkg?.workspaces) {
    const list = Array.isArray(rootPkg.workspaces)
      ? rootPkg.workspaces
      : Array.isArray(rootPkg.workspaces.packages)
        ? rootPkg.workspaces.packages
        : [];
    patterns.push(...list);
  }

  const pnpmPath = path.join(projectRoot, 'pnpm-workspace.yaml');
  if (fs.existsSync(pnpmPath)) {
    try {
      const content = fs.readFileSync(pnpmPath, 'utf8');
      for (const line of content.split(/\r?\n/)) {
        const match = line.match(/^\s*-\s*['"]?([^'"#]+?)['"]?\s*$/);
        if (match) patterns.push(match[1].trim());
      }
    } catch {
      // Ignore malformed yaml
    }
  }

  const cargoPath = path.join(projectRoot, 'Cargo.toml');
  if (fs.existsSync(cargoPath)) {
    try {
      const content = fs.readFileSync(cargoPath, 'utf8');
      const membersMatch = content.match(/members\s*=\s*\[([\s\S]*?)\]/);
      if (membersMatch) {
        const items = membersMatch[1].match(/['"]([^'"]+)['"]/g) || [];
        for (const item of items) {
          patterns.push(item.slice(1, -1));
        }
      }
    } catch {
      // Ignore malformed Cargo.toml
    }
  }

  return patterns;
}

function findNestedGitRepos(projectRoot, ignoreSet, maxDepth = 3) {
  const repos = [];
  function walk(absDir, relDir, depth) {
    if (depth > maxDepth) return;
    for (const entry of safeReaddir(absDir)) {
      if (!entry.isDirectory() || isIgnored(entry.name, ignoreSet)) continue;
      const childAbs = path.join(absDir, entry.name);
      const childRel = relDir ? path.posix.join(relDir, entry.name) : entry.name;
      if (fs.existsSync(path.join(childAbs, '.git'))) {
        repos.push(normalizeWorkspaceId(childRel));
        continue; // Do not descend into nested repo internals by default
      }
      walk(childAbs, childRel, depth + 1);
    }
  }
  walk(projectRoot, '', 1);
  return repos;
}

function hasMeaningfulFiles(dirPath) {
  for (const marker of PROJECT_MARKERS) {
    if (fs.existsSync(path.join(dirPath, marker))) return true;
  }
  const entries = safeReaddir(dirPath);
  return entries.some((e) => e.isFile() || (e.isDirectory() && (e.name === 'src' || e.name === 'lib')));
}

function discoverSubWorkspaces(rootAbs, ignoreSet, configWorkspaces = {}) {
  const candidateKinds = new Map();

  for (const rel of findNestedGitRepos(rootAbs, ignoreSet, 3)) {
    candidateKinds.set(rel, 'git-repo');
  }
  for (const pattern of detectMonorepoPatterns(rootAbs)) {
    for (const rel of expandWorkspacePattern(rootAbs, pattern, ignoreSet)) {
      if (!candidateKinds.has(rel)) candidateKinds.set(rel, 'package');
    }
  }
  for (const container of CONTAINER_DIRS) {
    for (const rel of expandWorkspacePattern(rootAbs, `${container}/*`, ignoreSet)) {
      if (!candidateKinds.has(rel)) candidateKinds.set(rel, 'package');
    }
  }
  for (const rel of Object.keys(configWorkspaces)) {
    if (rel === '.') continue;
    const abs = path.join(rootAbs, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory() && !candidateKinds.has(rel)) {
      candidateKinds.set(rel, 'module');
    }
  }
  return candidateKinds;
}

function buildWorkspaceEntry({ id, absPath, relPath, kind, defaultName, meta, groupDefault, ignoreSet }) {
  const pkg = safeReadJson(path.join(absPath, 'package.json'));
  const resolvedDefaultName = defaultName || pkg?.name || path.basename(absPath);
  const git = collectGitInfo(absPath);
  const inferred = inferFolderDescription(absPath, relPath, kind, ignoreSet);

  let description = '';
  let descriptionEn = '';
  let descriptionZh = '';
  let descriptionSource = 'none';

  const hasConfigDesc =
    (meta.description !== undefined && String(meta.description).trim()) ||
    (meta.descriptionZh !== undefined && String(meta.descriptionZh).trim()) ||
    (meta.descriptionEn !== undefined && String(meta.descriptionEn).trim());

  if (hasConfigDesc) {
    const baseDesc = String(meta.description || '').trim();
    descriptionZh =
      String(meta.descriptionZh || '').trim() ||
      (hasChinese(baseDesc) ? baseDesc : localizeEngineeringText(baseDesc, 'zh') || inferred.zh);
    descriptionEn =
      String(meta.descriptionEn || '').trim() ||
      (!hasChinese(baseDesc) && baseDesc ? baseDesc : baseDesc || inferred.en);
    description = baseDesc || descriptionZh || descriptionEn;
    descriptionSource = 'config';
  } else {
    const readmeSummary = readFirstSummaryLine(absPath);
    if (readmeSummary.text) {
      description = readmeSummary.text;
      if (hasChinese(readmeSummary.text)) {
        descriptionZh = readmeSummary.text;
        descriptionEn = inferred.en || readmeSummary.text;
      } else {
        descriptionEn = readmeSummary.text;
        descriptionZh = localizeEngineeringText(readmeSummary.text, 'zh');
      }
      descriptionSource = readmeSummary.source;
    } else {
      descriptionEn = inferred.en;
      descriptionZh = inferred.zh;
      description = inferred.zh;
      descriptionSource = 'auto';
    }
  }

  return {
    id,
    name: meta.name || resolvedDefaultName,
    relPath,
    absPath,
    displayPath: formatDisplayPath(absPath),
    group: meta.group || groupDefault,
    description,
    descriptionEn,
    descriptionZh,
    descriptionSource,
    fileCount: inferred.fileCount,
    pinned: Boolean(meta.pinned),
    kind,
    git,
  };
}

function deduplicateParentGitFiles(workspaces, parentWs, resolvedRoot) {
  if (!parentWs || !Array.isArray(parentWs.git?.modifiedFiles) || parentWs.git.modifiedFiles.length === 0) {
    return;
  }
  const ownOnly = parentWs.git.modifiedFiles.filter(
    (f) => mapFileToWorkspace(resolvedRoot, f.absPath, workspaces) === parentWs.id,
  );
  parentWs.git = {
    ...parentWs.git,
    modifiedFiles: ownOnly,
    dirtyCount: ownOnly.length,
    stagedCount: ownOnly.filter(
      (f) => f.status && f.status !== '??' && f.status !== 'M' && f.status !== 'A' && f.status !== 'D',
    ).length,
    untrackedCount: ownOnly.filter((f) => f.status === '??').length,
  };
}

function assignRootIds(roots) {
  const counts = new Map();
  for (const r of roots) {
    const base = path.basename(r) || 'root';
    counts.set(base, (counts.get(base) || 0) + 1);
  }
  const used = new Set();
  return roots.map((r) => {
    const base = path.basename(r) || 'root';
    let id = base;
    if ((counts.get(base) || 0) > 1 || used.has(id)) {
      const parent = path.basename(path.dirname(r));
      id = parent ? `${parent}/${base}` : base;
    }
    used.add(id);
    return { rootAbs: r, rootId: id };
  });
}

/**
 * Discover all workspaces under `projectRoot` (and optional `extraRoots`) and gather live git/file metadata.
 */
export function scanProjectWorkspaces(projectRoot, options = {}) {
  const resolvedRoot = path.resolve(expandUserPath(projectRoot));
  const { config, configPath, hasConfigFile } = loadWorkspaceConfig(resolvedRoot);
  const ignoreSet = new Set(config.ignore.length ? config.ignore : DEFAULT_IGNORE);

  const resolveFolderCandidate = (rawPath) => {
    const expanded = expandUserPath(rawPath);
    if (!expanded) return '';
    return path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(resolvedRoot, expanded);
  };

  const configFolders = (Array.isArray(config.folders) ? config.folders : []).map(resolveFolderCandidate);
  const extraRoots = (Array.isArray(options.extraRoots) ? options.extraRoots : []).map(resolveFolderCandidate);

  const rawRoots = [resolvedRoot, ...configFolders, ...extraRoots]
    .filter(Boolean)
    .filter((r) => fs.existsSync(r) && fs.statSync(r).isDirectory());
  const allRoots = Array.from(new Set(rawRoots));
  if (allRoots.length === 0) allRoots.push(resolvedRoot);

  const rootName = path.basename(resolvedRoot) || 'Root';
  const workspaces = [];

  if (allRoots.length === 1) {
    const candidateKinds = discoverSubWorkspaces(resolvedRoot, ignoreSet, config.workspaces);

    if (candidateKinds.size <= 1) {
      for (const entry of safeReaddir(resolvedRoot)) {
        if (!entry.isDirectory() || isIgnored(entry.name, ignoreSet)) continue;
        if (CONTAINER_DIRS.includes(entry.name) && candidateKinds.size > 0) continue;
        const rel = normalizeWorkspaceId(entry.name);
        if (candidateKinds.has(rel)) continue;
        const abs = path.join(resolvedRoot, entry.name);
        if (hasMeaningfulFiles(abs)) {
          candidateKinds.set(rel, 'module');
        }
      }
    }

    candidateKinds.set('.', 'root');

    for (const [id, kind] of candidateKinds.entries()) {
      const absPath = id === '.' ? resolvedRoot : path.join(resolvedRoot, id);
      const meta = config.workspaces[id] || {};
      workspaces.push(
        buildWorkspaceEntry({
          id,
          absPath,
          relPath: id,
          kind,
          defaultName: id === '.' ? `${rootName} (Root)` : undefined,
          meta,
          groupDefault: id === '.' ? 'Root' : 'Workspaces',
          ignoreSet,
        }),
      );
    }

    deduplicateParentGitFiles(workspaces, workspaces.find((w) => w.id === '.'), resolvedRoot);
  } else {
    const labeledRoots = assignRootIds(allRoots);
    const parentIds = [];

    labeledRoots.forEach(({ rootAbs, rootId }, idx) => {
      const hasGit = fs.existsSync(path.join(rootAbs, '.git'));
      const rootMeta = config.workspaces[rootId] || {};
      const entry = buildWorkspaceEntry({
        id: rootId,
        absPath: rootAbs,
        relPath: rootId,
        kind: hasGit ? 'git-repo' : 'module',
        defaultName: path.basename(rootAbs) || rootId,
        meta: rootMeta,
        groupDefault: 'Folders',
        ignoreSet,
      });
      entry.isMountedRoot = true;
      entry.isPrimaryRoot = rootAbs === resolvedRoot;
      entry.mountOrder = idx;
      workspaces.push(entry);
      parentIds.push(rootId);
    });

    for (const parentId of parentIds) {
      deduplicateParentGitFiles(workspaces, workspaces.find((w) => w.id === parentId), resolvedRoot);
    }
  }

  // Sort: pinned first; multi-folder preserves mount order; single-folder puts root last
  workspaces.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (Number.isInteger(a.mountOrder) && Number.isInteger(b.mountOrder)) {
      return a.mountOrder - b.mountOrder;
    }
    if (a.id === '.' && b.id !== '.') return 1;
    if (b.id === '.' && a.id !== '.') return -1;
    return a.relPath.localeCompare(b.relPath);
  });

  return {
    projectRoot: resolvedRoot,
    workspaceRoots: allRoots,
    displayPath: formatDisplayPath(resolvedRoot),
    projectName: rootName,
    generatedAt: new Date().toISOString(),
    configPath,
    hasConfigFile,
    groups: config.groups,
    workspaces,
  };
}

/**
 * Resolve a file path inside `projectRoot` (or mounted roots) to the most specific matching workspace id.
 */
export function mapFileToWorkspace(projectRoot, filePath, workspaces) {
  const resolvedRoot = path.resolve(projectRoot);
  const absFile = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(resolvedRoot, filePath);

  let bestId = null;
  let bestLen = -1;

  for (const ws of workspaces) {
    if (!ws || ws.id === '.' || !ws.absPath) continue;
    const wsAbs = path.resolve(ws.absPath);
    if (absFile === wsAbs || absFile.startsWith(wsAbs + path.sep)) {
      if (wsAbs.length > bestLen) {
        bestLen = wsAbs.length;
        bestId = ws.id;
      }
    }
  }

  if (bestId) return bestId;

  const hasDotRoot = workspaces.some((w) => w.id === '.');
  if (hasDotRoot) return '.';

  return workspaces[0]?.id || '.';
}
