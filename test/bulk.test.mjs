import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { readCatalog } from '../src/catalog.mjs';
import { openStore } from '../src/store.mjs';
import { bulkStatusPlan } from '../src/bulk-status.mjs';
import { BULK_LIMIT } from '../src/review.mjs';
import { ids, projects, seedCatalog } from './fixture.mjs';

const notes = (status = 'exploring', outcome = '') => ({
  status, goal: 'local goal', outcome, artifact: 'local artifact',
});
const request = (items, target = 'adopted') => ({ project: projects[0], ids: items, target });
const records = (store) => new Map(store.state().rows.map((row) => [row.id, row]));
const apply = (store, input) => store.applyBulkStatus(input, store.previewBulkStatus(input).token);

function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'conversation-tree-bulk-'));
  const { db, file } = seedCatalog(home);
  db.close();
  const path = join(home, 'plugin');
  const open = () => openStore(path, () => readCatalog(home));
  const store = open();
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }); });
  return { store, open, file, dbFile: join(path, 'tree-v1.db') };
}

test('bulk preview is read-only; commit updates only changed statuses, and persists across store reopen', (t) => {
  const { store, open, file, dbFile } = setup(t);
  store.modify({ id: ids[1], revision: 0, parent: ids[0], notes: notes() });
  store.modify({ id: ids[2], revision: 0, notes: notes('adopted', 'existing outcome') });
  const before = records(store);
  const native = readFileSync(file);
  const plugin = readFileSync(dbFile);
  const input = request(ids.slice(0, 3));
  const plan = store.previewBulkStatus(input);
  assert.deepEqual(plan.counts, { change: 2, same: 1, missing: 2 });
  assert.deepEqual(plan.items.map(({ id, from, change, missing }) => [id, from, change, missing]),
    [[ids[0], 'undecided', true, true], [ids[1], 'exploring', true, true], [ids[2], 'adopted', false, false]]);
  assert.ok(!JSON.stringify(plan).includes('local goal'));
  assert.deepEqual(readFileSync(dbFile), plugin);
  assert.deepEqual(store.applyBulkStatus(input, plan.token), plan.counts);
  assert.throws(() => store.applyBulkStatus(input, plan.token), /bulk_stale/);
  const afterPlan = store.previewBulkStatus(input);
  assert.equal(afterPlan.counts.change, 0);
  assert.throws(() => store.applyBulkStatus(input, afterPlan.token), /bulk_empty/);
  const reopened = open();
  try {
    const after = records(reopened);
    for (const id of ids.slice(0, 2)) {
      const original = before.get(id);
      assert.deepEqual(after.get(id), { ...original, status: 'adopted', revision: original.revision + 1 });
    }
    for (const id of ids.slice(2)) assert.deepEqual(after.get(id), before.get(id));
  } finally { reopened.close(); }
  assert.deepEqual(readFileSync(file), native);
});

test('batch refuses duplicates, wrong scope and unavailable catalogue without partial edits', (t) => {
  const { store, file, dbFile } = setup(t);
  store.modify({ id: ids[1], revision: 0, parent: ids[0], notes: notes() });
  store.modify({ id: ids[3], revision: 0, notes: notes() });
  const digestBefore = readFileSync(dbFile);
  assert.throws(() => store.previewBulkStatus(request([ids[1], ids[1]])), /bulk_input/);
  assert.throws(() => store.previewBulkStatus(request([ids[1], ids[2]])), /bulk_unavailable/);
  assert.throws(() => store.previewBulkStatus(request([ids[1], ids[3]])), /bulk_unavailable/);
  const input = request([ids[0], ids[1]]);
  const plan = store.previewBulkStatus(input);
  const native = new DatabaseSync(file);
  try {
    native.prepare('UPDATE conversation_summaries SET project_id=? WHERE conversation_id=?').run(projects[1], ids[1]);
  }
  finally { native.close(); }
  assert.throws(() => store.applyBulkStatus(input, plan.token), /bulk_unavailable/);
  rmSync(file);
  assert.throws(() => store.applyBulkStatus(input, plan.token), /bulk_catalog/);
  assert.deepEqual(readFileSync(dbFile), digestBefore);
});

