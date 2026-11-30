export const ROLE_LABELS = {
  figures: { en: 'Figures & charts', zh: '图表与可视化' },
  figs: { en: 'Figures & charts', zh: '图表与可视化' },
  plots: { en: 'Plots & figures', zh: '绘图与图表' },
  sections: { en: 'Document sections', zh: '论文章节' },
  chapters: { en: 'Document chapters', zh: '文档章节' },
  tables: { en: 'Data & LaTeX tables', zh: '数据与 LaTeX 表格' },
  src: { en: 'Core source modules', zh: '核心源码模块' },
  lib: { en: 'Shared library code', zh: '公共库代码' },
  core: { en: 'Core engine modules', zh: '核心引擎模块' },
  test: { en: 'Test suite', zh: '测试套件' },
  tests: { en: 'Test suite', zh: '测试套件' },
  scripts: { en: 'Automation & build scripts', zh: '构建与自动化脚本' },
  bin: { en: 'CLI & binary wrappers', zh: '命令行与可执行入口' },
  docs: { en: 'Documentation', zh: '项目文档' },
  assets: { en: 'Static assets & icons', zh: '静态资源与图标' },
  adapters: { en: 'Host & platform adapters', zh: '宿主与平台适配器' },
  data: { en: 'Datasets & inputs', zh: '数据集与输入' },
  datasets: { en: 'Datasets & benchmarks', zh: '数据集与基准测试' },
  experiments: { en: 'Experiments & runs', zh: '实验与运行记录' },
  exp: { en: 'Experiments & runs', zh: '实验与运行记录' },
  web: { en: 'Frontend web app', zh: 'Web 前端应用' },
  frontend: { en: 'Frontend UI', zh: '前端界面' },
  ui: { en: 'Interactive UI', zh: '交互界面' },
  api: { en: 'Backend API service', zh: '后端 API 服务' },
  server: { en: 'Server implementation', zh: '服务端实现' },
  backend: { en: 'Backend service', zh: '后端服务' },
  rules: { en: 'Agent rules', zh: 'Agent 规则' },
  skills: { en: 'Agent skills', zh: 'Agent 技能' },
};

const KIND_LABELS = {
  'git-repo': { en: 'Nested Git repository', zh: '嵌套 Git 仓库' },
  package: { en: 'Workspace package', zh: 'Monorepo 子包' },
  root: { en: 'Project root', zh: '项目根目录' },
  module: { en: 'Project module', zh: '项目功能模块' },
};

export function hasChinese(text) {
  return /[\u4e00-\u9fff]/.test(String(text || ''));
}

/**
 * Generate bilingual 1-line folder descriptions from folder role and file statistics.
 */
export function buildBilingualFolderDescription({
  baseName,
  kind,
  fileCount,
  dirCount,
  topExt,
  samples,
}) {
  const role = ROLE_LABELS[baseName] || KIND_LABELS[kind] || KIND_LABELS.module;

  const enParts = [];
  const zhParts = [];
  if (fileCount > 0) {
    if (topExt && topExt[0] !== 'file' && topExt[1] >= Math.ceil(fileCount * 0.6)) {
      enParts.push(`${fileCount} ${topExt[0]} file${fileCount > 1 ? 's' : ''}`);
      zhParts.push(`${fileCount} 个 ${topExt[0]} 文件`);
    } else {
      enParts.push(`${fileCount} file${fileCount > 1 ? 's' : ''}`);
      zhParts.push(`${fileCount} 个文件`);
    }
  }
  if (dirCount > 0) {
    enParts.push(`${dirCount} subdir${dirCount > 1 ? 's' : ''}`);
    zhParts.push(`${dirCount} 个子目录`);
  }

  const enCount = enParts.length > 0 ? enParts.join(', ') : 'empty';
  const zhCount = zhParts.length > 0 ? zhParts.join('，') : '空目录';
  const enSample = samples.length > 0 ? ` (${samples.join(', ')})` : '';
  const zhSample = samples.length > 0 ? `（${samples.join(', ')}）` : '';

  return {
    en: `${role.en} · ${enCount}${enSample}`.slice(0, 160),
    zh: `${role.zh} · ${zhCount}${zhSample}`.slice(0, 160),
  };
}

