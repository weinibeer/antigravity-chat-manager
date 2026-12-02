import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { normalizeTimestamp, readCatalog } from '../src/catalog.mjs';
import { openStore } from '../src/store.mjs';
import { createTreeService, desktopPluginData } from '../src/tree-service.mjs';
import { buildCleanHandoff, exportConversationsMarkdown, inspectTranscript, previewChat, searchProjectTranscripts } from '../src/chat-tools.mjs';
import { buildGraphSvg, buildMermaid } from '../src/mermaid.mjs';
import { graphLayout } from '../src/graph-layout.mjs';
import { ids, projects, seedCatalog, titles } from './fixture.mjs';

const browserPath = process.env.CONVERSATION_TREE_CHROME ??
  (process.platform === 'win32' ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : '');

function trace(home, id, steps) {
  const path = join(home, '.gemini', 'antigravity', 'brain', id, '.system_generated', 'logs');
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'transcript.jsonl'), steps.map((step) => JSON.stringify(step)).join('\n'));
}
const user = (step_index, content) => ({ step_index, type: 'USER_INPUT', source: 'USER_EXPLICIT', content });
const reply = (step_index, content, tool_calls) => ({ step_index, type: 'PLANNER_RESPONSE', status: 'DONE', content, ...(tool_calls ? { tool_calls } : {}) });

test('normalizeTimestamp handles seconds, milliseconds, microseconds, ISO strings, and ignores tiny synthetic IDs', () => {
  assert.equal(normalizeTimestamp(4), null);
  assert.equal(normalizeTimestamp(1764600000), 1764600000000);
  assert.equal(normalizeTimestamp(1764600000123), 1764600000123);
  assert.equal(normalizeTimestamp(1764600000123000), 1764600000123);
  assert.equal(normalizeTimestamp('2026-12-01T12:00:00Z'), Date.parse('2026-12-01T12:00:00Z'));
  assert.equal(normalizeTimestamp('2026-12-02 08:35:33.6116157+00:00'), Date.parse('2026-12-02T08:35:33.611Z'));
  assert.equal(normalizeTimestamp('2026-12-02 08:35:33.6116157 UTC'), Date.parse('2026-12-02T08:35:33.611Z'));
});