test('batch cap accepts exactly 100 unique reviewed records and rejects 101 without truncation', () => {
  const rows = Array.from({ length: BULK_LIMIT + 1 }, (_, i) => ({
    id: '11111111-1111-4111-8111-' + String(i).padStart(12, '0'), project: projects[0],
    revision: 1, available: true, title: 'fixture', ...notes(),
  }));
  const state = { status: 'ready', rows };
  const allIds = rows.map(({ id }) => id);
  assert.equal(bulkStatusPlan(state, request(allIds.slice(1))).preview.counts.change, BULK_LIMIT);
  assert.throws(() => bulkStatusPlan(state, request(allIds)), /bulk_input/);
});

test('changed revision or target invalidates the entire save, even for a row initially at the target', (t) => {
  const { store, open } = setup(t);
  store.modify({ id: ids[0], revision: 0, notes: notes() });
  store.modify({ id: ids[1], revision: 0, notes: notes('adopted') });
  const input = request([ids[0], ids[1]]);
  const plan = store.previewBulkStatus(input);
  assert.throws(() => store.applyBulkStatus({ ...input, target: 'paused' }, plan.token), /bulk_stale/);
  const other = open();
  try { other.modify({ id: ids[1], revision: 1, notes: notes('adopted', 'written after preview') }); }
  finally { other.close(); }
  assert.throws(() => store.applyBulkStatus(input, plan.token), /bulk_stale/);
  assert.equal(records(store).get(ids[0]).status, 'exploring');
  assert.equal(records(store).get(ids[1]).outcome, 'written after preview');
});

test('failure on the second update rolls back the first and allows retry', (t) => {
  const { store, dbFile } = setup(t);
  for (const id of ids.slice(0, 2)) store.modify({ id, revision: 0, notes: notes() });
  const input = request([ids[0], ids[1]], 'paused');
  const plan = store.previewBulkStatus(input);
  const before = records(store);
  const editor = new DatabaseSync(dbFile);
  try {
    editor.exec(`CREATE TRIGGER fail_second BEFORE UPDATE OF status ON branch
      WHEN NEW.id = '${ids[1]}' BEGIN SELECT RAISE(ABORT, 'synthetic update failure'); END;`);
    assert.throws(() => store.applyBulkStatus(input, plan.token), /synthetic update failure/);
    assert.deepEqual(records(store), before);
    editor.exec('DROP TRIGGER fail_second');
  } finally { editor.close(); }
  assert.deepEqual(store.applyBulkStatus(input, plan.token), { change: 2, same: 0, missing: 0 });
});

test('undo survives reopen, previews without writes and restores only actual status changes once', (t) => {
  const { store, open, file, dbFile } = setup(t);
  const project = projects[0];
  assert.deepEqual(store.previewUndoStatus(project), { status: 'empty' });
  store.modify({ id: ids[1], revision: 0, parent: ids[0], notes: notes('exploring', 'keep outcome') });
  store.modify({ id: ids[2], revision: 0, notes: notes('adopted') });
  const before = records(store);
  const native = readFileSync(file);
  const input = request(ids.slice(0, 3));
  assert.deepEqual(apply(store, input), { change: 2, same: 1, missing: 1 });
  assert.throws(() => apply(store, input), /bulk_empty/);
  const reopened = open();
  try {
    const plugin = readFileSync(dbFile);
    const plan = reopened.previewUndoStatus(project);
    assert.equal(plan.status, 'ready');
    assert.equal(new Date(plan.appliedAt).toISOString(), plan.appliedAt);
    assert.deepEqual(plan.items.map(({ id, from, to, conflict }) => [id, from, to, conflict]), [
      [ids[0], 'adopted', 'undecided', null], [ids[1], 'adopted', 'exploring', null],
    ]);
    assert.ok(!JSON.stringify(plan).includes('keep outcome'));
    assert.deepEqual(readFileSync(dbFile), plugin);
    assert.deepEqual(reopened.applyUndoStatus(project, plan.token), { restored: 2 });
    assert.deepEqual(reopened.previewUndoStatus(project), { status: 'empty' });
    assert.throws(() => reopened.applyUndoStatus(project, plan.token), /undo_stale/);
    const after = records(reopened);
    for (const id of ids.slice(0, 2)) {
      const original = before.get(id);
      assert.deepEqual(after.get(id), { ...original, revision: original.revision + 2 });
    }
    for (const id of ids.slice(2)) assert.deepEqual(after.get(id), before.get(id));
  } finally { reopened.close(); }
  assert.deepEqual(readFileSync(file), native);
});

