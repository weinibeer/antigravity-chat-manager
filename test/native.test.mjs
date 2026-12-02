import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readCatalog } from '../src/catalog.mjs';
import { nativeHistory, readLocalTranscript } from '../src/native-history.mjs';
import { deliverNativeForks, openNativeJournal } from '../src/native-journal.mjs';
import { configuredProjects, planProjectTransfer } from '../src/project-transfer.mjs';
import { openStore } from '../src/store.mjs';
import { compareTranscript, contextDraft } from '../src/transcript.mjs';
import { ids, projects, seedCatalog } from './fixture.mjs';

function isolated(t) {
  const root = mkdtempSync(join(tmpdir(), 'conversation-tree-native-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function trace(home, id, steps) {
  const path = join(home, '.gemini', 'antigravity', 'brain', id, '.system_generated', 'logs');
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'transcript.jsonl'), steps.map((step) => JSON.stringify(step)).join('\n'));
}
const user = (step_index, content) => ({ step_index, type: 'USER_INPUT', source: 'USER_EXPLICIT', content });
const reply = (step_index, content) => ({ step_index, type: 'PLANNER_RESPONSE', status: 'DONE', content });

test('native history locates the same exact cutoff after one turn and before the next user message', (t) => {
  const home = isolated(t);
  const steps = [user(1, 'before cutoff'), reply(2, 'first response'), { type: 'TOOL', step_index: 3 },
    { type: 'SYSTEM', step_index: 4 }, user(5, 'after cutoff'), reply(7, 'second response')];
  trace(home, ids[0], steps);
  const { latest, stops, revision } = nativeHistory(home, { id: ids[0], steps: 8 });
  assert.equal(latest, 7);
  assert.deepEqual(stops, [{ label: 1, excerpt: 'first response', step: 4, nextTurn: 2, nextExcerpt: 'after cutoff' }]);
  assert.equal(revision.length, 64);
  assert.throws(() => nativeHistory(home, { id: ids[0], steps: 7 }), /history_busy/);
  assert.throws(() => readLocalTranscript(home, '..'), /history_missing/);
  trace(home, ids[0], [...steps, { type: 'SUBAGENT', step_index: 8 }]);
  assert.equal(nativeHistory(home, { id: ids[0], steps: 9 }).latest, null);
  assert.notEqual(nativeHistory(home, { id: ids[0], steps: 9 }).revision, revision);

  // Historical background-task GENERIC steps remain status='RUNNING' in Antigravity transcripts;
  // idle sessions must still be forkable while genuinely active/trailing RUNNING steps stay blocked.
  const withBgTask = [
    user(1, 'run slow command'),
    { step_index: 2, type: 'GENERIC', source: 'MODEL', status: 'RUNNING', content: 'Tool is running as a background task' },
    reply(3, 'background command finished'),
    user(4, 'next question'),
    reply(5, 'done'),
  ];
  trace(home, ids[1], withBgTask);
  const bgHist = nativeHistory(home, { id: ids[1], steps: 6, runStatus: 'CASCADE_RUN_STATUS_IDLE' });
  assert.equal(bgHist.latest, 5);
  assert.equal(bgHist.stops.length, 1);
  assert.throws(() => nativeHistory(home, { id: ids[1], steps: 6, runStatus: 'CASCADE_RUN_STATUS_RUNNING' }), /history_busy/);
  trace(home, ids[1], [...withBgTask, { step_index: 6, type: 'GENERIC', status: 'RUNNING', content: 'active task' }]);
  assert.throws(() => nativeHistory(home, { id: ids[1], steps: 7 }), /history_busy/);
});

test('native result is auto-registered at catalog visibility and persists after restart; a detached edge stays detached', (t) => {
  const home = isolated(t);
  const { db, file } = seedCatalog(home);
  const data = join(home, 'sidecar-data');
  const app = join(home, 'plugin-data');
  let journal = openNativeJournal(data);
  let store = openStore(app, () => readCatalog(home));
  try {
    const id = '55555555-5555-4555-8555-555555555555';
    const op = journal.reserve(ids[0], projects[0], 4, 'one');
    assert.equal(op.fresh, true);
    assert.equal(journal.reserve(ids[0], projects[0], 4, 'one').fresh, false);
    journal.commit(op.op, id, projects[0]);
    const deliver = () => deliverNativeForks(data, (evidence) => store.registerHostFork(evidence));
    deliver();
    assert.ok(!store.state().rows.some((row) => row.id === id));
    db.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?)')
      .run(id, 'isolated new conversation', projects[0], 9, 'ignored', 5);
    const original = readFileSync(file);
    deliver();
    deliverNativeForks(data, () => assert.fail('Completed registration must not be delivered again'));
    journal.close();
    store.close();
    journal = openNativeJournal(data);
    store = openStore(app, () => readCatalog(home));
    const state = store.state();
    const row = state.rows.find((item) => item.id === id);
    assert.equal(row.origin, 'native_confirmed');
    assert.equal(row.parent, ids[0]);
    store.modify({ id, parent: null, revision: row.revision });
    deliver();
    assert.equal(store.state().rows.find((item) => item.id === id).parent, null);
    assert.deepEqual(readFileSync(file), original);
  } finally { db.close(); store.close(); journal.close(); }
});

test('cross-project evidence is text-scoped, requires correct destination and cannot overwrite a previous source', (t) => {
  const home = isolated(t);
  seedCatalog(home).db.close();
  const { rows } = readCatalog(home);
  const source = rows.find((row) => row.id === ids[0]);
  const steps = [user(0, 'shared synthetic question'), reply(1, 'shared synthetic answer')];
  assert.deepEqual(configuredProjects(home, projects[0]).map(({ id }) => id), [projects[1]]);
  trace(home, ids[0], steps);
  trace(home, ids[3], [steps[0], reply(1, 'not the same')]);
  assert.throws(() => planProjectTransfer(home, source, rows, projects[1], ids[3]), /transfer_history/);
  assert.throws(() => planProjectTransfer(home, source, rows, projects[1], ids[2]), /transfer_invisible/);
  trace(home, ids[3], [...steps, user(2, 'new destination content')]);
  const plan = planProjectTransfer(home, source, rows, projects[1], ids[3]);
  assert.equal(plan.messages, 2);
  const path = join(home, 'sidecar');
  const journal = openNativeJournal(path);
  try {
    journal.recordTransfer(plan.record);
    journal.recordTransfer(plan.record);
    assert.throws(() => journal.recordTransfer({ ...plan.record, source: ids[1] }), /transfer_conflict/);
    assert.equal(journal.transfer(ids[0]).length, 1);
  } finally { journal.close(); }
  const reopened = openNativeJournal(path);
  try { assert.deepEqual(reopened.transfer(ids[3]), [Object.assign(Object.create(null), plan.record)]); }
  finally { reopened.close(); }
});

test('transcript comparison aligns shared middle messages and uses real positions and edited context candidates', () => {
  const messages = (...text) => text.map((item) => ({ role: 'assistant', text: item }));
  const left = messages('start', 'left A', 'same middle', 'left B', 'end');
  const right = messages('start', 'right A', 'same middle', 'right B', 'end');
  const diff = compareTranscript(left, right);
  assert.equal(diff.shared, 1);
  assert.deepEqual(diff.sides[0].messages.map(({ number }) => number), [2, 4]);
  const draft = contextDraft(left, right, diff);
  assert.match(draft, /left A/);
  assert.match(draft, /right B/);
  assert.doesNotMatch(draft, /same middle/);
});
