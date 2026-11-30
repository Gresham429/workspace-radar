When working in a multi-folder project:

- If the user asks what workspaces exist, what changed in this session, or what remains to be done, call `workspace_radar_open` (or `workspace_radar_scan` in non-UI clients).
- Agent checklists (`update_steps`) sync automatically; before finishing a turn after calling `update_steps` or editing workspaces, mark completed steps `done` via `update_steps` or `workspace_radar_sync_plan` (supporting optional `titleZh` / `titleEn`).
- If the user asks to document or rename a workspace, update `.workspace-map.json` with `workspace_radar_config`.
