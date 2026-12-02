import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { readCatalog } from '../src/catalog.mjs';
import { parseForkFiles, parseForkReceipt } from '../src/fork-evidence.mjs';
import { openStore } from '../src/store.mjs';
import { evidence, ids, projects, seedCatalog } from './fixture.mjs';

const notes = { goal: 'verify', outcome: 'preserve', status: 'validated', artifact: '' };
const receipt = { format: 'antigravity-fork-receipt', version: 1, source: ids[0], branch: ids[1], project: projects[0] };

function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'tree-fork-test-'));
  const { db, file } = seedCatalog(home);
  db.close();
  const data = join(home, 'plugin');
  let current;
  const catalog = () => current ?? readCatalog(home);
  let store;
  const reopen = () => {
    store?.close();
    store = openStore(data, catalog);
    return store;
  };
  t.after(() => {
    store?.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { sourceFile: file, pluginFile: join(data, 'tree-v1.db'), store: reopen(), reopen,
    setCatalog: (next) => { current = next; }, row: (id = ids[1]) => store.state().rows.find((row) => row.id === id) };
}

test('registration reads the independent tool file pair and extracts only linkage fields', () => {
  const manifest = JSON.stringify({ source: ids[0], branch: ids[1], project: projects[0],
    title: 'ignored title', target: 'ignored path', backup: 'ignored path', chunks: [] });
  const journal = (branch, state) => JSON.stringify({ branch, state, profile: 'ignored', artifacts: [], chunks: [] });
  assert.deepEqual(parseForkFiles('\uFEFF' + manifest, journal(ids[1], 'committed')), evidence);
  for (const state of ['pending', 'rolled-back'])
    assert.throws(() => parseForkFiles(manifest, journal(ids[1], state)), /fork_uncommitted/);
  assert.throws(() => parseForkFiles(manifest, journal(ids[2], 'committed')), /fork_mismatch/);
  assert.throws(() => parseForkFiles(manifest, journal(ids[1], 'invented')), /fork_format/);
  assert.throws(() => parseForkFiles('{', journal(ids[1], 'committed')), /fork_format/);
  assert.throws(() => parseForkFiles(manifest, 'null'), /fork_format/);
  const same = JSON.stringify({ source: ids[1], branch: ids[1], project: projects[0] });
  assert.throws(() => parseForkFiles(same, journal(ids[1], 'committed')), /fork_format/);
});

test('single receipts accept only versioned linkage fields and use the same registration flow', (t) => {
  const raw = JSON.stringify(receipt);
  assert.deepEqual(parseForkReceipt('\uFEFF' + raw), evidence);
  assert.throws(() => parseForkReceipt(JSON.stringify({ ...receipt, version: 2 })), /receipt_version/);
  for (const invalid of [null, '{}', '{', JSON.stringify({ ...receipt, profile: 'local-path' }),
    JSON.stringify({ ...receipt, branch: ids[0] }), JSON.stringify({ ...receipt, project: '../invalid' }),
    JSON.stringify({ ...receipt, state: 'pending' })]) {
    assert.throws(() => parseForkReceipt(invalid), /receipt_format/);
  }
  const { store, row } = setup(t);
  const compact = parseForkReceipt(raw);
  assert.equal(store.previewFork(compact).token, store.previewFork(evidence).token);
  assert.equal(store.registerFork(compact, store.previewFork(evidence).token).status, 'registered');
  assert.equal(row().parent, ids[0]);
});

test('registration is local, preserves notes, and does not replay after detachment and reopen', (t) => {
  const { sourceFile, store, reopen, row } = setup(t);
  const sourceBytes = readFileSync(sourceFile);
  store.modify({ id: ids[1], revision: 0, notes });
  const preview = store.previewFork(evidence);
  assert.equal(preview.status, 'ready');
  assert.equal(row().parent, null);
  assert.equal(row().revision, 1);
  assert.deepEqual(store.registerFork(evidence, preview.token), { status: 'registered', branch: ids[1] });
  assert.equal(row().outcome, notes.outcome);
  assert.equal(row().status, notes.status);
  assert.equal(row().origin, 'fork_receipt');
  assert.equal(row().parent, ids[0]);
  const next = reopen();
  assert.equal(row().parent, ids[0]);
  assert.equal(next.previewFork(evidence).status, 'same');
  assert.equal(next.registerFork(evidence, preview.token).status, 'same');
  assert.equal(row().revision, 2);
  next.modify({ id: ids[1], revision: 2, parent: null });
  const again = reopen();
  assert.equal(again.previewFork(evidence).status, 'processed');
  assert.equal(again.registerFork(evidence, preview.token).status, 'processed');
  assert.equal(row().parent, null);
  assert.equal(row().revision, 3);
  assert.deepEqual(readFileSync(sourceFile), sourceBytes);
});

test('registration rejects stale previews, project mismatch, conflicts, and cycles', (t) => {
  const { store, row, setCatalog } = setup(t);
  setCatalog({ status: 'busy', rows: [] });
  assert.throws(() => store.previewFork(evidence), /fork_catalog/);
  setCatalog({ status: 'ready', rows: [] });
  assert.throws(() => store.previewFork(evidence), /fork_missing/);
  setCatalog(undefined);
  assert.throws(() => store.previewFork({ ...evidence, source: ids[3] }), /fork_project/);
  assert.throws(() => store.registerFork({ ...evidence, journalState: 'pending' }, 'a'.repeat(64)), /fork_uncommitted/);
  assert.throws(() => store.previewFork({ ...evidence, branch: ids[2] }), /fork_mismatch/);
  const { token } = store.previewFork(evidence);
  store.modify({ id: ids[1], revision: 0, notes });
  assert.throws(() => store.registerFork(evidence, token), /fork_stale/);
  assert.equal(row().parent, null);
  store.modify({ id: ids[0], revision: 0, parent: ids[1] });
  assert.throws(() => store.previewFork(evidence), /cycle/);
  store.modify({ id: ids[1], revision: 1, parent: ids[2] });
  assert.throws(() => store.previewFork(evidence), /fork_conflict/);
  assert.equal(row().parent, ids[2]);
});

test('a failed ledger write rolls back the parent relation before retry', (t) => {
  const { pluginFile, store, row } = setup(t);
  const db = new DatabaseSync(pluginFile);
  try {
    db.exec(`CREATE TRIGGER interrupt_registration BEFORE INSERT ON fork_registration
      BEGIN SELECT RAISE(ABORT, 'synthetic interruption'); END;`);
    const { token } = store.previewFork(evidence);
    assert.throws(() => store.registerFork(evidence, token), /synthetic interruption/);
    assert.equal(row().parent, null);
    assert.equal(row().revision, 0);
    assert.equal(store.previewFork(evidence).token, token);
    db.exec('DROP TRIGGER interrupt_registration');
    assert.equal(store.registerFork(evidence, token).status, 'registered');
  } finally { db.close(); }
});
