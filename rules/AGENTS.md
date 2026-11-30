When working in a multi-folder project:

- If the user asks what workspaces exist, what changed in this session, or what remains to be done, call `workspace_radar_open` (or `workspace_radar_scan` in non-UI clients).
- Agent checklists (`update_steps`) sync automatically; for explicit workspace-tagged progress updates, call `workspace_radar_sync_plan` with concise `done`, `in_progress`, and `todo` items tagged by workspace id (supporting optional `titleZh` / `titleEn`).
- If the user asks to document or rename a workspace, update `.workspace-map.json` with `workspace_radar_config`.
