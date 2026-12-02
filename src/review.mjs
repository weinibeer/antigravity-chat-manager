import { branchPath } from './lineage.mjs';

export const statusName = Object.freeze({
  undecided: '未标记', exploring: '探索中', validated: '已验证', paused: '已搁置', adopted: '已采用',
});
export const BULK_LIMIT = 100;
export const reviewQueueNames = Object.freeze({
  all: '全部', unmarked: '待标记', missing_outcome: '待补结论', check: '需核对',
});
export const reviewQueues = Object.keys(reviewQueueNames);

export function matchesSearch(row, query) {
  return !query || [row.title, row.goal, row.outcome, row.artifact, row.id]
    .some((text) => typeof text === 'string' && text.toLowerCase().includes(query));
}

export function needsOutcome(row) {
  return (row.status === 'validated' || row.status === 'adopted') && !row.outcome.trim();
}

function queueFor(row) {
  if (row.available === false) return 'check';
  if (row.available !== true) return null;
  if (row.status === 'undecided') return 'unmarked';
  if (needsOutcome(row)) return 'missing_outcome';
  return null;
}

export function reviewQueueCounts(rows) {
  const counts = { all: rows.length, unmarked: 0, missing_outcome: 0, check: 0 };
  for (const row of rows) {
    const queue = queueFor(row);
    if (queue) counts[queue]++;
  }
  return counts;
}

export function reviewRows(rows, { project, query, status, missing, queue = 'all' }) {
  const scoped = rows.filter((row) => row.project === project);
  const parents = new Set(scoped.map((row) => row.parent));
  return scoped.filter((row) => (row.revision > 0 || !!row.parent || parents.has(row.id)) &&
    (status === 'all' || row.status === status) &&
    (queue === 'all' || queueFor(row) === queue) &&
    (!missing || needsOutcome(row)) && matchesSearch(row, query));
}

function lineage(row, byId) {
  return new Set(branchPath(row, byId).nodes.reverse().map((node) => node.id));
}

export function compareBranches(left, right, rows) {
  const byId = new Map(rows.filter((row) => row.project === left.project).map((row) => [row.id, row]));
  const a = lineage(left, byId);
  const b = right.project === left.project ? lineage(right, byId) : new Set();
  const ancestor = [...a].find((id) => b.has(id)) ?? null;
  const relation = ancestor === left.id ? 'left_ancestor' : ancestor === right.id ? 'right_ancestor' :
    ancestor ? 'shared_ancestor' : 'unlinked';
  const fields = [['goal', '目标'], ['status', '状态'], ['outcome', '结论'], ['artifact', '成果']];
  return { ancestor: ancestor ? byId.get(ancestor) : null, relation,
    fields: fields.map(([key, label]) => ({ key, label, changed: left[key] !== right[key],
      values: [left[key], right[key]].map((value) => key === 'status' ? statusName[value] : value || '暂无') })) };
}
