import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareBranches, needsOutcome, reviewQueueCounts, reviewRows } from '../src/review.mjs';

const row = (id, parent, details = {}) => ({
  id, parent, project: 'alpha', title: id, revision: parent ? 1 : 0, status: 'undecided',
  goal: '', outcome: '', artifact: '', ...details,
});

test('review includes lineage and notes, scopes to project and combines filters', () => {
  const rows = [
    row('root', null), row('plain', null),
    row('a', 'root', { status: 'validated', outcome: ' \n ', available: false }),
    row('b', 'root', { status: 'exploring' }),
    row('independent-note', null, { status: 'adopted', revision: 1, outcome: 'Pass' }),
    row('other-project', null, { project: 'beta', status: 'validated', revision: 1 }),
  ];
  const filters = { project: 'alpha', query: '', status: 'all', missing: false };
  const pick = (overrides) => reviewRows(rows, { ...filters, ...overrides }).map(({ id }) => id);
  assert.deepEqual(pick({}), ['root', 'a', 'b', 'independent-note']);
  assert.deepEqual(pick({ query: 'pass', status: 'adopted' }), ['independent-note']);
  assert.deepEqual(pick({ missing: true }), ['a']);
  assert.deepEqual(pick({ missing: true, status: 'exploring' }), []);
  assert.equal(needsOutcome(row('adopted', null, { status: 'adopted' })), true);
  assert.equal(needsOutcome(rows[3]), false);
});

test('comparison reports nearest recorded ancestor and flags only exact field changes', () => {
  const base = row('base', null);
  const common = row('common', base.id);
  const left = row('left', common.id, { goal: 'same goal', status: 'exploring' });
  const right = row('right', common.id, { goal: 'same goal', status: 'validated', outcome: 'new decision' });
  const unrelated = row('unrelated', null);
  const rows = [base, common, left, right, unrelated];
  const sibling = compareBranches(left, right, rows);
  assert.equal(sibling.ancestor.id, common.id);
  assert.equal(sibling.relation, 'shared_ancestor');
  assert.deepEqual(sibling.fields.filter((field) => field.changed).map(({ key }) => key), ['status', 'outcome']);
  assert.equal(compareBranches(left, base, rows).relation, 'right_ancestor');
  assert.equal(compareBranches(base, left, rows).relation, 'left_ancestor');
  assert.equal(compareBranches(left, unrelated, rows).relation, 'unlinked');
  assert.equal(compareBranches(left, right, [left, right]).relation, 'unlinked');
});

test('work queues scope counts to the project and search without treating unknown rows as missing', () => {
  const rows = [
    row('root', null, { available: true }),
    row('plain', null, { available: true }),
    row('missing', 'root', { status: 'validated', available: true }),
    row('deleted', 'root', { status: 'adopted', available: false }),
    row('moved', 'root', { status: 'undecided', available: false, moved: true }),
    row('not-confirmed', 'root', { status: 'validated', available: null }),
    row('resolved', 'root', { status: 'adopted', available: true, outcome: 'done' }),
    row('other', 'root', { project: 'beta', available: true }),
  ];
  const filters = { project: 'alpha', query: '', status: 'all', missing: false };
  assert.deepEqual(reviewQueueCounts(reviewRows(rows, filters)), { all: 6, unmarked: 1, missing_outcome: 1, check: 2 });
  assert.deepEqual(reviewQueueCounts(reviewRows(rows, { ...filters, query: 'mov' })),
    { all: 1, unmarked: 0, missing_outcome: 0, check: 1 });
  const pick = (queue) => reviewRows(rows, { ...filters, queue }).map(({ id }) => id);
  assert.deepEqual(pick('unmarked'), ['root']);
  assert.deepEqual(pick('missing_outcome'), ['missing']);
  assert.deepEqual(pick('check'), ['deleted', 'moved']);
});
