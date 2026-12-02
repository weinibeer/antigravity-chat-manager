import { ActionError, digest, statuses } from './backup.mjs';
import { z } from 'zod';
import { isId, isProject } from './catalog.mjs';
import { BULK_LIMIT, needsOutcome, reviewRows } from './review.mjs';

export function bulkStatusPlan({ status, rows }, input) {
  const { project, ids, target } = input;
  if (!isProject(project) || !statuses.includes(target) || !Array.isArray(ids) ||
    !ids.length || ids.length > BULK_LIMIT || !ids.every(isId) ||
    new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) throw new ActionError('bulk_input');
  if (status !== 'ready') throw new ActionError('bulk_catalog');

  const review = reviewRows(rows, { project, query: '', status: 'all', missing: false });
  const byId = new Map(review.map((row) => [row.id, row]));
  const selected = ids.map((id) => byId.get(id));
  if (selected.some((row) => row?.available !== true)) throw new ActionError('bulk_unavailable');

  const counts = { change: 0, same: 0, missing: 0 };
  const candidates = [];
  const items = selected.map((row) => {
    const change = row.status !== target;
    const missing = change && needsOutcome({ status: target, outcome: row.outcome });
    counts[change ? 'change' : 'same']++;
    if (missing) counts.missing++;
    if (change) candidates.push(row);
    return { id: row.id, title: row.title, from: row.status, change, missing };
  });
  const token = digest([project, target, items, selected.map((row) => row.revision)]);
  return { candidates, preview: { token, items, counts } };
}

const undoChanges = z.array(z.strictObject({
  id: z.string().refine(isId), from: z.enum(statuses), appliedRevision: z.number().int().min(1),
})).min(1).max(BULK_LIMIT);

export function undoStatusPlan({ status, rows }, project, record) {
  if (status !== 'ready') throw new ActionError('undo_catalog');
  let changes;
  try { changes = undoChanges.parse(JSON.parse(record.changes)); }
  catch { throw new ActionError('undo_data'); }
  if (!statuses.includes(record.target) || !isId(record.operation) ||
      new Set(changes.map(({ id }) => id.toLowerCase())).size !== changes.length ||
      changes.some(({ from }) => from === record.target)) throw new ActionError('undo_data');
  const scoped = new Map(rows.filter((row) => row.project === project).map((row) => [row.id, row]));
  const items = changes.map(({ id, from, appliedRevision }) => {
    const row = scoped.get(id);
    const conflict = row?.moved ? 'moved' : row?.available !== true ? 'unavailable' :
      row.revision !== appliedRevision || row.status !== record.target ? 'edited' : null;
    return { id, title: row?.title ?? '', from: row?.status ?? record.target, to: from, conflict };
  });
  const conflicts = items.filter((item) => item.conflict).length;
  const token = digest(['bulk-undo-v1', project, record.operation, changes, items]);
  return { changes, preview: { status: 'ready', appliedAt: record.appliedAt, items, token, conflicts } };
}
