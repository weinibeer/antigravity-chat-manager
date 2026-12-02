import { ArrowUpRight, ChevronDown, ChevronRight, Code2, Focus, ImageDown, LocateFixed, Maximize2, Minus, Pin, Plus } from 'lucide';
import { graphLayout, graphLimit, graphNode } from './graph-layout.mjs';
import { buildGraphSvg, buildMermaid } from './mermaid.mjs';
import { statusLabel, t } from './i18n.mjs';

const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
const levels = [0.4, 0.55, 0.7, 0.85, 1, 1.2, 1.4, 1.65, 1.9];

export function createGraph({ button, el, icon, comparePick, onSelect, onOpen, onToggle, onLocate, onContextMenu, notify }) {
  const $ = (id) => document.getElementById(id);
  const viewport = $('graph-viewport');
  const bounds = $('graph-bounds');
  const scene = $('graph-scene');
  const feedback = $('graph-status');
  const output = $('graph-zoom');
  const controls = $('graph-controls');
  let layout, selected, lastRows = [], lastOptions = {}, scale = 1;

  const control = (key, glyph, action) => {
    const item = button('', 'icon-button mini-icon', action, glyph);
    item.dataset.i18nAria = key;
    item.dataset.i18nTitle = key;
    item.title = t(key);
    item.setAttribute('aria-label', t(key));
    return item;
  };
  const down = control('graphZoomOut', Minus, () => stepZoom(-1));
  const up = control('graphZoomIn', Plus, () => stepZoom(1));
  const fitBtn = control('graphZoomFit', Maximize2, () => fitToView());
  const reset = control('graphZoomReset', Focus, () => setScale(1));
  const locate = control('graphLocate', LocateFixed, onLocate);
  const copyMermaidBtn = control('graphCopyMermaid', Code2, async () => {
    if (!layout?.nodes.length) return;
    const code = buildMermaid(lastRows, lastOptions.project, { includeArchived: Boolean(lastOptions.showArchived) });
    try {
      await navigator.clipboard.writeText(code);
      notify?.(t('mermaidCopied'));
    } catch {
      notify?.(t('copySelected', { name: 'Mermaid' }), true);
    }
  });
  const exportSvgBtn = control('graphExportSvg', ImageDown, () => {
    if (!layout?.nodes.length) return;
    const dark = document.documentElement.dataset.theme === 'dark' ||
      document.documentElement.classList.contains('dark') ||
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    const markup = buildGraphSvg(layout, { dark, statusLabel });
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `antigravity-chat-manager-${(lastOptions.project || 'graph').slice(0, 32)}.svg`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify?.(t('svgExported'));
  });
  const sep = el('span', '', 'graph-sep');
  controls.replaceChildren(down, output, up, fitBtn, reset, locate, sep, copyMermaidBtn, exportSvgBtn);

  // Smooth drag-to-pan on empty canvas
  let drag = null;
  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    if (event.target.closest('button, input, a, .graph-node')) return;
    drag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop, id: event.pointerId };
    viewport.classList.add('dragging');
    try { viewport.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  });
  viewport.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    viewport.scrollLeft = drag.left - (event.clientX - drag.x);
    viewport.scrollTop = drag.top - (event.clientY - drag.y);
  });
  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    viewport.classList.remove('dragging');
    try { viewport.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    drag = null;
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);

  viewport.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    if (!layout?.nodes.length) return;
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const anchorX = event.clientX - rect.left;
    const anchorY = event.clientY - rect.top;
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    setScale(Math.max(levels[0], Math.min(levels.at(-1), scale * factor)), anchorX, anchorY);
  }, { passive: false });

  function measure() {
    const hasNodes = !!layout?.nodes.length;
    viewport.hidden = !hasNodes;
    output.value = Math.round(scale * 100) + '%';
    down.disabled = !hasNodes || scale <= levels[0] + 0.001;
    up.disabled = !hasNodes || scale >= levels.at(-1) - 0.001;
    fitBtn.disabled = !hasNodes;
    reset.disabled = !hasNodes || Math.abs(scale - 1) < 0.005;
    locate.disabled = !selected;
    copyMermaidBtn.disabled = !hasNodes;
    exportSvgBtn.disabled = !hasNodes;
    if (!hasNodes) return;
    bounds.style.width = Math.ceil(layout.width * scale) + 'px';
    bounds.style.height = Math.ceil(layout.height * scale) + 'px';
    scene.style.width = layout.width + 'px';
    scene.style.height = layout.height + 'px';
    scene.style.transform = 'scale(' + scale + ')';
  }

  function setScale(nextScale, anchorX = viewport.clientWidth / 2, anchorY = viewport.clientHeight / 2) {
    if (!layout?.nodes.length) return;
    const clamped = Math.max(levels[0], Math.min(levels.at(-1), Math.round(nextScale * 100) / 100));
    const worldX = (viewport.scrollLeft + anchorX) / scale;
    const worldY = (viewport.scrollTop + anchorY) / scale;
    scale = clamped;
    measure();
    viewport.scrollTo(worldX * scale - anchorX, worldY * scale - anchorY);
  }

  function stepZoom(delta) {
    if (!layout?.nodes.length) return;
    let idx = levels.findIndex((lv) => lv >= scale - 0.001);
    if (idx === -1) idx = levels.length - 1;
    if (delta > 0 && Math.abs(levels[idx] - scale) < 0.001) idx++;
    else if (delta < 0) idx = Math.max(0, idx - 1);
    idx = Math.max(0, Math.min(levels.length - 1, idx));
    setScale(levels[idx]);
  }

  function fitToView() {
    if (!layout?.nodes.length) return;
    const pad = 20;
    const vw = Math.max(120, viewport.clientWidth - pad);
    const vh = Math.max(120, viewport.clientHeight - pad);
    const raw = Math.min(vw / layout.width, vh / layout.height, 1.15);
    scale = Math.max(levels[0], Math.min(levels.at(-1), Math.round(raw * 100) / 100));
    measure();
    viewport.scrollTo(0, 0);
  }

  function center(id) {
    const target = layout?.positions.get(id);
    if (!target) return false;
    viewport.scrollTo(
      (target.x + graphNode.width / 2) * scale - viewport.clientWidth / 2,
      (target.y + graphNode.height / 2) * scale - viewport.clientHeight / 2,
    );
    return true;
  }

  function clear(resetViewport = false) {
    layout = undefined;
    if (resetViewport) scale = 1;
    scene.replaceChildren();
    if (resetViewport) viewport.scrollTo(0, 0);
  }

  function hiddenDescendantCount(id, rows, project) {
    const byParent = new Map();
    for (const row of rows) {
      if (row.project !== project || !row.parent) continue;
      if (!byParent.has(row.parent)) byParent.set(row.parent, []);
      byParent.get(row.parent).push(row.id);
    }
    const seen = new Set([id]);
    const stack = [...(byParent.get(id) ?? [])];
    let count = 0;
    while (stack.length) {
      const next = stack.pop();
      if (seen.has(next)) continue;
      seen.add(next);
      count++;
      for (const child of byParent.get(next) ?? []) stack.push(child);
    }
    return count;
  }

  function render(rows, options) {
    selected = options.selected;
    lastRows = rows;
    lastOptions = options;
    const activeHostId = options.activeId;
    const visibleRows = options.showArchived ? rows : rows.filter((r) => !r.archived || r.id === selected);
    layout = graphLayout(visibleRows, options);
    const active = new Set();
    for (let id = selected; id && layout.positions.has(id); id = layout.positions.get(id).parent) active.add(id);
    feedback.textContent = layout.limited
      ? t('graphLimitMsg', { max: graphLimit })
      : layout.nodes.length ? t('countNodes', { n: layout.nodes.length }) : t('emptyGraph');
    measure();
    if (!layout.nodes.length) {
      scene.replaceChildren();
      return;
    }

    const links = svg('svg');
    links.classList.add('graph-links');
    links.setAttribute('aria-hidden', 'true');
    links.setAttribute('viewBox', '0 0 ' + layout.width + ' ' + layout.height);
    for (const [from, to] of layout.edges) {
      const x1 = from.x + graphNode.width, x2 = to.x;
      const y1 = from.y + graphNode.height / 2, y2 = to.y + graphNode.height / 2;
      const mid = (x1 + x2) / 2;
      const isActiveEdge = active.has(from.row.id) && active.has(to.row.id);
      const edge = svg('path');
      edge.setAttribute('d', `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`);
      edge.classList.toggle('active', isActiveEdge);
      const dot = svg('circle');
      dot.setAttribute('cx', String(x2));
      dot.setAttribute('cy', String(y2));
      dot.setAttribute('r', isActiveEdge ? '3.5' : '2.8');
      dot.classList.toggle('active', isActiveEdge);
      links.append(edge, dot);
    }

    const items = document.createDocumentFragment();
    for (const { row, x, y, expanded, hasChildren, warning, parent, root } of layout.nodes) {
      const item = el('div', undefined, 'graph-node');
      item.style.cssText = `left:${x}px;top:${y}px;width:${graphNode.width}px;height:${graphNode.height}px`;
      item.dataset.active = String(row.id === selected);
      item.dataset.state = row.status;
      if (row.archived) item.dataset.archived = 'true';
      const isHostCurrent = row.id === activeHostId && row.available === true;
      if (onContextMenu) {
        item.addEventListener('contextmenu', (e) => { e.preventDefault(); onContextMenu(row, e); });
      }

      const title = button('', 'graph-title', () => {
        onSelect(row.id);
        scene.querySelector(`[data-graph-node="${row.id}"]`)?.focus({ preventScroll: true });
      });
      title.dataset.graphNode = row.id;
      title.setAttribute('aria-pressed', item.dataset.active);
      title.title = row.title;
      if (onOpen && row.available) {
        title.addEventListener('dblclick', () => onOpen(row));
      }

      const metaRow = el('div', undefined, 'graph-meta-row');
      if (row.pinned && icon) {
        const pinEl = icon(Pin);
        pinEl.classList.add('node-pin-icon');
        metaRow.append(pinEl);
      }
      if (isHostCurrent) {
        metaRow.append(el('span', t('hostCurrentBadge'), 'badge badge-current'));
      }
      const state = el('small', statusLabel(row.status), 'graph-state');
      state.dataset.state = row.status;
      metaRow.append(state);

      if (hasChildren && !expanded) {
        const hiddenCount = hiddenDescendantCount(row.id, visibleRows, options.project);
        if (hiddenCount) metaRow.append(el('span', t('hiddenChildren', { n: hiddenCount }), 'badge badge-count'));
      } else {
        const role = warning === 'cycle' ? t('graphCycle')
          : warning === 'missing' ? t('graphMissingParent')
          : row.available === false ? t('unavailableBadge')
          : root ? t('graphRoot')
          : !parent ? t('graphUnlinked') : '';
        if (role) metaRow.append(el('small', '· ' + role, 'graph-role'));
      }

      title.append(el('span', row.title, 'graph-title-text'), metaRow);

      const actions = el('div', undefined, 'graph-node-actions');
      if (hasChildren) {
        const toggle = button('', 'toggle', () => {
          onToggle(row.id);
          scene.querySelector(`[data-graph-toggle="${row.id}"]`)?.focus({ preventScroll: true });
        }, expanded ? ChevronDown : ChevronRight);
        toggle.dataset.graphToggle = row.id;
        toggle.disabled = Boolean(options.query);
        toggle.title = expanded ? t('foldSubtree') : t('unfoldSubtree');
        toggle.setAttribute('aria-label', toggle.title + ' ' + row.title);
        toggle.setAttribute('aria-expanded', String(expanded));
        actions.append(toggle);
      } else if (onOpen && row.available && !isHostCurrent) {
        const openBtn = button('', 'icon-button mini-icon', () => onOpen(row), ArrowUpRight);
        openBtn.title = t('openChat');
        openBtn.setAttribute('aria-label', t('openChat') + ': ' + row.title);
        actions.append(openBtn);
      }
      if (comparePick) actions.append(comparePick(row));
      item.append(title, actions);
      items.append(item);
    }
    scene.replaceChildren(links, items);
  }

  return { render, clear, center, fit: fitToView, contains: (id) => layout?.positions.has(id) ?? false };
}
