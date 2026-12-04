import { createHash, randomUUID } from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import {
  closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

const execFileAsync = promisify(execFile);

export const UPSTREAM_REPO = 'antigravity-cn-community/Antigravity-Chinese-Localization';
export const UPSTREAM_URL = `https://github.com/${UPSTREAM_REPO}`;
export const UPSTREAM_LICENSE = 'MIT';
const USER_AGENT = 'antigravity-chat-manager/1.3.0';
const MAX_ASAR_HEADER_BYTES = 16 * 1024 * 1024;
const ALLOWED_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

// Antigravity launches sidecars via `Antigravity.exe` with ELECTRON_RUN_AS_NODE=1.
// Electron still patches node:fs to treat `.asar` files as virtual directories unless
// `process.noAsar = true`, causing fs.openSync('.../app.asar') to throw ENOENT!
export function withNoAsar(fn) {
  const prev = process.noAsar;
  process.noAsar = true;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.noAsar;
    else process.noAsar = prev;
  }
}

export function safeTempBase(home = homedir(), env = process.env, platform = process.platform) {
  if (env.TEMP || env.TMP || env.TMPDIR) return tmpdir();
  if (platform === 'win32' && home) {
    const userTmp = join(home, 'AppData', 'Local', 'Temp');
    if (existsSync(userTmp)) return userTmp;
  }
  return tmpdir();
}

export function winSystemExe(relPath, env = process.env) {
  const sysRoot = env.SystemRoot || env.WINDIR || 'C:\\Windows';
  const full = join(sysRoot, relPath);
  return existsSync(full) ? full : basename(relPath);
}

export function winPowerShellPath(env = process.env) {
  return winSystemExe(join('System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), env);
}

export function isAllowedDownloadUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    return ALLOWED_HOSTS.has(u.hostname) || u.hostname.endsWith('.githubusercontent.com');
  } catch {
    return false;
  }
}

export function sha256File(filePath) {
  return withNoAsar(() => {
    const hash = createHash('sha256');
    const fd = openSync(filePath, 'r');
    try {
      const chunk = Buffer.alloc(256 * 1024);
      let bytesRead;
      while ((bytesRead = readSync(fd, chunk, 0, chunk.length, null)) > 0) {
        hash.update(bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead));
      }
      return hash.digest('hex');
    } finally {
      closeSync(fd);
    }
  });
}

export function readAsarPackageMeta(asarPath) {
  return withNoAsar(() => {
    const fd = openSync(asarPath, 'r');
    try {
      const pre = Buffer.alloc(16);
      if (readSync(fd, pre, 0, 16, 0) !== 16) throw Error('invalid_asar');
      const headerSize = pre.readUInt32LE(4);
      const jsonLen = pre.readUInt32LE(12);
      if (!jsonLen || jsonLen > MAX_ASAR_HEADER_BYTES || headerSize < jsonLen) throw Error('invalid_asar');
      const jsonBuf = Buffer.alloc(jsonLen);
      if (readSync(fd, jsonBuf, 0, jsonLen, 16) !== jsonLen) throw Error('invalid_asar');
      const header = JSON.parse(jsonBuf.toString('utf8'));
      const pkgMeta = header?.files?.['package.json'];
      if (!pkgMeta || !Number.isSafeInteger(pkgMeta.size) || pkgMeta.size <= 0 || pkgMeta.size > 512 * 1024) {
        throw Error('invalid_asar');
      }
      const baseOffset = 8 + headerSize;
      const pkgBuf = Buffer.alloc(pkgMeta.size);
      const offset = baseOffset + Number(pkgMeta.offset);
      if (!Number.isSafeInteger(offset) || readSync(fd, pkgBuf, 0, pkgMeta.size, offset) !== pkgMeta.size) {
        throw Error('invalid_asar');
      }
      const pkg = JSON.parse(pkgBuf.toString('utf8'));
      const version = typeof pkg?.version === 'string' ? pkg.version.trim() : '';
      if (!/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(version)) throw Error('invalid_asar');
      return { name: String(pkg.name ?? ''), version, productName: String(pkg.productName ?? 'Antigravity') };
    } finally {
      closeSync(fd);
    }
  });
}

export function parseSha256Sums(text) {
  const map = new Map();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) map.set(m[2].trim(), m[1].toLowerCase());
  }
  return map;
}

function detectRunningWinExe(env) {
  try {
    const out = execFileSync(winPowerShellPath(env), [
      '-NoProfile', '-Command',
      "(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue | Select-Object -First 1).Path",
    ], { encoding: 'utf8', timeout: 3000, windowsHide: true }).trim();
    return out && existsSync(out) ? out : null;
  } catch {
    return null;
  }
}

