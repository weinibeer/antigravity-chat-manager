import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { createTreeService, desktopPluginData } from '../src/tree-service.mjs';
import { readCatalog } from '../src/catalog.mjs';
import { previewChat, searchProjectTranscripts } from '../src/chat-tools.mjs';
import { nativeHistory } from '../src/native-history.mjs';
import { ids, projects, seedCatalog } from './fixture.mjs';

const browserPath = process.env.CONVERSATION_TREE_CHROME ??
  (process.platform === 'win32' ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : '');

function trace(home, id, steps) {
  const path = join(home, '.gemini', 'antigravity', 'brain', id, '.system_generated', 'logs');
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'transcript.jsonl'), steps.map((step) => JSON.stringify(step)).join('\n'));
}
const user = (step_index, content) => ({ step_index, type: 'USER_INPUT', source: 'USER_EXPLICIT', content });
const reply = (step_index, content, tool_calls) => ({ step_index, type: 'PLANNER_RESPONSE', status: 'DONE', content, ...(tool_calls ? { tool_calls } : {}) });

test('searchProjectTranscripts maps exact forkAfter/forkBefore steps and previewChat centers focusNumber in long chats', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'acm-jump-fork-unit-'));
  let service;
  t.after(() => {
    service?.close();
    rmSync(home, { recursive: true, force: true });
  });
  const { db } = seedCatalog(home);
  db.close();

  // Multi-turn transcript on ids[0]: Turn 1 (steps 1-2), Turn 2 (steps 5-6), Turn 3 with subagent (steps 9-11)
  trace(home, ids[0], [
    user(1, '帮我测一下 4K 60 fps 节点延迟'),
    reply(2, '建议用 YouTube 4K 60 fps 统计面板查看缓冲速度。'),
    user(5, '第二步检查 campus_proxy 规则'),
    reply(6, '已定位 campus_proxy 规则并给出配置。'),
    user(9, '第三步用子代理排查'),
    { step_index: 10, type: 'PLANNER_RESPONSE', status: 'DONE', content: '已启动子代理检查 sub_probe', tool_calls: [{ name: 'invoke_subagent' }] },
  ]);

  // Long 120-message transcript on ids[1] to test centered focusNumber window
  const longSteps = [];
  for (let i = 0; i < 60; i++) {
    const base = i * 4 + 1;
    longSteps.push(user(base, i === 2 ? '早期轮次排查 early_needle 关键日志' : `第 ${i + 1} 轮提问`));
    longSteps.push(reply(base + 1, `第 ${i + 1} 轮回复内容`));
  }
  trace(home, ids[1], longSteps);

  service = createTreeService({ home, dataPath: desktopPluginData(home) });
  const rows = service('tree_state', {}, null).structuredContent.rows;

  // 1. Turn 1 AI & User hits map to exact stop step (5 - 1 = 4)
  const hit1 = searchProjectTranscripts(home, rows, projects[0], '4K 60 fps');
  assert.equal(hit1.results.length, 1);
  assert.equal(hit1.results[0].snippets.length, 2);
  const userHit = hit1.results[0].snippets[0];
  const aiHit = hit1.results[0].snippets[1];
  assert.equal(userHit.number, 1);
  assert.equal(userHit.turn, 1);
  assert.equal(userHit.forkAfter, 4);
  assert.equal(userHit.forkBefore, null); // turn 1 has no prior turn
  assert.equal(aiHit.number, 2);
  assert.equal(aiHit.turn, 1);
  assert.equal(aiHit.forkAfter, 4);
  assert.ok(aiHit.anchor.includes('4K 60 fps'));

  // 2. Turn 2 user hit has BOTH forkBefore (4) and forkAfter (8 = 9 - 1)
  const hit2 = searchProjectTranscripts(home, rows, projects[0], 'campus_proxy');
  const t2User = hit2.results[0].snippets[0];
  assert.equal(t2User.number, 3);
  assert.equal(t2User.turn, 2);
  assert.equal(t2User.forkBefore, 4);
  assert.equal(t2User.forkAfter, 8);

  // 3. Turn 3 subagent hit is cleanly marked un-forkable
  const hit3 = searchProjectTranscripts(home, rows, projects[0], 'sub_probe');
  assert.equal(hit3.results[0].snippets[0].forkAfter, null);
  assert.equal(hit3.results[0].snippets[0].subagents, true);

  // 4. Preview window centers around early message #5 out of 120
  const tailPreview = previewChat(home, ids[1]);
  assert.equal(tailPreview.totalMessages, 120);
  assert.equal(tailPreview.messages[0].number, 41);
  assert.equal(tailPreview.messages.at(-1).number, 120);

  const focusedPreview = previewChat(home, ids[1], { focusNumber: 5 });
  assert.equal(focusedPreview.focusNumber, 5);
  assert.equal(focusedPreview.windowStart, 1);
  assert.equal(focusedPreview.windowEnd, 80);
  assert.equal(focusedPreview.messages[4].number, 5);
  assert.match(focusedPreview.messages[4].text, /early_needle/);
  assert.equal(focusedPreview.messages[4].turn, 3);
  assert.equal(focusedPreview.messages[4].forkBefore, 8); // step 9 - 1
  assert.equal(focusedPreview.messages[4].forkAfter, 12); // step 13 - 1
});

