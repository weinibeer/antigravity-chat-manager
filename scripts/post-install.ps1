param(
  [string]$TargetHome = $env:USERPROFILE,
  [string]$PluginDir = '',
  [switch]$LocalizeZh,
  [switch]$Silent
)

$ErrorActionPreference = 'Stop'
$geminiCfg = Join-Path $TargetHome '.gemini\config'
$cfgPath   = Join-Path $geminiCfg 'config.json'

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodeOk = $false
$nodeMsg = ''
if (-not $nodeCmd) {
  $nodeMsg = "Node.js 22.13+ was not found on your system PATH.`n`nPlugin files were installed, but Google Antigravity requires Node.js 22.13+ (built-in node:sqlite) to run Antigravity Chat Manager.`nPlease install Node.js 22.13+ from https://nodejs.org/ and restart Antigravity.`n`n未检测到 Node.js 22.13+，请先安装 Node.js 22.13+ 后重启 Antigravity。"
} else {
  $ver = (& $nodeCmd.Source --version).Trim().TrimStart('v')
  $parts = $ver.Split('.')
  if ([int]$parts[0] -gt 22 -or ([int]$parts[0] -eq 22 -and [int]$parts[1] -ge 13)) {
    $nodeOk = $true
  } else {
    $nodeMsg = "Detected Node.js v$ver, which is older than required v22.13+.`nPlease upgrade Node.js from https://nodejs.org/ and restart Antigravity.`n`n当前 Node.js 版本为 v$ver，需升级至 22.13+ 后重启 Antigravity。"
  }
}

$agRunning = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue).Count -gt 0
if (-not ($agRunning -and $TargetHome -eq $env:USERPROFILE)) {
  New-Item -ItemType Directory -Path $geminiCfg -Force | Out-Null
  if (Test-Path -LiteralPath $cfgPath) {
    Copy-Item -LiteralPath $cfgPath -Destination ($cfgPath + '.bak-antigravity-chat-manager') -Force
  }
  if ($nodeCmd) {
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
  } else {
    $obj = if (Test-Path -LiteralPath $cfgPath) {
      $raw = (Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8).TrimStart([char]0xFEFF).Trim()
      if ($raw) { $raw | ConvertFrom-Json } else { [pscustomobject]@{} }
    } else {
      [pscustomobject]@{}
    }
    if (-not $obj.PSObject.Properties['plugins']) { $obj | Add-Member -NotePropertyName 'plugins' -NotePropertyValue ([pscustomobject]@{}) }
    if (-not $obj.plugins.PSObject.Properties['antigravity-chat-manager']) {
      $obj.plugins | Add-Member -NotePropertyName 'antigravity-chat-manager' -NotePropertyValue ([pscustomobject]@{ enabled = $true })
    } else {
      $obj.plugins.'antigravity-chat-manager' | Add-Member -NotePropertyName 'enabled' -NotePropertyValue $true -Force
    }
    if (-not $obj.PSObject.Properties['sidecars']) { $obj | Add-Member -NotePropertyName 'sidecars' -NotePropertyValue ([pscustomobject]@{}) }
    if (-not $obj.sidecars.PSObject.Properties['antigravity-chat-manager/native']) {
      $obj.sidecars | Add-Member -NotePropertyName 'antigravity-chat-manager/native' -NotePropertyValue ([pscustomobject]@{ enabled = $true })
    } else {
      $obj.sidecars.'antigravity-chat-manager/native' | Add-Member -NotePropertyName 'enabled' -NotePropertyValue $true -Force
    }
    $jsonOut = ($obj | ConvertTo-Json -Depth 12) + "`n"
    [IO.File]::WriteAllText($cfgPath, $jsonOut, [Text.UTF8Encoding]::new($false))
  }
}

if ($LocalizeZh -and $nodeOk) {
  $cliPath = if ($PluginDir) { Join-Path $PluginDir 'dist\localize-cli.cjs' } else { Join-Path $geminiCfg 'plugins\antigravity-chat-manager\dist\localize-cli.cjs' }
  if (Test-Path -LiteralPath $cliPath) {
    if ($agRunning -and $TargetHome -eq $env:USERPROFILE) {
      Write-Warning 'Antigravity is currently running; skipped Chinese UI patch. Close Antigravity or apply via the plugin menu.'
    } else {
      try { & $nodeCmd.Source --no-warnings $cliPath --apply } catch { Write-Warning $_.Exception.Message }
    }
  }
}

if (-not $nodeOk -and -not $Silent) {
  try {
    Add-Type -AssemblyName PresentationFramework -ErrorAction Stop
    [System.Windows.MessageBox]::Show($nodeMsg, 'Antigravity Chat Manager - Node.js 22.13+ Required', 'OK', 'Warning') | Out-Null
  } catch {
    Write-Warning $nodeMsg
  }
}
exit 0