function resolveCandidateFromPath(customPath, platform = process.platform) {
  if (!customPath) return null;
  const trimmed = String(customPath).trim().replace(/^["']+|["']+$/g, '').trim();
  if (!trimmed) return null;
  const lower = basename(trimmed).toLowerCase();
  if (lower === 'app.asar') {
    const resourcesDir = dirname(trimmed);
    const appDir = platform === 'darwin' && basename(dirname(resourcesDir)).toLowerCase() === 'contents'
      ? dirname(dirname(resourcesDir))
      : dirname(resourcesDir);
    const exePath = platform === 'win32' ? join(appDir, 'Antigravity.exe') : platform === 'darwin' ? appDir : join(appDir, 'antigravity');
    return { appDir, resourcesDir, exePath };
  }
  if (lower === 'resources') {
    const appDir = platform === 'darwin' && basename(dirname(trimmed)).toLowerCase() === 'contents'
      ? dirname(dirname(trimmed))
      : dirname(trimmed);
    const exePath = platform === 'win32' ? join(appDir, 'Antigravity.exe') : platform === 'darwin' ? appDir : join(appDir, 'antigravity');
    return { appDir, resourcesDir: trimmed, exePath };
  }
  if (lower === 'antigravity.exe') {
    const appDir = dirname(trimmed);
    return { appDir, resourcesDir: join(appDir, 'resources'), exePath: trimmed };
  }
  if (platform === 'darwin' && lower.endsWith('.app')) {
    return { appDir: trimmed, resourcesDir: join(trimmed, 'Contents', 'Resources'), exePath: trimmed };
  }
  const exePath = platform === 'win32' ? join(trimmed, 'Antigravity.exe') : platform === 'darwin' ? trimmed : join(trimmed, 'antigravity');
  const resourcesDir = platform === 'darwin' ? join(trimmed, 'Contents', 'Resources') : join(trimmed, 'resources');
  return { appDir: trimmed, resourcesDir, exePath };
}

export function candidateFromElectronExecPath(execPath, platform = process.platform) {
  if (!execPath || typeof execPath !== 'string') return null;
  if (platform === 'darwin') {
    let cur = execPath;
    for (let i = 0; i < 8; i += 1) {
      if (cur.toLowerCase().endsWith('.app')) {
        return { appDir: cur, resourcesDir: join(cur, 'Contents', 'Resources'), exePath: cur };
      }
      const next = dirname(cur);
      if (next === cur) break;
      cur = next;
    }
    return null;
  }
  const appDir = dirname(execPath);
  return { appDir, resourcesDir: join(appDir, 'resources'), exePath: execPath };
}

export function detectAntigravityInstall({
  platform = process.platform, env = process.env, home = homedir(),
  overrideResourcesDir, allowProcessProbe = true,
  execPath = process.versions?.electron ? process.execPath : null,
} = {}) {
  const candidates = [];
  const seen = new Set();
  const pushCand = (cand) => {
    if (!cand?.resourcesDir) return;
    const key = platform === 'win32' ? cand.resourcesDir.toLowerCase() : cand.resourcesDir;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(cand);
  };

  if (overrideResourcesDir) {
    pushCand(resolveCandidateFromPath(overrideResourcesDir, platform));
  } else {
    // When running inside Antigravity's own Electron sidecar (agy-node / ELECTRON_RUN_AS_NODE=1),
    // process.execPath directly points to the active Antigravity binary — even for portable/custom drives.
    if (execPath) {
      pushCand(candidateFromElectronExecPath(execPath, platform));
    }
    if (platform === 'win32') {
      // Antigravity sidecar/MCP sandboxes may strip LOCALAPPDATA & ProgramFiles from process.env,
      // so always include standard paths derived directly from os.homedir() as well.
      const localDirs = [
        env.LOCALAPPDATA,
        home ? join(home, 'AppData', 'Local') : null,
      ].filter(Boolean);
      const progDirs = [
        env.ProgramFiles,
        env['ProgramFiles(x86)'],
        'C:\\Program Files',
        'C:\\Program Files (x86)',
      ].filter(Boolean);
      for (const base of localDirs) {
        for (const name of ['antigravity', 'Antigravity']) {
          const appDir = join(base, 'Programs', name);
          pushCand({ appDir, resourcesDir: join(appDir, 'resources'), exePath: join(appDir, 'Antigravity.exe') });
        }
      }
      for (const base of progDirs) {
        for (const name of ['antigravity', 'Antigravity']) {
          const appDir = join(base, name);
          pushCand({ appDir, resourcesDir: join(appDir, 'resources'), exePath: join(appDir, 'Antigravity.exe') });
        }
      }
      if (allowProcessProbe) {
        const runningExe = detectRunningWinExe(env);
        if (runningExe) {
          const appDir = dirname(runningExe);
          pushCand({ appDir, resourcesDir: join(appDir, 'resources'), exePath: runningExe });
        }
      }
    } else if (platform === 'darwin') {
      const apps = ['/Applications/Antigravity.app', join(home, 'Applications', 'Antigravity.app')];
      for (const appBundle of apps) {
        pushCand({
          appDir: appBundle,
          resourcesDir: join(appBundle, 'Contents', 'Resources'),
          exePath: appBundle,
        });
      }
    } else {
      const roots = ['/opt/Antigravity', '/usr/share/antigravity', '/usr/lib/antigravity', join(home, '.local', 'share', 'antigravity')];
      for (const appDir of roots) {
        pushCand({
          appDir,
          resourcesDir: join(appDir, 'resources'),
          exePath: join(appDir, 'antigravity'),
        });
      }
    }
  }

  let lastError = null;
  const checkedPaths = [];
  return withNoAsar(() => {
    for (const cand of candidates) {
      const asarPath = join(cand.resourcesDir, 'app.asar');
      checkedPaths.push(asarPath);
      if (!existsSync(asarPath)) continue;
      try {
        const meta = readAsarPackageMeta(asarPath);
        const asarSha256 = sha256File(asarPath);
        const versionedBackup = join(cand.resourcesDir, `app.asar.bak.${meta.version}`);
        const legacyBackup = join(cand.resourcesDir, 'app.asar.bak');
        let backupPath = versionedBackup;
        let backupExists = existsSync(versionedBackup);
        let backupVersion = null;
        if (backupExists) {
          try { backupVersion = readAsarPackageMeta(versionedBackup).version; } catch { backupExists = false; }
        } else if (existsSync(legacyBackup)) {
          try {
            const lv = readAsarPackageMeta(legacyBackup).version;
            if (lv === meta.version) {
              backupPath = legacyBackup;
              backupExists = true;
              backupVersion = lv;
            }
          } catch { /* ignore incompatible legacy backup */ }
        }
        // After a cross-version force-patch (e.g. v2.37.0 applied onto v2.38.0), app.asar reports
        // 2.37.0 while the pristine original is saved as app.asar.bak.2.38.0 — detect it so 1-click
        // restore always works!
        if (!backupExists) {
          try {
            const bakFiles = readdirSync(cand.resourcesDir)
              .filter((f) => /^app\.asar\.bak(?:\..+)?$/i.test(f))
              .map((f) => {
                const full = join(cand.resourcesDir, f);
                let mtimeMs = 0;
                try { mtimeMs = statSync(full).mtimeMs; } catch { /* ignore */ }
                return { full, mtimeMs };
              })
              .sort((a, b) => b.mtimeMs - a.mtimeMs);
            for (const item of bakFiles) {
              try {
                const bv = readAsarPackageMeta(item.full).version;
                backupPath = item.full;
                backupExists = true;
                backupVersion = bv;
                break;
              } catch { /* skip non-asar backup */ }
            }
          } catch { /* ignore readdir errors */ }
        }
        return {
          found: true,
          platform,
          appDir: cand.appDir,
          exePath: cand.exePath,
          resourcesDir: cand.resourcesDir,
          asarPath,
          version: meta.version,
          productName: meta.productName,
          asarSha256,
          backupPath,
          installBackupPath: versionedBackup,
          backupExists,
          backupVersion,
          backupIsCrossVersion: Boolean(backupExists && backupVersion && backupVersion !== meta.version),
          macosNeedsResign: platform === 'darwin',
        };
      } catch (err) {
        lastError = err?.code || err?.message || 'asar_read_failed';
      }
    }

    return {
      found: false,
      platform,
      error: 'install_not_found',
      ...(lastError ? { lastError } : {}),
      checkedCount: checkedPaths.length,
    };
  });
}

function psSingleQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function shSingleQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function parseWinProxyServer(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (s.includes('=')) {
    const entries = new Map();
    for (const part of s.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) entries.set(part.slice(0, idx).trim().toLowerCase(), part.slice(idx + 1).trim());
    }
    const chosen = entries.get('https') || entries.get('http') || entries.get('socks');
    if (!chosen) return null;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(chosen)) return chosen;
    return entries.has('https') || entries.has('http') ? `http://${chosen}` : `socks5h://${chosen}`;
  }
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`;
}

let cachedWinProxy = { at: 0, value: null };
function readWinSystemProxy(env = process.env) {
  const now = Date.now();
  if (now - cachedWinProxy.at < 15000) return cachedWinProxy.value;
  let value = null;
  try {
    const out = execFileSync(winSystemExe(join('System32', 'reg.exe'), env), [
      'query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
    ], { encoding: 'utf8', timeout: 2500, windowsHide: true });
    const enabled = /ProxyEnable\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(out)?.[1];
    const server = /ProxyServer\s+REG_SZ\s+(.+)/i.exec(out)?.[1]?.trim();
    if (enabled && parseInt(enabled, 16) !== 0 && server) {
      value = parseWinProxyServer(server);
    }
  } catch { /* registry unavailable */ }
  cachedWinProxy = { at: now, value };
  return value;
}

function parseCurlMeta(rawOutput) {
  const idx2 = rawOutput.lastIndexOf('\n');
  if (idx2 < 0) throw Error('curl_meta_missing');
  const effectiveUrl = rawOutput.slice(idx2 + 1).trim();
  const rest = rawOutput.slice(0, idx2);
  const idx1 = rest.lastIndexOf('\n');
  if (idx1 < 0) throw Error('curl_meta_missing');
  const status = parseInt(rest.slice(idx1 + 1).trim(), 10) || 0;
  const body = rest.slice(0, idx1);
  return { status, effectiveUrl, body };
}

async function winCurlText(url, { accept = 'application/vnd.github+json', proxyUrl = null, timeoutSec = 18 } = {}) {
  const args = [
    '-sS', '-L', '--max-redirs', '5',
    '--connect-timeout', '10', '--max-time', String(timeoutSec),
    '-H', `User-Agent: ${USER_AGENT}`,
    ...(accept ? ['-H', `Accept: ${accept}`] : []),
    ...(proxyUrl ? ['-x', proxyUrl] : []),
    '-w', '\n%{http_code}\n%{url_effective}',
    url,
  ];
  const { stdout } = await execFileAsync(winSystemExe(join('System32', 'curl.exe')), args, {
    encoding: 'utf8',
    timeout: (timeoutSec + 6) * 1000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  const { status, effectiveUrl, body } = parseCurlMeta(stdout);
  if (effectiveUrl && !isAllowedDownloadUrl(effectiveUrl)) throw Error('i18n_untrusted_url');
  if (!status) throw Error('curl_no_status');
  return { status, ok: status >= 200 && status < 300, text: body };
}

async function winCurlDownload(url, destFile, { proxyUrl = null, timeoutSec = 120 } = {}) {
  const args = [
    '-sS', '-L', '--fail', '--max-redirs', '5',
    '--connect-timeout', '12', '--max-time', String(timeoutSec),
    '-H', `User-Agent: ${USER_AGENT}`,
    ...(proxyUrl ? ['-x', proxyUrl] : []),
    '-o', destFile,
    '-w', '\n%{http_code}\n%{url_effective}',
    url,
  ];
  const { stdout } = await execFileAsync(winSystemExe(join('System32', 'curl.exe')), args, {
    encoding: 'utf8',
    timeout: (timeoutSec + 10) * 1000,
    windowsHide: true,
  });
  const { status, effectiveUrl } = parseCurlMeta(stdout);
  if (!effectiveUrl || !isAllowedDownloadUrl(effectiveUrl)) {
    rmSync(destFile, { force: true });
    throw Error('i18n_untrusted_url');
  }
  if (status < 200 || status >= 300) throw Error(`http_${status}`);
}

// Fallback on Windows when curl.exe is unavailable or PAC AutoConfigURL is used:
// PowerShell/.NET reads WinINET system proxy & PAC scripts automatically.
async function winSystemProxyText(url, accept = 'application/vnd.github+json', timeoutSec = 18) {
  const script = [
    '$ProgressPreference = "SilentlyContinue"',
    'try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 12288 } catch { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }',
    `$h = @{ 'User-Agent' = ${psSingleQuote(USER_AGENT)}; 'Accept' = ${psSingleQuote(accept)} }`,
    'try {',
    `  $r = Invoke-WebRequest -Uri ${psSingleQuote(url)} -Headers $h -UseBasicParsing -TimeoutSec ${timeoutSec}`,
    '  $body = if ($r.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($r.Content) } else { [string]$r.Content }',
    '  Write-Output (@{ status = [int]$r.StatusCode; body = $body } | ConvertTo-Json -Compress)',
    '} catch {',
    '  $code = 0',
    '  if ($_.Exception.Response) { try { $code = [int]$_.Exception.Response.StatusCode.value__ } catch {} }',
    '  Write-Output (@{ status = $code; error = $_.Exception.Message } | ConvertTo-Json -Compress)',
    '}',
  ].join('; ');
  const { stdout } = await execFileAsync(winPowerShellPath(), ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
    timeout: (timeoutSec + 8) * 1000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  const parsed = JSON.parse(stdout.trim());
  if (!parsed.status) throw Error(parsed.error || 'win_proxy_failed');
  return { status: parsed.status, ok: parsed.status >= 200 && parsed.status < 300, text: parsed.body ?? '' };
}

async function winSystemProxyDownload(url, destFile, timeoutSec = 120) {
  const script = [
    '$ProgressPreference = "SilentlyContinue"',
    'try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 12288 } catch { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }',
    `$h = @{ 'User-Agent' = ${psSingleQuote(USER_AGENT)} }`,
    `Invoke-WebRequest -Uri ${psSingleQuote(url)} -Headers $h -OutFile ${psSingleQuote(destFile)} -UseBasicParsing -TimeoutSec ${timeoutSec}`,
  ].join('; ');
  await execFileAsync(winPowerShellPath(), ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
    timeout: (timeoutSec + 10) * 1000,
    windowsHide: true,
  });
}

function hasEnvProxy(env = process.env) {
  return Boolean(env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || env.ALL_PROXY || env.all_proxy);
}

async function fetchTextResilient(url, { accept = 'application/vnd.github+json', fetchImpl = globalThis.fetch } = {}) {
  const isDefaultFetch = fetchImpl === globalThis.fetch;
  if (isDefaultFetch && process.platform === 'win32' && !hasEnvProxy()) {
    const winProxy = readWinSystemProxy();
    if (winProxy) {
      try { return await winCurlText(url, { accept, proxyUrl: winProxy, timeoutSec: 18 }); }
      catch (curlErr) {
        if (curlErr?.message === 'i18n_untrusted_url') throw curlErr;
        return winSystemProxyText(url, accept || '*/*', 18);
      }
    }
  }
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, ...(accept ? { Accept: accept } : {}) },
      signal: AbortSignal.timeout(isDefaultFetch && process.platform === 'win32' ? 5000 : 15000),
    });
    const text = res.ok ? await res.text() : '';
    return { status: res.status, ok: res.ok, text };
  } catch (err) {
    if (isDefaultFetch && process.platform === 'win32') {
      const winProxy = readWinSystemProxy();
      try { return await winCurlText(url, { accept, proxyUrl: winProxy, timeoutSec: 18 }); }
      catch (curlErr) {
        if (curlErr?.message === 'i18n_untrusted_url') throw curlErr;
        return winSystemProxyText(url, accept || '*/*', 18);
      }
    }
    throw err;
  }
}

async function fetchJson(url, fetchImpl) {
  const res = await fetchTextResilient(url, { accept: 'application/vnd.github+json', fetchImpl });
  return { status: res.status, ok: res.ok, data: res.ok && res.text ? JSON.parse(res.text) : null };
}

async function resolveReleasePatch(relData, fallbackTag, fetchImpl) {
  const assets = Array.isArray(relData?.assets) ? relData.assets : [];
  const asarAsset = assets.find((a) => a.name === 'app.asar') ?? assets.find((a) => a.name === 'app.asar.ready');
  const shaAsset = assets.find((a) => a.name === 'SHA256SUMS.txt');
  if (!asarAsset || !shaAsset || !isAllowedDownloadUrl(asarAsset.browser_download_url) || !isAllowedDownloadUrl(shaAsset.browser_download_url)) {
    return { ok: false, status: 'missing_assets' };
  }
  let shaText = '';
  try {
    const sr = await fetchTextResilient(shaAsset.browser_download_url, { accept: 'text/plain', fetchImpl });
    if (!sr.ok) throw Error(`http_${sr.status}`);
    shaText = sr.text;
  } catch (err) {
    return { ok: false, status: 'network_error', error: err?.message || 'sha_fetch_failed' };
  }
  const sums = parseSha256Sums(shaText);
  const expectedSha256 = sums.get(asarAsset.name) ?? sums.get('app.asar');
  if (!expectedSha256) return { ok: false, status: 'missing_checksum' };
  const releaseTag = relData.tag_name || fallbackTag;
  return {
    ok: true,
    releaseTag,
    releaseUrl: relData.html_url || `${UPSTREAM_URL}/releases/tag/${releaseTag}`,
    publishedAt: relData.published_at || null,
    assetName: asarAsset.name,
    assetSize: Number(asarAsset.size) || 0,
    downloadUrl: asarAsset.browser_download_url,
    expectedSha256,
  };
}

export async function checkUpstreamLocalization(localInfo, { fetchImpl = globalThis.fetch } = {}) {
  const base = {
    upstreamRepo: UPSTREAM_REPO,
    upstreamUrl: UPSTREAM_URL,
    upstreamLicense: UPSTREAM_LICENSE,
    local: localInfo,
  };
  if (!localInfo?.found) {
    return { ...base, status: 'install_not_found', matched: false, alreadyLocalized: false };
  }
  const tag = `v${localInfo.version}`;
  const tagUrl = `https://api.github.com/repos/${UPSTREAM_REPO}/releases/tags/${encodeURIComponent(tag)}`;
  let relRes;
  try {
    relRes = await fetchJson(tagUrl, fetchImpl);
  } catch (err) {
    return { ...base, status: 'network_error', matched: false, alreadyLocalized: false, error: err?.message || 'network_error' };
  }

  if (relRes.status === 404) {
    let latestTag = null;
    let latestPatch = null;
    try {
      const latestRes = await fetchJson(`https://api.github.com/repos/${UPSTREAM_REPO}/releases/latest`, fetchImpl);
      if (latestRes.ok && latestRes.data?.tag_name) {
        latestTag = latestRes.data.tag_name;
        const resolved = await resolveReleasePatch(latestRes.data, latestTag, fetchImpl);
        if (resolved.ok) latestPatch = resolved;
      }
    } catch { /* ignore */ }
    if (latestPatch && localInfo.asarSha256 === latestPatch.expectedSha256) {
      return {
        ...base,
        status: 'already_localized',
        matched: true,
        forceMatched: true,
        alreadyLocalized: true,
        expectedTag: tag,
        latestTag,
        ...latestPatch,
      };
    }
    return {
      ...base,
      status: 'version_mismatch',
      matched: false,
      alreadyLocalized: false,
      expectedTag: tag,
      latestTag,
      canForceApply: Boolean(latestPatch),
      ...(latestPatch ? {
        releaseTag: latestPatch.releaseTag,
        releaseUrl: latestPatch.releaseUrl,
        publishedAt: latestPatch.publishedAt,
        assetName: latestPatch.assetName,
        assetSize: latestPatch.assetSize,
        downloadUrl: latestPatch.downloadUrl,
        expectedSha256: latestPatch.expectedSha256,
      } : {}),
    };
  }
  if (!relRes.ok || !relRes.data) {
    return { ...base, status: 'upstream_error', matched: false, alreadyLocalized: false, httpStatus: relRes.status };
  }

  const patch = await resolveReleasePatch(relRes.data, tag, fetchImpl);
  if (!patch.ok) {
    return { ...base, status: patch.status, matched: false, alreadyLocalized: false, ...(patch.error ? { error: patch.error } : {}) };
  }

  const alreadyLocalized = localInfo.asarSha256 === patch.expectedSha256;
  return {
    ...base,
    status: alreadyLocalized ? 'already_localized' : 'ready',
    matched: true,
    alreadyLocalized,
    releaseTag: patch.releaseTag,
    releaseUrl: patch.releaseUrl,
    publishedAt: patch.publishedAt,
    assetName: patch.assetName,
    assetSize: patch.assetSize,
    downloadUrl: patch.downloadUrl,
    expectedSha256: patch.expectedSha256,
  };
}