test('projects keep separate receipts; replacing one never brings back its older operation', (t) => {
  const { store } = setup(t);
  store.modify({ id: ids[1], revision: 0, parent: ids[0] });
  store.modify({ id: ids[3], revision: 0, notes: notes('exploring') });
  apply(store, request([ids[0]]));
  const first = store.previewUndoStatus(projects[0]);
  apply(store, { project: projects[1], ids: [ids[3]], target: 'validated' });
  const other = store.previewUndoStatus(projects[1]);
  apply(store, request([ids[1]], 'paused'));
  const second = store.previewUndoStatus(projects[0]);
  assert.notEqual(second.token, first.token);
  assert.deepEqual(store.previewUndoStatus(projects[1]), other);
  assert.throws(() => store.applyUndoStatus(projects[0], first.token), /undo_stale/);
  assert.throws(() => store.applyUndoStatus(projects[1], second.token), /undo_stale/);
  assert.deepEqual(store.applyUndoStatus(projects[0], second.token), { restored: 1 });
  assert.deepEqual(store.previewUndoStatus(projects[0]), { status: 'empty' });
  assert.equal(records(store).get(ids[0]).status, 'adopted');
  assert.equal(records(store).get(ids[1]).status, 'undecided');
  assert.equal(records(store).get(ids[3]).status, 'validated');
  assert.deepEqual(store.applyUndoStatus(projects[1], other.token), { restored: 1 });
});

test('opening a pre-undo database preserves its saved states without fabricating undo history', (t) => {
  const { store, open, dbFile } = setup(t);
  const project = projects[0];
  store.modify({ id: ids[0], revision: 0, notes: notes('adopted', 'existing outcome') });
  const before = records(store);
  const editor = new DatabaseSync(dbFile);
  try { editor.exec('DROP TABLE bulk_status_undo'); }
  finally { editor.close(); }
  const reopened = open();
  try {
    assert.deepEqual(records(reopened), before);
    assert.deepEqual(reopened.previewUndoStatus(project), { status: 'empty' });
    apply(reopened, request([ids[0]], 'paused'));
    const plan = reopened.previewUndoStatus(project);
    assert.deepEqual(reopened.applyUndoStatus(project, plan.token), { restored: 1 });
    assert.equal(records(reopened).get(ids[0]).status, 'adopted');
  } finally { reopened.close(); }
});

test('a later notes edit, move or missing conversation blocks the whole undo', (t) => {
  const { store, open, file, dbFile } = setup(t);
  const project = projects[0];
  for (const id of ids.slice(0, 3)) store.modify({ id, revision: 0, notes: notes() });
  apply(store, request(ids.slice(0, 3), 'paused'));
  const first = store.previewUndoStatus(project);
  const other = open();
  try { other.modify({ id: ids[0], revision: 2, notes: notes('paused', 'edited after preview') }); }
  finally { other.close(); }
  const before = records(store);
  assert.throws(() => store.applyUndoStatus(project, first.token), /undo_conflict/);
  assert.deepEqual(records(store), before);
  assert.equal(store.previewUndoStatus(project).conflicts, 1);
  const native = new DatabaseSync(file);
  try {
    native.prepare('UPDATE conversation_summaries SET project_id=? WHERE conversation_id=?').run(projects[1], ids[1]);
    native.prepare('DELETE FROM conversation_summaries WHERE conversation_id=?').run(ids[2]);
  } finally { native.close(); }
  const plugin = readFileSync(dbFile);
  const plan = store.previewUndoStatus(project);
  assert.equal(plan.conflicts, 3);
  assert.deepEqual(plan.items.map(({ conflict }) => conflict), ['edited', 'moved', 'unavailable']);
  assert.throws(() => store.applyUndoStatus(project, plan.token), /undo_conflict/);
  rmSync(file);
  assert.throws(() => store.applyUndoStatus(project, plan.token), /undo_catalog/);
  assert.deepEqual(readFileSync(dbFile), plugin);
});

