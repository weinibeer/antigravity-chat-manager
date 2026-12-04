<p align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="Antigravity Chat Manager Logo" />
</p>

<h1 align="center">Antigravity Chat Manager</h1>

<p align="center">
  <strong>The ultimate local chat manager for Google Antigravity — Git-style conversation branching & graph, full-text transcript search, one-click Markdown export, anti-compaction clean handoff, and optional one-click Chinese UI localization & restore. 100% local, zero tokens.</strong>
</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <strong>English</strong> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Google%20Antigravity-v2.36--v2.38%20Verified-0f766e?style=flat-square" alt="Antigravity v2.36-v2.38 Verified" />
  <a href="https://github.com/weinibeer/antigravity-chat-manager/actions/workflows/ci.yml"><img src="https://github.com/weinibeer/antigravity-chat-manager/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux-0284c7?style=flat-square" alt="Windows | macOS | Linux" />
  <img src="https://img.shields.io/badge/Node.js-Zero%20Install%20(Uses%20Bundled%20Node%2024)-339933?style=flat-square" alt="No separate Node install required on Antigravity 2.36+" />
  <img src="https://img.shields.io/badge/Tokens%20Used-0%20(100%25%20Local)-2563eb?style=flat-square" alt="Zero Token Burn" />
  <img src="https://img.shields.io/badge/License-MIT-64748b?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <img src="docs/screenshots/graph-dark.png" alt="Antigravity Chat Manager Interactive Branch Graph (Dark Mode)" width="100%" />
</p>

---

## Why Antigravity Chat Manager?

Long AI coding and research sessions rarely move in a straight line. You try Approach A, backtrack to Turn 3, explore Approach B, search old chat logs for an error fix, export a clean Markdown archive, or start fresh before auto-compaction hits—yet flat conversation lists quickly turn into an unsearchable pile of chats.

**Antigravity Chat Manager** brings Git-style branching, local full-text search, one-click Markdown export, anti-compaction handoff, and **optional one-click Chinese UI localization & restore** natively into **Google Antigravity**—running **100% locally** with **zero LLM calls** and **zero token burn**.

## Key Features

