param(
  [string]$TargetHome = $env:USERPROFILE,
  [string]$PluginDir = '',
  [switch]$LocalizeZh,
  [switch]$Silent
)

$ErrorActionPreference = 'Stop'
$geminiCfg = Join-Path $TargetHome '.gemini\config'
$cfgPath   = Join-Path $geminiCfg 'config.json'

function Test-NodeVersionOk([string]$verRaw) {
  if (-not $verRaw) { return $false }
  $clean = $verRaw.Trim().TrimStart('v')
  $m = [regex]::Match($clean, '^(\d+)\.(\d+)')
  if (-not $m.Success) { return $false }
  $maj = [int]$m.Groups[1].Value
  $min = [int]$m.Groups[2].Value
  return ($maj -gt 22 -or ($maj -eq 22 -and $min -ge 13))
}

function Find-SystemNode {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) { return $cmd.Source }

  # Refresh from registry Machine + User PATH in case Node was installed recently
  $regPaths = @()
  foreach ($scope in @('Machine', 'User')) {
    try {
      $val = [Environment]::GetEnvironmentVariable('Path', $scope)
      if ($val) { $regPaths += ($val -split ';') }
    } catch {}
  }
  $regPaths += @(
    'C:\Program Files\nodejs',
    (Join-Path $TargetHome 'AppData\Roaming\nvm'),
    (Join-Path $TargetHome 'AppData\Local\Volta\bin')
  )
  if ($env:NVM_SYMLINK) { $regPaths += $env:NVM_SYMLINK }

  foreach ($dir in ($regPaths | Where-Object { $_ } | Select-Object -Unique)) {
    try {
      $candidate = Join-Path $dir.Trim() 'node.exe'
      if (Test-Path -LiteralPath $candidate) { return $candidate }
    } catch {}
  }
  return $null
}

function Find-AntigravityExe([string]$HomeDir) {
  $candidates = @(
    (Join-Path $HomeDir 'AppData\Local\Programs\antigravity\Antigravity.exe'),
    (Join-Path $HomeDir 'AppData\Local\Programs\Antigravity\Antigravity.exe'),
    'C:\Program Files\antigravity\Antigravity.exe',
    'C:\Program Files\Antigravity\Antigravity.exe'
  )
  foreach ($c in $candidates) {
    if (Test-Path -LiteralPath $c) { return $c }
  }
  if ($HomeDir -eq $env:USERPROFILE) {
    try {
      $procPath = (Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue | Select-Object -First 1).Path
      if ($procPath -and (Test-Path -LiteralPath $procPath)) { return $procPath }
    } catch {}
  }
  return $null
}

