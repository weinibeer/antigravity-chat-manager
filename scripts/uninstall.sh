#!/usr/bin/env bash
set -euo pipefail

TARGET_HOME="${TARGET_HOME:-$HOME}"
PLUGIN_DST="$TARGET_HOME/.gemini/config/plugins/antigravity-chat-manager"

if [[ -d "$PLUGIN_DST" ]]; then
  rm -rf "$PLUGIN_DST"
  echo "[OK] Removed plugin files: $PLUGIN_DST"
else
  echo "[INFO] Plugin directory not found: $PLUGIN_DST"
fi
echo "[NOTE] Local branch notes in ~/.gemini/antigravity/plugin_data/antigravity-chat-manager were preserved."
echo "Please restart Google Antigravity to finish uninstalling."
