import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';

await mkdir('dist', { recursive: true });
const [app, template, css, server, sidecar, localizeCli] = await Promise.all([
  build({ entryPoints: ['src/app.mjs'], bundle: true, write: false, minify: true, metafile: true,
    format: 'iife', target: 'chrome120', legalComments: 'eof' }),
  readFile('src/index.html', 'utf8'),
  readFile('src/style.css', 'utf8'),
  build({ entryPoints: ['src/server.mjs'], bundle: true, outfile: 'dist/server.cjs',
    platform: 'node', format: 'cjs', target: 'node22', minify: true, legalComments: 'eof', metafile: true }),
  build({ entryPoints: ['src/native-sidecar.mjs'], bundle: true, outfile: 'dist/native-sidecar.mjs',
    platform: 'node', format: 'esm', external: ['sidecar_sdk'], target: 'node22',
    minify: true, legalComments: 'eof', metafile: true }),
  build({ entryPoints: ['src/localize-cli.mjs'], bundle: true, outfile: 'dist/localize-cli.cjs',
    platform: 'node', format: 'cjs', target: 'node22', minify: true, legalComments: 'eof', metafile: true }),
]);
const js = app.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script');
await Promise.all([
  writeFile('dist/index.html', template.replace('<!-- HOST_PRELOAD -->', '')
    .replace('/* APP_CSS */', () => css).replace('/* APP_JS */', () => js)),
  writeFile('dist/native.html', template
    .replace('<html lang="zh-CN">', '<html lang="zh-CN" data-host="sidecar">')
    .replace('<!-- HOST_PRELOAD -->', '<script src="/preload.js"></script>')
    .replace('<style>/* APP_CSS */</style>', '<link rel="stylesheet" href="/panel.css">')
    .replace('<script>/* APP_JS */</script>', '<script src="/panel.js" defer></script>')),
  writeFile('dist/native-ui.js', app.outputFiles[0].text),
  writeFile('dist/native.css', css),
]);

const roots = new Set();
for (const result of [app, server, sidecar, localizeCli]) {
  for (const output of Object.values(result.metafile.outputs)) {
    for (const [input, value] of Object.entries(output.inputs)) {
      if (!value.bytesInOutput) continue;
      const parts = input.split('/');
      const base = parts.lastIndexOf('node_modules');
      if (base >= 0) roots.add(parts.slice(0, base + (parts[base + 1].startsWith('@') ? 3 : 2)).join('/'));
    }
  }
}
const licenses = [];
for (const root of [...roots].sort()) {
  const { name, version, license, author } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const files = (await readdir(root)).filter((file) => /^(licen[cs]e|copying|notice)([._-]|$)/i.test(file));
  let notices = await Promise.all(files.map((file) => readFile(join(root, file), 'utf8')));
  if (!notices.length) {
    const readme = (await readdir(root)).find((name) => /^readme([._-]|$)/i.test(name));
    const source = readme ? await readFile(join(root, readme), 'utf8') : '';
    const mit = source.match(/Permission is hereby granted, free of charge[\s\S]*?OTHER DEALINGS IN THE SOFTWARE\./i);
    if (!mit) throw Error('Missing license text for ' + name);
    const byline = source.slice(0, mit.index).split('\n').reverse().find((line) => /copyright/i.test(line));
    notices = [[byline || (typeof author === 'string' ? author : author?.name) || '', mit[0]].join('\n\n')];
  }
  licenses.push([name + '@' + version + ' (' + license + ')', ...notices].join('\n\n'));
}
licenses.push([
  'Antigravity-Chinese-Localization (Optional Upstream Chinese UI Patch, MIT)',
  'Repository: https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization',
  'Copyright (c) 2026 aabbWei\nCopyright (c) 2026 antigravity-cn-community contributors',
  'Optional runtime integration fetches official upstream releases directly from GitHub with SHA256 verification; no upstream binaries are bundled in this package.',
].join('\n\n'));
await writeFile('dist/THIRD-PARTY-NOTICES.txt', licenses.join('\n\n----------------------------------------\n\n') + '\n');