# 1. Auto-fix Antigravity's agy-node.cmd when Windows username contains Chinese / non-ASCII characters.
#    Antigravity writes UTF-8 paths into agy-node.cmd without `chcp 65001`, which causes cmd.exe on
#    Chinese Windows (GBK cp936) to garble the path and crash every sidecar with `exit status 1`.
$agyNodeCmd = Join-Path $TargetHome 'AppData\Roaming\Antigravity\bin\agy-node.cmd'
$agyExe = Find-AntigravityExe $TargetHome
if (Test-Path -LiteralPath $agyNodeCmd) {
  try {
    $rawCmd = [IO.File]::ReadAllText($agyNodeCmd, [Text.UTF8Encoding]::new($false))
    $hasNonAscii = ($rawCmd -match '[^\x00-\x7F]') -or ($TargetHome -match '[^\x00-\x7F]')
    $hasChcp = $rawCmd -match '(?i)\bchcp\s+65001\b'
    if ($hasNonAscii -and -not $hasChcp) {
      $targetExe = $agyExe
      if (-not $targetExe) {
        $em = [regex]::Match($rawCmd, '"([^"]*Antigravity\.exe)"')
        if ($em.Success) { $targetExe = $em.Groups[1].Value }
      }
      if ($targetExe) {
        $bakCmd = $agyNodeCmd + '.bak'
        if (-not (Test-Path -LiteralPath $bakCmd)) {
          Copy-Item -LiteralPath $agyNodeCmd -Destination $bakCmd -Force
        }
        # Clear ReadOnly before updating, write pure-ASCII %USERPROFILE% + chcp 65001, then lock
        # ReadOnly so Antigravity does not overwrite it back to a garbled UTF-8 Chinese path on restart.
        try { [IO.File]::SetAttributes($agyNodeCmd, [IO.FileAttributes]::Normal) } catch {}
        $exeRef = if ($targetExe.StartsWith($TargetHome, [StringComparison]::OrdinalIgnoreCase)) {
          '%USERPROFILE%' + $targetExe.Substring($TargetHome.Length)
        } else {
          $targetExe
        }
        $fixedCmd = "@echo off`r`nchcp 65001 >nul`r`nset ELECTRON_RUN_AS_NODE=1`r`n`"$exeRef`" %*`r`n"
        $enc = if ($fixedCmd -match '[^\x00-\x7F]') { [Text.UTF8Encoding]::new($false) } else { [Text.Encoding]::ASCII }
        [IO.File]::WriteAllText($agyNodeCmd, $fixedCmd, $enc)
        try { [IO.File]::SetAttributes($agyNodeCmd, [IO.FileAttributes]::ReadOnly) } catch {}
      }
    }
  } catch { <# non-fatal #> }
}

# 2. Detect available Node.js 22.13+ runtime (System Node OR Antigravity's own bundled Node 24)
$sysNodePath = Find-SystemNode
$sysNodeStatus = 'missing'
$sysNodeVer = ''
if ($sysNodePath) {
  try {
    $sysNodeVer = (& $sysNodePath --version 2>$null).Trim().TrimStart('v')
    if (Test-NodeVersionOk $sysNodeVer) {
      $sysNodeStatus = 'ok'
    } else {
      $sysNodeStatus = 'old'
    }
  } catch {
    $sysNodeStatus = 'missing'
    $sysNodePath = $null
  }
}

$bundledOk = $false
if (Test-Path -LiteralPath $agyNodeCmd) {
  try {
    $bv = (cmd.exe /c "`"$agyNodeCmd`" -v" 2>&1 | Out-String).Trim()
    if (Test-NodeVersionOk $bv) { $bundledOk = $true }
  } catch {}
}
if (-not $bundledOk -and $agyExe) {
  try {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $agyExe
    $psi.Arguments = '-v'
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.CreateNoWindow = $true
    $psi.Environment['ELECTRON_RUN_AS_NODE'] = '1'
    $proc = [System.Diagnostics.Process]::Start($psi)
    $bv = $proc.StandardOutput.ReadToEnd().Trim()
    $proc.WaitForExit(4000) | Out-Null
    if (Test-NodeVersionOk $bv) { $bundledOk = $true }
  } catch {}
}

# 3. Merge plugin & sidecar enablement into ~/.gemini/config/config.json (skip if Antigravity is running)
$agRunning = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue).Count -gt 0
if (-not ($agRunning -and $TargetHome -eq $env:USERPROFILE)) {
  New-Item -ItemType Directory -Path $geminiCfg -Force | Out-Null
  if (Test-Path -LiteralPath $cfgPath) {
    Copy-Item -LiteralPath $cfgPath -Destination ($cfgPath + '.bak-antigravity-chat-manager') -Force
  }
  if ($sysNodePath) {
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
    & $sysNodePath -e $mergeJs $cfgPath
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

# 4. Optional Chinese UI localization (works BOTH with system Node and with Antigravity's bundled Node 24)
if ($LocalizeZh) {
  $cliPath = if ($PluginDir) { Join-Path $PluginDir 'dist\localize-cli.cjs' } else { Join-Path $geminiCfg 'plugins\antigravity-chat-manager\dist\localize-cli.cjs' }
  if (Test-Path -LiteralPath $cliPath) {
    if ($agRunning -and $TargetHome -eq $env:USERPROFILE) {
      Write-Warning 'Antigravity is currently running; skipped Chinese UI patch. Close Antigravity or apply via the plugin menu.'
    } elseif ($sysNodeStatus -eq 'ok') {
      try { & $sysNodePath --no-warnings $cliPath --apply } catch { Write-Warning $_.Exception.Message }
    } elseif ($bundledOk -and $agyExe) {
      # Stage via Antigravity bundled Node so Antigravity.exe exits and unlocks app.asar before PowerShell swaps it
      try {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $agyExe
        $psi.Arguments = "--no-warnings `"$cliPath`" --stage-only"
        $psi.UseShellExecute = $false
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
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
            if (-not (Test-Path -LiteralPath $info.backupPath)) {
              Copy-Item -LiteralPath $info.asarPath -Destination $info.backupPath -Force
            }
            $tmpSwap = $info.asarPath + '.acm-new'
            Copy-Item -LiteralPath $info.stagedAsar -Destination $tmpSwap -Force
            Move-Item -LiteralPath $tmpSwap -Destination $info.asarPath -Force
            $finalHash = (Get-FileHash -LiteralPath $info.asarPath -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($finalHash -ne $info.expectedSha256) {
              Copy-Item -LiteralPath $info.backupPath -Destination $info.asarPath -Force
            }
          } finally {
            if ($info.stageDir -and (Test-Path -LiteralPath $info.stageDir)) {
              Remove-Item -LiteralPath $info.stageDir -Recurse -Force -ErrorAction SilentlyContinue
            }
          }
        }
      } catch { Write-Warning $_.Exception.Message }
    }
  }
}

# 5. Friendly non-blocking notice ONLY when actually needed (never alarm users when bundled Node 24 works!)
$noticeTitle = 'Antigravity Chat Manager - Installation Complete / 安装已完成'
$noticeMsg = ''
if ($sysNodeStatus -eq 'old') {
  $noticeMsg = "Antigravity Chat Manager has been installed!`n`nNote: Your system PATH has an older Node.js v$sysNodeVer (< 22.13).`n- The right-side Sidecar panel (+ -> Antigravity Chat Manager) works immediately using Antigravity's built-in Node 24.`n- If the left global plugin page fails to load, please upgrade Node.js to 22.13+ (https://nodejs.org/) and restart Antigravity.`n`n插件已安装完成！检测到系统 PATH 中存在旧版 Node.js v$sysNodeVer（低于 22.13）：`n• 会话右侧辅助栏（+ → Antigravity Chat Manager）可直接使用（走 Antigravity 内置 Node 24）；`n• 若左侧全局页无法加载，建议升级系统 Node.js 至 22.13+ 后重启 Antigravity。"
} elseif ($sysNodeStatus -eq 'missing' -and -not $bundledOk) {
  $noticeMsg = "Plugin files have been installed!`n`nNeither Google Antigravity 2.36+ (bundled Node 24) nor system Node.js 22.13+ was detected yet.`nPlease make sure Google Antigravity 2.36+ is installed (no extra Node.js needed on Antigravity 2.36+), then restart Antigravity.`n`n插件文件已安装完成！`n请确认已安装 Google Antigravity 2.36+（内置 Node 24，无需额外安装 Node.js）后重启即可使用。"
}

if ($noticeMsg -and -not $Silent) {
  try {
    Add-Type -AssemblyName PresentationFramework -ErrorAction Stop
    [System.Windows.MessageBox]::Show($noticeMsg, $noticeTitle, 'OK', 'Information') | Out-Null
  } catch {
    Write-Warning $noticeMsg
  }
}
exit 0
