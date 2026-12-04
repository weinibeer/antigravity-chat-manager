param(
  [switch]$Uninstall,
  [switch]$LocalizeZh,
  [string]$TargetHome = $env:USERPROFILE,
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$scriptDir = if ($env:ACM_INSTALLER_DIR) {
  $env:ACM_INSTALLER_DIR.TrimEnd('\', '/')
} elseif ($MyInvocation.MyCommand.Path) {
  Split-Path -Parent $MyInvocation.MyCommand.Path
} else {
  (Get-Location).Path
}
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

function Test-NodeVersionOk([string]$verRaw) {
  if (-not $verRaw) { return $false }
  $clean = $verRaw.Trim().TrimStart('v')
  $m = [regex]::Match($clean, '^(\d+)\.(\d+)')
  if (-not $m.Success) { return $false }
  $maj = [int]$m.Groups[1].Value
  $min = [int]$m.Groups[2].Value
  return ($maj -gt 22 -or ($maj -eq 22 -and $min -ge 13))
}

function Find-AntigravityExe([string]$HomeDir) {
  foreach ($c in @(
    (Join-Path $HomeDir 'AppData\Local\Programs\antigravity\Antigravity.exe'),
    (Join-Path $HomeDir 'AppData\Local\Programs\Antigravity\Antigravity.exe'),
    'C:\Program Files\antigravity\Antigravity.exe',
    'C:\Program Files\Antigravity\Antigravity.exe'
  )) {
    if (Test-Path -LiteralPath $c) { return $c }
  }
  return $null
}

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  Antigravity Chat Manager v1.3.0 - Plugin Installer' -ForegroundColor Cyan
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
  Write-Host '        Please extract the full AntigravityChatManager-1.3.0-installer.zip first.' -ForegroundColor Red
  Finish 1
}

# Auto-fix agy-node.cmd on Chinese / non-ASCII Windows usernames
$agyNodeCmd = Join-Path $TargetHome 'AppData\Roaming\Antigravity\bin\agy-node.cmd'
$agyExe = Find-AntigravityExe $TargetHome
if (Test-Path -LiteralPath $agyNodeCmd) {
  try {
    $rawCmd = [IO.File]::ReadAllText($agyNodeCmd, [Text.UTF8Encoding]::new($false))
    if ((($rawCmd -match '[^\x00-\x7F]') -or ($TargetHome -match '[^\x00-\x7F]')) -and ($rawCmd -notmatch '(?i)\bchcp\s+65001\b')) {
      $targetExe = $agyExe
      if (-not $targetExe) {
        $em = [regex]::Match($rawCmd, '"([^"]*Antigravity\.exe)"')
        if ($em.Success) { $targetExe = $em.Groups[1].Value }
      }
      if ($targetExe) {
        if (-not (Test-Path -LiteralPath ($agyNodeCmd + '.bak'))) { Copy-Item -LiteralPath $agyNodeCmd -Destination ($agyNodeCmd + '.bak') -Force }
        try { [IO.File]::SetAttributes($agyNodeCmd, [IO.FileAttributes]::Normal) } catch {}
        $exeRef = if ($targetExe.StartsWith($TargetHome, [StringComparison]::OrdinalIgnoreCase)) { '%USERPROFILE%' + $targetExe.Substring($TargetHome.Length) } else { $targetExe }
        $fixedCmd = "@echo off`r`nchcp 65001 >nul`r`nset ELECTRON_RUN_AS_NODE=1`r`n`"$exeRef`" %*`r`n"
        $enc = if ($fixedCmd -match '[^\x00-\x7F]') { [Text.UTF8Encoding]::new($false) } else { [Text.Encoding]::ASCII }
        [IO.File]::WriteAllText($agyNodeCmd, $fixedCmd, $enc)
        try { [IO.File]::SetAttributes($agyNodeCmd, [IO.FileAttributes]::ReadOnly) } catch {}
        Write-Host '[OK] Fixed non-ASCII path encoding in agy-node.cmd (locked read-only).' -ForegroundColor Green
      }
    }
  } catch {}
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$sysNodeOk = $false
if ($nodeCmd) {
  $nodeVerRaw = (& $nodeCmd.Source --version).Trim().TrimStart('v')
  if (Test-NodeVersionOk $nodeVerRaw) {
    $sysNodeOk = $true
    Write-Host "[1/4] Node.js v$nodeVerRaw detected ($($nodeCmd.Source))" -ForegroundColor Green
  } else {
    Write-Host "[1/4] System Node.js v$nodeVerRaw (< 22.13) detected; sidecar uses Antigravity built-in Node 24, upgrade recommended for global MCP view." -ForegroundColor Yellow
  }
} elseif ($agyExe -or (Test-Path -LiteralPath $agyNodeCmd)) {
  Write-Host '[1/4] Using Antigravity built-in Node.js runtime (no extra Node.js installation needed).' -ForegroundColor Green
} else {
  Write-Host '[1/4] Node.js not on PATH; proceeding with pure PowerShell setup (Antigravity 2.36+ bundles Node 24).' -ForegroundColor Yellow
}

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
    } else { [pscustomobject]@{} }
    if (-not $obj.PSObject.Properties['plugins']) { $obj | Add-Member -NotePropertyName 'plugins' -NotePropertyValue ([pscustomobject]@{}) }
    if (-not $obj.plugins.PSObject.Properties['antigravity-chat-manager']) {
      $obj.plugins | Add-Member -NotePropertyName 'antigravity-chat-manager' -NotePropertyValue ([pscustomobject]@{ enabled = $true })
    } else { $obj.plugins.'antigravity-chat-manager' | Add-Member -NotePropertyName 'enabled' -NotePropertyValue $true -Force }
    if (-not $obj.PSObject.Properties['sidecars']) { $obj | Add-Member -NotePropertyName 'sidecars' -NotePropertyValue ([pscustomobject]@{}) }
    if (-not $obj.sidecars.PSObject.Properties['antigravity-chat-manager/native']) {
      $obj.sidecars | Add-Member -NotePropertyName 'antigravity-chat-manager/native' -NotePropertyValue ([pscustomobject]@{ enabled = $true })
    } else { $obj.sidecars.'antigravity-chat-manager/native' | Add-Member -NotePropertyName 'enabled' -NotePropertyValue $true -Force }
    [IO.File]::WriteAllText($cfgPath, (($obj | ConvertTo-Json -Depth 12) + "`n"), [Text.UTF8Encoding]::new($false))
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
    if ($sysNodeOk) {
      & $nodeCmd.Source --no-warnings $cliPath --apply
    } elseif ($agyExe) {
      $psi = New-Object System.Diagnostics.ProcessStartInfo
      $psi.FileName = $agyExe
      $psi.Arguments = "--no-warnings `"$cliPath`" --stage-only"
      $psi.UseShellExecute = $false
      $psi.RedirectStandardOutput = $true
      $psi.CreateNoWindow = $true
      $psi.Environment['ELECTRON_RUN_AS_NODE'] = '1'
      $p = [System.Diagnostics.Process]::Start($psi)
      $out = $p.StandardOutput.ReadToEnd()
      $p.WaitForExit(120000) | Out-Null
      $m = [regex]::Match($out, 'ACM_STAGE_JSON=(\{[^\r\n]+\})')
      if ($m.Success) {
        $info = $m.Groups[1].Value | ConvertFrom-Json
        Start-Sleep -Milliseconds 400
        try {
          if (-not (Test-Path -LiteralPath $info.backupPath)) { Copy-Item -LiteralPath $info.asarPath -Destination $info.backupPath -Force }
          $tmpSwap = $info.asarPath + '.acm-new'
          Copy-Item -LiteralPath $info.stagedAsar -Destination $tmpSwap -Force
          Move-Item -LiteralPath $tmpSwap -Destination $info.asarPath -Force
          $finalHash = (Get-FileHash -LiteralPath $info.asarPath -Algorithm SHA256).Hash.ToLowerInvariant()
          if ($finalHash -ne $info.expectedSha256) { Copy-Item -LiteralPath $info.backupPath -Destination $info.asarPath -Force; throw 'Checksum mismatch' }
          Write-Host "[i18n] Applied Antigravity Chinese localization v$($info.version) successfully!" -ForegroundColor Green
        } finally {
          if ($info.stageDir -and (Test-Path -LiteralPath $info.stageDir)) { Remove-Item -LiteralPath $info.stageDir -Recurse -Force -ErrorAction SilentlyContinue }
        }
      }
    } else {
      Write-Host '[WARN] Neither Node.js 22.13+ nor Antigravity.exe found; you can apply localization anytime from inside the plugin menu.' -ForegroundColor Yellow
    }
  }
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  Installation complete! / 安装完成！' -ForegroundColor Green
Write-Host '  1. Fully quit and restart Google Antigravity.' -ForegroundColor White
Write-Host '  2. Open any chat -> click "+" on the right -> Antigravity Chat Manager.' -ForegroundColor White
Write-Host '============================================================' -ForegroundColor Green
Finish 0
