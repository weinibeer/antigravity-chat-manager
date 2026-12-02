import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { readCatalog } from '../src/catalog.mjs';
import { openStore } from '../src/store.mjs';
import { evidence, seedCatalog, ids, titles } from './fixture.mjs';

function make(t, wal = false) {
  const temp = mkdtempSync(join(tmpdir(), 'conversation-tree-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const { db, file } = seedCatalog(temp, wal);
  return { temp, db, file, data: join(temp, 'metadata'), catalog: () => readCatalog(temp) };
}

test('active WAL supplies titles without changing the source files or exposing other columns', (t) => {
  const { db, file, catalog } = make(t, true);
  try {
    const hash = () => ['', '-wal', '-shm'].map((suffix) =>
      createHash('sha256').update(readFileSync(file + suffix)).digest('hex'));
    const before = hash();
    assert.deepEqual(catalog().rows.map((row) => row.title), titles);
    assert.ok(!JSON.stringify(catalog()).includes('never read this field'));
    assert.deepEqual(hash(), before);
  } finally { db.close(); }
});

test('desktop entries with history remain searchable by ID even before a title is stored', (t) => {
  const { db, file, catalog } = make(t);
  const empty = '55555555-5555-4555-8555-555555555555';
  const blank = '66666666-6666-4666-8666-666666666666';
  const insert = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, 9, ?, ?)');
  insert.run(empty, '', 'untitled-project', 'private first message', 2);
  insert.run(blank, ' \t', 'untitled-project', 'private first message', 1);
  insert.run('77777777-7777-4777-8777-777777777777', null, 'untitled-project', 'private first message', 3);
  insert.run('88888888-8888-4888-8888-888888888888', ' \t', 'untitled-project', 'draft', 0);
  insert.run('99999999-9999-4999-8999-999999999999', '', 'default-cli-project', 'CLI chat', 5);
  db.close();
  const before = readFileSync(file);
  const actual = catalog();
  assert.equal(actual.status, 'ready');
  assert.deepEqual(actual.rows.filter(({ project }) => project === 'untitled-project').map(({ title }) => title).sort(),
    ['未命名会话 (55555555)', '未命名会话 (66666666)', '未命名会话 (77777777)']);
  assert.equal(actual.rows.find(({ id }) => id === empty).projectName, 'untitled-project');
  assert.equal(actual.rows.length, titles.length + 3);
  assert.ok(!JSON.stringify(actual).includes('private first message'));
  assert.deepEqual(readFileSync(file), before);
});

test('older summary schemas without step counts still expose named entries', (t) => {
  const { db, catalog, temp } = make(t);
  db.exec('ALTER TABLE conversation_summaries DROP COLUMN step_count');
  db.close();
  assert.deepEqual(catalog().rows.map(({ title }) => title), titles);
  assert.deepEqual(readCatalog(temp, true), catalog());
});

test('native catalogue includes steps without affecting the main tree response', (t) => {
  const { db, catalog, temp, file } = make(t);
  db.prepare('UPDATE conversation_summaries SET step_count=? WHERE conversation_id=?').run(17, ids[0]);
  db.prepare('UPDATE conversation_summaries SET step_count=? WHERE conversation_id=?').run(0, ids[1]);
  db.close();
  const bytes = readFileSync(file);
  const native = readCatalog(temp, true);
  assert.equal(native.status, 'ready');
  assert.deepEqual(native.rows.map(({ steps }) => steps), [17, undefined, 2, 2]);
  assert.ok(catalog().rows.every((row) => !Object.hasOwn(row, 'steps')));
  assert.deepEqual(readFileSync(file), bytes);
});

test('three-level lineage persists, refuses cycles and cross-project links, and protects concurrent notes', (t) => {
  const { db, data, catalog } = make(t);
  db.close();
  let store = openStore(data, catalog);
  try {
    store.modify({ id: ids[1], revision: 0, parent: ids[0] });
    store.modify({ id: ids[2], revision: 0, parent: ids[1] });
    store.modify({ id: ids[2], revision: 1, notes: { goal: 'verify', outcome: '86 runs', artifact: '', status: 'validated' } });
    assert.throws(() => store.modify({ id: ids[0], revision: 0, parent: ids[2] }), /cycle/);
    assert.throws(() => store.modify({ id: ids[2], revision: 2, parent: ids[3] }), /different_project/);
    assert.throws(() => store.modify({ id: ids[2], revision: 1, parent: null }), /stale/);
  } finally { store.close(); }
  store = openStore(data, catalog);
  try {
    const actual = store.state().rows.find((branch) => branch.id === ids[2]);
    assert.equal(actual.parent, ids[1]);
    assert.equal(actual.outcome, '86 runs');
    assert.equal(actual.origin, 'manual');
  } finally { store.close(); }
});

test('catalog removal preserves recorded lineage and allows editing notes without relinking', (t) => {
  const { db, data, file, catalog } = make(t);
  db.close();
  const store = openStore(data, catalog);
  try {
    store.modify({ id: ids[1], revision: 0, parent: ids[0] });
    rmSync(file);
    assert.equal(store.state().status, 'missing');
    assert.equal(store.state().rows.find((x) => x.id === ids[1]).parent, ids[0]);
    store.modify({ id: ids[1], revision: 1, notes: { goal: '', outcome: 'kept', artifact: '', status: 'paused' } });
    assert.equal(store.state().rows.find((x) => x.id === ids[1]).outcome, 'kept');
  } finally { store.close(); }
});

test('bundled MCP server uses one project entry and refuses private data to non-UI clients', async (t) => {
  const { db, temp, data } = make(t);
  db.close();
  async function connect(ui) {
    const capabilities = ui ? { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } : {};
    const client = new Client({ name: 'fixture', version: '1.0.0' }, { capabilities });
    const transport = new StdioClientTransport({ command: process.execPath, args: [resolve('dist/server.cjs')],
      env: { ...process.env, PLUGIN_DATA: data, USERPROFILE: temp, HOME: temp }, stderr: 'ignore' });
    await client.connect(transport);
    return client;
  }
  let client = await connect(false);
  try {
    const denied = await client.callTool({ name: 'tree_state' });
    assert.equal(denied.structuredContent.code, 'desktop_required');
    assert.ok(!JSON.stringify(denied).includes(titles[0]));
    for (const [name, args] of [
      ['tree_backup', { project: 'synthetic-bridge' }],
      ['tree_restore_preview', { project: 'synthetic-bridge', backup: '{}' }],
      ['tree_restore_apply', { project: 'synthetic-bridge', backup: '{}', token: 'a'.repeat(64) }],
      ['tree_fork_preview', { evidence }],
      ['tree_fork_register', { evidence, token: 'a'.repeat(64) }],
      ['tree_report_preview', { project: 'synthetic-bridge', options: { includeNames: false } }],
      ['tree_report_save', { project: 'synthetic-bridge', options: { includeNames: false }, token: 'a'.repeat(64) }],
      ['tree_bulk_preview', { bulk: { project: evidence.project, ids: [ids[0]], target: 'paused' } }],
      ['tree_bulk_apply', { bulk: { project: evidence.project, ids: [ids[0]], target: 'paused' }, token: 'a'.repeat(64) }],
      ['tree_bulk_undo_preview', { project: evidence.project }],
      ['tree_bulk_undo_apply', { project: evidence.project, token: 'a'.repeat(64) }],
    ]) {
      const blocked = await client.callTool({ name, arguments: args });
      assert.equal(blocked.structuredContent.code, 'desktop_required');
    }
  } finally { await client.close(); }
  client = await connect(true);
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.flatMap((tool) =>
      tool._meta['com.google.antigravity/ui']?.entrypoints.map((entry) => entry.type) ?? []), ['global']);
    const ui = await client.readResource({ uri: 'ui://antigravity-chat-manager/index.html' });
    assert.match(ui.contents[0].text, /<title>Antigravity Chat Manager<\/title>/);
    const opened = await client.callTool({ name: 'open_tree_project' });
    assert.ok(!JSON.stringify(opened).includes(titles[0]));
    const state = await client.callTool({ name: 'tree_state' });
    assert.notEqual(state.isError, true, JSON.stringify(state));
    assert.deepEqual(state.structuredContent.rows.map((node) => node.title), titles);
    const update = await client.callTool({ name: 'tree_update', arguments: { id: ids[1], revision: 0, parent: ids[0] } });
    assert.equal(update.structuredContent.rows.find((row) => row.id === ids[1]).parent, ids[0]);
  } finally { await client.close(); }
});
