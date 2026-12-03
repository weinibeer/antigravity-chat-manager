param(
  [switch]$Uninstall,
  [switch]$LocalizeZh,
  [string]$TargetHome = $env:USERPROFILE,
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$pluginSrc = if (Test-Path -LiteralPath (Join-Path $scriptDir 'antigravity-chat-manager\plugin.json')) {
  Join-Path $scriptDir 'antigravity-chat-manager'
} elseif (Test-Path -LiteralPath (Join-Path $scriptDir '..\plugin.json')) {
  Resolve-Path (Join-Path $scriptDir '..') | Select-Object -ExpandProperty Path
} else {
  $null
}

$geminiCfg = Join-Path $TargetHome '.gemini\config'
$pluginDst = Join-Path $geminiCfg 'plugins\antigravity-chat-manager'
$cfgPath   = Join-Path $geminiCfg 'config.json'

function Finish([int]$Code) {
  if (-not $NoPause) {
    Write-Host ''
    Read-Host 'Press Enter to close / 按回车键退出' | Out-Null
  }
  exit $Code
}

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  Antigravity Chat Manager v1.2.1 - Plugin Installer' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

if ($Uninstall) {
  if (Test-Path -LiteralPath $pluginDst) {
    Remove-Item -LiteralPath $pluginDst -Recurse -Force
    Write-Host "[OK] Removed plugin files: $pluginDst" -ForegroundColor Green
  } else {
    Write-Host "[INFO] Plugin directory not found: $pluginDst" -ForegroundColor Yellow
  }
  Write-Host '[NOTE] Your local branch notes in .gemini\antigravity\plugin_data\antigravity-chat-manager were preserved.' -ForegroundColor Gray
  Write-Host 'Please restart Google Antigravity to finish uninstalling.' -ForegroundColor Cyan
  Finish 0
}

if (-not $pluginSrc -or -not (Test-Path -LiteralPath (Join-Path $pluginSrc 'dist\server.cjs'))) {
  Write-Host '[ERROR] Plugin files (antigravity-chat-manager\dist\server.cjs) not found beside this script.' -ForegroundColor Red
  Write-Host '        Please extract the full AntigravityChatManager-1.1.0-installer.zip first.' -ForegroundColor Red
  Finish 1
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host '[ERROR] Node.js not found on PATH.' -ForegroundColor Red
  Write-Host '        Install Node.js 22.13+ from https://nodejs.org/ and re-run this installer.' -ForegroundColor Red
  Finish 1
}
$nodeVerRaw = (& $nodeCmd.Source --version).Trim().TrimStart('v')
$parts = $nodeVerRaw.Split('.')
$major = [int]$parts[0]; $minor = [int]$parts[1]
if ($major -lt 22 -or ($major -eq 22 -and $minor -lt 13)) {
  Write-Host "[ERROR] Node.js v$nodeVerRaw is too old. Node.js 22.13+ (built-in node:sqlite) is required." -ForegroundColor Red
  Finish 1
}
Write-Host "[1/4] Node.js v$nodeVerRaw detected ($($nodeCmd.Source))" -ForegroundColor Green

$agyCmd = Get-Command agy -ErrorAction SilentlyContinue
if ($agyCmd) {
  Write-Host '[2/4] Running agy plugin validate --strict ...' -ForegroundColor Cyan
  & $agyCmd.Source plugin validate --strict $pluginSrc
  if ($LASTEXITCODE -ne 0) {
    Write-Host '[ERROR] Strict validation failed.' -ForegroundColor Red
    Finish 1
  }
} else {
  Write-Host '[2/4] agy CLI not on PATH; using direct local plugin install (safe).' -ForegroundColor Gray
}

Write-Host "[3/4] Installing plugin to $pluginDst ..." -ForegroundColor Cyan
New-Item -ItemType Directory -Path $pluginDst -Force | Out-Null
Copy-Item -Path (Join-Path $pluginSrc '*') -Destination $pluginDst -Recurse -Force
Write-Host '[OK] Plugin files installed.' -ForegroundColor Green

$agRunning = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue).Count -gt 0
if ($agRunning -and $TargetHome -eq $env:USERPROFILE) {
  Write-Host '[4/4] Antigravity is currently running; skipping config.json edit to avoid overwriting live settings.' -ForegroundColor Yellow
  Write-Host '      Plugin is installed! Close & restart Antigravity, then enable "Antigravity Chat Manager" in Customizations if needed.' -ForegroundColor Yellow
} else {
  Write-Host "[4/4] Enabling plugin & auxiliary sidecar pane in $cfgPath ..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Path $geminiCfg -Force | Out-Null
  if (Test-Path -LiteralPath $cfgPath) {
    Copy-Item -LiteralPath $cfgPath -Destination ($cfgPath + '.bak-antigravity-chat-manager') -Force
  }
  $mergeJs = @'
const fs = require('node:fs');
const p = process.argv[1];
let cfg = {};
if (fs.existsSync(p)) {
  const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '').trim();
  if (raw) cfg = JSON.parse(raw);
}
cfg.plugins = cfg.plugins || {};
cfg.plugins['antigravity-chat-manager'] = { ...(cfg.plugins['antigravity-chat-manager'] || {}), enabled: true };
cfg.sidecars = cfg.sidecars || {};
cfg.sidecars['antigravity-chat-manager/native'] = { ...(cfg.sidecars['antigravity-chat-manager/native'] || {}), enabled: true };
const tmp = p + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
fs.renameSync(tmp, p);
'@
  & $nodeCmd.Source -e $mergeJs $cfgPath
  if ($LASTEXITCODE -ne 0) {
    Write-Host '[ERROR] Failed to update config.json. Your backup is at config.json.bak-antigravity-chat-manager.' -ForegroundColor Red
    Finish 1
  }
  Write-Host '[OK] Plugin & Sidecar panel enabled in config.json.' -ForegroundColor Green
}

# Optional Antigravity Chinese UI Localization (upstream: Antigravity-Chinese-Localization, MIT)
$doLocalize = $LocalizeZh.IsPresent
if (-not $doLocalize -and -not $NoPause) {
  Write-Host ''
  $ans = Read-Host 'Optional: Also install Antigravity Chinese UI patch (via Antigravity-Chinese-Localization, MIT)? [y/N] / 可选：同时安装反重力界面中文汉化？[y/N]'
  if ($ans -match '^(y|yes)$') { $doLocalize = $true }
}
if ($doLocalize) {
  $cliPath = Join-Path $pluginDst 'dist\localize-cli.cjs'
  if ($agRunning -and $TargetHome -eq $env:USERPROFILE) {
    Write-Host '[WARN] Antigravity is running; please close Antigravity or use the plugin menu "Antigravity 界面中文汉化" instead.' -ForegroundColor Yellow
  } elseif (Test-Path -LiteralPath $cliPath) {
    Write-Host '[i18n] Checking upstream Antigravity-Chinese-Localization release...' -ForegroundColor Cyan
    & $nodeCmd.Source --no-warnings $cliPath --apply
  }
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  Installation complete! / 安装完成！' -ForegroundColor Green
Write-Host '  1. Fully quit and restart Google Antigravity.' -ForegroundColor White
Write-Host '  2. Open any chat -> click "+" on the right -> Antigravity Chat Manager.' -ForegroundColor White
Write-Host '============================================================' -ForegroundColor Green
Finish 0