export async function downloadAndVerifyPatch(checkResult, {
  fetchImpl = globalThis.fetch, stageBase, home = homedir(), forceVersionMismatch = false,
} = {}) {
  const allowedToDownload = Boolean(checkResult?.matched) || Boolean(forceVersionMismatch && checkResult?.canForceApply);
  if (!allowedToDownload || !checkResult?.downloadUrl || !checkResult?.expectedSha256) {
    throw Error('i18n_not_ready');
  }
  if (!isAllowedDownloadUrl(checkResult.downloadUrl)) throw Error('i18n_untrusted_url');

  const isDefaultFetch = fetchImpl === globalThis.fetch;
  const resolvedStageBase = stageBase ?? safeTempBase(home);
  const stageDir = join(resolvedStageBase, `acm-i18n-${randomUUID()}`);
  mkdirSync(stageDir, { recursive: true });
  const stagedAsar = join(stageDir, 'app.asar.verified');
  try {
    let fetchedByNode = false;
    const winProxy = isDefaultFetch && process.platform === 'win32' && !hasEnvProxy() ? readWinSystemProxy() : null;
    if (winProxy) {
      try { await winCurlDownload(checkResult.downloadUrl, stagedAsar, { proxyUrl: winProxy, timeoutSec: 120 }); }
      catch (curlErr) {
        if (curlErr?.message === 'i18n_untrusted_url') throw curlErr;
        await winSystemProxyDownload(checkResult.downloadUrl, stagedAsar, 120);
      }
    } else {
      try {
        const res = await fetchImpl(checkResult.downloadUrl, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(isDefaultFetch && process.platform === 'win32' ? 12000 : 120000),
        });
        if (!res.ok) throw Error('i18n_download_failed');
        const buf = Buffer.from(await res.arrayBuffer());
        writeFileSync(stagedAsar, buf);
        fetchedByNode = true;
      } catch (err) {
        if (isDefaultFetch && process.platform === 'win32') {
          const fallbackProxy = readWinSystemProxy();
          try { await winCurlDownload(checkResult.downloadUrl, stagedAsar, { proxyUrl: fallbackProxy, timeoutSec: 120 }); }
          catch (curlErr) {
            if (curlErr?.message === 'i18n_untrusted_url') throw curlErr;
            await winSystemProxyDownload(checkResult.downloadUrl, stagedAsar, 120);
          }
        } else {
          throw err;
        }
      }
    }
    if (!fetchedByNode && !existsSync(stagedAsar)) throw Error('i18n_download_failed');

    const fileSize = statSync(stagedAsar).size;
    if (fileSize < 1024 * 1024 || fileSize > 64 * 1024 * 1024) throw Error('i18n_download_size');

    const actualSha = sha256File(stagedAsar);
    if (actualSha !== checkResult.expectedSha256) throw Error('i18n_checksum_mismatch');

    const meta = readAsarPackageMeta(stagedAsar);
    if (!forceVersionMismatch && meta.version !== checkResult.local.version) throw Error('i18n_version_mismatch');

    return { stageDir, stagedAsar, actualSha, size: fileSize, patchVersion: meta.version };
  } catch (err) {
    rmSync(stageDir, { recursive: true, force: true });
    throw err;
  }
}

