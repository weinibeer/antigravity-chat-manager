param(
    [Parameter(Mandatory = $true)][string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content -LiteralPath (Join-Path $root 'plugin.json') -Raw | ConvertFrom-Json
$output = [System.IO.Path]::GetFullPath($OutputDirectory)
$archive = Join-Path $output ("AntigravityChatManager-{0}-plugin.zip" -f $manifest.version)
if (Test-Path -LiteralPath $archive) { throw "Refusing to replace an existing release: $archive" }

$files = @('LICENSE', 'README.md', 'README.en.md', 'README.ja.md', 'plugin.json', 'mcp_config.json', 'assets/logo.svg', 'scripts/check-runtime.cmd',
    'dist/index.html', 'dist/server.cjs', 'dist/localize-cli.cjs', 'dist/THIRD-PARTY-NOTICES.txt', 'dist/native-ui.js',
    'dist/native.html', 'dist/native.css', 'sidecars/native/sidecar.json')
$stage = Join-Path $output ('antigravity-chat-manager-stage-' + [guid]::NewGuid().ToString('N'))
$folder = Join-Path $stage 'antigravity-chat-manager'
New-Item -ItemType Directory -Path $folder -Force | Out-Null
try {
    foreach ($file in $files) {
        $target = Join-Path $folder $file
        New-Item -ItemType Directory -Path (Split-Path -Parent $target) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $root $file) -Destination $target
    }
    Copy-Item -LiteralPath (Join-Path $root 'dist/native-sidecar.mjs') -Destination (Join-Path $folder 'sidecars/native/main.mjs')
    Compress-Archive -LiteralPath $folder -DestinationPath $archive
} finally {
    $actual = (Resolve-Path -LiteralPath $stage).ProviderPath
    if ((Split-Path -Parent $actual) -ne $output -or
        (Split-Path -Leaf $actual) -notmatch '^antigravity-chat-manager-stage-[a-z0-9]{32}$') {
        throw "Refusing to remove unexpected staging path: $actual"
    }
    Remove-Item -LiteralPath $actual -Recurse -Force
}
Get-FileHash -LiteralPath $archive -Algorithm SHA256
