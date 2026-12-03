import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8'));
const outDir = resolve(process.argv[2] ?? join(root, 'release'));
mkdirSync(outDir, { recursive: true });

const pluginZipName = `AntigravityChatManager-${manifest.version}-plugin.zip`;
const installerZipName = `AntigravityChatManager-${manifest.version}-installer.zip`;
const pluginZipPath = join(outDir, pluginZipName);
const installerZipPath = join(outDir, installerZipName);
rmSync(pluginZipPath, { force: true });
rmSync(installerZipPath, { force: true });

const pluginFiles = [
  'LICENSE',
  'README.md',
  'README.en.md',
  'README.ja.md',
  'plugin.json',
  'mcp_config.json',
  'assets/logo.svg',
  'scripts/check-runtime.cmd',
  'dist/index.html',
  'dist/server.cjs',
  'dist/localize-cli.cjs',
  'dist/THIRD-PARTY-NOTICES.txt',
  'dist/native-ui.js',
  'dist/native.html',
  'dist/native.css',
  'sidecars/native/sidecar.json',
];

const installerRootFiles = [
  ['scripts/INSTALL.bat', 'INSTALL.bat'],
  ['scripts/UNINSTALL.bat', 'UNINSTALL.bat'],
  ['scripts/install.ps1', 'install.ps1'],
  ['scripts/install.sh', 'install.sh'],
  ['scripts/uninstall.sh', 'uninstall.sh'],
  ['README.md', 'README.md'],
  ['README.en.md', 'README.en.md'],
  ['README.ja.md', 'README.ja.md'],
  ['LICENSE', 'LICENSE'],
];

function copyPluginTree(destFolder) {
  mkdirSync(destFolder, { recursive: true });
  for (const rel of pluginFiles) {
    const target = join(destFolder, rel);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, rel), target);
  }
  const sidecarEntry = join(destFolder, 'sidecars/native/main.mjs');
  mkdirSync(dirname(sidecarEntry), { recursive: true });
  copyFileSync(join(root, 'dist/native-sidecar.mjs'), sidecarEntry);
}

function zipFolder(cwd, itemName, destZip) {
  if (process.platform === 'win32') {
    const srcPath = join(cwd, itemName);
    execFileSync('powershell.exe', [
      '-NoProfile', '-Command',
      `Compress-Archive -LiteralPath '${srcPath.replace(/'/g, "''")}' -DestinationPath '${destZip.replace(/'/g, "''")}' -Force`,
    ], { stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-rq', destZip, itemName], { cwd, stdio: 'inherit' });
  }
}

const stage = join(outDir, '.stage-antigravity-chat-manager');
rmSync(stage, { recursive: true, force: true });

try {
  // 1. Standard minimal plugin ZIP (passes `agy plugin validate --strict`)
  const pluginStage = join(stage, 'plugin-only');
  copyPluginTree(join(pluginStage, 'antigravity-chat-manager'));
  zipFolder(pluginStage, 'antigravity-chat-manager', pluginZipPath);

  // 2. One-click Installer ZIP (Windows INSTALL.bat + macOS/Linux install.sh + antigravity-chat-manager/)
  const installerRootName = `AntigravityChatManager-${manifest.version}-Installer`;
  const installerStage = join(stage, 'installer');
  const installerDir = join(installerStage, installerRootName);
  copyPluginTree(join(installerDir, 'antigravity-chat-manager'));
  for (const [srcRel, dstRel] of installerRootFiles) {
    const dst = join(installerDir, dstRel);
    copyFileSync(join(root, srcRel), dst);
    if (dstRel.endsWith('.sh')) {
      try { chmodSync(dst, 0o755); } catch { /* ignore on Windows */ }
    }
  }
  zipFolder(installerStage, installerRootName, installerZipPath);
} finally {
  rmSync(stage, { recursive: true, force: true });
}

const sums = [
  [pluginZipName, createHash('sha256').update(readFileSync(pluginZipPath)).digest('hex')],
  [installerZipName, createHash('sha256').update(readFileSync(installerZipPath)).digest('hex')],
];
writeFileSync(join(outDir, 'SHA256SUMS.txt'), sums.map(([n, h]) => `${h}  ${n}`).join('\n') + '\n', 'utf8');
for (const [name, hash] of sums) {
  console.log(`Packaged: ${join(outDir, name)}`);
  console.log(`SHA256:   ${hash}`);
}