export function encodePsUtf16(script) {
  return Buffer.from(String(script), 'utf16le').toString('base64');
}

function launchWinScriptOutsideJob(scriptPath, taskName) {
  const psPath = winPowerShellPath();
  // Encode a tiny UTF-16LE bootstrap so PowerShell reads the UTF-8 swap script in memory via
  // [ScriptBlock]::Create(...) — immune BOTH to Windows `AllSigned` -File execution policies
  // AND to GBK/UTF-8 Chinese-username path mojibake!
  const b64Path = Buffer.from(scriptPath, 'utf8').toString('base64');
  const bootstrap = `$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64Path}')); & ([ScriptBlock]::Create([IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)))`;
  const encodedBootstrap = encodePsUtf16(bootstrap);
  const args = `-NoProfile -WindowStyle Hidden -EncodedCommand ${encodedBootstrap}`;
  // Antigravity sidecars run inside a Windows Job Object. Using Task Scheduler COM
  // (TASK_LOGON_INTERACTIVE_TOKEN = 3, zero admin needed) starts the swapper in the user's
  // interactive desktop session under Task Scheduler's independent Job Object so stopping
  // Antigravity.exe never kills the swapper mid-update!
  const launcher = [
    '$svc = New-Object -ComObject "Schedule.Service"',
    '$svc.Connect()',
    '$folder = $svc.GetFolder("\\")',
    '$td = $svc.NewTask(0)',
    '$td.Settings.Enabled = $true',
    '$td.Settings.Hidden = $true',
    '$td.Settings.AllowDemandStart = $true',
    '$td.Settings.DisallowStartIfOnBatteries = $false',
    '$td.Settings.StopIfGoingOnBatteries = $false',
    '$td.Principal.LogonType = 3',
    '$act = $td.Actions.Create(0)',
    `$act.Path = ${psSingleQuote(psPath)}`,
    `$act.Arguments = ${psSingleQuote(args)}`,
    `$reg = $folder.RegisterTaskDefinition(${psSingleQuote(taskName)}, $td, 6, $null, $null, 3)`,
    '$reg.Run($null) | Out-Null',
  ].join('; ');
  try {
    execFileSync(psPath, ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encodePsUtf16(launcher)], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
    });
    return true;
  } catch {
    const child = spawn(psPath, ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encodedBootstrap], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return false;
  }
}

