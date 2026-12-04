# Changelog

All notable changes to **Antigravity Chat Manager** are documented here.

## [1.3.0] - 2026-12-04

### Highlights
- **Windows Chinese-Username Sidecar Crash Auto-Fix (`agy-node.cmd` ReadOnly Lock)**: Automatically backs up and repairs `%APPDATA%\Antigravity\bin\agy-node.cmd` to pure ASCII (`chcp 65001 >nul` + `%USERPROFILE%\...`) and locks it `ReadOnly` during `Setup.exe` / `INSTALL.bat` so Antigravity does not overwrite it back to mojibake UTF-8 on restart (fixes `sidecar process failed: exit status 1` on Windows accounts containing CJK/non-ASCII characters).
- **Windows `AllSigned` PowerShell Policy Compatibility**: Both `Setup.exe`'s post-install runner and the detached Chinese UI localization swapper now invoke UTF-8 PowerShell via `-Command` / UTF-16LE `-EncodedCommand` script blocks instead of `-File`, preventing silent aborts on systems with strict `AllSigned` execution policies and preserving non-ASCII paths losslessly.
- **Zero Extra System Node.js Required on Antigravity 2.36+**: Installers (`Setup.exe`, `install.ps1`, `install.sh`) now detect Antigravity's built-in Node 24 runtime (`ELECTRON_RUN_AS_NODE=1` with native `node:sqlite`), eliminating false-alarm Node 22.13+ warnings and supporting `--stage-only` localization without installing standalone Node.js.
- **Optional Cross-Version Force Localization + Cross-Version 1-Click Restore**: When Antigravity auto-updates ahead of upstream [`Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (e.g., local `v2.38.0` vs upstream `v2.37.0`), the localization dialog now presents an explicit risk warning and a secondary confirmation checkbox allowing users to optionally force-apply the latest SHA256-verified upstream patch — while preserving the pristine backup (`app.asar.bak.<originalVersion>`) and enabling 1-click cross-version restore back to original English.
- **Full-Text Search Hit Right-Click: Main Window Switch, Exact `#N` Preview Jump & Point-in-Time Fork**:
  - Right-clicking (or double-clicking) any full-text search hit now puts **Open conversation in main window (`#N`)** first for non-active conversations (passing forward-compatible `{ stepIndex }` to `toggleConversation`), immediately centers & highlights message `#N` in the Chat Preview window (even in 100+ message chats), and supports **Fork from here** directly on any same-project conversation without leaving the search results.
  - Replaced `scrollIntoView()` with container-scoped `scrollInsidePane()` and targeted scroll listeners so smooth scrolling never detaches right-click context menus.

## [1.2.0] - 2026-12-03

### Highlights
- **Optional One-Click Antigravity Chinese UI Localization & 1-Click Restore**: Added a safe, explicit-confirmation localization dialog (`··· → Antigravity Chinese UI Patch (CN)`) and optional installer task (`Setup.exe` checkbox / `install.ps1 -LocalizeZh` / `install.sh --localize-zh`), powered by [`antigravity-cn-community/Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (MIT License).
  - **Zero Bundled Host Binaries**: Dynamically queries upstream GitHub Releases at runtime — never redistributes `app.asar` inside this repository or plugin archives.
  - **Strict Exact Version Gate & SHA256 Verification**: Parses local `resources/app.asar` `package.json` version in pure Node.js (with `process.noAsar` support inside Electron sidecars and `process.execPath` self-detection for portable/custom-drive installs), requires an exact upstream tag match (e.g. `v2.37.0`), and verifies `SHA256SUMS.txt` plus downloaded ASAR internal version before touching Antigravity.
  - **System Proxy & Manual Path Support**: Automatically reads Windows system proxy settings (`HKCU\...\Internet Settings`) via `reg.exe` + `curl.exe` (TLS 1.3 with strict post-redirect GitHub allowlist verification and PowerShell `Tls12|Tls13` fallback), and includes a manual install directory input fallback in the UI.
  - **Job-Object-Safe Detached Swap & 1-Click Restore**: Automatically backs up the pristine original `app.asar` to `app.asar.bak.<version>`, applies cleanly via an independent detached helper (`Schedule.Service` interactive task on Windows, detached shell script on macOS/Linux) that restarts Antigravity cleanly, and supports 1-click restoration to original English anytime.
- **Trilingual Documentation**: Updated the default homepage `README.md` to Simplified Chinese with switcher links to English (`README.en.md`) and Japanese (`README.ja.md`), complete with screenshots of the localization dialog.

## [1.1.0] - 2026-12-02

### Highlights
- **One-Click Chat Export to Markdown**: Export a single conversation, an entire branch subtree, or a whole project archive (complete with Mermaid topology graph, branch goals/outcomes, and full User/AI transcript) via Copy, `.md` Download, or atomic Save to `exports/`.
- **Full-Project Local Transcript Search (`Body` / `正文`)**: Zero-token local full-text search across every `transcript.jsonl` in the current project with `<mark>` highlighted snippets; click any hit to jump straight to that branch's read-only Chat Preview.
- **Context Health Meter + Anti-Compaction Clean Handoff**: Zero-token context size monitoring (reads Antigravity 2.37+ native token telemetry when present, with local character-estimator fallback) displaying `Healthy` / `Heavy` / `Compaction Risk`, plus a 1-click editable **Clean Context Handoff** prompt generator to escape mid-turn Auto-Compaction and quota burn (never auto-sent).
- **In-Detail Read-Only Chat Preview (`Notes | Preview`)**: Inspect any branch's local chat messages directly inside the detail pane without switching away from your active Antigravity conversation.
- **Activity Timestamps, Step Counts & Chronological Date Grouping**: Exposes `last_modified_time` (with Go/RFC3339Nano & epoch normalization) and step counts from `conversation_summaries.db`, and lets you toggle the tree between **Branch Hierarchy** and **Recent Date Groups** (`Pinned`, `Today`, `Last 7 days`, `Older`).
- **Right-Click Context Menu, In-Place Rename, Pin & Archive**: Full right-click menu on tree rows and graph nodes with instant Rename (via Antigravity's `UpdateConversationAnnotations` RPC), 1-click 5-dot status picker, Pin to top, and Archive/Hide (backed by non-destructive SQLite schema migration).
- **Mermaid Copy, Standalone SVG Export & Local Artifact Opening**: Export branch topology as `flowchart LR` Mermaid code or crisp standalone `.svg` files; open local file paths from the Artifact field directly in Antigravity's side pane (`fileView`).
- **Host Sidecar CSS Isolation**: Namespaced all UI custom properties under `--ct-*` to prevent host theme variable collisions in light and dark modes.

## [1.0.0] - 2026-12-01

### Highlights
- **Streamlined Modern UI & Layout**: Compressed redundant toolbars, introduced semantic status colors, crisp tree branch guide rails, clickable lineage breadcrumbs, hover-reveal row actions, and zero-shift floating toast notifications.
- **One-Click Instant Fork (`⚡`)**: Fork the active conversation from the latest completed turn with a single click, with toast quick-open action and full idempotency protection.
- **Visual Historical Turn Picker**: Replaced cramped dropdowns in the Create Branch modal with clickable turn timeline cards, inline `By AI Reply` / `By My Prompt` switching, optional initial branch goal, and auto-open toggle.
- **Interactive Branch Graph Canvas**: Added dot-grid canvas, smooth mouse drag-to-pan, `Ctrl/Cmd + Scroll` pointer-anchored zoom, `Fit to View`, collapsed subtree count badges (`+N`), active conversation pulse badges, and double-click to open.
- **Interactive Status Pills & Artifact Actions**: Replaced dropdown status pickers with 1-click semantic color pills (`Adopted`, `Validated`, `Exploring`, `Paused`, `Unmarked`), unsaved edit indicators, and inline copy/open artifact buttons.
- **Upgraded Side-by-Side Comparison**: Added left/right Swap (`⇄`), auto-loaded local chat diff upon tab switch, and styled user/AI diff message cards.
- **Bilingual UI (English & 简体中文)**: Built-in auto-locale detection with instant live `EN / 中` switching.
- **Keyboard-First Productivity**: Added `/` or `Ctrl+K` (search), `Ctrl+S` (save branch notes), `1` / `2` / `3` (switch views), `f` (create branch), and `Esc` (clear / back).
- **Open-Source Release Tooling**: Added MIT license, cross-platform `npm run package` bundler with SHA256 checksums, GitHub Actions CI, and bilingual documentation.

## [0.17.1] - Preview
- Unified sidecar + MCP App entrypoints with read-only WAL catalog snapshotting, SQLite branch metadata store, batch status updates with undo, decision Markdown export, JSON backup/restore, cross-project verification, and legacy receipt registration.
