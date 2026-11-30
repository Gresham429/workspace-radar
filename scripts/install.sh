#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

TARGET="antigravity"
DEST=""

while [ $# -gt 0 ]; do
  case "$1" in
    --target)
      TARGET="${2:-}"
      shift 2
      ;;
    --dest)
      DEST="${2:-}"
      shift 2
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/install.sh [--target antigravity|codex|codex-cli] [--dest <path>]

Targets:
  antigravity   Install built plugin bundle into ~/.gemini/config/plugins/workspace-radar (default)
  codex         Assemble Codex plugin bundle into --dest (default: ~/.codex/plugins/workspace-radar)
  codex-cli     Print [mcp_servers.workspace_radar] block for ~/.codex/config.toml
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

ensure_built() {
  if [ ! -f "$ROOT_DIR/dist/server.mjs" ] || [ ! -f "$ROOT_DIR/dist/ui.html" ]; then
    echo "Building workspace-radar bundles..."
    (cd "$ROOT_DIR" && npm run build)
  fi
}

copy_runtime() {
  local dest="$1"
  mkdir -p "$dest/bin" "$dest/dist" "$dest/skills"
  cp "$ROOT_DIR/bin/workspace-radar-mcp" "$dest/bin/"
  cp "$ROOT_DIR/bin/workspace-radar-hook" "$dest/bin/"
  cp "$ROOT_DIR/bin/workspace-radar" "$dest/bin/"
  chmod +x "$dest/bin/workspace-radar-mcp" "$dest/bin/workspace-radar-hook" "$dest/bin/workspace-radar"
  cp "$ROOT_DIR/dist/server.mjs" "$dest/dist/"
  cp "$ROOT_DIR/dist/hook.mjs" "$dest/dist/"
  cp "$ROOT_DIR/dist/cli.mjs" "$dest/dist/"
  cp "$ROOT_DIR/dist/ui.html" "$dest/dist/"
  cp -R "$ROOT_DIR/skills/." "$dest/skills/"
}

case "$TARGET" in
  antigravity)
    ensure_built
    DEST="${DEST:-$HOME/.gemini/config/plugins/workspace-radar}"
    mkdir -p "$DEST/assets" "$DEST/rules"
    copy_runtime "$DEST"
    cp "$ROOT_DIR/plugin.json" "$DEST/"
    cp "$ROOT_DIR/mcp_config.json" "$DEST/"
    cp "$ROOT_DIR/hooks.json" "$DEST/"
    cp "$ROOT_DIR/README.md" "$DEST/"
    cp "$ROOT_DIR/assets/logo.svg" "$DEST/assets/"
    cp "$ROOT_DIR/rules/AGENTS.md" "$DEST/rules/"
    echo "Installed Antigravity plugin to: $DEST"
    ;;
  codex)
    ensure_built
    DEST="${DEST:-$HOME/.codex/plugins/workspace-radar}"
    mkdir -p "$DEST/.Codex-plugin" "$DEST/hooks" "$DEST/commands"
    copy_runtime "$DEST"
    cp "$ROOT_DIR/adapters/codex/.Codex-plugin/plugin.json" "$DEST/.Codex-plugin/"
    cp "$ROOT_DIR/adapters/codex/.mcp.json" "$DEST/"
    cp "$ROOT_DIR/adapters/codex/hooks/hooks.json" "$DEST/hooks/"
    cp -R "$ROOT_DIR/adapters/codex/commands/." "$DEST/commands/"
    cp "$ROOT_DIR/README.md" "$DEST/"
    echo "Installed Codex plugin bundle to: $DEST"
    ;;
  codex-cli)
    ensure_built
    cat <<EOF
# Add the following block to ~/.codex/config.toml
[mcp_servers.workspace_radar]
command = "bash"
args = ["$ROOT_DIR/bin/workspace-radar-mcp"]
EOF
    ;;
  *)
    echo "Unsupported target: $TARGET" >&2
    exit 1
    ;;
esac
