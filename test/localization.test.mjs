import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import {
  UPSTREAM_REPO, candidateFromElectronExecPath, checkUpstreamLocalization, detectAntigravityInstall,
  downloadAndVerifyPatch, isAllowedDownloadUrl, launchDetachedLocalizationSwap,
  parseSha256Sums, parseWinProxyServer, readAsarPackageMeta, sha256File, withNoAsar,
} from '../src/localization.mjs';
import { createTreeService, desktopPluginData } from '../src/tree-service.mjs';
import { ids, seedCatalog } from './fixture.mjs';

const browserPath = process.env.CONVERSATION_TREE_CHROME ??
  (process.platform === 'win32' ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : '');

// Build a valid minimal Electron ASAR file containing package.json + padding so size checks pass.
function buildSyntheticAsar(pkgObj, padBytes = 1024 * 1024 + 64) {
  const pkgBuf = Buffer.from(JSON.stringify(pkgObj), 'utf8');
  const padBuf = Buffer.alloc(padBytes, 0x20);
  const headerObj = {
    files: {
      'package.json': { size: pkgBuf.length, offset: '0' },
      'payload.bin': { size: padBuf.length, offset: String(pkgBuf.length) },
    },
  };
  const jsonBuf = Buffer.from(JSON.stringify(headerObj), 'utf8');
  const alignedJsonLen = Math.ceil(jsonBuf.length / 4) * 4;
  const headerBuf = Buffer.alloc(16 + alignedJsonLen);
  headerBuf.writeUInt32LE(4, 0);
  headerBuf.writeUInt32LE(alignedJsonLen + 8, 4);
  headerBuf.writeUInt32LE(alignedJsonLen + 4, 8);
  headerBuf.writeUInt32LE(jsonBuf.length, 12);
  jsonBuf.copy(headerBuf, 16);
  return Buffer.concat([headerBuf, pkgBuf, padBuf]);
}

