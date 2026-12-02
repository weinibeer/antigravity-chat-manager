import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readCatalog } from '../src/catalog.mjs';
import { openStore } from '../src/store.mjs';
import { ids, projects, seedCatalog } from './fixture.mjs';

const project = projects[0];
const notes = { goal: '研究目标', status: 'validated', outcome: '复核完成', artifact: 'report.md' };
const entry = (id, parent, fields = {}) =>
  ({ id, parent, goal: '', status: 'undecided', outcome: '', artifact: '', ...fields });
const backup = (records, overrides = {}) =>
  JSON.stringify({ format: 'antigravity-chat-manager-project', version: 1, project, records, ...overrides });
const counts = (add, same, conflict, unavailable) => ({ add, same, conflict, unavailable });
const node = (store, id) => store.state().rows.find((row) => row.id === id);
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'conversation-tree-backup-'));
  const { db, file } = seedCatalog(home);
  db.close();
  const stores = new Set();
  t.after(() => {
    for (const x of stores) x.close();
    rmSync(home, { recursive: true, force: true });
  });
  const data = (key = 'source') => join(home, key);
  const open = (key) => {
    const store = openStore(data(key), () => readCatalog(home));
    stores.add(store);
    return store;
  };
  return { file, data, open, close(store) { stores.delete(store); store.close(); } };
}

test('project backup exports only local records; fresh restore persists after reopening without a source change', (t) => {
  const { file, data, open, close } = setup(t);
  const original = readFileSync(file);
  const source = open();
  assert.throws(() => source.projectBackup(project), /backup_empty/);
  source.modify({ id: ids[1], revision: 0, parent: ids[0] });
  source.modify({ id: ids[2], revision: 0, parent: ids[1], notes });
  source.modify({ id: ids[3], revision: 0, notes: { ...notes, outcome: 'other project' } });
  const { count, file: saved, raw } = source.projectBackup(project);
  assert.equal(count, 2);
  assert.equal(dirname(saved), join(data(), 'backups'));
  assert.match(saved, /\.json$/);
  assert.deepEqual(readdirSync(dirname(saved)), [saved.split(/[\\/]/).at(-1)]);
  assert.equal(readFileSync(saved, 'utf8'), raw);
  assert.equal(JSON.parse(raw).records.length, 2);
  assert.doesNotMatch(raw, /other project|never read|projectName|title|revision|不可用/);
  const target = open('target');
  const plan = target.previewRestore(project, raw);
  assert.deepEqual(plan.counts, counts(2, 0, 0, 0));
  assert.equal(node(target, ids[2]).revision, 0);
  assert.deepEqual(target.restore(project, raw, plan.token), counts(2, 0, 0, 0));
  close(target);
  const reopened = open('target');
  assert.equal(node(reopened, ids[2]).parent, ids[1]);
  assert.equal(node(reopened, ids[2]).outcome, notes.outcome);
  assert.equal(node(reopened, ids[3]).revision, 0);
  assert.deepEqual(reopened.previewRestore(project, raw).counts, counts(0, 2, 0, 0));
  assert.deepEqual(readFileSync(file), original);
});

test('restore skips differences and unavailable endpoints; changes after preview require a new plan', (t) => {
  const { open } = setup(t);
  const target = open();
  const missing = '55555555-5555-4555-8555-555555555555';
  const raw = backup([entry(ids[0], null, notes), entry(ids[1], ids[0]), entry(ids[2], ids[3]), entry(missing, ids[0])]);
  const first = target.previewRestore(project, raw);
  assert.deepEqual(first.counts, counts(2, 0, 0, 2));
  target.modify({ id: ids[0], revision: 0, notes: { ...notes, outcome: 'newer local decision' } });
  assert.throws(() => target.restore(project, raw, first.token), /backup_stale/);
  assert.equal(node(target, ids[1]).parent, null);
  const second = target.previewRestore(project, raw);
  assert.deepEqual(second.counts, counts(1, 0, 1, 2));
  assert.deepEqual(target.restore(project, raw, second.token), counts(1, 0, 1, 2));
  assert.equal(node(target, ids[0]).outcome, 'newer local decision');
  assert.equal(node(target, ids[1]).parent, ids[0]);
  assert.equal(node(target, ids[2]).parent, null);
});

test('restore rejects malformed data, foreign projects, duplicate IDs, and merged cycles', (t) => {
  const { open } = setup(t);
  const target = open();
  const preview = (raw) => target.previewRestore(project, raw);
  assert.throws(() => preview('{'), /backup_format/);
  assert.throws(() => preview(backup([], { version: 2 })), /backup_version/);
  assert.throws(() => preview(backup([], { project: projects[1] })), /backup_project/);
  assert.throws(() => preview(backup([entry(ids[0], null, { title: 'NO' })])), /backup_format/);
  assert.throws(() => preview(backup([entry(ids[1], null), entry(ids[1], null)])), /backup_duplicate/);
  assert.throws(() => preview('测'.repeat(180000)), /backup_limit/);
  assert.throws(() => preview(backup([entry(ids[0], ids[1]), entry(ids[1], ids[0])])), /cycle/);
  target.modify({ id: ids[0], revision: 0, parent: ids[1] });
  assert.throws(() => preview(backup([entry(ids[1], ids[0])])), /cycle/);
  assert.equal(node(target, ids[1]).parent, null);
});

test('a write error on the second record rolls back the whole restore and permits retry', (t) => {
  const { data, open } = setup(t);
  const target = open();
  const raw = backup([entry(ids[1], ids[0]), entry(ids[2], ids[1], notes)]);
  const plan = target.previewRestore(project, raw);
  const injector = new DatabaseSync(join(data(), 'tree-v1.db'));
  try {
    injector.exec(`CREATE TRIGGER reject_update BEFORE UPDATE ON branch WHEN new.id = '${ids[2]}'
      BEGIN SELECT RAISE(ABORT, 'test write failure'); END;`);
    assert.throws(() => target.restore(project, raw, plan.token), /test write failure/);
    assert.equal(node(target, ids[1]).revision, 0);
    assert.equal(node(target, ids[2]).revision, 0);
    injector.exec('DROP TRIGGER reject_update');
    assert.deepEqual(target.restore(project, raw, plan.token), counts(2, 0, 0, 0));
  } finally { injector.close(); }
});
