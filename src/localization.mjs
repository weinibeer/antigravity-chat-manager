import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const UPSTREAM_REPO = 'antigravity-cn-community/Antigravity-Chinese-Localization';
export const UPSTREAM_URL = `https://github.com/${UPSTREAM_REPO}`;
export const UPSTREAM_LICENSE = 'MIT';
const USER_AGENT = 'antigravity-chat-manager/1.2.0';
const MAX_ASAR_HEADER_BYTES = 16 * 1024 * 1024;
const ALLOWED_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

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
}

export function readAsarPackageMeta(asarPath) {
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
}

export function parseSha256Sums(text) {
  const map = new Map();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) map.set(m[2].trim(), m[1].toLowerCase());
  }
  return map;
}

export function detectAntigravityInstall({ platform = process.platform, env = process.env, home = homedir(), overrideResourcesDir } = {}) {
  const candidates = [];
  if (overrideResourcesDir) {
    candidates.push({ resourcesDir: overrideResourcesDir, appDir: dirname(overrideResourcesDir), exePath: null });
  } else if (platform === 'win32') {
    const roots = [
      env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'antigravity') : null,
      env.ProgramFiles ? join(env.ProgramFiles, 'antigravity') : null,
      env['ProgramFiles(x86)'] ? join(env['ProgramFiles(x86)'], 'antigravity') : null,
    ].filter(Boolean);
    for (const appDir of roots) {
      candidates.push({ appDir, resourcesDir: join(appDir, 'resources'), exePath: join(appDir, 'Antigravity.exe') });
    }
  } else if (platform === 'darwin') {
    const apps = ['/Applications/Antigravity.app', join(home, 'Applications', 'Antigravity.app')];
    for (const appBundle of apps) {
      candidates.push({
        appDir: appBundle,
        resourcesDir: join(appBundle, 'Contents', 'Resources'),
        exePath: appBundle,
      });
    }
  } else {
    const roots = ['/opt/Antigravity', '/usr/share/antigravity', '/usr/lib/antigravity', join(home, '.local', 'share', 'antigravity')];
    for (const appDir of roots) {
      candidates.push({
        appDir,
        resourcesDir: join(appDir, 'resources'),
        exePath: join(appDir, 'antigravity'),
      });
    }
  }

  for (const cand of candidates) {
    const asarPath = join(cand.resourcesDir, 'app.asar');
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
        backupExists,
        backupVersion,
        macosNeedsResign: platform === 'darwin',
      };
    } catch { /* keep searching */ }
  }

  return { found: false, platform, error: 'install_not_found' };
}

async function fetchJson(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15000),
  });
  return { status: res.status, ok: res.ok, data: res.ok ? await res.json() : null };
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
    try {
      const latestRes = await fetchJson(`https://api.github.com/repos/${UPSTREAM_REPO}/releases/latest`, fetchImpl);
      if (latestRes.ok && latestRes.data?.tag_name) latestTag = latestRes.data.tag_name;
    } catch { /* ignore */ }
    return { ...base, status: 'version_mismatch', matched: false, alreadyLocalized: false, expectedTag: tag, latestTag };
  }
  if (!relRes.ok || !relRes.data) {
    return { ...base, status: 'upstream_error', matched: false, alreadyLocalized: false, httpStatus: relRes.status };
  }

  const assets = Array.isArray(relRes.data.assets) ? relRes.data.assets : [];
  const asarAsset = assets.find((a) => a.name === 'app.asar') ?? assets.find((a) => a.name === 'app.asar.ready');
  const shaAsset = assets.find((a) => a.name === 'SHA256SUMS.txt');
  if (!asarAsset || !shaAsset || !isAllowedDownloadUrl(asarAsset.browser_download_url) || !isAllowedDownloadUrl(shaAsset.browser_download_url)) {
    return { ...base, status: 'missing_assets', matched: false, alreadyLocalized: false };
  }

  let shaText = '';
  try {
    const sr = await fetchImpl(shaAsset.browser_download_url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    if (!sr.ok) throw Error(`http_${sr.status}`);
    shaText = await sr.text();
  } catch (err) {
    return { ...base, status: 'network_error', matched: false, alreadyLocalized: false, error: err?.message || 'sha_fetch_failed' };
  }

  const sums = parseSha256Sums(shaText);
  const expectedSha256 = sums.get(asarAsset.name) ?? sums.get('app.asar');
  if (!expectedSha256) {
    return { ...base, status: 'missing_checksum', matched: false, alreadyLocalized: false };
  }

  const alreadyLocalized = localInfo.asarSha256 === expectedSha256;
  return {
    ...base,
    status: alreadyLocalized ? 'already_localized' : 'ready',
    matched: true,
    alreadyLocalized,
    releaseTag: relRes.data.tag_name || tag,
    releaseUrl: relRes.data.html_url || `${UPSTREAM_URL}/releases/tag/${tag}`,
    publishedAt: relRes.data.published_at || null,
    assetName: asarAsset.name,
    assetSize: Number(asarAsset.size) || 0,
    downloadUrl: asarAsset.browser_download_url,
    expectedSha256,
  };
}