export function launchDetachedLocalizationSwap({
  mode, localInfo, stagedAsar, expectedSha256, stageDir, home = homedir(),
  allowCrossVersionRestore = false, dryRun = false,
}) {
  if (!['install', 'restore'].includes(mode)) throw Error('i18n_mode');
  if (!localInfo?.found) throw Error('i18n_install_not_found');

  if (mode === 'restore') {
    if (!localInfo.backupExists || !localInfo.backupPath) throw Error('i18n_backup_missing');
    const bkMeta = readAsarPackageMeta(localInfo.backupPath);
    if (!allowCrossVersionRestore && bkMeta.version !== localInfo.version) throw Error('i18n_backup_version_mismatch');
  }

  const targetBackupPath = mode === 'install'
    ? (localInfo.backupExists ? localInfo.backupPath : (localInfo.installBackupPath || localInfo.backupPath))
    : localInfo.backupPath;
  const baseTmp = safeTempBase(home);
  const logPath = join(baseTmp, 'acm-localization-last.log');
  if (localInfo.platform === 'win32') {
    const runId = randomUUID().replace(/-/g, '').slice(0, 12);
    const taskName = `ACM_LocalizationSwap_${runId}`;
    const scriptPath = join(baseTmp, `acm-i18n-swap-${runId}.ps1`);
    const lines = [
      '$ErrorActionPreference = "Stop"',
      `$log = ${psSingleQuote(logPath)}`,
      `$asar = ${psSingleQuote(localInfo.asarPath)}`,
      `$backup = ${psSingleQuote(targetBackupPath)}`,
      `$exe = ${psSingleQuote(localInfo.exePath || '')}`,
      `$mode = ${psSingleQuote(mode)}`,
      `$staged = ${psSingleQuote(stagedAsar || '')}`,
      `$expectedSha = ${psSingleQuote(expectedSha256 || '')}`,
      `$stageDir = ${psSingleQuote(stageDir || '')}`,
      `$taskName = ${psSingleQuote(taskName)}`,
      `$selfScript = ${psSingleQuote(scriptPath)}`,
      'function Log($m) { Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + " " + $m) -Encoding UTF8 }',
      'Set-Content -LiteralPath $log -Value ("Start mode=" + $mode) -Encoding UTF8',
      'Start-Sleep -Seconds 2',
      'Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue',
      'for ($i = 0; $i -lt 30; $i++) {',
      '  if (-not (Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue)) { break }',
      '  Start-Sleep -Milliseconds 300',
      '}',
      'Start-Sleep -Milliseconds 600',
      'try {',
      '  if ($mode -eq "install") {',
      '    $curHash = (Get-FileHash -LiteralPath $asar -Algorithm SHA256).Hash.ToLowerInvariant()',
      '    if (-not (Test-Path -LiteralPath $backup) -and $curHash -ne $expectedSha) {',
      '      Copy-Item -LiteralPath $asar -Destination $backup -Force',
      '      Log ("Backed up pristine original to " + $backup)',
      '    }',
      '    $tmpTarget = $asar + ".acm-new"',
      '    Copy-Item -LiteralPath $staged -Destination $tmpTarget -Force',
      '    Move-Item -LiteralPath $tmpTarget -Destination $asar -Force',
      '    $finalHash = (Get-FileHash -LiteralPath $asar -Algorithm SHA256).Hash.ToLowerInvariant()',
      '    if ($finalHash -ne $expectedSha) { throw "Final SHA256 mismatch after swap" }',
      '    Log ("Applied Chinese localization successfully: " + $finalHash)',
      '  } else {',
      '    if (-not (Test-Path -LiteralPath $backup)) { throw "Backup missing" }',
      '    $tmpTarget = $asar + ".acm-restore"',
      '    Copy-Item -LiteralPath $backup -Destination $tmpTarget -Force',
      '    Move-Item -LiteralPath $tmpTarget -Destination $asar -Force',
      '    Log ("Restored original app.asar from " + $backup)',
      '  }',
      '} catch {',
      '  Log ("ERROR: " + $_.Exception.Message)',
      '  if ($mode -eq "install" -and (Test-Path -LiteralPath $backup)) {',
      '    try { Copy-Item -LiteralPath $backup -Destination $asar -Force; Log "Rolled back from backup" } catch {}',
      '  }',
      '} finally {',
      '  if ($stageDir -and (Test-Path -LiteralPath $stageDir)) { Remove-Item -LiteralPath $stageDir -Recurse -Force -ErrorAction SilentlyContinue }',
      '  if ($exe -and (Test-Path -LiteralPath $exe)) { Start-Process -FilePath $exe }',
      '  try { $s = New-Object -ComObject "Schedule.Service"; $s.Connect(); $s.GetFolder("\\").DeleteTask($taskName, 0) } catch {}',
      '  if ($selfScript -and (Test-Path -LiteralPath $selfScript)) { Remove-Item -LiteralPath $selfScript -Force -ErrorAction SilentlyContinue }',
      '}',
    ];
    writeFileSync(scriptPath, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
    if (!dryRun) {
      launchWinScriptOutsideJob(scriptPath, taskName);
    }
    return { launched: true, scriptPath, logPath, backupPath: targetBackupPath };
  }

  // macOS & Linux detached shell helper
  const scriptPath = join(baseTmp, `acm-i18n-swap-${randomUUID()}.sh`);
  const isMac = localInfo.platform === 'darwin';
  const lines = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `LOG=${shSingleQuote(logPath)}`,
    `ASAR=${shSingleQuote(localInfo.asarPath)}`,
    `BACKUP=${shSingleQuote(localInfo.backupPath)}`,
    `APP_DIR=${shSingleQuote(localInfo.appDir || '')}`,
    `EXE=${shSingleQuote(localInfo.exePath || '')}`,
    `MODE=${shSingleQuote(mode)}`,
    `STAGED=${shSingleQuote(stagedAsar || '')}`,
    `STAGE_DIR=${shSingleQuote(stageDir || '')}`,
    'echo "Start mode=$MODE" > "$LOG"',
    'sleep 2',
    isMac ? 'osascript -e \'quit app "Antigravity"\' >/dev/null 2>&1 || true' : 'pkill -x antigravity >/dev/null 2>&1 || true',
    'sleep 2',
    'if [ "$MODE" = "install" ]; then',
    '  if [ ! -f "$BACKUP" ]; then cp -f "$ASAR" "$BACKUP"; fi',
    '  cp -f "$STAGED" "$ASAR.acm-new" && mv -f "$ASAR.acm-new" "$ASAR"',
    ...(isMac ? ['  codesign --force --deep --sign - "$APP_DIR" >>"$LOG" 2>&1 || true'] : []),
    '  echo "Applied Chinese localization" >> "$LOG"',
    'else',
    '  cp -f "$BACKUP" "$ASAR.acm-restore" && mv -f "$ASAR.acm-restore" "$ASAR"',
    ...(isMac ? ['  codesign --force --deep --sign - "$APP_DIR" >>"$LOG" 2>&1 || true'] : []),
    '  echo "Restored original app.asar" >> "$LOG"',
    'fi',
    'if [ -n "$STAGE_DIR" ] && [ -d "$STAGE_DIR" ]; then rm -rf "$STAGE_DIR"; fi',
    isMac ? 'open -a "$APP_DIR" >/dev/null 2>&1 || true' : 'nohup "$EXE" >/dev/null 2>&1 &',
    'rm -f "$0"',
  ];
  writeFileSync(scriptPath, lines.join('\n') + '\n', { encoding: 'utf8', mode: 0o700 });
  if (!dryRun) {
    const child = spawn('/bin/bash', [scriptPath], { detached: true, stdio: 'ignore' });
    child.unref();
  }
  return { launched: true, scriptPath, logPath, backupPath: localInfo.backupPath };
}