test('UI search result right-click jumps to exact message in preview and forks from matched step (including non-active same-project chat)', {
  timeout: 35_000,
  skip: !existsSync(browserPath) && !existsSync(chromium.executablePath()) ? 'No Playwright browser' : false,
}, async () => {
  const assets = { '/': ['native.html', 'text/html'], '/panel.css': ['native.css', 'text/css'], '/panel.js': ['native-ui.js', 'text/javascript'] };
  const home = mkdtempSync(join(tmpdir(), 'acm-jump-fork-ui-'));
  const { db } = seedCatalog(home);
  db.prepare('UPDATE conversation_summaries SET step_count=? WHERE conversation_id=?').run(12, ids[0]);
  db.prepare('UPDATE conversation_summaries SET step_count=? WHERE conversation_id=?').run(12, ids[1]);
  db.close();

  trace(home, ids[0], [
    user(1, '第一轮：检查基础连通性'),
    reply(2, '测试通过，建议看 4K 60 fps 实时帧率统计。'),
    user(5, '第二轮：调整分流规则'),
    reply(6, '分流规则已生效。'),
  ]);
  trace(home, ids[1], [
    user(1, '备用方案：验证 4K 60 fps 稳定性'),
    reply(2, '备用节点 4K 60 fps 零丢帧。'),
    user(5, '补充测试低延迟模式'),
    reply(6, '低延迟模式开启成功。'),
  ]);

  const service = createTreeService({ home, dataPath: desktopPluginData(home) });
  const forkCalls = [];
  const historyCalls = [];

  const host = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (assets[url.pathname]) {
      const [file, type] = assets[url.pathname];
      return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(readFileSync(join('dist', file)));
    }
    if (url.pathname === '/preload.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(
      'window.copied = []; window.opened = [];' +
      'Object.defineProperty(navigator, "clipboard", {value:{writeText: async text => copied.push(text)}});' +
      'window.sidecar = {conversationId:' + JSON.stringify(ids[0]) +
      ', fetch: (path, init) => fetch("/api" + path, init), ui:{toggleConversation: (id, opts) => opened.push({ id, opts })}};');
    const path = url.pathname.slice(4);
    let payload = {};
    if (req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      payload = JSON.parse(Buffer.concat(chunks));
    }
    if (path === '/tree') {
      return res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ ok: true, result: await service(payload.tool, payload.args, ids[0]) }));
    }
    if (path === '/state') {
      return res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ ok: true, available: true, blocked: false, resettable: false, transfers: [], projects: [] }));
    }
    if (path === '/history') {
      const targetId = url.searchParams.get('target') || url.searchParams.get('source');
      const focusStep = url.searchParams.get('focusStep');
      historyCalls.push({ targetId, focusStep });
      const targetRow = readCatalog(home, true).rows.find((r) => r.id === targetId);
      const { stops, ...hist } = nativeHistory(home, targetRow);
      return res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ ok: true, ...hist, stops: stops.reverse(), page: 0, pages: 1 }));
    }
    if (path === '/fork') {
      forkCalls.push(payload);
      return res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ ok: true, branch: '00000000-0000-4000-8000-000000000099', parent: payload.target || payload.source, canRegister: false, renamed: false }));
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

    // 1. Run full-text search for "4K 60 fps"
    await page.locator('#search-fulltext').click();
    await page.locator('#query').fill('4K 60 fps');
    await page.locator('#query').press('Enter');
    await page.locator(`.ft-card[data-chat-id="${ids[0]}"] .ft-snippet`).first().waitFor();

    // 2. Right-click hit on ids[0] (#2) -> Jump to preview match
    await page.locator(`.ft-card[data-chat-id="${ids[0]}"] .ft-snippet[data-number="2"]`).click({ button: 'right' });
    await page.locator('#node-context-menu').getByRole('menuitem', { name: '跳转到正文快览 (#2)' }).click();
    const targetMsg = page.locator('.preview-msg.preview-msg-target[data-number="2"]');
    await targetMsg.waitFor();
    assert.equal(await targetMsg.locator('mark').first().textContent(), '4K 60 fps');

    // 3. Right-click hit on NON-ACTIVE same-project chat ids[1] (#2) -> Open directly in main window with stepIndex (without clobbering clipboard)
    await page.locator(`.ft-card[data-chat-id="${ids[1]}"] .ft-snippet[data-number="2"]`).click({ button: 'right' });
    await page.locator('#node-context-menu').getByRole('menuitem', { name: '在主窗口打开该会话 (#2)' }).click();
    assert.deepEqual(await page.evaluate(() => window.opened.at(-1)), { id: ids[1], opts: { stepIndex: 2 } });
    assert.equal(await page.evaluate(() => window.copied.length), 0);
    await page.locator('.preview-msg.preview-msg-target[data-number="2"]').waitFor();

    // 3b. Explicit copy locate snippet action copies phrase for Ctrl+F
    await page.locator(`.ft-card[data-chat-id="${ids[0]}"] .ft-snippet[data-number="2"]`).click({ button: 'right' });
    await page.locator('#node-context-menu').getByRole('menuitem', { name: '复制定位片段（主窗口 Ctrl+F 辅助）' }).click();
    assert.match(await page.evaluate(() => window.copied.at(-1)), /4K 60 fps/);

    // 4. Right-click hit on NON-ACTIVE chat ids[1] (#2, turn 1) -> Fork from here (after turn #1)
    await page.locator(`.ft-card[data-chat-id="${ids[1]}"] .ft-snippet[data-number="2"]`).click({ button: 'right' });
    await page.locator('#node-context-menu').getByRole('menuitem', { name: '从此处创建分支（第 1 轮后）' }).click();
    await page.locator('#live-fork[open]').waitFor();
    await page.locator('.turn-card.turn-card-focus[data-value="4"][aria-checked="true"]').waitFor();
    assert.equal(historyCalls.at(-1).targetId, ids[1]);
    assert.equal(historyCalls.at(-1).focusStep, '4');

    // Submit fork and confirm exact target & step passed to backend
    await page.locator('#live-fork-create').click();
    await page.locator('#live-fork-status').getByText(/新分支已创建/).waitFor();
    assert.equal(forkCalls.length, 1);
    assert.equal(forkCalls[0].target, ids[1]);
    assert.equal(forkCalls[0].point, 4);
    await page.locator('#live-fork-close').click();

    // 5. Right-click User message #3 (turn 2) in ids[0] preview -> Fork before prompt (before #2)
    await page.locator(`.ft-card[data-chat-id="${ids[0]}"] .ft-snippet[data-number="2"]`).click();
    await page.locator('.preview-msg[data-number="3"]').waitFor();
    await page.locator('.preview-msg[data-number="3"]').click({ button: 'right' });
    await page.locator('#node-context-menu').getByRole('menuitem', { name: '从此提问前创建分支（第 2 问前）' }).click();
    await page.locator('#live-fork[open]').waitFor();
    assert.equal(await page.locator('#point-mode').inputValue(), 'before');
    await page.locator('.turn-card.turn-card-focus[data-value="4"][aria-checked="true"]').waitFor();

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise((r) => host.close(r));
    service.close();
    rmSync(home, { recursive: true, force: true });
  }
});
