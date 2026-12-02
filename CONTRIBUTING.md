# Contributing to Antigravity Chat Manager

Thank you for your interest in contributing to **Antigravity Chat Manager**!

## Development Setup

Requirements:
- **Node.js 22.13+** (uses built-in `node:sqlite`)
- **Playwright Chromium** or Google Chrome (for browser UI tests)

```bash
npm ci
npm run build
npm test
```

## Architecture Principles

To keep the plugin trustworthy, fast, and safe for every Antigravity user:

1. **Zero Data Loss & Read-Only Host Catalog**: Never mutate Antigravity's native `conversation_summaries.db`. Always read via snapshot/immutable mode (`src/catalog.mjs`).
2. **Local-First & Zero Token Burn**: Do not call LLMs, upload transcripts, or depend on external network services.
3. **Atomic Transactional Writes**: All branch metadata, bulk updates, undo receipts, and fork registrations in `src/store.mjs` and `src/native-journal.mjs` must remain transactional and concurrency-safe.
4. **Responsive Across Surfaces**: Every UI change must render cleanly without horizontal overflow in both the **320px auxiliary side pane** and the **1024px+ full-page global view**, in **Light and Dark themes**, and in both **English and Simplified Chinese**.
5. **Test Coverage**: Run `npm run build && npm test` before submitting a PR. All 47+ unit, transactional, MCP, and Playwright UI tests must pass.

## Packaging a Release

```bash
npm run build
npm run package
```

This produces `release/AntigravityChatManager-<version>-plugin.zip`, `release/AntigravityChatManager-<version>-installer.zip`, and `release/SHA256SUMS.txt`.
