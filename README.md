[English](README.md) | [简体中文](README.zh-CN.md)

# Workspace Radar

**Workspace Radar** gives you a clear map of multi-folder projects and attributes every change made in the current agent session back to its workspace.

When one repository or parent folder contains multiple sub-projects, packages, or nested Git repos, raw file lists quickly become noisy. Workspace Radar keeps three things visible in one place:

1. **Main workspaces**: Auto-discovered nested Git repos, monorepo packages (`package.json`, `pnpm-workspace.yaml`, `Cargo.toml`), and project modules, with branch and dirty-file counts.
2. **Current session changes**: Hook-driven tracking groups edited files by workspace so you see immediately which parts of the project this conversation touched.
3. **Done / Doing / Next**: Session tasks linked directly to workspace IDs, synced between the agent and the interactive panel.

## Architecture

```text
Antigravity / Codex Hook (SessionStart, PostToolUse)
        │
        ▼
  bin/workspace-radar-hook ──▶ local state (session files + tasks)
                                        │
  bin/workspace-radar-mcp  ◀────────────┼──▶ .workspace-map.json (optional notes)
        │
        ├─▶ MCP App UI (ui://workspace-radar/app.html) in Antigravity Side Pane / Sidebar
        └─▶ Standard MCP tools + Markdown output (Codex / CLI clients)
```

- **Zero prompt or transcript logging**: Hooks inspect only project root, session ID, and modified file paths. Prompts, model names, and transcripts are never stored.
- **Low-maintenance config**: Works with zero configuration; optional `.workspace-map.json` stores custom names, groups, and 1-line descriptions.

## Quick Start: Antigravity

Clone, build, and install into `~/.gemini/config/plugins/workspace-radar`:

```bash
git clone https://github.com/gresham429/workspace-radar.git
cd workspace-radar
npm install
npm run build
./scripts/install.sh --target antigravity
```

In Antigravity:
- Open **Workspace Radar** from the side pane **`+`** menu or the left sidebar.
- Click any touched or dirty file in the panel to open it in the side pane file view.
- Click **Note** on any workspace card to save a 1-line description to `.workspace-map.json`.

## Quick Start: Codex

Workspace Radar ships a Codex plugin adapter under `adapters/codex/` and works with both the Codex plugin layout and Codex CLI.

### Option 1: Codex Plugin Bundle

```bash
./scripts/install.sh --target codex
# Optional custom destination:
# ./scripts/install.sh --target codex --dest /path/to/plugins/workspace-radar
```

This assembles a self-contained bundle with `.Codex-plugin/plugin.json`, `.mcp.json`, `hooks/hooks.json`, `commands/radar.md` (`/radar`), `skills/workspace-radar/`, `bin/`, and `dist/`.

### Option 2: Codex CLI (`~/.codex/config.toml`)

Print the ready-to-paste MCP server block:

```bash
./scripts/install.sh --target codex-cli
```

Then add the printed `[mcp_servers.workspace_radar]` section to `~/.codex/config.toml`. You can also use the standalone CLI directly in any terminal:

```bash
./bin/workspace-radar scan /path/to/project
./bin/workspace-radar status /path/to/project
./bin/workspace-radar init /path/to/project
```

## Optional `.workspace-map.json`

Run `workspace-radar init` or call `workspace_radar_config` (`action: "init"`) to generate a starter file in your project root:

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

Any newly added folder is still discovered automatically even if `.workspace-map.json` is not updated.

## MCP Tools

| Tool | Purpose |
| --- | --- |
| `workspace_radar_open` | Open the Workspace Radar MCP App UI and return a Markdown summary |
| `workspace_radar_scan` | Scan workspaces, git branches, dirty files, and session changes |
| `workspace_radar_sync_plan` | Update session focus summary, done/doing/next tasks, and workspace tags |
| `workspace_radar_config` | Read, initialize, or update entries in `.workspace-map.json` |

App-only tools (`workspace_radar_ui_refresh`, `workspace_radar_ui_task`, `workspace_radar_ui_workspace`, `workspace_radar_ui_projects`) power interactive UI updates without adding extra entries to the model tool list.

## Development & Testing

```bash
npm install
npm run build
npm test
```

## License

MIT
