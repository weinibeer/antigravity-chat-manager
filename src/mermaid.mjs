import { graphNode } from './graph-layout.mjs';

function escapeMermaid(text) {
  return String(text ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .replace(/[`<>]/g, '')
    .trim()
    .slice(0, 72) || 'Untitled';
}

export function buildMermaid(rows, project, { includeArchived = false } = {}) {
  const scoped = rows.filter((row) => row.project === project && (includeArchived || !row.archived));
  if (!scoped.length) return 'flowchart LR\n  empty["No branches"]\n';
  const ids = new Map(scoped.map((row, idx) => [row.id, 'N' + idx]));
  const lines = [
    'flowchart LR',
    '  classDef adopted fill:#ecfdf5,stroke:#059669,stroke-width:2px,color:#064e3b',
    '  classDef validated fill:#eff6ff,stroke:#2563eb,stroke-width:1.5px,color:#1e3a8a',
    '  classDef exploring fill:#fffbeb,stroke:#d97706,stroke-width:1.5px,color:#78350f',
    '  classDef paused fill:#f1f5f9,stroke:#64748b,stroke-width:1px,color:#334155',
    '  classDef undecided fill:#ffffff,stroke:#cbd5e1,stroke-width:1px,color:#0f172a',
  ];
  for (const row of scoped) {
    const key = ids.get(row.id);
    const label = escapeMermaid(row.title);
    const cls = ['adopted', 'validated', 'exploring', 'paused'].includes(row.status) ? row.status : 'undecided';
    lines.push(`  ${key}["${label}"]:::${cls}`);
  }
  for (const row of scoped) {
    if (row.parent && ids.has(row.parent) && row.parent !== row.id) {
      lines.push(`  ${ids.get(row.parent)} --> ${ids.get(row.id)}`);
    }
  }
  return lines.join('\n') + '\n';
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildGraphSvg(layout, { dark = false, statusLabel = (s) => s } = {}) {
  if (!layout?.nodes?.length) return '';
  const pad = 20;
  const w = Math.max(300, layout.width + pad * 2);
  const h = Math.max(160, layout.height + pad * 2);
  const bg = dark ? '#131517' : '#f8fafc';
  const card = dark ? '#1b1e21' : '#ffffff';
  const border = dark ? '#2d343c' : '#d5dde6';
  const text = dark ? '#eef2f6' : '#0f172a';
  const muted = dark ? '#9aa5b4' : '#475569';
  const edgeColor = dark ? '#64748b' : '#94a3b8';
  const rail = {
    adopted: dark ? '#34d399' : '#047857',
    validated: dark ? '#60a5fa' : '#1d4ed8',
    exploring: dark ? '#fbbf24' : '#b45309',
    paused: dark ? '#94a3b8' : '#475569',
    undecided: dark ? '#475569' : '#94a3b8',
  };

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="100%" height="100%" fill="${bg}"/>`,
    `<g transform="translate(${pad} ${pad})" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif">`,
  ];

  for (const [from, to] of layout.edges) {
    const x1 = from.x + graphNode.width;
    const y1 = from.y + graphNode.height / 2;
    const x2 = to.x;
    const y2 = to.y + graphNode.height / 2;
    const mid = (x1 + x2) / 2;
    parts.push(`<path d="M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}" fill="none" stroke="${edgeColor}" stroke-width="1.8" stroke-opacity="0.7"/>`);
    parts.push(`<circle cx="${x2}" cy="${y2}" r="3" fill="${edgeColor}"/>`);
  }

  for (const { row, x, y } of layout.nodes) {
    const accent = rail[row.status] ?? rail.undecided;
    const title = row.title.length > 26 ? row.title.slice(0, 25) + '…' : row.title;
    const st = statusLabel(row.status);
    parts.push(`<g transform="translate(${x} ${y})">`);
    parts.push(`<rect width="${graphNode.width}" height="${graphNode.height}" rx="8" fill="${card}" stroke="${border}" stroke-width="1"/>`);
    parts.push(`<rect x="0" y="0" width="4" height="${graphNode.height}" rx="2" fill="${accent}"/>`);
    parts.push(`<text x="14" y="30" fill="${text}" font-size="12.5" font-weight="600">${escapeXml(title)}</text>`);
    parts.push(`<text x="14" y="52" fill="${row.status === 'undecided' ? muted : accent}" font-size="11" font-weight="500">${escapeXml(st)}</text>`);
    parts.push('</g>');
  }

  parts.push('</g></svg>');
  return parts.join('\n') + '\n';
}
