import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { seedCatalog } from './fixture.mjs';

const userTemp = tmpdir();
const root = join(userTemp, 'AntigravityChatManager-Desktop-Lab');
const home = join(root, 'Home');
const electron = join(root, 'Electron');
const installed = join(home, '.gemini', 'config', 'plugins', 'antigravity-chat-manager');
const vendor = join(userTemp, 'AF-Preview-Desktop-Lab', 'Local', 'Programs', 'antigravity');
if (!existsSync(join(vendor, 'Antigravity.exe'))) throw Error('Isolated vendor copy required');
for (const folder of [home, electron, installed, join(root, 'Local'), join(root, 'Roaming')])
  mkdirSync(folder, { recursive: true });
if (!existsSync(join(home, '.gemini', 'antigravity', 'conversation_summaries.db'))) seedCatalog(home).db.close();
const files = ['plugin.json', 'mcp_config.json', 'assets/logo.svg', 'dist/server.cjs', 'dist/index.html'];
for (const file of files) cpSync(resolve(file), join(installed, file));
const storage = join(electron, 'app_storage.json');
if (!existsSync(storage)) writeFileSync(storage, JSON.stringify({ 'ide-install-wizard-shown': true }));
if (process.argv.includes('--prepare-only')) {
  console.log(root);
} else {
  const env = { ...process.env, USERPROFILE: home, HOME: home, HOMEDRIVE: resolve(home).slice(0, 2),
    HOMEPATH: resolve(home).slice(2), APPDATA: join(root, 'Roaming'), LOCALAPPDATA: join(root, 'Local'),
    TMP: root, TEMP: root };
  for (const name of ['http_proxy', 'https_proxy', 'all_proxy', 'grpc_proxy']) {
    env[name] = env[name.toUpperCase()] = 'http://127.0.0.1:9';
  }
  env.NO_PROXY = env.no_proxy = 'localhost,127.0.0.1,::1';
  for (const key of ['GOOGLE_APPLICATION_CREDENTIALS', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_CLOUD_PROJECT', 'CLOUDSDK_CONFIG'])
    delete env[key];
  const child = spawn(join(vendor, 'Antigravity.exe'), ['--user-data-dir=' + electron,
    '--proxy-server=http://127.0.0.1:9', '--disable-background-networking'],
  { cwd: vendor, env, detached: true, stdio: 'ignore' });
  child.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
  child.on('spawn', () => { console.log(child.pid); child.unref(); });
}