test('receipt-write and receipt-consume failures roll back their corresponding status updates', (t) => {
  const { store, dbFile } = setup(t);
  const project = projects[0];
  store.modify({ id: ids[1], revision: 0, parent: ids[0] });
  apply(store, request(ids.slice(0, 2)));
  const initial = records(store);
  const plan = store.previewUndoStatus(project);
  const editor = new DatabaseSync(dbFile);
  try {
    editor.exec(`CREATE TRIGGER fail_record BEFORE UPDATE ON bulk_status_undo
      BEGIN SELECT RAISE(ABORT, 'synthetic receipt write failure'); END;`);
    assert.throws(() => apply(store, request(ids.slice(0, 2), 'paused')), /synthetic receipt write failure/);
    assert.deepEqual(records(store), initial);
    assert.deepEqual(store.previewUndoStatus(project), plan);
    editor.exec('DROP TRIGGER fail_record');
    editor.exec(`CREATE TRIGGER fail_consume BEFORE DELETE ON bulk_status_undo
      BEGIN SELECT RAISE(ABORT, 'synthetic receipt consume failure'); END;`);
    assert.throws(() => store.applyUndoStatus(project, plan.token), /synthetic receipt consume failure/);
    assert.deepEqual(records(store), initial);
    assert.deepEqual(store.previewUndoStatus(project), plan);
    editor.exec('DROP TRIGGER fail_consume');
  } finally { editor.close(); }
  assert.deepEqual(store.applyUndoStatus(project, plan.token), { restored: 2 });
});

const interruptTransaction = async (mode, home, path, input, token) => {
  const script = `
    import { DatabaseSync } from 'node:sqlite';
    import { writeSync } from 'node:fs';
    import { readCatalog } from ${JSON.stringify(new URL('../src/catalog.mjs', import.meta.url).href)};
    import { openStore } from ${JSON.stringify(new URL('../src/store.mjs', import.meta.url).href)};
    const [mode, home, path, input, token] = JSON.parse(process.argv[1]);
    const prepare = DatabaseSync.prototype.prepare;
    const stopAfter = mode === 'apply' ? 'INSERT INTO bulk_status_undo' : 'DELETE FROM bulk_status_undo';
    DatabaseSync.prototype.prepare = function (sql) {
      const statement = prepare.call(this, sql);
      if (sql.startsWith(stopAfter)) {
        const run = statement.run.bind(statement);
        statement.run = (...args) => {
          if (run(...args).changes !== 1) throw new Error('unexpected receipt write result');
          writeSync(1, 'before-commit');
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
        };
      }
      return statement;
    };
    const store = openStore(path, () => readCatalog(home));
    if (mode === 'apply') store.applyBulkStatus(input, token);
    else store.applyUndoStatus(input.project, token);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, JSON.stringify([mode, home, path, input, token])],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = once(child, 'close');
  let stderr = '', reached = '';
  const guard = setTimeout(() => child.kill('SIGKILL'), 5000);
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.stdout.on('data', (chunk) => {
    reached += chunk;
    if (reached === 'before-commit') child.kill('SIGKILL');
  });
  try {
    const [code, signal] = await closed;
    assert.equal(reached, 'before-commit', stderr);
    assert.equal(code, null, stderr);
    assert.equal(signal, 'SIGKILL', stderr);
  } finally { clearTimeout(guard); }
};

test('a killed writer restores the previous batch and receipt during database reopen', async (t) => {
  const { store, open, file, dbFile } = setup(t);
  const project = projects[0];
  store.modify({ id: ids[1], revision: 0, parent: ids[0] });
  apply(store, request(ids.slice(0, 2)));
  const before = records(store);
  const native = readFileSync(file);
  const undo = store.previewUndoStatus(project);
  const input = request(ids.slice(0, 2), 'paused');
  const path = dirname(dbFile), home = dirname(path);
  await interruptTransaction('apply', home, path, input, store.previewBulkStatus(input).token);
  const reopenApply = open();
  try {
    assert.deepEqual(records(reopenApply), before);
    assert.deepEqual(reopenApply.previewUndoStatus(project), undo);
  } finally { reopenApply.close(); }
  await interruptTransaction('undo', home, path, input, undo.token);
  const reopenUndo = open();
  try {
    assert.deepEqual(records(reopenUndo), before);
    assert.deepEqual(reopenUndo.previewUndoStatus(project), undo);
    assert.deepEqual(reopenUndo.applyUndoStatus(project, undo.token), { restored: 2 });
    assert.deepEqual(reopenUndo.previewUndoStatus(project), { status: 'empty' });
  } finally { reopenUndo.close(); }
  assert.deepEqual(readFileSync(file), native);
});
