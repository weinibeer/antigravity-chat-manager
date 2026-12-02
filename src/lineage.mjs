export function branchPath(node, byId) {
  const seen = new Set();
  const nodes = [];
  let next = node, end = 'root';
  while (next) {
    if (seen.has(next.id)) { end = 'cycle'; break; }
    seen.add(next.id);
    nodes.push(next);
    if (!next.parent) break;
    next = byId.get(next.parent);
    if (next?.project !== node.project) { end = 'missing'; break; }
  }
  return { nodes: nodes.reverse(), end };
}

export function branchFamily(node, rows) {
  const group = rows.filter((row) => row.project === node.project);
  const byId = new Map(group.map((row) => [row.id, row]));
  const path = branchPath(node, byId);
  return {
    ...path,
    children: group.filter((row) => row.parent === node.id && row.id !== node.id),
    siblings: node.parent && byId.has(node.parent) && node.parent !== node.id
      ? group.filter((row) => row.parent === node.parent && row.id !== node.id && row.id !== node.parent) : [],
  };
}
