import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ids, projects, seedCatalog, titles } from './fixture.mjs';
import { createTreeService, desktopPluginData } from '../src/tree-service.mjs';
import { nativeDataPath, openNativeJournal } from '../src/native-journal.mjs';

const browserPath = process.env.CONVERSATION_TREE_CHROME ??
  (process.platform === 'win32' ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : '');

test('unified workspace creates and registers a native fork, supports quick-fork, auto-loads chat diff, and switches languages', {
  timeout: 35_000,
  skip: !existsSync(browserPath) && !existsSync(chromium.executablePath()) ? 'No Playwright browser' : false,
}, async () => {
  const assets = { '/': ['native.html', 'text/html'], '/panel.css': ['native.css', 'text/css'],
    '/panel.js': ['native-ui.js', 'text/javascript'] };
  const [source, branch, quickBranch, destination] = ids;
  const [project, otherProject] = projects;
  const home = mkdtempSync(join(tmpdir(), 'conversation-tree-unified-'));
  seedCatalog(home).db.close();
  const service = createTreeService({ home, dataPath: desktopPluginData(home) });
  const projectView = createTreeService({ home, dataPath: desktopPluginData(home) });
  const rows = [{ id: source, title: titles[0], project, projectName: '桥梁分析（演示）' }];
  const calls = [];
  let transferred = false;
  let forkCount = 0;

  const host = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (assets[url.pathname]) {
      const [file, type] = assets[url.pathname];
      return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(readFileSync(join('dist', file)));
    }
    if (url.pathname === '/preload.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(
      // Simulate Antigravity sidecar injecting shadcn/Tailwind inline CSS variables onto :root
      'document.documentElement.style.setProperty("--muted","#f4f4f5");' +
      'document.documentElement.style.setProperty("--primary","#2563eb");' +
      'document.documentElement.style.setProperty("--accent","#f4f4f5");' +
      'window.hostOpened = []; window.copied = []; Object.defineProperty(navigator, "clipboard", {value:{writeText: async text => copied.push(text)}});' +
      'window.sidecar = {conversationId:' + JSON.stringify(source) +
      ', fetch: (path, init) => fetch("/api" + path, init), ui:{toggleConversation: id => hostOpened.push(id)}};');
    const path = url.pathname.slice(4);
    let payload;
    if (req.method === 'POST') {
      const body = [];
      for await (const part of req) body.push(part);
      payload = JSON.parse(Buffer.concat(body));
      if (path !== '/tree') calls.push({ path, payload });
    }
    if (path === '/tree') {
      if (payload.source !== source) return res.writeHead(403).end();
      return res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ ok: true, result: service(payload.tool, payload.args, source) }));
    }
    let nextBranch = branch;
    if (path === '/fork') {
      forkCount++;
      nextBranch = forkCount === 1 ? branch : quickBranch;
      const journal = openNativeJournal(nativeDataPath(home));
      try { journal.commit(journal.reserve(source, project, payload.point === 'latest' ? 7 : payload.point, 'test-fork-' + forkCount).op, nextBranch, project); }
      finally { journal.close(); }
    }
    const reply = {
      '/state': { source: rows[0], available: true, projects: [{ id: otherProject, name: '其他研究项目' }],
        transfers: transferred ? [{ id: destination, title: 'Copied chat', projectName: '其他研究项目' }] : [] },
      '/history': { latest: 7, stops: [{ step: 4, label: 1, excerpt: '已完成简支桥初始载荷校核与弯矩分布', nextTurn: 2, nextExcerpt: '改用分层采样重新评估灵敏度' }],
        revision: 'history-1', page: 0, pages: 1 },
      '/fork': { branch: nextBranch, canRegister: true, renamed: true },
      '/compare': { comparison: { prefix: 3, suffix: 0, shared: 0, sides: [{ count: 1, messages: [{ number: 4, role: 'user', text: '继续使用原始采样方案并输出汇总表' }] },
        { count: 1, messages: [{ number: 4, role: 'assistant', text: '采用分层采样后方差降低 38%，收敛速度显著提升。' }] }] }, draft: 'Original draft' },
      '/transfer_preview': { token: 'verify-token', sourceTitle: 'Root chat', targetTitle: 'Copied chat', messages: 2 },
      '/transfer_register': {},
    };
    if (!(path in reply)) return res.writeHead(404).end();
    if (path === '/transfer_register') transferred = true;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, ...reply[path] }));
  });
  await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));

  let browser;
  try {
    browser = await chromium.launch({ ...(existsSync(browserPath) ? { executablePath: browserPath } : {}) });
    const context = await browser.newContext({ viewport: { width: 340, height: 720 }, locale: 'zh-CN' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => { errors.push(error.message); console.error(error); });
    await page.goto('http://127.0.0.1:' + host.address().port + '/?lang=zh-CN');

    const create = page.getByRole('button', { name: '从当前会话创建分支' });
    await page.locator('#create-current:not([disabled])').waitFor();
    // Guard against host --muted (#f4f4f5) clobbering secondary text in Light Mode
    const graphTabColor = await page.locator('#view-graph').evaluate((el) => getComputedStyle(el).color);
    assert.notEqual(graphTabColor, 'rgb(244, 244, 245)');
    const primaryBg = await create.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.notEqual(primaryBg, 'rgb(37, 99, 235)');
    mkdirSync('test-results', { recursive: true });
    await page.screenshot({ path: 'test-results/unified-panel-320.png' });

    // Open Create Branch dialog and verify turn timeline + mode toggle + goal + auto-open
    await create.click();
    await page.locator('#point-list .turn-card[data-value="latest"]').waitFor();
    assert.equal(await page.locator('#point').inputValue(), 'latest');
    assert.equal(await page.locator('#live-fork-auto-open').isChecked(), true);
    await page.screenshot({ path: 'test-results/unified-fork-default-320.png' });

    await page.locator('#point-mode-before').click();
    const beforeCard = page.locator('#point-list .turn-card').first();
    assert.match(await beforeCard.textContent(), /改用分层采样/);
    await page.locator('#live-fork-title').fill('Historical synthetic fork');
    await page.locator('#live-fork-goal').fill('验证分层采样收敛效率');
    await page.getByRole('button', { name: '创建新分支' }).click();
    await page.getByText('新分支已创建。已加入分支树。').waitFor();
    assert.equal(await page.evaluate(() => window.hostOpened.at(-1)), branch);
    await page.getByRole('button', { name: '打开新分支' }).click();
    assert.equal(await page.evaluate(() => window.hostOpened.at(-1)), branch);
    await page.screenshot({ path: 'test-results/unified-fork-320.png' });
    await page.locator('#live-fork-close').click();
    assert.deepEqual(calls[0], { path: '/fork', payload: { source, point: 4, revision: 'history-1', title: 'Historical synthetic fork' } });

    // Verify parent link + initial goal were saved automatically
    const branchRow = projectView('tree_state', {}, null).structuredContent.rows.find((item) => item.id === branch);
    assert.equal(branchRow.parent, source);
    assert.equal(branchRow.goal, '验证分层采样收敛效率');

    // Test 1-click Quick Fork button (⚡)
    await page.locator('#quick-fork').click();
    await page.locator('#toast').getByText('新分支已创建并加入分支树。').waitFor();
    await page.locator('#toast-action').click();
    assert.equal(await page.evaluate(() => window.hostOpened.at(-1)), quickBranch);
    const quickRow = projectView('tree_state', {}, null).structuredContent.rows.find((item) => item.id === quickBranch);
    assert.equal(quickRow.parent, source);

    const invalid = projectView('tree_update', { id: branch, revision: 0, parent: '', path: '//unexpected' }, null);
    assert.equal(invalid.structuredContent.code, 'invalid_request');

    // Graph view + Fit to view + Detail view
    await page.locator('#view-graph').click();
    const node = page.locator('[data-graph-node="' + branch + '"]');
    await node.waitFor();
    await page.getByRole('button', { name: '适配画布' }).click();
    await node.click();
    await page.screenshot({ path: 'test-results/unified-detail-320.png' });
    await page.getByRole('button', { name: '打开会话', exact: true }).click();
    assert.equal(await page.evaluate(() => window.hostOpened.at(-1)), branch);
    assert.equal(await page.locator('.graph-links path').count(), 2);
    await page.locator('#detail-back').click();
    const frame = await page.locator('#graph-viewport').boundingBox();
    assert.ok(frame.x + frame.width <= 340);

    // Compare dialog: Swap + Auto-loaded chat diff + draft copy
    await page.locator('#open-compare').click();
    await page.locator('#compare-left').selectOption(source);
    await page.locator('#compare-right').selectOption(branch);
    await page.locator('#compare-swap').click();
    assert.equal(await page.locator('#compare-left').inputValue(), branch);
    assert.equal(await page.locator('#compare-right').inputValue(), source);
    await page.locator('#compare-swap').click();
    await page.getByRole('button', { name: '聊天正文', exact: true }).click();
    // Auto-loaded diff should appear without extra click!
    await page.locator('#transcript-result .transcript-message').first().waitFor();
    await page.locator('#transcript-draft-show').click();
    await page.locator('#transcript-draft').fill('Reviewed and edited draft');
    await page.locator('#transcript-copy').click();
    await page.waitForFunction(() => window.copied.length > 0);
    assert.deepEqual(await page.evaluate(() => window.copied), ['Reviewed and edited draft']);
    assert.deepEqual(calls.find(({ path }) => path === '/compare').payload, { source, left: source, right: branch });
    await page.locator('#transcript-open').click();
    await page.locator('#close-compare').click();

    // Wide dark mode screenshot + cross-project transfer
    await page.setViewportSize({ width: 1080, height: 760 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.getByRole('button', { name: '重置缩放' }).click();
    const detail = await page.locator('.detail').boundingBox();
    const graph = await page.locator('#graph-viewport').boundingBox();
    assert.ok(detail.x > graph.x + graph.width);
    await page.screenshot({ path: 'test-results/unified-panel-1024.png' });

    // Switch live to English and verify EN UI + keyboard shortcuts + capture EN screenshot
    await page.locator('#lang-toggle').click();
    assert.equal(await page.locator('h1').textContent(), 'Antigravity Chat Manager');
    await page.locator('#view-tree').click();
    assert.equal(await page.locator('#view-tree').getAttribute('aria-pressed'), 'true');
    await page.screenshot({ path: 'test-results/unified-panel-en-1024.png' });
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'query');
    await page.keyboard.press('Escape');
    await page.locator('h1').click();
    await page.keyboard.press('2');
    assert.equal(await page.locator('#view-graph').getAttribute('aria-pressed'), 'true');
    await page.locator('#lang-toggle').click();
    assert.equal(await page.locator('h1').textContent(), 'Antigravity 会话管理');

    await page.locator('#project-more summary').click();
    await page.getByRole('button', { name: '跨项目复制与核对' }).click();
    await page.locator('#transfer-project').selectOption(otherProject);
    assert.equal(await page.locator('#transfer-command').inputValue(),
      'agy --conversation=' + source + '\n/fork ' + otherProject);
    await page.locator('#transfer-target').fill(destination);
    await page.locator('#transfer-check').click();
    await page.locator('#transfer-save').click();
    await page.locator('#transfers button').waitFor();
    assert.equal(calls.at(-1).payload.token, 'verify-token');
    await page.locator('#transfer-close').click();

    await page.reload();
    await page.setViewportSize({ width: 340, height: 720 });
    await page.locator('[data-node="' + branch + '"]').waitFor();
    await page.screenshot({ path: 'test-results/unified-panel-dark-320.png' });
    await page.locator('[data-node="' + branch + '"]').click();
    assert.ok(await page.locator('.tree-panel').isHidden());
    assert.ok(await page.locator('body').evaluate((body) => body.scrollWidth <= body.clientWidth));
    await page.screenshot({ path: 'test-results/unified-detail-dark-320.png' });
    await page.locator('.relation-section > summary').click();
    assert.equal(await page.getByLabel('来源会话').inputValue(), source);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise((resolve) => host.close(resolve));
    service.close();
    projectView.close();
    rmSync(home, { recursive: true, force: true });
  }
});