test('chat-tools provides zero-token preview, context health, clean handoff, markdown export, and full-text search', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'conversation-tree-v11-'));
  let service;
  t.after(() => {
    service?.close();
    rmSync(home, { recursive: true, force: true });
  });
  const { db } = seedCatalog(home);
  db.close();

  trace(home, ids[0], [
    user(1, '请帮我排查 redis_lock 超时问题'),
    reply(2, '已定位到 ECONNREFUSED 导致锁续期失败，建议改用 Redlock。', [{ name: 'run_command' }]),
    user(3, '给出修复后的代码'),
    reply(4, '修复补丁已完成并通过全部单测。'),
  ]);
  trace(home, ids[1], [
    user(1, '尝试用本地内存锁替代 redis_lock'),
    reply(2, '单机性能提升 4x，但不支持多节点部署。'),
  ]);

  service = createTreeService({ home, dataPath: desktopPluginData(home) });

  // Link parent & set notes + pin + archive
  const u1 = service('tree_update', {
    id: ids[1], revision: 0, parent: ids[0], pinned: true,
    notes: { goal: '测试本地锁替代方案', status: 'validated', outcome: '单机快 4x', artifact: 'src/lock.ts' },
  }, null);
  assert.notEqual(u1.isError, true);
  assert.equal(u1.structuredContent.rows.find((r) => r.id === ids[1]).pinned, true);

  const u2 = service('tree_update', { id: ids[2], revision: 0, archived: true }, null);
  assert.equal(u2.structuredContent.rows.find((r) => r.id === ids[2]).archived, true);

  // Preview + health metrics
  const prev = previewChat(home, ids[0]);
  assert.equal(prev.stats.turns, 2);
  assert.equal(prev.stats.toolCalls, 1);
  assert.equal(prev.stats.tokenSource, 'estimated');
  assert.equal(prev.stats.health, 'healthy');
  assert.equal(prev.messages.length, 4);

  // Antigravity 2.37+ native token telemetry detection
  trace(home, ids[2], [
    user(1, '大仓库重构分析'),
    { step_index: 2, type: 'PLANNER_RESPONSE', status: 'DONE', model: 'gemini-3-pro', input_tokens: 18500, cache_read_tokens: 186000, output_tokens: 1200, content: '已分析完成。' },
  ]);
  const telemetryPrev = previewChat(home, ids[2]);
  assert.equal(telemetryPrev.stats.tokenSource, 'telemetry');
  assert.equal(telemetryPrev.stats.estimatedTokens, 204500);
  assert.equal(telemetryPrev.stats.model, 'gemini-3-pro');
  assert.equal(telemetryPrev.stats.health, 'compaction_risk');

  // Full-text search across project transcripts
  const search = searchProjectTranscripts(home, u2.structuredContent.rows, projects[0], 'redis_lock');
  assert.equal(search.results.length, 2);
  assert.equal(search.results[0].snippets[0].hit.toLowerCase(), 'redis_lock');

  // Clean handoff brief
  const handoff = service('tree_chat_handoff', { id: ids[1], lang: 'zh-CN' }, null);
  assert.notEqual(handoff.isError, true);
  assert.match(handoff.structuredContent.draft, /干净上下文交接卡/);
  assert.match(handoff.structuredContent.draft, /测试本地锁替代方案/);

  // Export single + project archive with atomic save
  const single = service('tree_chat_export', { project: projects[0], targetId: ids[0], scope: 'single', lang: 'en' }, null);
  assert.equal(single.structuredContent.count, 1);
  assert.match(single.structuredContent.markdown, /ECONNREFUSED/);

  const archived = service('tree_chat_export', { project: projects[0], scope: 'project', save: true, lang: 'zh-CN' }, null);
  assert.equal(archived.structuredContent.count, 2); // ids[2] is archived so excluded from default project archive
  assert.match(archived.structuredContent.markdown, /```mermaid/);
  assert.ok(existsSync(archived.structuredContent.file));
  assert.equal(readFileSync(archived.structuredContent.file, 'utf8'), archived.structuredContent.markdown);

  // Mermaid + standalone SVG
  const mermaid = buildMermaid(u2.structuredContent.rows, projects[0]);
  assert.match(mermaid, /flowchart LR/);
  assert.match(mermaid, /-->/);
  const layout = graphLayout(u2.structuredContent.rows, { project: projects[0], query: '', collapsed: new Set() });
  const svg = buildGraphSvg(layout, { dark: true });
  assert.match(svg, /^<svg /);
  assert.match(svg, /<\/svg>\n$/);
});

test('v1.1.0 UI supports chat preview, full-text search, context menu rename/pin/archive, date groups, and Mermaid copy', {
  timeout: 35_000,
  skip: !existsSync(browserPath) && !existsSync(chromium.executablePath()) ? 'No Playwright browser' : false,
}, async () => {
  const assets = { '/': ['native.html', 'text/html'], '/panel.css': ['native.css', 'text/css'], '/panel.js': ['native-ui.js', 'text/javascript'] };
  const home = mkdtempSync(join(tmpdir(), 'conversation-tree-v11-ui-'));
  const { db } = seedCatalog(home);
  const nowSec = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE conversation_summaries SET last_modified_time=? WHERE conversation_id=?').run(nowSec - 120, ids[0]);
  db.prepare('UPDATE conversation_summaries SET last_modified_time=? WHERE conversation_id=?').run(nowSec - 3600 * 30, ids[1]);
  db.close();

  trace(home, ids[0], [
    user(1, '诊断内存泄漏并检查 websocket_pool'),
    reply(2, '发现连接关闭时未清理监听器，建议改用 WeakRef。', [{ name: 'read_file' }]),
  ]);
  trace(home, ids[1], [
    user(1, '评估替代方案：使用 worker_threads 隔离'),
    reply(2, '隔离后主线程延迟下降 60%。'),
  ]);

  const service = createTreeService({ home, dataPath: desktopPluginData(home) });
  let renamedPayload = null;
  const host = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (assets[url.pathname]) {
      const [file, type] = assets[url.pathname];
      return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(readFileSync(join('dist', file)));
    }
    if (url.pathname === '/preload.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(
      'window.copied = []; Object.defineProperty(navigator, "clipboard", {value:{writeText: async text => copied.push(text)}});' +
      'window.sidecar = {conversationId:' + JSON.stringify(ids[0]) +
      ', fetch: (path, init) => fetch("/api" + path, init), ui:{toggleConversation: () => {}}};');
    const path = url.pathname.slice(4);
    let payload = {};
    if (req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      payload = JSON.parse(Buffer.concat(chunks));
    }
    if (path === '/tree') {
      return res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ ok: true, result: service(payload.tool, payload.args, ids[0]) }));
    }
    if (path === '/rename') {
      renamedPayload = payload;
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, id: payload.target, title: payload.title }));
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => host.listen(0, '127.0.0.1', r));

  let browser;
  try {
    browser = await chromium.launch({ ...(existsSync(browserPath) ? { executablePath: browserPath } : {}) });
    const ctx = await browser.newContext({ viewport: { width: 1120, height: 780 }, locale: 'zh-CN' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => { errors.push(e.message); console.error(e); });
    await page.goto('http://127.0.0.1:' + host.address().port + '/?lang=zh-CN');
    await page.locator('[data-node="' + ids[0] + '"]').waitFor();

    // 1. Detail Chat Preview + Context Health + Clean Handoff + Export MD
    await page.locator('#detail-tab-preview').click();
    await page.locator('.health-pill').waitFor();
    await page.getByText('websocket_pool').waitFor();
    mkdirSync('test-results', { recursive: true });
    await page.screenshot({ path: 'test-results/v11-preview-light.png' });

    await page.getByRole('button', { name: '精炼交接卡' }).click();
    await page.locator('#handoff-dialog-copy:not([disabled])').waitFor();
    await page.locator('#handoff-dialog-copy').click();
    assert.match(await page.evaluate(() => window.copied.at(-1)), /干净上下文交接卡/);
    await page.locator('#handoff-dialog-close').click();

    await page.getByRole('button', { name: '导出 MD' }).click();
    await page.locator('#export-chat-copy:not([disabled])').waitFor();
    await page.locator('#export-chat-copy').click();
    assert.match(await page.evaluate(() => window.copied.at(-1)), /WeakRef/);
    await page.locator('#export-chat-close').click();

    // 2. Full-text transcript search
    await page.locator('#search-fulltext').click();
    await page.locator('#query').fill('worker_threads');
    await page.locator('#query').press('Enter');
    await page.locator('.ft-card').first().waitFor();
    assert.match(await page.locator('.ft-card').first().textContent(), /worker_threads/);
    await page.screenshot({ path: 'test-results/v11-fulltext-search.png' });
    await page.locator('#search-fulltext').click();
    await page.locator('#query').fill('');

    // 3. Right-click Context Menu -> Pin, Archive, Rename
    await page.locator('[data-node="' + ids[1] + '"]').click({ button: 'right' });
    await page.locator('#node-context-menu').getByRole('menuitem', { name: '置顶分支' }).click();
    await page.locator('#toast').getByText('已置顶分支。').waitFor();

    await page.locator('[data-node="' + ids[2] + '"]').click({ button: 'right' });
    await page.locator('#node-context-menu').getByRole('menuitem', { name: '归档隐藏' }).click();
    await page.locator('#toast').getByText('已归档隐藏该分支。').waitFor();
    assert.equal(await page.locator('[data-node="' + ids[2] + '"]').count(), 0);
    assert.equal(await page.locator('#tree-archived-toggle').isHidden(), false);

    // Date-grouping view
    await page.locator('#tree-sort-mode').click();
    await page.locator('.date-group-header').first().waitFor();
    assert.match(await page.locator('.date-group-header').first().textContent(), /已置顶/);

    // Rename via context menu
    await page.locator('[data-node="' + ids[1] + '"]').click({ button: 'right' });
    await page.locator('#node-context-menu').getByRole('menuitem', { name: '重命名会话' }).click();
    await page.locator('#rename-input').fill('方案 A：Worker 隔离版');
    await page.locator('#rename-submit').click();
    await page.locator('#toast').getByText('已更新会话名称。').waitFor();
    assert.equal(renamedPayload.target, ids[1]);
    assert.equal(renamedPayload.title, '方案 A：Worker 隔离版');

    // Graph Mermaid copy
    await page.locator('#view-graph').click();
    await page.getByRole('button', { name: '复制 Mermaid 拓扑代码' }).click();
    assert.match(await page.evaluate(() => window.copied.at(-1)), /flowchart LR/);

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise((r) => host.close(r));
    service.close();
    rmSync(home, { recursive: true, force: true });
  }
});
