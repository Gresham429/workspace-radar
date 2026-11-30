[English](README.md) | [简体中文](README.zh-CN.md)

# Workspace Radar

**Workspace Radar** 用于在多目录、多子项目的工程中，清晰展示项目的主要工作区，并将当前会话产生的所有改动实时归属到对应工作区。

当一个项目下包含多个子仓库、Monorepo 子包或业务模块时，零散的文件列表很难快速看清全局。Workspace Radar 把三件事聚合在同一个面板里：

1. **主要工作区总览**：自动识别嵌套 Git 仓库、Monorepo 子包（`package.json`、`pnpm-workspace.yaml`、`Cargo.toml`）和模块目录，展示各自职责、分支与 Git 变更数。
2. **当前会话改动归属**：通过 Hook 自动记录本次对话编辑或生成的文件，并按工作区聚合，一眼看出当前改动波及了哪些模块。
3. **做了什么 / 要做什么**：把已完成、进行中、待办任务直接关联到工作区标签，Agent 与面板双向同步。

## 架构说明

```text
Antigravity / Codex Hook (SessionStart, PostToolUse)
        │
        ▼
  bin/workspace-radar-hook ──▶ 本地状态存储（会话变更文件 + 任务列表）
                                        │
  bin/workspace-radar-mcp  ◀────────────┼──▶ .workspace-map.json（可选备注）
        │
        ├─▶ MCP App 交互界面（Antigravity 右侧辅助面板 / 左侧边栏）
        └─▶ 标准 MCP 工具 + Markdown 文本报告（适配 Codex / 终端客户端）
```

- **不记录对话内容与模型日志**：Hook 仅读取项目根目录、会话 ID 和变更文件路径，不保存用户输入、模型名称或对话记录。
- **低维护成本**：零配置即可使用；需要固定分组或备注时，项目根目录可选维护一个 `.workspace-map.json`，新增目录仍会自动发现。

## 在 Antigravity 中使用

克隆仓库、构建并安装到 `~/.gemini/config/plugins/workspace-radar`：

```bash
git clone https://github.com/gresham429/workspace-radar.git
cd workspace-radar
npm install
npm run build
./scripts/install.sh --target antigravity
```

安装后：
- 在 Antigravity 右侧辅助面板的 **`+`** 菜单或左侧边栏打开 **Workspace Radar**。
- 在展开的工作区中点击任意文件，可直接跳转到右侧文件视图。
- 点击工作区卡片上的 **Note**，可将一行职责备注直接保存到项目 `.workspace-map.json`。

## 适配 Codex

仓库内置了 `adapters/codex/` 适配器，同时支持 Codex 插件目录结构和 Codex CLI。

### 方式一：安装为 Codex 插件

```bash
./scripts/install.sh --target codex
# 如需指定安装目录：
# ./scripts/install.sh --target codex --dest /path/to/plugins/workspace-radar
```

该命令会生成完整的 Codex 插件目录，包含 `.Codex-plugin/plugin.json`、`.mcp.json`、`hooks/hooks.json`、`commands/radar.md`（`/radar`）、`skills/workspace-radar/`、`bin/` 和 `dist/`。

### 方式二：接入 Codex CLI（`~/.codex/config.toml`）

打印可直接粘贴的配置片段：

```bash
./scripts/install.sh --target codex-cli
```

将输出的 `[mcp_servers.workspace_radar]` 配置写入 `~/.codex/config.toml` 即可。也可以直接在终端运行独立 CLI：

```bash
./bin/workspace-radar scan /path/to/project
./bin/workspace-radar status /path/to/project
./bin/workspace-radar init /path/to/project
```

## 可选配置 `.workspace-map.json`

执行 `workspace-radar init` 或调用 `workspace_radar_config`（`action: "init"`）可在项目根目录生成模板：

```json
{
  "version": 1,
  "ignore": ["node_modules", ".git", "dist", "build", ".next", "__pycache__", ".venv", "target"],
  "groups": ["Services", "Apps"],
  "workspaces": {
    "services/auth": {
      "name": "Auth Service",
      "group": "Services",
      "description": "JWT issuance and session middleware",
      "pinned": true
    }
  }
}
```

即使未手动更新该文件，项目下新出现的子工作区也会在下次扫描时自动显示。

## MCP 工具列表

| 工具名 | 作用 |
| --- | --- |
| `workspace_radar_open` | 打开 Workspace Radar 交互面板并返回项目与会话摘要 |
| `workspace_radar_scan` | 扫描工作区结构、Git 分支状态与当前会话改动 |
| `workspace_radar_sync_plan` | 同步会话目标、已完成/进行中/待办事项及其所属工作区 |
| `workspace_radar_config` | 读取、初始化或更新 `.workspace-map.json` 中的工作区备注 |

此外包含仅面向 UI 面板的内部工具（`workspace_radar_ui_refresh`、`workspace_radar_ui_task`、`workspace_radar_ui_workspace`、`workspace_radar_ui_projects`），不会占用模型工具上下文。

## 本地开发与测试

```bash
npm install
npm run build
npm test
```

## 开源协议

MIT
