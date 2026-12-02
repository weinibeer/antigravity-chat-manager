import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { evidence, ids, projects, seedCatalog, titles } from './fixture.mjs';

const browserPath = process.env.CONVERSATION_TREE_CHROME ??
  (process.platform === 'win32' ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : '');

test('browser surfaces support lineage, graph, queues, batch review, reports, comparison, backup and registration', {
  timeout: 60_000,
  skip: !existsSync(browserPath) && !existsSync(chromium.executablePath()) ? 'No Playwright Chromium or Chrome' : false,
}, async () => {
  const home = mkdtempSync(join(tmpdir(), 'conversation-tree-ui-'));
  const { db, file: catalog } = seedCatalog(home);
  db.close();
  const makeClient = async (dataRoot = 'app-data') => {
    const client = new Client({ name: 'test-ui-host', version: '1.0.0' }, {
      capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } },
    });
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [resolve('dist/server.cjs')],
      env: { ...process.env, HOME: home, USERPROFILE: home, PLUGIN_DATA: join(home, dataRoot) },
      stderr: 'ignore',
    }));
    return client;
  };
  let client, host, browser, rootConversationId;
  const forkCalls = [];
  try {
    client = await makeClient();
    const resource = await client.readResource({ uri: 'ui://antigravity-chat-manager/index.html' });
    host = createServer(async (req, res) => {
      try {
        if (req.url === '/rpc' && req.method === 'POST') {
          let request = '';
          for await (const part of req) request += part;
          const call = JSON.parse(request);
          if (call.name.startsWith('tree_fork_')) forkCalls.push(call);
          if (rootConversationId) call._meta = { 'antigravity.google/root_conversation_id': rootConversationId };
          const result = await client.callTool(call);
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
        } else if (req.url === '/app') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'" })
            .end(resource.contents[0].text);
        } else {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html>
            <style>html,body,iframe{margin:0;width:100%;height:100%;display:block;border:0}</style>
            <iframe title="Synthetic desktop surface" sandbox="allow-scripts" src="/app"></iframe>
            <script>
              const frame = document.querySelector('iframe');
              addEventListener('message', async (event) => {
                if (event.source !== frame.contentWindow || event.data?.id == null) return;
                const { id, method, params } = event.data;
                let result = {};
                if (method === 'ui/initialize') {
                  result = { protocolVersion: params.protocolVersion,
                    hostInfo: { name: 'Test host', version: '1.0.0' }, hostCapabilities: { serverTools: {} },
                    hostContext: { theme: location.search === '?narrow' ? 'dark' : 'light' } };
                } else if (method === 'tools/call') {
                  result = await (await fetch('/rpc', { method: 'POST', body: JSON.stringify(params) })).json();
                }
                frame.contentWindow.postMessage({ jsonrpc: '2.0', id, result }, '*');
              });
            </script>`);
        }
      } catch (error) { res.writeHead(500).end(String(error)); }
    });
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    const url = 'http://127.0.0.1:' + host.address().port;
    browser = await chromium.launch({ executablePath: existsSync(browserPath) ? browserPath : undefined });
    const errors = [];
    const context = await browser.newContext({ viewport: { width: 1110, height: 880 }, locale: 'zh-CN' });
    const page = await context.newPage();
    page.on('pageerror', (error) => { errors.push(error.message); console.error(error); });
    page.setDefaultTimeout(8000);
    await page.goto(url);
    const pane = page.frameLocator('iframe');
    const action = async (name) => {
      await pane.locator('#project-more summary').click();
      await pane.getByRole('button', { name, exact: true }).click();
    };
    const node = (i) => pane.locator('[data-node="' + ids[i] + '"]');
    const noteSaved = () => pane.getByText('已保存到本地分支记录。').waitFor();
    const relation = pane.locator('.relation-section');
    const showRelation = async () => {
      if (await relation.getAttribute('open') === null) await relation.locator(':scope > summary').click();
    };
    const back = () => pane.locator('#detail-back').click();
    for (let i = 1; i <= 2; i++) {
      await node(i).click();
      await showRelation();
      await pane.getByLabel('来源会话', { exact: true }).selectOption(ids[i - 1]);
      await pane.getByRole('button', { name: '保存来源' }).click();
      await noteSaved();
    }
    const pickStatus = (name) => pane.getByRole('radiogroup', { name: '状态' }).getByRole('radio', { name }).click();
    await pane.getByLabel('目标', { exact: true }).fill('缩小参数区间');
    await pickStatus('已验证');
    await pane.getByLabel('结论', { exact: true }).fill('完成灵敏度分析');
    await pane.getByRole('button', { name: /保存分支记录/ }).click();
    await noteSaved();
    mkdirSync('test-results', { recursive: true });
    await page.screenshot({ path: 'test-results/full-page.png' });
    const lineage = pane.getByRole('navigation', { name: '分支关系' });
    const path = lineage.getByRole('list', { name: '来源路径' });
    assert.deepEqual(await path.getByRole('listitem').allTextContents(), titles.slice(0, 3));
    await page.screenshot({ path: 'test-results/lineage-desktop.png' });
    await node(1).click();
    await pickStatus('已采用');
    await pane.getByRole('button', { name: /保存分支记录/ }).click();
    await noteSaved();
    const review = pane.getByRole('list', { name: '决策清单' });
    const reviewNode = (i) => review.locator('[data-review-node="' + ids[i] + '"]');
    await pane.locator('#view-review').click();
    assert.equal(await reviewNode(0).count(), 1);
    assert.equal(await reviewNode(3).count(), 0);
    const queues = pane.getByRole('group', { name: '整理队列' });
    const queue = (name) => queues.getByRole('button', { name: new RegExp('^' + name) });
    const queueCount = (name) => queue(name).locator('[data-count]').textContent();
    const search = pane.getByLabel('搜索');
    assert.equal(await queueCount('全部'), '3');
    assert.equal(await queueCount('待标记'), '1');
    assert.equal(await queueCount('待补结论'), '1');
    await queue('待标记').click();
    assert.equal(await queue('待标记').getAttribute('aria-pressed'), 'true');
    assert.equal(await review.getByRole('listitem').count(), 1);
    assert.equal(await reviewNode(0).count(), 1);
    await search.fill('分层采样');
    assert.equal(await queueCount('待标记'), '0');
    await queue('待补结论').click();
    assert.equal(await search.inputValue(), '分层采样');
    assert.equal(await reviewNode(1).count(), 1);
    await search.fill('');
    await page.screenshot({ path: 'test-results/queue-desktop.png' });
    await pane.getByLabel('仅待补结论').check();
    assert.equal(await queue('待补结论').getAttribute('aria-pressed'), 'false');
    assert.equal(await review.getByRole('listitem').count(), 1);
    assert.equal(await reviewNode(1).count(), 1);
    await pane.getByLabel('筛选状态').selectOption('validated');
    await review.getByText('没有符合条件的决策记录。').waitFor();
    await pane.getByLabel('仅待补结论').uncheck();
    assert.equal(await reviewNode(2).count(), 1);
    const openReport = () => action('导出项目决策摘要');
    const report = pane.getByRole('dialog', { name: '导出项目决策摘要' });
    const reportPreview = () => report.getByRole('button', { name: '预览摘要' }).click();
    const reportText = () => report.getByLabel('摘要 Markdown').inputValue();
    await openReport();
    const saveReport = report.getByRole('button', { name: '保存 Markdown' });
    assert.ok(await saveReport.isDisabled());
    await reportPreview();
    await report.getByText('预览包含 3 条记录，尚未保存。').waitFor();
    assert.match(await reportText(), /待补结论：1/);
    assert.ok(!(await reportText()).includes(titles[2]));
    assert.ok(!(await reportText()).includes(ids[2]));
    assert.equal(existsSync(join(home, 'app-data', 'reports')), false);
    await page.screenshot({ path: 'test-results/decision-report.png' });
    await report.getByLabel('摘要范围').selectOption('filtered');
    assert.ok(await saveReport.isDisabled());
    await reportPreview();
    await report.getByText('预览包含 1 条记录，尚未保存。').waitFor();
    assert.match(await reportText(), /完成灵敏度分析/);
    await report.getByRole('button', { name: '复制 Markdown' }).click();
    await report.getByText(/已复制 Markdown|已选中 Markdown/).waitFor();
    await saveReport.click();
    await report.getByText('已保存 1 条记录的 Markdown 摘要。').waitFor();
    assert.equal(readFileSync(await report.getByLabel('保存位置').inputValue(), 'utf8'),
      (await reportText()).replace(/\r\n/g, '\n'));
    await report.getByRole('button', { name: '关闭摘要' }).click();
    await pane.getByLabel('筛选状态').selectOption('all');
    await reviewNode(2).click();
    assert.equal(await pane.getByLabel('结论', { exact: true }).inputValue(), '完成灵敏度分析');
    await page.screenshot({ path: 'test-results/decision-review.png' });
    for (let i = 1; i <= 2; i++) await pane.getByLabel('比较 ' + titles[i]).check();
    await pane.locator('#view-tree').click();
    for (let i = 1; i <= 2; i++) assert.equal(await pane.getByLabel('比较 ' + titles[i]).isChecked(), true);
    await pane.locator('#view-review').click();
    await pane.getByRole('button', { name: '比较会话 · 2/2' }).click();
    const comparison = pane.getByRole('dialog', { name: '比较两条会话' });
    await page.screenshot({ path: 'test-results/comparison.png' });
    await comparison.getByText('完成灵敏度分析').waitFor();
    assert.equal(await comparison.getByText('完成灵敏度分析').count(), 1);
    assert.equal(await comparison.getByText('已验证').count(), 1);
    await comparison.getByText('左侧是右侧的祖先分支：' + titles[1]).waitFor();
    assert.equal(await comparison.getByRole('rowheader', { name: '成果' }).count(), 1);
    await comparison.getByLabel('只看差异').check();
    assert.equal(await comparison.getByRole('rowheader', { name: '成果' }).count(), 0);
    assert.equal(await comparison.getByRole('rowheader', { name: '结论' }).count(), 1);
    await page.screenshot({ path: 'test-results/decision-compare.png' });
    await pane.getByRole('button', { name: '关闭比较' }).click();
    await pane.locator('#view-tree').click();
    await pane.getByLabel('搜索').fill('灵敏度分析');
    for (let i = 0; i <= 2; i++) assert.equal(await node(i).count(), 1);
    await pane.getByLabel('搜索').fill('');
    await pane.getByRole('button', { name: '折叠 ' + titles[0] }).click();
    assert.equal(await node(2).count(), 0);
    await client.close();
    client = await makeClient();
    await page.setViewportSize({ width: 365, height: 810 });
    await page.goto(url + '?narrow');
    await node(2).click();
    assert.ok(await node(2).isHidden());
    assert.ok(await pane.locator('#detail-title').evaluate((element) => document.activeElement === element));
    await showRelation();
    assert.equal(await pane.getByLabel('来源会话', { exact: true }).inputValue(), ids[1]);
    assert.equal(await pane.getByLabel('结论', { exact: true }).inputValue(), '完成灵敏度分析');
    assert.ok(await pane.locator('body').evaluate((body) => body.scrollWidth <= body.clientWidth));
    assert.ok(await path.evaluate((element) => element.scrollWidth <= element.clientWidth));
    await page.screenshot({ path: 'test-results/lineage-narrow.png' });
    await pane.locator('.detail summary[aria-label="会话选项"]').click();
    await pane.getByRole('button', { name: '复制会话名称' }).click();
    await pane.getByText(/已复制会话名称|已选中会话名称/).waitFor();
    await pane.getByLabel('来源会话', { exact: true }).selectOption('');
    await path.getByRole('button', { name: titles[0] }).click();
    await pane.getByText('请先保存或放弃当前编辑。').waitFor();
    assert.equal(await node(2).getAttribute('aria-pressed'), 'true');
    await back();
    assert.ok(await node(2).isHidden());
    await pane.getByRole('button', { name: '放弃编辑' }).click();
    await back();
    assert.ok(await node(2).evaluate((element) => document.activeElement === element));
    await pane.locator('#view-review').click();
    await pane.getByLabel('搜索').fill('灵敏度分析');
    await reviewNode(2).click();
    await showRelation();
    await path.getByRole('button', { name: titles[0] }).click();
    assert.equal(await pane.getByLabel('搜索').inputValue(), '');
    assert.equal(await node(0).getAttribute('aria-pressed'), 'true');
    await showRelation();
    const children = lineage.getByRole('list', { name: '从这条会话分出的分支' });
    await children.getByRole('button', { name: titles[1] }).click();
    assert.equal(await node(1).getAttribute('aria-pressed'), 'true');
    await showRelation();
    await children.getByRole('button', { name: titles[2] }).click();
    assert.equal(await node(2).getAttribute('aria-pressed'), 'true');
    await page.screenshot({ path: 'test-results/side-pane.png' });
    await back();
    await pane.locator('#view-review').click();
    assert.ok(await pane.locator('body').evaluate((body) => body.scrollWidth <= body.clientWidth));
    await page.screenshot({ path: 'test-results/decision-side-pane.png' });
    await openReport();
    await reportPreview();
    await report.getByText('预览包含 3 条记录，尚未保存。').waitFor();
    assert.ok(await report.evaluate((element) => element.scrollWidth <= element.clientWidth));
    await page.screenshot({ path: 'test-results/decision-report-narrow.png' });
    await report.getByRole('button', { name: '关闭摘要' }).click();
    const openBackup = () => action('备份与恢复分支记录');
    const dialog = pane.getByRole('dialog', { name: '备份与恢复分支记录' });
    await openBackup();
    await dialog.getByRole('button', { name: '保存 JSON 备份' }).click();
    await dialog.getByText('已保存 2 条本地记录。').waitFor();
    const saved = await dialog.getByLabel('备份位置').inputValue();
    assert.ok(existsSync(saved));
    await dialog.getByLabel('关闭备份').click();
    await client.close();
    client = await makeClient('fresh-restore-data');
    await page.goto(url + '?narrow');
    await openBackup();
    await dialog.getByLabel('选择 JSON 文件').setInputFiles(saved);
    await dialog.getByRole('button', { name: '预览恢复' }).click();
    await dialog.getByText('预览完成，尚未写入。').waitFor();
    const peek = await client.callTool({ name: 'tree_state' });
    assert.equal(peek.structuredContent.rows.find(({ id }) => id === ids[2]).revision, 0);
    assert.ok(await dialog.locator('#backup-preview').innerText().then((text) => /可添加\s*2/.test(text)));
    await page.screenshot({ path: 'test-results/restore-preview.png' });
    await dialog.getByRole('button', { name: '恢复可添加记录' }).click();
    await dialog.getByText('已恢复 2 条记录，未覆盖现有记录。').waitFor();
    await dialog.getByLabel('关闭备份').click();
    await node(2).click();
    assert.equal(await pane.getByLabel('结论', { exact: true }).inputValue(), '完成灵敏度分析');
    await showRelation();
    assert.equal(await pane.getByLabel('来源会话', { exact: true }).inputValue(), ids[1]);
    await client.close();
    client = await makeClient('fresh-fork-data');
    await page.goto(url + '?narrow');
    await pane.locator('#view-review').click();
    await pane.getByLabel('搜索').fill('会过滤出空结果');
    await action('导入分支登记凭证');
    const fork = pane.getByRole('dialog', { name: '导入分支登记凭证' });
    const file = (name, content) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) });
    const { source, branch, project } = evidence;
    const pendingJournal = { branch, state: 'pending', profile: 'private-profile-placeholder' };
    await fork.getByRole('button', { name: '旧版文件' }).click();
    await fork.getByLabel('分支清单').setInputFiles(file('fork-manifest.json', {
      source, branch, project, title: 'untrusted title', backup: 'private-path-placeholder',
    }));
    const journal = (state) => fork.getByLabel('提交日志').setInputFiles(file('transaction-v1.json', { ...pendingJournal, state }));
    const verify = () => fork.getByRole('button', { name: '核对分支' }).click();
    const confirm = fork.getByRole('button', { name: '登记到分支树' });
    await journal('pending');
    await verify();
    await fork.getByText('这次创建尚未提交或已回滚，不能登记。').waitFor();
    assert.ok(await confirm.isDisabled());
    assert.deepEqual(forkCalls, []);
    await journal('committed');
    await verify();
    await fork.getByText('核对完成，尚未写入。').waitFor();
    await fork.getByText(titles[0] + ' · ' + ids[0]).waitFor();
    assert.deepEqual(forkCalls[0].arguments, { evidence });
    await fork.getByRole('button', { name: '登记凭证', exact: true }).click();
    assert.ok(await confirm.isDisabled());
    const receiptInput = fork.getByLabel('登记凭证 JSON');
    await receiptInput.setInputFiles(file('transaction-v1.json', { ...pendingJournal, state: 'committed' }));
    await verify();
    await fork.getByText('请选择独立工具生成的登记凭证，不要选择运行日志。').waitFor();
    assert.equal(forkCalls.length, 1);
    const receipt = { format: 'antigravity-fork-receipt', version: 1, source, branch, project };
    await receiptInput.setInputFiles(file('conversation-tree-receipt.json', { ...receipt, extra: 'x'.repeat(4096) }));
    await verify();
    await fork.getByText('登记凭证不能超过 4 KiB。').waitFor();
    assert.equal(forkCalls.length, 1);
    await fork.getByRole('button', { name: '关闭登记' }).click();
    await pane.locator('#view-tree').click();
    await search.fill('');
    await node(0).click();
    const handoff = pane.getByRole('dialog', { name: '其他创建与登记方式', exact: true });
    const openHandoff = async () => {
      await pane.locator('.detail summary[aria-label="会话选项"]').click();
      await pane.getByRole('button', { name: '其他创建与登记方式', exact: true }).click();
    };
    await pane.getByLabel('目标', { exact: true }).fill('尚未保存的测试内容');
    await openHandoff();
    assert.ok(await handoff.isHidden());
    await pane.getByText('请先保存或放弃当前编辑。').waitFor();
    await pane.getByRole('button', { name: '放弃编辑' }).click();
    await pane.getByRole('button', { name: '刷新会话列表', exact: true }).click();
    const catalogBeforeHandoff = readFileSync(catalog);
    await openHandoff();
    await handoff.getByText(titles[0], { exact: true }).waitFor();
    await handoff.getByText('桥梁分析（演示）', { exact: true }).waitFor();
    assert.equal(await handoff.getByLabel('源会话 ID', { exact: true }).inputValue(), source);
    await handoff.getByRole('button', { name: '复制源会话 ID' }).click();
    const handoffStatus = handoff.getByText(/已复制源会话 ID|已选中源会话 ID/);
    await handoffStatus.waitFor();
    await handoff.getByRole('button', { name: '选中 ID', exact: true }).click();
    await handoff.getByText('已选中源会话 ID，可按 Ctrl+C 复制。').waitFor();
    assert.ok(await handoff.getByLabel('源会话 ID', { exact: true })
      .evaluate((input) => document.activeElement === input && input.selectionStart === 0 && input.selectionEnd === input.value.length));
    assert.equal(forkCalls.length, 1);
    assert.ok(await handoff.evaluate((modal) => modal.scrollWidth <= modal.clientWidth));
    await page.screenshot({ path: 'test-results/fork-handoff-narrow.png' });
    await page.setViewportSize({ width: 1110, height: 880 });
    await page.screenshot({ path: 'test-results/fork-handoff-desktop.png' });
    await page.setViewportSize({ width: 365, height: 810 });
    // Returning from the separate creator opens a new plugin surface.
    await client.close();
    client = await makeClient('fresh-fork-data');
    await page.goto(url + '?narrow');
    await node(0).click();
    await openHandoff();
    await handoff.getByRole('button', { name: '导入分支登记凭证' }).click();
    await fork.getByText('所选源会话：' + titles[0], { exact: false }).waitFor();
    for (const wrong of [{ source: ids[2] }, { project: projects[1] }]) {
      await receiptInput.setInputFiles(file('conversation-tree-receipt.json', { ...receipt, ...wrong }));
      await verify();
      await fork.getByText('凭证的源会话或项目与当前选择不一致，未登记。').waitFor();
      assert.ok(await confirm.isDisabled());
      assert.equal(forkCalls.length, 1);
    }
    await receiptInput.setInputFiles(file('conversation-tree-receipt.json', receipt));
    await verify();
    await fork.getByText('核对完成，尚未写入。').waitFor();
    assert.deepEqual(forkCalls[1].arguments, { evidence });
    assert.equal((await client.callTool({ name: 'tree_state' })).structuredContent.rows.find(({ id }) => id === branch).parent, null);
    assert.ok(await fork.evaluate((modal) => modal.scrollWidth <= modal.clientWidth));
    await page.screenshot({ path: 'test-results/fork-receipt.png' });
    await confirm.click();
    await fork.getByText('已登记到分支树。').waitFor();
    await fork.getByRole('button', { name: '关闭登记' }).click();
    assert.deepEqual(forkCalls[2].arguments.evidence, evidence);
    await showRelation();
    await pane.getByText('来源：独立分支工具登记').waitFor();
    assert.equal(await node(1).getAttribute('aria-pressed'), 'true');
    assert.equal(await pane.getByLabel('来源会话', { exact: true }).inputValue(), source);
    assert.deepEqual(readFileSync(catalog), catalogBeforeHandoff);
    await action('导入分支登记凭证');
    await receiptInput.setInputFiles(file('conversation-tree-receipt.json', { ...receipt, branch: ids[2], source: ids[1] }));
    await verify();
    await fork.getByText('核对完成，尚未写入。').waitFor();
    await fork.getByRole('button', { name: '关闭登记' }).click();
    await client.close();
    client = await makeClient('fresh-fork-data');
    await page.goto(url + '?narrow');
    await node(1).click();
    await showRelation();
    assert.equal(await pane.getByLabel('来源会话', { exact: true }).inputValue(), source);
    const linked = await client.callTool({ name: 'tree_update', arguments: { id: ids[2], revision: 0, parent: ids[0] } });
    assert.notEqual(linked.isError, true);
    const refresh = () => pane.getByRole('button', { name: '刷新会话列表' }).click();
    await refresh();
    const siblings = lineage.getByRole('list', { name: '同级分支' });
    await lineage.getByText('同级分支 · 1').click();
    await siblings.getByRole('button', { name: titles[2] }).click();
    assert.equal(await node(2).getAttribute('aria-pressed'), 'true');
    await showRelation();
    await pane.getByLabel('来源会话', { exact: true }).selectOption(ids[1]);
    await pane.getByLabel('目标', { exact: true }).fill('同步保存父子关系与笔记');
    await pane.getByRole('button', { name: /保存分支记录/ }).click();
    await noteSaved();
    assert.equal(await pane.getByLabel('来源会话', { exact: true }).inputValue(), ids[1]);
    const current = pane.locator('#find-active:not([hidden])');
    assert.equal(await current.count(), 0);
    rootConversationId = ids[3];
    await refresh();
    await action('在列表中找到当前会话');
    assert.equal(await node(3).getAttribute('aria-pressed'), 'true');
    await node(3).getByText('当前会话').waitFor();
    rootConversationId = ids[3].replace(/^4/, '9');
    await refresh();
    await current.waitFor({ state: 'hidden' });

    const added = ['55555555-5555-4555-8555-555555555555', '66666666-6666-4666-8666-666666666666'];
    const extraTitles = ['方案 C：保留初始校核', '方案 D：交叉校核'];
    const fixture = new DatabaseSync(catalog);
    try {
      added.forEach((id, i) => fixture.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?)')
        .run(id, extraTitles[i], project, -i, '', 2));
    } finally { fixture.close(); }
    for (const [i, id] of added.entries()) {
      const result = await client.callTool({ name: 'tree_update', arguments: {
        id, revision: 0, parent: i ? ids[1] : ids[0],
        notes: { status: i ? 'validated' : 'adopted', goal: '', outcome: i ? '' : '选定作为基线', artifact: '' },
      } });
      assert.notEqual(result.isError, true, JSON.stringify(result));
    }
    await page.setViewportSize({ width: 1270, height: 880 });
    await page.goto(url);
    await node(0).waitFor();
    const openGraph = () => pane.getByRole('button', { name: '分支图', exact: true }).click();
    const canvas = pane.getByRole('region', { name: '分支图画布' });
    const graphNode = (id) => canvas.locator('[data-graph-node="' + id + '"]');
    const edges = canvas.locator('.graph-links path');
    const zoom = pane.locator('#graph-zoom');
    const locate = pane.getByRole('button', { name: '定位所选会话' });
    const minus = pane.getByRole('button', { name: '缩小分支图' });
    const plus = pane.getByRole('button', { name: '放大分支图' });
    await openGraph();
    assert.equal(await graphNode(ids[3]).count(), 0);
    assert.equal(await edges.count(), 4);
    await graphNode(added[1]).click();
    assert.equal(await edges.filter({ visible: true }).count(), 4);
    assert.equal(await canvas.locator('.graph-links path.active').count(), 2);
    assert.equal(await pane.getByLabel('来源会话', { exact: true }).inputValue(), ids[1]);
    await page.screenshot({ path: 'test-results/graph-desktop.png' });
    await plus.click();
    assert.equal(await zoom.textContent(), '120%');
    await pane.getByRole('button', { name: '重置缩放' }).click();
    assert.equal(await zoom.textContent(), '100%');
    const rootToggle = canvas.locator('[data-graph-toggle="' + ids[0] + '"]');
    await rootToggle.click();
    assert.equal(await edges.count(), 0);
    assert.equal(await graphNode(added[1]).count(), 0);
    await locate.click();
    assert.equal(await graphNode(added[1]).getAttribute('aria-pressed'), 'true');
    assert.equal(await pane.getByLabel('搜索').inputValue(), '');
    await pane.getByLabel('搜索').fill('交叉校核');
    assert.equal(await edges.count(), 2);
    assert.equal(await graphNode(added[0]).count(), 0);
    assert.ok(await rootToggle.isDisabled());
    await pane.getByLabel('搜索').fill('保留初始校核');
    assert.equal(await graphNode(added[1]).count(), 0);
    await locate.click();
    assert.equal(await graphNode(added[1]).getAttribute('aria-pressed'), 'true');
    await pane.getByLabel('搜索').fill('');
    await canvas.getByLabel('比较 ' + extraTitles[0]).check();
    await canvas.getByLabel('比较 ' + extraTitles[1]).check();
    await pane.getByRole('button', { name: '比较会话 · 2/2' }).click();
    await comparison.getByText('选定作为基线').waitFor();
    await pane.getByRole('button', { name: '关闭比较' }).click();
    await pane.getByLabel('目标', { exact: true }).fill('未保存');
    await graphNode(added[0]).click();
    await pane.getByText('请先保存或放弃当前编辑。').waitFor();
    assert.equal(await graphNode(added[1]).getAttribute('aria-pressed'), 'true');
    await pane.getByRole('button', { name: '放弃编辑' }).click();
    await showRelation();
    await path.getByRole('button', { name: titles[0] }).click();
    assert.equal(await graphNode(ids[0]).getAttribute('aria-pressed'), 'true');
    await page.setViewportSize({ width: 365, height: 810 });
    await page.goto(url + '?narrow');
    await node(0).waitFor();
    await openGraph();
    await graphNode(added[1]).click();
    await back();
    await locate.click();
    assert.ok(await canvas.evaluate((node) => node.scrollLeft > 0));
    await minus.click();
    assert.equal(await zoom.textContent(), '85%');
    assert.ok(await pane.locator('body').evaluate((body) => body.scrollWidth <= body.clientWidth));
    assert.ok(await graphNode(added[1]).evaluate((node) =>
      node.getBoundingClientRect().left < node.closest('#graph-viewport').getBoundingClientRect().right));
    await page.screenshot({ path: 'test-results/graph-narrow.png' });

    await pane.locator('#view-review').click();
    const statusFilter = pane.getByLabel('筛选状态');
    const bulkMode = pane.getByRole('button', { name: '批量修改状态' });
    const allFiltered = pane.getByRole('button', { name: '全选筛选结果' });
    const openBulk = pane.getByRole('button', { name: '设置状态' });
    const bulk = pane.getByRole('dialog', { name: '批量设置状态' });
    const bulkTarget = bulk.getByLabel('目标状态');
    const previewBulk = bulk.getByRole('button', { name: '预览变更' });
    const applyBulk = bulk.getByRole('button', { name: '确认更新' });
    const pick = (i) => review.getByLabel('批量选择 ' + extraTitles[i]);
    await statusFilter.selectOption('adopted');
    await bulkMode.click();
    await allFiltered.click();
    assert.ok(await pick(0).isChecked());
    assert.equal(await pick(1).count(), 0);
    await statusFilter.selectOption('validated');
    assert.ok(await openBulk.isDisabled());
    await allFiltered.click();
    assert.ok(await pick(1).isChecked());
    await openBulk.click();
    assert.ok(await previewBulk.isDisabled());
    await bulkTarget.selectOption('validated');
    await previewBulk.click();
    await bulk.getByText('0 条将更改，1 条不变').waitFor();
    assert.ok(await applyBulk.isDisabled());
    await bulk.getByRole('button', { name: '关闭批量操作' }).click();
    await statusFilter.selectOption('all');
    assert.ok(await openBulk.isDisabled());
    await pick(0).check();
    await pick(1).check();
    await openBulk.click();
    await bulkTarget.selectOption('adopted');
    await previewBulk.click();
    await bulk.getByText('1 条将更改，1 条不变，1 条待补结论').waitFor();
    await bulk.getByText('已验证 → 已采用').waitFor();
    const readRow = async (id) => (await client.callTool({ name: 'tree_state' })).structuredContent.rows.find((row) => row.id === id);
    assert.equal((await readRow(added[1])).status, 'validated');
    assert.ok(await bulk.evaluate((element) => element.scrollWidth <= element.clientWidth));
    await page.screenshot({ path: 'test-results/bulk-narrow.png' });
    await page.setViewportSize({ width: 1270, height: 880 });
    await page.screenshot({ path: 'test-results/bulk-desktop.png' });
    const concurrent = await client.callTool({ name: 'tree_update', arguments: {
      id: added[1], revision: 1, notes: { status: 'validated', goal: '并发修改测试', outcome: '', artifact: 'local' },
    } });
    assert.notEqual(concurrent.isError, true, JSON.stringify(concurrent));
    await applyBulk.click();
    await bulk.getByText('记录在预览后已变化。本次未写入，请重新预览。').waitFor();
    assert.ok(await applyBulk.isDisabled());
    assert.equal((await readRow(added[1])).status, 'validated');
    await previewBulk.click();
    await bulk.getByText('1 条将更改，1 条不变，1 条待补结论').waitFor();
    await applyBulk.click();
    await pane.getByText('已更新 1 条状态，1 条不变。').waitFor();
    const savedBranch = await readRow(added[1]);
    assert.equal(savedBranch.status, 'adopted');
    assert.equal(savedBranch.goal, '并发修改测试');
    assert.equal(savedBranch.parent, ids[1]);
    assert.equal((await readRow(added[0])).revision, 1);
    assert.equal((await readRow(ids[2])).status, 'undecided');
    await client.close();
    client = await makeClient('fresh-fork-data');
    await page.goto(url);
    await node(0).waitFor();
    await pane.locator('#view-review').click();
    await statusFilter.selectOption('adopted');
    await review.getByText(extraTitles[1], { exact: true }).waitFor();
    assert.equal((await readRow(added[1])).status, 'adopted');
    const openUndo = pane.getByRole('button', { name: '撤销上次批量改状态', exact: true });
    const undo = pane.getByRole('dialog', { name: '撤销最近批量整理' });
    const confirmUndo = undo.getByRole('button', { name: '确认撤销' });
    const closeUndo = undo.getByRole('button', { name: '关闭撤销' });
    await openUndo.click();
    await undo.getByText('将恢复 1 条原状态。').waitFor();
    await undo.getByText('已采用 → 已验证').waitFor();
    assert.equal(await undo.getByText(extraTitles[0], { exact: true }).count(), 0);
    assert.deepEqual(await readRow(added[1]), savedBranch);
    await page.screenshot({ path: 'test-results/undo-desktop.png' });
    await page.setViewportSize({ width: 365, height: 810 });
    assert.ok(await undo.evaluate((element) => element.scrollWidth <= element.clientWidth));
    await page.screenshot({ path: 'test-results/undo-narrow.png' });
    const unaffected = await readRow(added[0]);
    await confirmUndo.click();
    await pane.getByText('已撤销最近批量整理，恢复 1 条状态。').waitFor();
    assert.deepEqual(await readRow(added[1]), { ...savedBranch, status: 'validated', revision: savedBranch.revision + 1 });
    assert.deepEqual(await readRow(added[0]), unaffected);
    await openUndo.click();
    await undo.getByText('当前项目没有可撤销的批量整理。').waitFor();
    assert.ok(await confirmUndo.isDisabled());
    await closeUndo.click();

    const nextBulk = { project, ids: added.slice(0, 2), target: 'paused' };
    const nextPlan = await client.callTool({ name: 'tree_bulk_preview', arguments: { bulk: nextBulk } });
    assert.notEqual(nextPlan.isError, true, JSON.stringify(nextPlan));
    const nextResult = await client.callTool({ name: 'tree_bulk_apply',
      arguments: { bulk: nextBulk, token: nextPlan.structuredContent.token } });
    assert.notEqual(nextResult.isError, true, JSON.stringify(nextResult));
    await openUndo.click();
    await undo.getByText('将恢复 2 条原状态。').waitFor();
    const concurrentBase = await readRow(added[0]);
    const conflictEdit = await client.callTool({ name: 'tree_update', arguments: {
      id: added[0], revision: concurrentBase.revision, notes: {
        status: 'paused', goal: '并发修改撤销记录', artifact: concurrentBase.artifact, outcome: concurrentBase.outcome,
      },
    } });
    assert.notEqual(conflictEdit.isError, true, JSON.stringify(conflictEdit));
    await confirmUndo.click();
    await undo.getByText('2 条记录中 1 条有冲突，整批不可撤销。').waitFor();
    await undo.getByRole('listitem').filter({ hasText: extraTitles[0] }).getByText('记录已被编辑').waitFor();
    assert.ok(await confirmUndo.isDisabled());
    assert.equal((await readRow(added[0])).goal, '并发修改撤销记录');
    assert.equal((await readRow(added[0])).status, 'paused');
    assert.equal((await readRow(added[1])).status, 'paused');
    await page.screenshot({ path: 'test-results/undo-conflict.png' });
    await closeUndo.click();
    const queueRecord = await readRow(added[1]);
    const reclassify = await client.callTool({ name: 'tree_update', arguments: {
      id: added[1], revision: queueRecord.revision, notes: { status: 'validated', goal: queueRecord.goal,
        outcome: '', artifact: queueRecord.artifact },
    } });
    assert.notEqual(reclassify.isError, true, JSON.stringify(reclassify));
    await pane.getByRole('button', { name: '刷新会话列表', exact: true }).click();
    await queue('待补结论').click();
    assert.equal(await statusFilter.inputValue(), 'all');
    const queueResult = review.getByText(extraTitles[1], { exact: true });
    await queueResult.waitFor();
    await openReport();
    await report.getByLabel('摘要范围').selectOption('filtered');
    await reportPreview();
    await report.getByText('预览包含 1 条记录，尚未保存。').waitFor();
    assert.match(await reportText(), /整理队列：待补结论/);
    await report.getByRole('button', { name: '关闭摘要' }).click();
    await queueResult.click();
    await pane.getByLabel('结论', { exact: true }).fill('完成交叉校核');
    await pane.getByRole('button', { name: /保存分支记录/ }).click();
    await noteSaved();
    await back();
    assert.equal(await queueCount('待补结论'), '0');
    assert.equal(await queueResult.count(), 0);

    const native = new DatabaseSync(catalog);
    try {
      native.prepare('UPDATE conversation_summaries SET project_id=? WHERE conversation_id=?').run(projects[1], added[0]);
      native.prepare('DELETE FROM conversation_summaries WHERE conversation_id=?').run(added[1]);
    } finally { native.close(); }
    const catalogBefore = readFileSync(catalog);
    const dbFile = join(home, 'fresh-fork-data', 'tree-v1.db');
    const pluginBefore = readFileSync(dbFile);
    await pane.getByRole('button', { name: '刷新会话列表', exact: true }).click();
    await queue('需核对').click();
    assert.equal(await queueCount('需核对'), '2');
    assert.equal(await review.getByRole('listitem').count(), 2);
    await review.getByText('已移出项目').waitFor();
    await review.getByText('会话不可用').waitFor();
    await review.getByText(extraTitles[0], { exact: true }).click();
    assert.equal(await pane.getByRole('button', { name: '其他创建与登记方式', exact: true }).count(), 0);
    await back();
    assert.ok(await pane.locator('body').evaluate((body) => body.scrollWidth <= body.clientWidth));
    assert.ok(await queues.evaluate((group) => [...group.children].every((item) => item.scrollWidth <= item.clientWidth)));
    await page.screenshot({ path: 'test-results/queue-narrow.png' });
    await bulkMode.click();
    assert.ok(await pick(0).isDisabled());
    assert.ok(await pick(1).isDisabled());
    assert.ok(await allFiltered.isDisabled());
    assert.deepEqual(readFileSync(catalog), catalogBefore);
    assert.deepEqual(readFileSync(dbFile), pluginBefore);
    const projectsSelect = pane.getByLabel('项目', { exact: true });
    await projectsSelect.selectOption(projects[1]);
    assert.equal(await queue('全部').getAttribute('aria-pressed'), 'true');
    assert.equal(await queueCount('需核对'), '0');
    await projectsSelect.selectOption(project);
    const untitled = new DatabaseSync(catalog);
    try { untitled.prepare('UPDATE conversation_summaries SET title=? WHERE conversation_id=?').run('', source); }
    finally { untitled.close(); }
    await refresh();
    await pane.locator('#view-tree').click();
    await search.fill(source);
    await node(0).getByText('未命名会话 (11111111)', { exact: true }).click();
    await openHandoff();
    assert.equal(await handoff.getByLabel('源会话 ID', { exact: true }).inputValue(), source);
    await handoff.getByRole('button', { name: '关闭创建向导' }).click();
    await back();
    await pane.locator('#view-review').click();
    await search.fill('');
    await queue('需核对').click();
    rmSync(catalog);
    await pane.getByRole('button', { name: '刷新会话列表', exact: true }).click();
    await pane.getByText('未找到桌面会话目录。已保存的记录仍可查看。').waitFor();
    assert.ok(await queue('需核对').isDisabled());
    assert.equal(await queueCount('需核对'), '—');
    assert.equal(await queue('全部').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (host) await new Promise((ok) => host.close(ok));
    await client?.close();
    rmSync(home, { recursive: true, force: true });
  }
});
