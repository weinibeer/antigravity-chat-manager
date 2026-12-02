import assert from 'node:assert/strict';
import { test } from 'node:test';
import { branchFamily } from '../src/lineage.mjs';

const make = (id, parent = null, project = 'p') => ({ id, parent, project });

test('lineage displays the root-to-node chain and includes only direct relatives in the project', () => {
  const root = make('root'), parent = make('parent', 'root'), leaf = make('leaf', 'parent');
  const sibling = make('sibling', 'parent'), child = make('child', 'leaf');
  const descendant = make('descendant', 'child'), foreign = make('foreign', 'leaf', 'other');
  const rows = [sibling, parent, child, descendant, leaf, foreign, root];
  assert.deepEqual(branchFamily(leaf, rows), {
    nodes: [root, parent, leaf], end: 'root', children: [child], siblings: [sibling],
  });
  assert.deepEqual(branchFamily(root, rows), {
    nodes: [root], end: 'root', children: [parent], siblings: [],
  });
});

test('an unavailable record remains browsable, but a foreign or missing parent does not appear', () => {
  const leaf = make('a', 'b'), other = make('b', null, 'other');
  const cached = { ...make('b'), available: false };
  assert.deepEqual(branchFamily(leaf, [leaf, other]), {
    nodes: [leaf], end: 'missing', children: [], siblings: [],
  });
  assert.deepEqual(branchFamily(leaf, [leaf, cached]).nodes, [cached, leaf]);
});

test('invalid circular paths terminate without repeating nodes', () => {
  const a = make('a', 'b'), b = make('b', 'a');
  const path = branchFamily(a, [a, b]);
  assert.deepEqual(path.nodes, [b, a]);
  assert.equal(path.end, 'cycle');
});
