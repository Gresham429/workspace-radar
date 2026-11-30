[English](README.md) | [简体中文](README.zh-CN.md)

# Workspace Radar

[![Antigravity Plugin](https://img.shields.io/badge/Antigravity-Plugin-4F46E5)](https://github.com/gresham429/workspace-radar)
[![Codex Ready](https://img.shields.io/badge/Codex-Ready-0284C7)](adapters/codex)
[![MCP App](https://img.shields.io/badge/MCP-App%20UI-0D9488)](src/server/index.mjs)
[![Node.js >= 20](https://img.shields.io/badge/Node.js-%3E%3D20-059669)](package.json)
[![UI 中 / EN](https://img.shields.io/badge/UI-%E4%B8%AD%20%2F%20EN-7C3AED)](src/core/i18n.mjs)
[![License: MIT](https://img.shields.io/badge/License-MIT-64748B)](LICENSE)

**Workspace Radar** 用于在多目录、多子项目的工程中，把项目主要工作区、当前对话修改的文件以及 **进行中 / 下一步 / 已完成** 三栏任务看板聚合在同一个可视化面板里，方便随时看清当前改了哪里、做了什么、还要做什么。

![Workspace Radar 看板示意图](assets/preview.svg)

---

## 环境要求

- **Node.js** `>= 20`
- **Git**（可选，用于读取各工作区分支和未提交改动数）

---

## 在 Antigravity 中配置

### 1. 克隆并构建

```bash
git clone https://github.com/gresham429/workspace-radar.git
cd workspace-radar
npm install
npm run build
```

### 2. 安装插件

```bash
./scripts/install.sh --target antigravity
```

脚本会将构建好的运行时打包安装到 `~/.gemini/config/plugins/workspace-radar`（包含 `plugin.json`、`mcp_config.json`、`hooks.json`、`rules/AGENTS.md`、`skills/workspace-radar/`、`bin/` 和 `dist/`）。Antigravity 会自动发现该目录下的插件。

### 3. 打开与日常使用

1. 在 Antigravity 右侧辅助面板点击 **`+`** 选择 **Workspace Radar**，或从左侧边栏打开。
2. **中英文切换**：点击面板右上角 **`中 | EN`** 即可即时切换界面、工作区说明和任务描述的显示语言，偏好会自动保存。
3. **接入正在运行的会话**：
   - 安装插件前就已打开的会话，只要触发下一轮对话（`PreInvocation`）或点击右上角 **`↻`** 刷新，就会自动回填步骤进度与本工作区改动。
   - 也可以直接点击右上角 **`+`** 输入或切换任意本地项目目录。
4. **多会话并行与聚合视图**：
   - 同一个项目同时运行多个会话时，路径栏下方会自动出现会话状态栏，展示各会话运行状态与改动文件数，可一键切换。
   - 点击 **`全部`**（`__all__`）可聚合查看所有并行会话修改的工作区文件与协同进度看板。
5. **管理多目录工作区**：
   - 点击 **工作区总览** 右上角的 **`+ 添加目录`**，可随时挂载额外的本地目录（多目录项目会与挂载的 Folders 一一对应展示，不展开内部子目录噪音），点击次要目录右侧的 **`×`** 即可移除。
5. **查看路径与文件**：
   - 顶部路径栏和每张工作区卡片都显示本地路径，点击 **复制** 可一键复制完整路径。
   - 点击工作区卡片展开后，点击任意文件名即可在 Antigravity 右侧打开该文件视图。
6. **维护工作区备注**：点击卡片上的 **备注 / Note**，可在当前语言下保存一行说明到项目 `.workspace-map.json`。

### 后续更新

```bash
cd workspace-radar
git pull
npm install
npm run build
./scripts/install.sh --target antigravity
```

更新后在 Antigravity 的 **Additional Options (...) > MCP Servers** 中刷新一下 `workspace-radar_workspace-radar` 即可生效。

---

## 在 Codex 中配置

仓库内置了 `adapters/codex/` 适配器与独立终端 CLI。

### 方式一：安装为 Codex 插件

```bash
./scripts/install.sh --target codex
# 如需指定安装目录：
# ./scripts/install.sh --target codex --dest /path/to/plugins/workspace-radar
```

命令会组装完整的 Codex 插件目录，包含 `.Codex-plugin/plugin.json`、`.mcp.json`、`hooks/hooks.json`（监听 `SessionStart` 与 `PostToolUse` 下的 `Write|Edit|MultiEdit|Bash|apply_patch|TodoWrite|update_plan|update_steps`）、`commands/radar.md`（`/radar`）、`skills/workspace-radar/`、`bin/` 与 `dist/`。

### 方式二：接入 Codex CLI（`~/.codex/config.toml`）

运行以下命令生成带绝对路径的配置片段：

```bash
./scripts/install.sh --target codex-cli
```

将输出内容粘贴到 `~/.codex/config.toml`：

```toml
[mcp_servers.workspace_radar]
command = "bash"
args = ["/ABS/PATH/TO/workspace-radar/bin/workspace-radar-mcp"]
```

### 方式三：独立终端 CLI

```bash
./bin/workspace-radar scan /path/to/project
./bin/workspace-radar status /path/to/project
./bin/workspace-radar init /path/to/project
```

---

## 可选项目配置（`.workspace-map.json`）

不配置任何文件即可开箱使用。在单目录仓库中，扫描器会自动识别嵌套 `.git` 仓库、`package.json` workspaces、`pnpm-workspace.yaml`、`Cargo.toml`、常见容器目录（`packages/*`、`apps/*`、`services/*`、`libs/*`、`modules/*`）以及有实际内容的顶层目录；在多目录项目（通过 Antigravity Folders、面板 **`+ 添加目录`** 或下方 `folders` 字段挂载多个根目录）中，看板卡片与挂载的根目录一一对应。

如果需要固定置顶、显式挂载 `folders`、自定义名称或维护中英文双语备注，可以运行 `./bin/workspace-radar init /path/to/project`（或在面板里点击 **备注**），在项目根目录生成 `.workspace-map.json`：

```json
{
  "version": 1,
  "folders": ["../backend-repo"],
  "ignore": ["node_modules", ".git", "dist", "build", ".next", "__pycache__", ".venv", "target"],
  "groups": ["Services", "Apps"],
  "workspaces": {
    "services/auth": {
      "name": "Auth Service",
      "group": "Services",
      "description": "JWT issuance and session middleware",
      "descriptionZh": "JWT 签发与会话鉴权中间件",
      "descriptionEn": "JWT issuance and session middleware",
      "pinned": true
    }
  }
}
```

| 字段 | 说明 |
| --- | --- |
| `folders` | 可选，额外挂载到当前项目的目录路径列表 |
| `ignore` | 扫描时跳过的目录名 |
| `groups` | 可选分组名列表 |
| `workspaces.<relPath>.name` | 工作区自定义显示名称 |
| `workspaces.<relPath>.description` | 默认回退说明 |
| `workspaces.<relPath>.descriptionZh` | 面板处于中文（`中`）时显示的说明 |
| `workspaces.<relPath>.descriptionEn` | 面板处于英文（`EN`）时显示的说明 |
| `workspaces.<relPath>.pinned` | 是否置顶显示该工作区 |

即使后期新增子目录而未更新 `.workspace-map.json`，下次扫描仍会自动发现并展示。

---

## 环境变量与本地数据

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `WORKSPACE_RADAR_DATA_DIR` | `~/.workspace-radar/data` | 自定义会话文件、任务与语言偏好的存储目录 |
| `PLUGIN_DATA` | 由 Antigravity 注入 | 作为插件安装时由 `--data-dir` 自动传入 |
| `WORKSPACE_RADAR_UI_HTML` | `dist/ui.html` | 开发调试时可指定外部 UI HTML 路径 |

- 本地状态文件（`index.json`、`projects/<hash>.json` 以及按会话隔离的 `sessions/<hash>/<sessionId>.json`）仅保存项目路径、会话 ID、修改文件路径、任务项和语言偏好，不存储用户输入、Shell 命令、模型名称或对话记录。
- 执行 Shell 命令（`run_command` / `Bash`）时，通过 `PreToolUse` 与 `PostToolUse` 前后对比 Git 状态增量，避免并行会话互相串账。

---

## 项目目录结构

```text
workspace-radar/
├── plugin.json                  # Antigravity 插件清单
├── mcp_config.json              # Antigravity MCP 服务入口
├── hooks.json                   # Antigravity SessionStart / PreInvocation / PostToolUse 配置
├── assets/
│   ├── logo.svg                 # 插件图标
│   └── preview.svg              # 看板示意图
├── bin/
│   ├── workspace-radar-mcp      # MCP 启动脚本（自动定位 Node 路径，兼容桌面端）
│   ├── workspace-radar-hook     # Hook 执行入口包装脚本
│   └── workspace-radar          # 独立终端 CLI 入口
├── src/
│   ├── core/
│   │   ├── config.mjs           # .workspace-map.json 读写与校验
│   │   ├── i18n.mjs             # 中英文目录角色映射与工程词条本地化
│   │   ├── scanner.mjs          # 多工作区与 Git 状态扫描器
│   │   ├── session-sync.mjs     # 步骤/焦点/文件提取与运行中会话回填
│   │   ├── tracker.mjs          # 原子状态持久化与快照聚合
│   │   ├── hook-handler.mjs     # Antigravity / Codex Hook 统一处理器
│   │   └── hook-entry.mjs       # Hook stdin/stdout 入口
│   ├── server/index.mjs         # MCP 服务端（工具注册 + ui://workspace-radar/app.html）
│   ├── ui/                      # 单文件打包的 MCP App 交互看板（HTML/CSS/JS）
│   └── cli/index.mjs            # 终端 CLI（scan、status、init）
├── adapters/codex/              # Codex 插件清单、MCP 配置、Hooks 与 /radar 命令
├── skills/workspace-radar/      # Agent 使用技能说明
├── rules/AGENTS.md              # 多工作区进度同步规则
├── scripts/
│   ├── build.mjs                # esbuild 打包脚本与内联 HTML/JS 校验
│   └── install.sh               # Antigravity / Codex 插件 / Codex CLI 安装脚本
└── test/                        # 单元测试与 MCP stdio 集成测试
```

---

## MCP 工具列表

| 工具名 | 作用 |
| --- | --- |
| `workspace_radar_open` | 打开 Workspace Radar 交互面板并返回 Markdown 摘要 |
| `workspace_radar_scan` | 扫描工作区结构、Git 分支状态与当前会话改动 |
| `workspace_radar_sync_plan` | 同步会话焦点与 `done` / `in_progress` / `todo` 任务（支持 `titleZh` / `titleEn`） |
| `workspace_radar_config` | 读取、初始化或更新 `.workspace-map.json` 中的工作区备注 |

内部 UI 工具（`workspace_radar_ui_refresh`、`workspace_radar_ui_task`、`workspace_radar_ui_workspace`、`workspace_radar_ui_folders`、`workspace_radar_ui_prefs`、`workspace_radar_ui_projects`）仅用于面板交互，不占用模型工具列表。

## 开发与测试

```bash
npm install
npm run build
npm test
```

## 开源协议

MIT