test('localization parses ASAR version, validates GitHub hosts, verifies SHA256, and blocks mismatches', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'acm-i18n-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const resDir = join(root, 'antigravity', 'resources');
  mkdirSync(resDir, { recursive: true });
  const origBuf = buildSyntheticAsar({ name: 'antigravity', version: '2.37.0', productName: 'Antigravity' });
  const patchBuf = buildSyntheticAsar({ name: 'antigravity', version: '2.37.0', productName: 'Antigravity CN' });
  const wrongVerBuf = buildSyntheticAsar({ name: 'antigravity', version: '2.36.0', productName: 'Antigravity Old' });

  const asarPath = join(resDir, 'app.asar');
  writeFileSync(asarPath, origBuf);

  assert.equal(readAsarPackageMeta(asarPath).version, '2.37.0');
  assert.equal(isAllowedDownloadUrl('https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization/releases/download/v2.37.0/app.asar'), true);
  assert.equal(isAllowedDownloadUrl('http://github.com/a/b'), false);
  assert.equal(isAllowedDownloadUrl('https://evil.example.com/app.asar'), false);

  const patchSha = createHash('sha256').update(patchBuf).digest('hex');
  const sums = parseSha256Sums(`${patchSha}  app.asar\n`);
  assert.equal(sums.get('app.asar'), patchSha);

  const local = detectAntigravityInstall({ overrideResourcesDir: resDir, platform: 'win32' });
  assert.equal(local.found, true);
  assert.equal(local.version, '2.37.0');
  assert.equal(local.backupExists, false);
  assert.equal(local.asarSha256, sha256File(asarPath));

  // Stripped sidecar env ({} without LOCALAPPDATA / ProgramFiles) must still find install via home
  const strippedHome = join(root, 'fake-user');
  const strippedRes = join(strippedHome, 'AppData', 'Local', 'Programs', 'antigravity', 'resources');
  mkdirSync(strippedRes, { recursive: true });
  writeFileSync(join(strippedRes, 'app.asar'), origBuf);
  const strippedDetected = detectAntigravityInstall({
    platform: 'win32', home: strippedHome, env: {}, allowProcessProbe: false, execPath: null,
  });
  assert.equal(strippedDetected.found, true);
  assert.equal(strippedDetected.version, '2.37.0');

  // Electron sidecar execPath self-detection (portable / custom drive) + quoted customPath + noAsar restore
  const portableDir = join(root, 'custom-drive', 'PortableAG');
  mkdirSync(join(portableDir, 'resources'), { recursive: true });
  writeFileSync(join(portableDir, 'resources', 'app.asar'), origBuf);
  const fromExec = detectAntigravityInstall({
    platform: 'win32', home: join(root, 'empty-home'), env: {}, allowProcessProbe: false,
    execPath: join(portableDir, 'Antigravity.exe'),
  });
  assert.equal(fromExec.found, true);
  assert.equal(fromExec.appDir, portableDir);
  assert.equal(
    candidateFromElectronExecPath('/Applications/Antigravity.app/Contents/MacOS/Antigravity', 'darwin')?.resourcesDir.replace(/\\/g, '/'),
    '/Applications/Antigravity.app/Contents/Resources',
  );
  const quotedOverride = detectAntigravityInstall({
    platform: 'win32', overrideResourcesDir: `"${portableDir}"`,
  });
  assert.equal(quotedOverride.found, true);
  assert.equal(quotedOverride.version, '2.37.0');

  // Windows Registry ProxyServer parsing
  assert.equal(parseWinProxyServer('127.0.0.1:7890'), 'http://127.0.0.1:7890');
  assert.equal(parseWinProxyServer('http=127.0.0.1:7890;https=127.0.0.1:7891'), 'http://127.0.0.1:7891');
  assert.equal(parseWinProxyServer('socks=127.0.0.1:1080'), 'socks5h://127.0.0.1:1080');
  assert.equal(parseWinProxyServer(''), null);

  // withNoAsar toggles process.noAsar=true during callback and restores original state
  const prevNoAsar = process.noAsar;
  let insideFlag;
  withNoAsar(() => { insideFlag = process.noAsar; });
  assert.equal(insideFlag, true);
  assert.equal(process.noAsar, prevNoAsar);

  // Mock fetch for exact match
  const dlUrl = `https://github.com/${UPSTREAM_REPO}/releases/download/v2.37.0/app.asar`;
  const shaUrl = `https://github.com/${UPSTREAM_REPO}/releases/download/v2.37.0/SHA256SUMS.txt`;
  let serveBuf = patchBuf;
  const mockFetch = async (url) => {
    if (String(url).includes('/releases/tags/v2.37.0')) {
      const payload = JSON.stringify({
        tag_name: 'v2.37.0',
        html_url: `https://github.com/${UPSTREAM_REPO}/releases/tag/v2.37.0`,
        published_at: '2026-12-01T03:49:10Z',
        assets: [
          { name: 'app.asar', size: patchBuf.length, browser_download_url: dlUrl },
          { name: 'SHA256SUMS.txt', size: 80, browser_download_url: shaUrl },
        ],
      });
      return { ok: true, status: 200, text: async () => payload, json: async () => JSON.parse(payload) };
    }
    if (String(url) === shaUrl) return { ok: true, status: 200, text: async () => `${patchSha}  app.asar\n` };
    if (String(url) === dlUrl) return { ok: true, status: 200, arrayBuffer: async () => serveBuf };
    return { ok: false, status: 404, text: async () => '{}', json: async () => ({}) };
  };

  const checked = await checkUpstreamLocalization(local, { fetchImpl: mockFetch });
  assert.equal(checked.status, 'ready');
  assert.equal(checked.matched, true);
  assert.equal(checked.alreadyLocalized, false);
  assert.equal(checked.expectedSha256, patchSha);

  // Download + SHA256 + internal ASAR version check succeeds
  const dl = await downloadAndVerifyPatch(checked, { fetchImpl: mockFetch, stageBase: root });
  assert.equal(dl.actualSha, patchSha);
  assert.ok(existsSync(dl.stagedAsar));

  // Tampered checksum is rejected before touching Antigravity
  serveBuf = Buffer.concat([patchBuf.subarray(0, patchBuf.length - 1), Buffer.from([0x41])]);
  await assert.rejects(() => downloadAndVerifyPatch(checked, { fetchImpl: mockFetch, stageBase: root }), /i18n_checksum_mismatch/);

  // Wrong internal ASAR version is rejected by default even if SHA matched
  const wrongSha = createHash('sha256').update(wrongVerBuf).digest('hex');
  serveBuf = wrongVerBuf;
  await assert.rejects(
    () => downloadAndVerifyPatch({ ...checked, expectedSha256: wrongSha }, { fetchImpl: mockFetch, stageBase: root }),
    /i18n_version_mismatch/,
  );

  // Force-apply flag allows mismatched ASAR version ONLY when SHA256 matches
  const forcedDl = await downloadAndVerifyPatch(
    { ...checked, expectedSha256: wrongSha },
    { fetchImpl: mockFetch, stageBase: root, forceVersionMismatch: true },
  );
  assert.equal(forcedDl.actualSha, wrongSha);
  assert.equal(forcedDl.patchVersion, '2.36.0');
  // Tampered checksum is STILL rejected even with forceVersionMismatch=true
  serveBuf = Buffer.concat([wrongVerBuf.subarray(0, wrongVerBuf.length - 1), Buffer.from([0x5a])]);
  await assert.rejects(
    () => downloadAndVerifyPatch(
      { ...checked, expectedSha256: wrongSha },
      { fetchImpl: mockFetch, stageBase: root, forceVersionMismatch: true },
    ),
    /i18n_checksum_mismatch/,
  );
  serveBuf = patchBuf;

  // Dry-run detached swap generates UTF-8 BOM PowerShell script with explicit $selfScript cleanup
  const swap = launchDetachedLocalizationSwap({
    mode: 'install', localInfo: local, stagedAsar: dl.stagedAsar, expectedSha256: patchSha, stageDir: dl.stageDir, dryRun: true,
  });
  assert.equal(swap.launched, true);
  const rawSwapBuf = readFileSync(swap.scriptPath);
  if (process.platform === 'win32') {
    assert.deepEqual([...rawSwapBuf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.match(rawSwapBuf.toString('utf8'), /\$selfScript\s*=/);
  }
  assert.match(rawSwapBuf.toString('utf8'), /app\.asar\.bak\.2\.37\.0/);
  rmSync(swap.scriptPath, { force: true });

  // Restore refuses cross-version backup by default, but allows it when allowCrossVersionRestore=true (post force-patch rollback)
  writeFileSync(join(resDir, 'app.asar.bak.2.37.0'), wrongVerBuf);
  const localWithBadBk = detectAntigravityInstall({ overrideResourcesDir: resDir, platform: 'win32' });
  assert.throws(() => launchDetachedLocalizationSwap({ mode: 'restore', localInfo: localWithBadBk, dryRun: true }), /i18n_backup_version_mismatch/);
  const crossRestore = launchDetachedLocalizationSwap({
    mode: 'restore', localInfo: localWithBadBk, dryRun: true, allowCrossVersionRestore: true,
  });
  assert.equal(crossRestore.launched, true);
  rmSync(crossRestore.scriptPath, { force: true });

  // Cross-version backup discovery: after force-patching v2.38.0 with v2.37.0, app.asar.bak.2.38.0 is still detected for 1-click restore
  rmSync(join(resDir, 'app.asar.bak.2.37.0'), { force: true });
  const v238Buf = buildSyntheticAsar({ name: 'antigravity', version: '2.38.0', productName: 'Antigravity' });
  writeFileSync(join(resDir, 'app.asar.bak.2.38.0'), v238Buf);
  const crossBkLocal = detectAntigravityInstall({ overrideResourcesDir: resDir, platform: 'win32' });
  assert.equal(crossBkLocal.backupExists, true);
  assert.equal(crossBkLocal.backupVersion, '2.38.0');
  assert.equal(crossBkLocal.backupIsCrossVersion, true);
  assert.match(crossBkLocal.backupPath, /app\.asar\.bak\.2\.38\.0$/);

  // Version mismatch returns 404 + latest tag + canForceApply=true with verified download metadata
  const mismatchCheck = await checkUpstreamLocalization(
    { ...local, version: '2.99.0' },
    {
      fetchImpl: async (url) => {
        if (String(url).includes('/releases/latest')) {
          const payload = JSON.stringify({
            tag_name: 'v2.37.0',
            html_url: `https://github.com/${UPSTREAM_REPO}/releases/tag/v2.37.0`,
            assets: [
              { name: 'app.asar', size: patchBuf.length, browser_download_url: dlUrl },
              { name: 'SHA256SUMS.txt', size: 80, browser_download_url: shaUrl },
            ],
          });
          return { ok: true, status: 200, text: async () => payload, json: async () => JSON.parse(payload) };
        }
        if (String(url) === shaUrl) return { ok: true, status: 200, text: async () => `${patchSha}  app.asar\n` };
        return { ok: false, status: 404, text: async () => '{}', json: async () => ({}) };
      },
    },
  );
  assert.equal(mismatchCheck.status, 'version_mismatch');
  assert.equal(mismatchCheck.latestTag, 'v2.37.0');
  assert.equal(mismatchCheck.canForceApply, true);
  assert.equal(mismatchCheck.expectedSha256, patchSha);
  assert.equal(mismatchCheck.downloadUrl, dlUrl);
});

test('v1.2.0 UI opens Chinese UI localization dialog with attribution, strict confirmation guard, and apply/restore', {
  timeout: 35_000,
  skip: !existsSync(browserPath) && !existsSync(chromium.executablePath()) ? 'No Playwright browser' : false,
}, async () => {
  const assets = { '/': ['native.html', 'text/html'], '/panel.css': ['native.css', 'text/css'], '/panel.js': ['native-ui.js', 'text/javascript'] };
  const home = mkdtempSync(join(tmpdir(), 'acm-v12-ui-'));
  const { db } = seedCatalog(home);
  db.close();

  const fakeSha = '2155ea67fd94a98bd6344e70b9984318b0c1358195135ff386543fcb8d6f0f20';
  let swapCalls = [];
  const fakeLocal = {
    found: true, platform: 'win32', version: '2.37.0',
    asarPath: 'C:\\Antigravity\\resources\\app.asar',
    backupPath: 'C:\\Antigravity\\resources\\app.asar.bak.2.37.0',
    backupExists: true, backupVersion: '2.37.0', asarSha256: '0'.repeat(64),
  };
  const service = createTreeService({
    home,
    dataPath: desktopPluginData(home),
    i18n: {
      detect: () => fakeLocal,
      check: async (local) => ({
        upstreamRepo: UPSTREAM_REPO,
        upstreamUrl: `https://github.com/${UPSTREAM_REPO}`,
        upstreamLicense: 'MIT',
        local,
        status: 'ready',
        matched: true,
        alreadyLocalized: false,
        releaseTag: 'v2.37.0',
        releaseUrl: `https://github.com/${UPSTREAM_REPO}/releases/tag/v2.37.0`,
        expectedSha256: fakeSha,
      }),
      download: async () => ({ stageDir: home, stagedAsar: join(home, 'fake.asar'), actualSha: fakeSha }),
      swap: (opts) => { swapCalls.push(opts.mode); return { launched: true, backupPath: fakeLocal.backupPath, logPath: 'test.log' }; },
    },
  });

  const host = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (assets[url.pathname]) {
      const [file, type] = assets[url.pathname];
      return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(readFileSync(join('dist', file)));
    }
    if (url.pathname === '/preload.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(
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
      const result = await service(payload.tool, payload.args, ids[0]);
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, result }));
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => host.listen(0, '127.0.0.1', r));

  let browser;
  try {
    browser = await chromium.launch({ ...(existsSync(browserPath) ? { executablePath: browserPath } : {}) });
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 740 }, locale: 'zh-CN' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + host.address().port + '/?lang=zh-CN');
    await page.locator('[data-node="' + ids[0] + '"]').waitFor();

    // Open "···" menu -> click Chinese UI localization
    await page.locator('#project-more summary').click();
    await page.locator('#open-i18n').click();
    await page.locator('#i18n-dialog[open]').waitFor();
    await page.locator('.i18n-badge[data-state="ready"]').waitFor();

    // Attribution link must point to upstream repo
    assert.equal(
      await page.locator('#i18n-upstream-link').getAttribute('href'),
      'https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization',
    );
    // Apply & restore must be disabled before explicit risk confirmation
    assert.equal(await page.locator('#i18n-apply').isDisabled(), true);
    assert.equal(await page.locator('#i18n-restore').isDisabled(), true);

    await page.locator('#i18n-confirm').check();
    assert.equal(await page.locator('#i18n-apply').isDisabled(), false);
    assert.equal(await page.locator('#i18n-restore').isDisabled(), false);

    mkdirSync('test-results', { recursive: true });
    await page.screenshot({ path: 'test-results/v12-i18n-dialog.png' });

    await page.locator('#i18n-apply').click();
    await page.locator('#i18n-status').getByText(/外部汉化进程已启动/).waitFor();
    await page.locator('#i18n-restore').click();
    await page.locator('#i18n-status').getByText(/外部还原进程已启动/).waitFor();

    assert.deepEqual(swapCalls, ['install', 'restore']);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise((r) => host.close(r));
    service.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('v1.3.0 UI version_mismatch requires double risk confirmation before force-applying upstream patch', {
  timeout: 35_000,
  skip: !existsSync(browserPath) && !existsSync(chromium.executablePath()) ? 'No Playwright browser' : false,
}, async () => {
  const assets = { '/': ['native.html', 'text/html'], '/panel.css': ['native.css', 'text/css'], '/panel.js': ['native-ui.js', 'text/javascript'] };
  const home = mkdtempSync(join(tmpdir(), 'acm-v13-force-ui-'));
  const { db } = seedCatalog(home);
  db.close();

  const fakeSha = '2155ea67fd94a98bd6344e70b9984318b0c1358195135ff386543fcb8d6f0f20';
  const dlCalls = [];
  const fakeLocal = {
    found: true, platform: 'win32', version: '2.38.0',
    asarPath: 'C:\\Antigravity\\resources\\app.asar',
    backupPath: 'C:\\Antigravity\\resources\\app.asar.bak.2.38.0',
    backupExists: false, backupVersion: null, asarSha256: '1'.repeat(64),
  };
  const service = createTreeService({
    home,
    dataPath: desktopPluginData(home),
    i18n: {
      detect: () => fakeLocal,
      check: async (local) => ({
        upstreamRepo: UPSTREAM_REPO,
        upstreamUrl: `https://github.com/${UPSTREAM_REPO}`,
        upstreamLicense: 'MIT',
        local,
        status: 'version_mismatch',
        matched: false,
        alreadyLocalized: false,
        expectedTag: 'v2.38.0',
        latestTag: 'v2.37.0',
        canForceApply: true,
        releaseTag: 'v2.37.0',
        releaseUrl: `https://github.com/${UPSTREAM_REPO}/releases/tag/v2.37.0`,
        downloadUrl: `https://github.com/${UPSTREAM_REPO}/releases/download/v2.37.0/app.asar`,
        expectedSha256: fakeSha,
      }),
      download: async (checkInfo, opts) => {
        dlCalls.push({ forceVersionMismatch: Boolean(opts?.forceVersionMismatch), sha: checkInfo.expectedSha256 });
        return { stageDir: home, stagedAsar: join(home, 'fake.asar'), actualSha: fakeSha };
      },
      swap: () => ({ launched: true, backupPath: fakeLocal.backupPath, logPath: 'test.log' }),
    },
  });

  const host = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (assets[url.pathname]) {
      const [file, type] = assets[url.pathname];
      return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(readFileSync(join('dist', file)));
    }
    if (url.pathname === '/preload.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(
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
      const result = await service(payload.tool, payload.args, ids[0]);
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, result }));
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => host.listen(0, '127.0.0.1', r));

  let browser;
  try {
    browser = await chromium.launch({ ...(existsSync(browserPath) ? { executablePath: browserPath } : {}) });
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 740 }, locale: 'zh-CN' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + host.address().port + '/?lang=zh-CN');
    await page.locator('[data-node="' + ids[0] + '"]').waitFor();

    await page.locator('#project-more summary').click();
    await page.locator('#open-i18n').click();
    await page.locator('#i18n-dialog[open]').waitFor();
    await page.locator('.i18n-badge[data-state="warn"]').waitFor();

    // Secondary risk checkbox must be visible and apply must require BOTH checkboxes
    assert.equal(await page.locator('#i18n-force-wrap').isVisible(), true);
    assert.equal(await page.locator('#i18n-apply').isDisabled(), true);
    assert.match(await page.locator('#i18n-apply').textContent(), /仍强行汉化 \(v2\.37\.0\)/);

    await page.locator('#i18n-confirm').check();
    assert.equal(await page.locator('#i18n-apply').isDisabled(), true);

    await page.locator('#i18n-force-confirm').check();
    assert.equal(await page.locator('#i18n-apply').isDisabled(), false);

    await page.locator('#i18n-apply').click();
    await page.locator('#i18n-status').getByText(/外部汉化进程已启动/).waitFor();

    assert.deepEqual(dlCalls, [{ forceVersionMismatch: true, sha: fakeSha }]);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise((r) => host.close(r));
    service.close();
    rmSync(home, { recursive: true, force: true });
  }
});
