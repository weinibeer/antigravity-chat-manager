import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graphLayout, graphLimit, graphNode } from '../src/graph-layout.mjs';

const node = (id, parent = null, project = 'one') => ({
  id, title: id, project, parent, goal: '', status: 'undecided', outcome: '', artifact: '',
});
const draw = (rows, query = '', collapsed = new Set()) => graphLayout(rows, { project: 'one', query, collapsed });

test('graph keeps projects separate and positions every child to the right of its parent', () => {
  const records = [node('root'), node('alpha', 'root'), node('deep', 'alpha'), node('beta', 'root'),
    node('other'), node('wrong', 'root', 'two'), node('orphan', 'wrong')];
  const graph = draw(records);
  assert.deepEqual(graph.nodes.map(({ row }) => row.id), ['root', 'alpha', 'deep', 'beta', 'other', 'orphan']);
  assert.equal(graph.edges.length, 3);
  for (const [parent, child] of graph.edges) {
    assert.equal(child.parent, parent.row.id);
    assert.ok(parent.x + graphNode.width < child.x);
  }
  const at = (id) => graph.positions.get(id);
  assert.equal(at('orphan').warning, 'missing');
  assert.equal(at('root').y, (at('alpha').y + at('beta').y) / 2);
  assert.ok(at('alpha').y + graphNode.height < at('beta').y);
});

test('collapse hides the subtree and search restores only the matching path', () => {
  const records = [node('a'), node('b', 'a'), node('needle', 'b'), node('c', 'a')];
  const collapsed = new Set(['a']);
  assert.deepEqual(draw(records, '', collapsed).nodes.map(({ row }) => row.id), ['a']);
  assert.equal(draw(records, '', collapsed).edges.length, 0);
  assert.equal(draw(records, 'a').positions.get('a').root, true);
  const hits = draw(records, 'needle', collapsed);
  assert.deepEqual(hits.nodes.map(({ row }) => row.id), ['a', 'b', 'needle']);
  assert.equal(hits.edges.length, 2);
  assert.deepEqual([...collapsed], ['a']);
});

test('cyclic records remain visible with one broken link per cycle', () => {
  const graph = draw([node('a', 'c'), node('b', 'a'), node('c', 'b'), node('self', 'self')]);
  assert.equal(graph.nodes.length, 4);
  assert.equal(graph.edges.length, 2);
  assert.equal(graph.positions.get('a').warning, 'cycle');
  assert.equal(graph.positions.get('self').warning, 'cycle');
});

test('layout is iterative and non-overlapping for wide or deep graphs; excess is never truncated silently', () => {
  const wide = [node('root'), ...Array.from({ length: 64 }, (_, i) => node('branch-' + i, 'root'))];
  const chart = draw(wide);
  assert.equal(chart.edges.length, 64);
  for (let i = 2; i < chart.nodes.length; i++) {
    assert.ok(chart.nodes[i - 1].y + graphNode.height < chart.nodes[i].y);
  }
  const deep = Array.from({ length: graphLimit + 1 }, (_, i) => node('x' + i, i ? 'x' + (i - 1) : null));
  const within = draw(deep.slice(0, graphLimit));
  assert.equal(within.nodes.length, graphLimit);
  assert.equal(within.edges.length, graphLimit - 1);
  assert.equal(draw(deep).limited, true);
  assert.equal(draw(deep, 'x499').nodes.length, graphLimit);
});
