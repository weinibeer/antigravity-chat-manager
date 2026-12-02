import { matchesSearch } from './review.mjs';

export const graphLimit = 500;
export const graphNode = { width: 206, height: 74 };
const margin = 16, column = 262, rowStep = 96;

export function graphLayout(rows, { project, query, collapsed }) {
  const scoped = rows.filter((row) => row.project === project);
  const byId = new Map(scoped.map((row) => [row.id, row]));
  const parents = new Map();
  const warnings = new Map();
  for (const row of scoped) {
    if (!row.parent) continue;
    if (byId.has(row.parent)) parents.set(row.id, row.parent);
    else warnings.set(row.id, 'missing');
  }
  const visited = new Set();
  for (const { id } of scoped) {
    if (visited.has(id)) continue;
    const chain = new Set();
    for (let current = id; current && !visited.has(current); current = parents.get(current)) {
      if (chain.has(current)) {
        parents.delete(current);
        warnings.set(current, 'cycle');
        break;
      }
      chain.add(current);
    }
    for (const member of chain) visited.add(member);
  }
  const parentIds = new Set(parents.values());

  const allowed = new Set();
  for (const row of scoped) {
    if (!matchesSearch(row, query)) continue;
    for (let id = row.id; id && !allowed.has(id); id = parents.get(id)) allowed.add(id);
  }
  const children = new Map();
  for (const { id } of scoped) {
    if (!allowed.has(id)) continue;
    const parent = parents.get(id) ?? null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(id);
  }

  const nodes = [], positions = new Map();
  let slot = 0, depthMax = 0;
  for (const root of children.get(null) ?? []) {
    const stack = [[root, 0]];
    while (stack.length) {
      const [id, depth] = stack.pop();
      if (nodes.length === graphLimit) return { limited: true, nodes: [], positions: new Map(), edges: [] };
      const descendants = children.get(id) ?? [];
      const expanded = Boolean(query) || !collapsed.has(id);
      const parent = parents.get(id);
      const node = { row: byId.get(id), x: margin + depth * column, y: 0, expanded,
        warning: warnings.get(id), hasChildren: !!descendants.length, parent, root: !parent && parentIds.has(id) };
      nodes.push(node);
      positions.set(id, node);
      depthMax = Math.max(depthMax, depth);
      if (!descendants.length || !expanded) {
        node.y = margin + Math.round(slot * rowStep);
        slot++;
      } else {
        for (let i = descendants.length - 1; i >= 0; i--) stack.push([descendants[i], depth + 1]);
      }
    }
    slot += .25;
  }
  const edges = [];
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node.hasChildren && node.expanded) {
      const childrenIds = children.get(node.row.id);
      node.y = Math.round((positions.get(childrenIds[0]).y + positions.get(childrenIds.at(-1)).y) / 2);
    }
    if (node.parent) edges.push([positions.get(node.parent), node]);
  }
  return { nodes, positions, edges, width: margin * 2 + depthMax * column + graphNode.width,
    height: margin * 2 + Math.max(0, Math.round((slot - 1.25) * rowStep)) + graphNode.height };
}