const PHRASE_RULES = [
  [/\bsmoke test(s)?\b/gi, '冒烟测试'],
  [/\btest suite\b/gi, '测试套件'],
  [/\bunit test(s)?\b/gi, '单元测试'],
  [/\bintegration test(s)?\b/gi, '集成测试'],
  [/\bdry\s*run\b/gi, '预检'],
  [/\bint32 overflow\b/gi, 'int32 溢出'],
  [/\bnext step(s)?\b/gi, '下一步'],
  [/\bsession(s)?\b/gi, '会话'],
  [/\bworkspace(s)?\b/gi, '工作区'],
  [/\bdashboard\b/gi, '看板'],
  [/\bplugin(s)?\b/gi, '插件'],
  [/\bscript(s)?\b/gi, '脚本'],
  [/\bbinaries\b/gi, '二进制文件'],
  [/\bbinary\b/gi, '二进制文件'],
  [/\bprofile(s)?\b/gi, '性能分析'],
  [/\bresult(s)?\b/gi, '结果'],
  [/\bdataset(s)?\b/gi, '数据集'],
  [/\bfigure(s)?\b/gi, '图表'],
  [/\bsection(s)?\b/gi, '章节'],
  [/\btable(s)?\b/gi, '表格'],
  [/\bendpoint(s)?\b/gi, '接口'],
  [/\bauth middleware\b/gi, '鉴权中间件'],
  [/\blaunch\b/gi, '启动'],
];

const WORD_RULES = [
  [/\bdiagnosing\b/gi, '排查'],
  [/\bdiagnose\b/gi, '排查'],
  [/\bfixing\b/gi, '修复'],
  [/\bfix\b/gi, '修复'],
  [/\bcreating\b/gi, '创建'],
  [/\bcreate\b/gi, '创建'],
  [/\bgenerating\b/gi, '生成'],
  [/\bgenerate\b/gi, '生成'],
  [/\bpushing\b/gi, '推送'],
  [/\bpush\b/gi, '推送'],
  [/\bbootstrapping\b/gi, '初始化'],
  [/\bbootstrap\b/gi, '初始化'],
  [/\bpassing\b/gi, '通过'],
  [/\bpass\b/gi, '通过'],
  [/\bbuilding\b/gi, '构建'],
  [/\bbuild\b/gi, '构建'],
  [/\brunning\b/gi, '运行'],
  [/\brun\b/gi, '运行'],
  [/\bretrieving\b/gi, '拉取'],
  [/\bretrieve\b/gi, '拉取'],
  [/\bdestroying\b/gi, '销毁'],
  [/\bdestroy\b/gi, '销毁'],
  [/\bupdating\b/gi, '更新'],
  [/\bupdate\b/gi, '更新'],
  [/\badding\b/gi, '新增'],
  [/\badd\b/gi, '新增'],
  [/\bimplementing\b/gi, '实现'],
  [/\bimplement\b/gi, '实现'],
  [/\bverifying\b/gi, '验证'],
  [/\bverify\b/gi, '验证'],
  [/\breinstalling\b/gi, '重装'],
  [/\breinstall\b/gi, '重装'],
  [/\brefreshing\b/gi, '刷新'],
  [/\brefresh\b/gi, '刷新'],
  [/\bcommitting\b/gi, '提交'],
  [/\bcommit\b/gi, '提交'],
  [/\brefactoring\b/gi, '重构'],
  [/\brefactor\b/gi, '重构'],
  [/\btesting\b/gi, '测试'],
  [/\btest\b/gi, '测试'],
  [/\bchecking\b/gi, '检查'],
  [/\bcheck\b/gi, '检查'],
  [/\breading\b/gi, '读取'],
  [/\bread\b/gi, '读取'],
  [/\bwriting\b/gi, '编写'],
  [/\bwrite\b/gi, '编写'],
  [/\bsyncing\b/gi, '同步'],
  [/\bsync\b/gi, '同步'],
  [/\bcleanup\b/gi, '清理'],
  [/\bclean\b/gi, '清理'],
  [/\bremove\b/gi, '移除'],
  [/\brender\b/gi, '渲染'],
  [/\brevamping\b/gi, '改进'],
  [/\brevise\b/gi, '修订'],
  [/\bcompile\b/gi, '编译'],
  [/\band\b/gi, '并'],
  [/\bon\b/gi, '在'],
  [/\bin\b/gi, '于'],
  [/\bfor\b/gi, '用于'],
  [/\bwith\b/gi, '配合'],
  [/\bto\b/gi, '至'],
];

/**
 * Localize concise engineering task/summary strings to Chinese when no explicit Zh text exists,
 * while preserving technical identifiers, model names, cloud zones, and file paths.
 */
export function localizeEngineeringText(text, targetLang = 'zh') {
  const clean = String(text || '').trim();
  if (!clean || targetLang !== 'zh' || hasChinese(clean)) {
    return clean;
  }

  let out = clean;
  for (const [pattern, replacement] of PHRASE_RULES) {
    out = out.replace(pattern, replacement);
  }
  for (const [pattern, replacement] of WORD_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}
