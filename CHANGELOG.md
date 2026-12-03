# Changelog

All notable changes to **Antigravity Chat Manager** are documented here.

## [1.2.2] - 2026-12-03

### Fixes
- **Electron Sidecar `process.noAsar` Fix (Root Cause of `install_not_found`)**: Antigravity launches plugin sidecars via `Antigravity.exe` (`ELECTRON_RUN_AS_NODE=1`), where Electron still patches `node:fs` to treat `.asar` files as virtual directories and throws `ENOENT` on `fs.openSync('.../app.asar')`. Wrapped all `.asar` reads and probes in `withNoAsar()`, and added direct `process.execPath` self-detection when running inside Electron so even custom-drive / portable installs are detected instantaneously.
- **Fast TLS 1.3 Windows System Proxy (`reg.exe` + `curl.exe`)**: Reads Windows Registry system proxy settings (`HKCU\...\Internet Settings`) directly and fetches via built-in `curl.exe` (with strict post-redirect `ALLOWED_HOSTS` enforcement and PowerShell `Tls12|Tls13` fallback), fixing `.NET HttpWebRequest` connection reset errors and eliminating direct-fetch timeout delays.
- **Job-Object-Safe Detached Swapper & Safe Temp Dir**: Launches the Windows `app.asar` swapper via Task Scheduler COM (`TASK_LOGON_INTERACTIVE_TOKEN`, Session 1, zero admin required, self-deleting task) so closing `Antigravity.exe` and its Sidecar Job Object never interrupts the swapper mid-update; avoids `C:\Windows\temp` when `TEMP` is stripped.
- **Manual Path Fallback & Diagnostics**: Added a manual Antigravity directory input box in the localization dialog when auto-detection fails, plus visible detected install path and concise error diagnostics.

## [1.2.1] - 2026-12-03

### Fixes
- **Sidecar Sandbox Install Detection**: Fixed `install_not_found` inside Antigravity's Sidecar / MCP sandbox when `LOCALAPPDATA` / `ProgramFiles` are stripped from `process.env`; now derives standard install paths directly from `os.homedir()` and falls back to probing the running `Antigravity.exe` path.
- **Windows System Proxy Fallback**: Automatically falls back to Windows WinINET system proxy (Clash / FlClash / v2rayN) via absolute PowerShell path when `HTTPS_PROXY` is stripped inside the Sidecar sandbox, caching the fast path to avoid double timeouts.

## [1.2.0] - 2026-12-03

### Highlights
- **Optional One-Click Antigravity Chinese UI Localization**: Added a safe, explicit-confirmation localization dialog (`··· → Antigravity Chinese UI Patch (CN)`) and optional installer task (`Setup.exe` checkbox / `install.ps1 -LocalizeZh` / `install.sh --localize-zh`), powered by [`antigravity-cn-community/Antigravity-Chinese-Localization`](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (MIT License).
  - **Zero Bundled Host Binaries**: Dynamically queries upstream GitHub Releases at runtime — never redistributes `app.asar` inside this repository or plugin archives.
  - **Strict Exact Version Gate & SHA256 Verification**: Parses local `resources/app.asar` `package.json` version in pure Node.js, requires an exact upstream tag match (`v2.37.0`), verifies `SHA256SUMS.txt` and downloaded ASAR internal version before touching Antigravity.
  - **Detached Safe Swap & 1-Click Restore**: Automatically backs up the pristine original `app.asar` to `app.asar.bak.<version>`, applies cleanly via an external detached script (auto-restarting Antigravity), and supports 1-click restoration to original English.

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
