---
name: workspace-radar
description: Inspect multi-folder project workspaces, attribute current session changes to each workspace, and maintain workspace-linked progress and `.workspace-map.json`.
---

# Workspace Radar

Use Workspace Radar to give the user a clear, low-maintenance view of all workspaces in a project and which ones were touched during the active session.

## Workflow

1. **Open or scan the project**:
   - Call `workspace_radar_open` (with `projectRoot` if known) to render the interactive side-pane dashboard, or `workspace_radar_scan` for structured text output.
2. **Keep progress synced**:
   - After completing work or outlining remaining steps, call `workspace_radar_sync_plan` with `summary` and `tasks` (`done`, `in_progress`, `todo`), tagging each task with the relevant `workspaces` ids (e.g. `["packages/api"]`). Optional `summaryZh`/`summaryEn` and `titleZh`/`titleEn` fields support bilingual Kanban display.
3. **Maintain workspace notes**:
   - Use `workspace_radar_config` (`action: "init"` or `"upsert_workspace"`) to save concise names, groups, and 1-line descriptions to `.workspace-map.json`.
