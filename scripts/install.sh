#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_HOME="${TARGET_HOME:-$HOME}"
GEMINI_CFG="$TARGET_HOME/.gemini/config"
PLUGIN_DST="$GEMINI_CFG/plugins/antigravity-chat-manager"
CFG_PATH="$GEMINI_CFG/config.json"

if [[ -f "$SCRIPT_DIR/antigravity-chat-manager/plugin.json" ]]; then
  PLUGIN_SRC="$SCRIPT_DIR/antigravity-chat-manager"
elif [[ -f "$SCRIPT_DIR/../plugin.json" ]]; then
  PLUGIN_SRC="$(cd "$SCRIPT_DIR/.." && pwd)"
else
  echo "[ERROR] antigravity-chat-manager plugin directory not found. Extract the full archive first." >&2
  exit 1
fi

if [[ ! -f "$PLUGIN_SRC/dist/server.cjs" ]]; then
  echo "[ERROR] Missing built dist/server.cjs. Run 'npm run build' or download the release installer archive." >&2
  exit 1
fi

echo "============================================================"
echo "  Antigravity Chat Manager v1.3.0 - Plugin Installer"
echo "============================================================"

NODE_BIN=""
NODE_OK="no"
if command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
  NODE_VER="$("$NODE_BIN" -p "process.versions.node")"
  NODE_OK="$("$NODE_BIN" -e "const [a,b]=process.versions.node.split('.').map(Number); console.log(a>22||(a===22&&b>=13)?'yes':'no')")"
  if [[ "$NODE_OK" == "yes" ]]; then
    echo "[1/4] Node.js v$NODE_VER detected ($NODE_BIN)"
  else
    echo "[1/4] System Node.js v$NODE_VER (< 22.13) detected; sidecar uses Antigravity built-in Node 24, upgrade recommended for global MCP view."
  fi
else
  echo "[1/4] No system Node.js on PATH; Antigravity 2.36+ will use its built-in Node.js runtime automatically."
fi

if command -v agy >/dev/null 2>&1; then
  echo "[2/4] Running agy plugin validate --strict ..."
  agy plugin validate --strict "$PLUGIN_SRC"
else
  echo "[2/4] agy CLI not on PATH; using direct local plugin install."
fi

echo "[3/4] Installing plugin to $PLUGIN_DST ..."
mkdir -p "$PLUGIN_DST"
cp -R "$PLUGIN_SRC"/. "$PLUGIN_DST"/
echo "[OK] Plugin files installed."

echo "[4/4] Enabling plugin & auxiliary sidecar pane in $CFG_PATH ..."
mkdir -p "$GEMINI_CFG"
if [[ -f "$CFG_PATH" ]]; then
  cp "$CFG_PATH" "$CFG_PATH.bak-antigravity-chat-manager"
fi

if [[ -n "$NODE_BIN" ]]; then
  "$NODE_BIN" -e '
const fs = require("node:fs");
const p = process.argv[1];
let cfg = {};
if (fs.existsSync(p)) {
  const raw = fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "").trim();
  if (raw) cfg = JSON.parse(raw);
}
cfg.plugins = cfg.plugins || {};
cfg.plugins["antigravity-chat-manager"] = { ...(cfg.plugins["antigravity-chat-manager"] || {}), enabled: true };
cfg.sidecars = cfg.sidecars || {};
cfg.sidecars["antigravity-chat-manager/native"] = { ...(cfg.sidecars["antigravity-chat-manager/native"] || {}), enabled: true };
const tmp = p + ".tmp";
fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + "\n", "utf8");
fs.renameSync(tmp, p);
' "$CFG_PATH"
elif command -v python3 >/dev/null 2>&1; then
  python3 - "$CFG_PATH" <<'PY'
import json, os, sys
p = sys.argv[1]
cfg = {}
if os.path.exists(p):
    with open(p, "r", encoding="utf-8-sig") as f:
        raw = f.read().strip()
        if raw:
            cfg = json.loads(raw)
cfg.setdefault("plugins", {})["antigravity-chat-manager"] = {**cfg.get("plugins", {}).get("antigravity-chat-manager", {}), "enabled": True}
cfg.setdefault("sidecars", {})["antigravity-chat-manager/native"] = {**cfg.get("sidecars", {}).get("antigravity-chat-manager/native", {}), "enabled": True}
tmp = p + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(cfg, f, indent=2, ensure_ascii=False)
    f.write("\n")
os.replace(tmp, p)
PY
else
  echo "[WARN] Neither node nor python3 found to auto-merge config.json; enable 'Antigravity Chat Manager' in Antigravity Customizations after restarting."
fi

echo ""
if [[ " $* " == *" --localize-zh "* ]] && [[ -f "$PLUGIN_DST/dist/localize-cli.cjs" ]]; then
  if [[ "$NODE_OK" == "yes" ]]; then
    echo "[i18n] Applying optional Antigravity Chinese UI patch (Antigravity-Chinese-Localization, MIT)..."
    "$NODE_BIN" --no-warnings "$PLUGIN_DST/dist/localize-cli.cjs" --apply || echo "[WARN] Chinese UI patch skipped safely."
  else
    echo "[i18n] Tip: Open Antigravity Chat Manager -> '...' -> Antigravity Chinese UI Patch to apply localization."
  fi
fi
echo "============================================================"
echo "  Installation complete! / 安装完成！"
echo "  1. Fully quit and restart Google Antigravity."
echo "  2. Open any chat -> click '+' on the right -> Antigravity Chat Manager."
echo "============================================================"