export async function downloadAndVerifyPatch(checkResult, { fetchImpl = globalThis.fetch, stageBase = tmpdir() } = {}) {
  if (!checkResult?.matched || !checkResult.downloadUrl || !checkResult.expectedSha256) {
    throw Error('i18n_not_ready');
  }
  if (!isAllowedDownloadUrl(checkResult.downloadUrl)) throw Error('i18n_untrusted_url');

  const stageDir = join(stageBase, `acm-i18n-${randomUUID()}`);
  mkdirSync(stageDir, { recursive: true });
  const stagedAsar = join(stageDir, 'app.asar.verified');
  try {
    const res = await fetchImpl(checkResult.downloadUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(90000),
    });
    if (!res.ok) throw Error('i18n_download_failed');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024 * 1024 || buf.length > 64 * 1024 * 1024) throw Error('i18n_download_size');
    writeFileSync(stagedAsar, buf);

    const actualSha = sha256File(stagedAsar);
    if (actualSha !== checkResult.expectedSha256) throw Error('i18n_checksum_mismatch');

    const meta = readAsarPackageMeta(stagedAsar);
    if (meta.version !== checkResult.local.version) throw Error('i18n_version_mismatch');

    return { stageDir, stagedAsar, actualSha, size: statSync(stagedAsar).size };
  } catch (err) {
    rmSync(stageDir, { recursive: true, force: true });
    throw err;
  }
}

function psSingleQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function shSingleQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function launchDetachedLocalizationSwap({ mode, localInfo, stagedAsar, expectedSha256, stageDir, dryRun = false }) {
  if (!['install', 'restore'].includes(mode)) throw Error('i18n_mode');
  if (!localInfo?.found) throw Error('i18n_install_not_found');

  if (mode === 'restore') {
    if (!localInfo.backupExists || !localInfo.backupPath) throw Error('i18n_backup_missing');
    const bkMeta = readAsarPackageMeta(localInfo.backupPath);
    if (bkMeta.version !== localInfo.version) throw Error('i18n_backup_version_mismatch');
  }

  const logPath = join(tmpdir(), 'acm-localization-last.log');
  if (localInfo.platform === 'win32') {
    const scriptPath = join(tmpdir(), `acm-i18n-swap-${randomUUID()}.ps1`);
    const lines = [
      '$ErrorActionPreference = "Stop"',
      `$log = ${psSingleQuote(logPath)}`,
      `$asar = ${psSingleQuote(localInfo.asarPath)}`,
      `$backup = ${psSingleQuote(localInfo.backupPath)}`,
      `$exe = ${psSingleQuote(localInfo.exePath || '')}`,
      `$mode = ${psSingleQuote(mode)}`,
      `$staged = ${psSingleQuote(stagedAsar || '')}`,
      `$expectedSha = ${psSingleQuote(expectedSha256 || '')}`,
      `$stageDir = ${psSingleQuote(stageDir || '')}`,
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
      '  Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue',
      '}',
    ];
    writeFileSync(scriptPath, lines.join('\r\n') + '\r\n', 'utf8');
    if (!dryRun) {
      const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
    }
    return { launched: true, scriptPath, logPath, backupPath: localInfo.backupPath };
  }

  // macOS & Linux detached shell helper
  const scriptPath = join(tmpdir(), `acm-i18n-swap-${randomUUID()}.sh`);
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