- **🈶 Optional One-Click Antigravity Chinese UI Localization & 1-Click Restore (with Optional Cross-Version Force Apply)**:
  - Accessible anytime from the plugin's **`···` menu → "Antigravity Chinese UI Patch (CN)"** (as well as an opt-in checkbox in the Windows `.exe` installer and `--localize-zh` CLI flag).
  - Powered by [`antigravity-cn-community/Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (MIT). Reads your exact local `app.asar` version, queries upstream GitHub Releases live (automatically honoring Windows system proxies and `AllSigned` PowerShell policies), verifies `SHA256SUMS.txt`, backs up the pristine `app.asar.bak.<version>`, and restarts cleanly. Requires an exact version match by default, and offers an **explicit secondary risk-confirmation checkbox to optionally force-apply the latest upstream patch** when Antigravity updates ahead of upstream — with **1-click cross-version restore to original English** anytime (zero host binaries bundled).
- **⚡ One-Click Instant Fork & Visual Turn Picker**:
  - Hit **`⚡`** in the active session bar to fork from the latest completed turn in a single click.
  - Or click **`Branch`** to pick any exact historical turn from a visual timeline (`By AI Reply` or `By My Prompt`), optionally name the branch, jot down its goal, and auto-open the new session immediately.
- **📄 One-Click Chat Export to Markdown**:
  - Export a **single conversation**, an entire **branch subtree**, or a **whole project archive** (with auto-generated Mermaid topology + branch goals/outcomes + full User/AI transcript) via Copy, `.md` Download, or atomic Save to plugin `exports/`.
- **🔍 Full-Project Transcript Full-Text Search (`Body`) + Right-Click Jump & Fork**:
  - Toggle **`Body`** in the search bar to scan every `transcript.jsonl` in the active project locally with zero token burn, returning highlighted context snippets. Click any hit to center message `#N` in Chat Preview (even in 100+ message chats); **double-click or right-click any hit** to open the conversation directly in the main window, copy a `Ctrl+F` locate snippet, or **fork directly from that matched turn/prompt** across any same-project conversation.
- **🩺 Context Health Meter & Anti-Compaction Clean Handoff**:
  - Inspect turns, messages, tool calls, and context size (`Healthy` / `Heavy` / `Compaction Risk`, reading Antigravity 2.37+ native token telemetry when present) inside the **`Notes | Preview`** detail tabs — and generate an editable **Clean Context Handoff** prompt in 1 click to start fresh without mid-turn Auto-Compaction or rule drift (never auto-sent).
- **🗺️ Interactive Branch Graph + Mermaid / SVG Export**:
  - Dot-grid node canvas with **mouse drag-to-pan**, **`Ctrl/Cmd + Scroll` pointer-anchored zoom**, **`Fit to View`**, collapsed subtree counts (`+N`), **1-click Copy Mermaid (`flowchart LR`)**, and **Download Standalone `.svg`**.
- **📌 Right-Click Context Menu, In-Place Rename, Pin, Archive & Date Groups**:
  - Right-click any tree row or graph node to **Rename** in place, set **Quick Status**, **Pin** to top, **Archive & Hide**, **Preview**, **Handoff**, or **Export MD**. Toggle tree view between **Hierarchy** and **Chronological Date Groups** (`Pinned`, `Today`, `Last 7 days`, `Older`), with relative activity timestamps and step counts.
- **🔀 Side-by-Side Comparison & Local Artifact Opening**:
  - Compare branch goals/outcomes (`⇄` swap) or **auto-loaded local chat diffs**, open both web URLs and local file paths directly in Antigravity's side pane, and run batch status updates (up to 100 items) with transactional 1-click undo.
- **🌐 Native Light/Dark Adaptive & Bilingual (`EN / 中文`)**:
  - Strictly isolated `--ct-*` CSS tokens for crisp contrast in both light and dark Antigravity themes across 320px side panes and full-page views, with instant `EN / 中` switching.

### Screenshots

#### 🈶 One-Click Antigravity Chinese UI Localization & Restore
<p align="center">
  <img src="docs/screenshots/i18n-localization-dark.png" alt="One-Click Antigravity Chinese UI Localization & Restore Dialog (Dark Mode)" width="88%" />
</p>

#### Chat Preview, Full-Text Search, Tree Views & Branch Comparison
<p align="center">
  <img src="docs/screenshots/v11-preview-light.png" alt="Chat Preview, Context Health & Timestamps (Light Mode)" width="49%" />
  <img src="docs/screenshots/v11-fulltext-search.png" alt="Full-Project Local Transcript Search" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/tree-en-dark.png" alt="English Tree View (Dark Mode)" width="49%" />
  <img src="docs/screenshots/tree-light.png" alt="Tree View & Detail Panel (Light Mode)" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/sidepane-light.png" alt="Compact 340px Side Pane" width="30%" />
  <img src="docs/screenshots/fork-timeline.png" alt="Visual Historical Turn Timeline Picker" width="30%" />
  <img src="docs/screenshots/compare.png" alt="Side-by-Side Branch Comparison" width="38%" />
</p>

---

## Compatibility & Supported Platforms

| Platform / Runtime | Status | Details |
| --- | --- | --- |
| **Google Antigravity** | **v2.36–v2.38 (Verified on v2.38.0)** | Tested end-to-end on **Antigravity v2.37–v2.38** (MCP Apps, Sidecars, RFC3339Nano timestamps, native token telemetry, Chinese UI bridge) |
| **Windows 10 / 11** | ✅ **Verified** | Verified on standard, CJK-username, and `AllSigned` PowerShell Windows setups; includes **`AntigravityChatManager-1.3.0-Setup.exe`** wizard + `INSTALL.bat` |
| **Linux** | ✅ **Supported** | 100% pure cross-platform Node.js (`node:sqlite`, `~/.gemini/`); automated CI passes on `ubuntu-latest`; includes `install.sh` |
| **macOS** | ✅ **Supported** | Same cross-platform Node.js runtime & `~/.gemini/` layout; includes `install.sh` (community desktop testing welcome) |
| **Node.js** | **Zero Install (or ≥ 22.13)** | Uses Antigravity's built-in Node 24 (`node:sqlite`) out of the box; standalone CLI/dev requires Node `≥ 22.13` |

---

## Quick Start

### Option 1: Windows `.exe` Installer Walkthrough (Recommended for Windows)

**Prerequisites**
- **Google Antigravity** `v2.36+` (verified on `v2.37–v2.38`)
- **No separate Node.js install required**: Antigravity bundles Node 24 with `node:sqlite` out of the box (if you already have standalone Node.js on `PATH`, ensure it is `22.13+`)

**Step-by-Step Installation**
1. **Download the installer**: Go to [GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest) and download **`AntigravityChatManager-1.3.0-Setup.exe`** (compiled reproducibly by GitHub Actions; you can optionally verify its SHA-256 hash against `SHA256SUMS.txt`).
2. **Quit Google Antigravity first** *(recommended)*: Close Antigravity completely so the installer can safely enable the right-side Sidecar panel in `config.json` without conflicting with live app settings.
3. **Run the installer**: Double-click **`AntigravityChatManager-1.3.0-Setup.exe`** (**no admin / UAC required**; works even under Windows `AllSigned` PowerShell execution policies).
   - *SmartScreen notice*: Because this is an unsigned indie open-source `.exe`, Windows SmartScreen may show "Windows protected your PC" on first run — click **More info → Run anyway** (or use Option 2's script installer below).
4. **Complete the setup wizard**:
   - Accept the MIT license (`I accept the agreement`) → optionally check **"Also install Antigravity Chinese UI patch"** (unchecked by default, powered by [`Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)) → click **Next** → **Install** → **Finish**.
   - What it does automatically:
     - Installs plugin files to `%USERPROFILE%\.gemini\config\plugins\antigravity-chat-manager`
     - Creates a backup at `%USERPROFILE%\.gemini\config\config.json.bak-antigravity-chat-manager` and enables both `antigravity-chat-manager` and `antigravity-chat-manager/native` (Sidecar)
     - **Non-ASCII Windows Username Fix**: Automatically repairs `%APPDATA%\Antigravity\bin\agy-node.cmd` to pure ASCII (`chcp 65001` + `%USERPROFILE%\...`) and locks it `ReadOnly` (with `.bak` backup) so sidecars do not crash with `exit status 1` on CJK/Unicode Windows accounts
     - Recognizes either system Node `22.13+` or Antigravity's built-in Node 24 runtime
     - Registers a standard Windows uninstaller under **Settings → Apps → Installed apps**
5. **Open Antigravity and start using both views**:
   - **Global full-page view**: Click **Plugins → Antigravity Chat Manager** in the left sidebar.
   - **In-chat auxiliary side pane**: Open any conversation → click **`+`** at the top-right → select **Antigravity Chat Manager** (for `⚡` instant fork, turn timeline branching, in-place rename, full-text search, chat preview, Markdown export, and **`···` → Antigravity Chinese UI Patch (CN)**).
   - Click **`EN / 中`** in the top-right corner of the plugin header at any time to switch interface language.

**Upgrade & Uninstall**
- **Upgrade**: Simply run a newer `AntigravityChatManager-x.y.z-Setup.exe` over the existing installation (your local branch notes and SQLite data are preserved).
- **Uninstall**: Open Windows **Settings → Apps → Installed apps**, search **`Antigravity Chat Manager`**, and click **Uninstall**, then restart Antigravity. Your local branch notes in `%USERPROFILE%\.gemini\antigravity\plugin_data\antigravity-chat-manager` are kept safe unless you delete them manually.

> [!NOTE]
> **Installed while Antigravity was still running?**
> To protect your live settings, the installer skips editing `config.json` when Antigravity is open. After restarting Antigravity, open **Customizations → Antigravity Chat Manager** to make sure it is enabled — or quit Antigravity completely and re-run `Setup.exe` once.

### Option 2: Cross-Platform Script Installer (`installer.zip`)

Download **`AntigravityChatManager-1.3.0-installer.zip`** from [GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest) and extract it:

- **Windows**: Double-click **`INSTALL.bat`** (uninstall via `UNINSTALL.bat`; optionally prompts to apply Chinese UI patch).
- **macOS / Linux**: Run inside the extracted folder:
  ```bash
  bash install.sh              # Add --localize-zh to also apply Chinese UI patch
  # To uninstall later: bash uninstall.sh
  ```

Fully quit and restart **Google Antigravity** after installing.

### Option 3: Standard Plugin ZIP (`agy` CLI)

Download **`AntigravityChatManager-1.3.0-plugin.zip`** from [GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest), extract it, and run inside the `antigravity-chat-manager/` folder:

```bash
# Optional runtime check on Windows
.\scripts\check-runtime.cmd

agy plugin validate --strict .
agy plugin install .
agy plugin list
```

Restart Antigravity completely after installing or upgrading.

> [!TIP]
> **Enabling the Auxiliary Side Pane (`+` menu inside a chat):**
> If the right-side **Antigravity Chat Manager** tab does not appear automatically after restart, add `"antigravity-chat-manager/native": { "enabled": true }` under the `sidecars` object in `~/.gemini/config/config.json` (keeping all existing keys) and restart Antigravity. See the [Antigravity Sidecars docs](https://antigravity.google/docs/sidecars/#user-configuration-configjson).

### Option 4: Build & Package from Source

```bash
git clone https://github.com/weinibeer/antigravity-chat-manager.git
cd antigravity-chat-manager
npm ci
npm run build
npm run package
```

Ready-to-distribute archives (`AntigravityChatManager-1.3.0-installer.zip`, `AntigravityChatManager-1.3.0-plugin.zip`) and `SHA256SUMS.txt` are written to `release/`.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `/` or `Ctrl+K` / `Cmd+K` | Focus search bar |
| `Ctrl+S` / `Cmd+S` | Save current branch notes |
| `1` / `2` / `3` | Switch between **Tree**, **Graph**, and **Review** views |
| `f` | Open **Create Branch** dialog (in sidecar view) |
| `Esc` | Clear search / close menu / return from narrow detail view |
| `Double-click` node/row | Open conversation directly in Antigravity |
| `Ctrl/Cmd + Scroll` | Zoom branch graph anchored to cursor |
| `Drag` empty canvas | Pan branch graph smoothly |

---

## Architecture & Safety

```mermaid
flowchart LR
  subgraph Host["Google Antigravity Host"]
    Cat["conversation_summaries.db<br/>(Read-Only WAL Snapshot)"]
    LS["LanguageServerService RPC<br/>ForkConversation / UpdateAnnotations"]
    Logs["brain/*/transcript.jsonl<br/>(Read-Only Local Logs)"]
  end

  subgraph Plugin["Antigravity Chat Manager Plugin"]
    MCP["MCP App Server (dist/server.cjs)<br/>Global Sidebar View"]
    SC["Sidecar Web UI (sidecars/native)<br/>Auxiliary Side Pane"]
    DB["Plugin SQLite Store<br/>tree-v1.db + native-v1.db"]
  end

  Cat -.->|Immutable Read| MCP
  Cat -.->|Immutable Read| SC
  Logs -.->|Local Search / Export / Diff| SC
  SC -->|Idempotent Fork & Rename RPC| LS
  MCP <--> DB
  SC <--> DB
```

- **Read-Only Host Catalog**: Antigravity's native SQLite database is never modified or locked. Active WAL files are copied to a transient snapshot before reading (`src/catalog.mjs`).
- **Zero Model Calls & Zero Telemetry**: 100% local execution. Transcripts, branch notes, and decision reports never leave your machine.
- **Transactional Integrity**: Branch lineage, batch status edits, undo receipts, and JSON backups use atomic SQLite transactions (`BEGIN IMMEDIATE`), cycle detection, and optimistic concurrency tokens.
- **Idempotent Fork Protection**: Native fork requests are reserved in a local journal (`native-v1.db`) to prevent duplicate branches on timeouts or double-clicks.
- **Opt-In Safe Localization**: Chinese UI patching requires explicit user confirmation, enforces exact version and `SHA256SUMS.txt` checks, automatically preserves `app.asar.bak.<version>`, and supports 1-click restoration anytime.

---

## Development & Testing

```bash
npm ci          # Install dev/build dependencies
npm run build   # Bundle MCP server, sidecar, and single-file UI with esbuild
npm test        # Run all unit, transactional, MCP, search, localization, and Playwright UI tests
npm run package # Build cross-platform release ZIPs + SHA256SUMS.txt
```

## Credits & Upstream Attribution

- **Optional Antigravity Chinese UI Localization**: Powered by [**antigravity-cn-community/Antigravity-Chinese-Localization**](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (MIT License, Copyright © 2026 `aabbWei` & `antigravity-cn-community` contributors). All localization patches are fetched live from upstream GitHub Releases with strict version and `SHA256SUMS.txt` verification; no upstream `app.asar` binaries are redistributed in this repository.

## License

[MIT](LICENSE)
