import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import {
  createElement, Archive, ArchiveRestore, ArrowLeft, ArrowLeftRight, ArrowUpRight, Check,
  ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clipboard, Clock, Ellipsis,
  ExternalLink, Eye, FileDown, FolderGit2, FolderOpen, GitBranch, GitBranchPlus,
  GitCompareArrows, Link2, ListTree, LocateFixed, Pencil, Pin, PinOff, RefreshCw, Save,
  Search, Sparkles, X, Zap,
} from 'lucide';
import { installBackupDialog } from './backup-ui.mjs';
import { installForkDialog } from './fork-ui.mjs';
import { installForkHandoff } from './fork-handoff-ui.mjs';
import { installNativeFork } from './native-fork-ui.mjs';
import { installTranscriptCompare } from './transcript-ui.mjs';
import { installReportDialog } from './report-ui.mjs';
import { createGraph } from './graph-ui.mjs';
import { installBulkStatus } from './bulk-ui.mjs';
import { installBulkUndo } from './bulk-undo-ui.mjs';
import {
  compareBranches, matchesSearch, needsOutcome, reviewQueueCounts,
  reviewQueues, reviewRows, statusName,
} from './review.mjs';
import { branchFamily, branchPath } from './lineage.mjs';
import { installNativeActions, nativeBridge } from './native-panel.mjs';
import {
  dateBucket, formatRelativeTime, formatTokenCount, installExportChatDialog,
  installHandoffDialog, installLocalizationDialog, installRenameDialog, isLocalFilePath, openArtifactTarget,
} from './power-ui.mjs';
import { applyStaticTranslations, getLang, onLangChange, queueLabel, statusLabel, syncHostLocale, t, toggleLang } from './i18n.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, text, className) => Object.assign(document.createElement(tag), {
  ...(text === undefined ? {} : { textContent: text }),
  ...(className ? { className } : {}),
});
const icon = (name) => createElement(name, { 'aria-hidden': 'true' });
const button = (text, cls, action, glyph) => {
  const b = el('button', undefined, cls);
  b.type = 'button';
  if (glyph) b.append(icon(glyph));
  if (text) b.append(document.createTextNode(text));
  if (action) b.addEventListener('click', action);
  return b;
};

const statuses = Object.keys(statusName);
const treeChipFilters = ['all', 'adopted', 'validated', 'exploring'];

const contextual = document.documentElement.dataset.host === 'sidecar';
const bridge = contextual ? nativeBridge(window.sidecar) : null;
const app = contextual
  ? {
    async callServerTool({ name, arguments: args }) {
      return (await bridge.request('/tree', { tool: name, args })).result;
    },
  }
  : new App({ name: 'Antigravity Chat Manager', version: '1.3.0' }, {}, { autoResize: false });

const collapsed = new Set(), compared = new Set();
let state = { status: 'loading', rows: [] }, project = '', selected = '', dirty = false, parentDirty = false;
let pending = false, view = 'tree', comparison, reviewQueue = 'all', treeStatusFilter = 'all';
let treeSortMode = 'hierarchy', showArchived = false, fulltextMode = false, detailTab = 'notes';
let toastTimer, currentSaveHandler = null, fulltextTimer = null, fulltextSeq = 0, previewSeq = 0;
let previewCache = new Map(), previewFocus = null;

const visibleViews = ['.workspace-tools', '.workspace'];
const narrowLayout = window.matchMedia('(max-width: 620px)');
const workspace = document.querySelector('.workspace');

const currentHostId = () => bridge?.active() ?? state.activeId;
const activeNode = () => state.rows.find((row) => row.id === currentHostId() && row.available);
const reviewFilters = () => ({
  query: $('query').value.trim(),
  status: $('review-status').value,
  missing: $('review-missing').checked,
  ...(reviewQueue !== 'all' ? { queue: reviewQueue } : {}),
});
const query = () => $('query').value.trim().toLowerCase();
const selectedProject = () => ({ id: project, title: $('projects').selectedOptions[0]?.textContent ?? '' });

function showToast(text, action) {
  const box = $('toast'), labelNode = $('toast-text'), actBtn = $('toast-action');
  clearTimeout(toastTimer);
  if (!text) { box.hidden = true; return; }
  labelNode.textContent = text;
  if (action?.label) {
    actBtn.textContent = action.label;
    actBtn.onclick = () => { box.hidden = true; action.action?.(); };
    actBtn.hidden = false;
  } else {
    actBtn.hidden = true;
    actBtn.onclick = null;
  }
  box.hidden = false;
  toastTimer = setTimeout(() => { box.hidden = true; }, action ? 5500 : 3200);
}

function tell(text, warn = false, toastAction) {
  if (!text) {
    $('banner').textContent = '';
    $('banner').dataset.warning = 'false';
    return;
  }
  if (warn || text === t('loading') || text === t('saving')) {
    $('banner').textContent = text;
    $('banner').dataset.warning = String(warn);
  } else {
    if (state.status === 'ready') {
      $('banner').textContent = '';
      $('banner').dataset.warning = 'false';
    }
    showToast(text, toastAction);
  }
}

function setDirtyFlag(nextDirty, nextParentDirty = parentDirty) {
  dirty = nextDirty;
  parentDirty = nextParentDirty;
  const badge = $('detail-dirty-badge');
  if (badge) badge.hidden = !(dirty || parentDirty);
}

function keepChanges(allowParent = false) {
  if (!dirty && (allowParent || !parentDirty)) return true;
  tell(t('unsavedGuard'), true);
  return false;
}

function showDetails(open, focus = true) {
  if (!narrowLayout.matches) return;
  document.body.dataset.detailOpen = String(open);
  if (!focus) return;
  const attr = view === 'tree' ? 'data-node' : `data-${view}-node`;
  const control = open ? $('detail-title') : workspace.querySelector(`[${attr}="${CSS.escape(selected)}"]`);
  (control?.getClientRects().length ? control : $('view-' + view)).focus();
}

function select(id, tab = null, forceRender = false) {
  if (id !== selected) {
    if (!keepChanges()) return;
    selected = id;
    if (tab) detailTab = tab;
    if (!forceRender) previewFocus = null;
    renderList();
    renderDetail();
  } else if (forceRender || (tab && detailTab !== tab)) {
    if (!keepChanges()) return;
    if (tab) detailTab = tab;
    if (!forceRender) previewFocus = null;
    renderDetail();
  }
  showDetails(true);
}

function resetReviewFilters() {
  reviewQueue = 'all';
  $('review-status').value = 'all';
  $('review-missing').checked = false;
}

function prepareTree(node, rows, targetView = 'tree') {
  if (project !== node.project) {
    compared.clear();
    graph.clear(true);
    resetReviewFilters();
    treeStatusFilter = 'all';
    previewCache.clear();
  }
  project = node.project;
  $('projects').value = project;
  selected = node.id;
  $('query').value = '';
  $('query-clear').hidden = true;
  setFulltextMode(false, false);
  treeStatusFilter = 'all';
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const ancestor of branchPath(node, byId).nodes) {
    if (ancestor.id !== node.id) collapsed.delete(ancestor.id);
  }
  setView(targetView, false);
}

function navigate(node, targetView = view === 'graph' ? 'graph' : 'tree') {
  if (!node || pending || !keepChanges()) return;
  prepareTree(node, state.rows, targetView);
  renderList();
  renderDetail();
  showCatalogStatus();
  if (narrowLayout.matches && document.body.dataset.detailOpen === 'true') {
    showDetails(true);
    return;
  }
  if (targetView === 'graph') {
    locateSelected();
    $('graph-scene').querySelector(`[data-graph-node="${node.id}"]`)?.focus({ preventScroll: true });
  } else {
    $('tree').querySelector(`[data-node="${node.id}"]`)?.focus();
  }
}

function showCatalogStatus() {
  if (state.status === 'ready') {
    tell('');
  } else {
    const key = 'catalog_' + state.status;
    tell(t(key) !== key ? t(key) : t('catalog_unknown'), true);
  }
}

function updateView(data) {
  state = data;
  previewCache.clear();
  const projects = new Map(state.rows.map((node) => [node.project, node.projectName]));
  const inApp = state.rows.find((node) => node.id === data.activeId);
  $('chat-strip').hidden = !bridge || inApp?.available !== true;
  $('chat-context').textContent = inApp?.title ?? '';
  $('chat-context').title = inApp?.title ?? '';
  $('find-active').hidden = inApp?.available !== true;
  if (!projects.has(project)) {
    graph.clear(true);
    bulk.reset(true);
    resetReviewFilters();
    treeStatusFilter = 'all';
    showArchived = false;
    project = inApp?.project ?? projects.keys().next().value ?? '';
  }
  if (!state.rows.some((node) => node.id === selected && node.project === project)) {
    selected = inApp?.project === project ? inApp.id : '';
    if (!selected) showDetails(false, false);
  }
  $('projects').replaceChildren(...[...projects].map(([value, title]) => new Option(title, value)));
  if (!projects.size) $('projects').add(new Option(t('noProjects'), ''));
  $('projects').disabled = !projects.size;
  $('projects').value = project;
  for (const id of compared) {
    if (!state.rows.some((node) => node.id === id && node.project === project)) compared.delete(id);
  }
  renderList();
  renderDetail();
  showCatalogStatus();
}

async function run(tool, args = {}, beforeRender, success) {
  if (pending) return false;
  pending = true;
  $('refresh').disabled = true;
  $('refresh').classList.add('spinning');
  $('open-backup').disabled = true;
  $('open-fork').disabled = true;
  $('open-report').disabled = true;
  $('open-project-export').disabled = true;
  $('find-active').disabled = true;
  $('quick-fork').disabled = true;
  $('create-current').disabled = true;
  if (tool === 'tree_update') showToast('');
  else if (state.status === 'loading') tell(t('loading'));
  for (const selector of visibleViews) document.querySelector(selector).inert = true;
  try {
    const result = await app.callServerTool({ name: tool, arguments: args }, { timeout: 8000 });
    if (result.isError || !Array.isArray(result.structuredContent?.rows)) {
      const code = result.structuredContent?.code;
      const errKey = 'err_' + code;
      const fallback = t(errKey) !== errKey ? t(errKey) : t('err_load');
      tell(success ? t('err_refresh_after', { msg: success }) : fallback, true);
      return false;
    }
    dirty = parentDirty = false;
    beforeRender?.(result.structuredContent);
    updateView(result.structuredContent);
    if (success) tell(success);
    else if (tool === 'tree_update') tell(t('savedRecord'));
    return true;
  } catch {
    tell(success ? t('err_refresh_after', { msg: success }) : t('err_connect'), true);
    return false;
  } finally {
    pending = false;
    $('refresh').disabled = false;
    $('refresh').classList.remove('spinning');
    $('open-backup').disabled = !project;
    $('open-fork').disabled = state.status === 'loading';
    $('open-report').disabled = !project;
    $('open-project-export').disabled = !project;
    $('find-active').disabled = false;
    const hasActive = Boolean(activeNode());
    $('create-current').disabled = !hasActive;
    $('quick-fork').disabled = !hasActive;
    $('transfer-current').disabled = !hasActive;
    for (const selector of visibleViews) document.querySelector(selector).inert = false;
  }
}

// Full-Text Transcript Search Controller
function setFulltextMode(enabled, runNow = true) {
  fulltextMode = enabled;
  $('search-fulltext').setAttribute('aria-pressed', String(enabled));
  $('fulltext-panel').hidden = !enabled;
  if (enabled) {
    if (view !== 'tree') setView('tree', false);
    $('tree').hidden = true;
    $('tree-toolbar').hidden = true;
    if (runNow) void triggerFulltextSearch(true);
  } else {
    $('tree').hidden = view !== 'tree';
    $('tree-toolbar').hidden = view !== 'tree';
    $('fulltext-results').replaceChildren();
    $('fulltext-status').textContent = '';
    if (runNow) renderList();
  }
}

function jumpToSearchHit(chatId, number, highlightQuery = '') {
  previewFocus = { id: chatId, number, query: highlightQuery };
  select(chatId, 'preview', true);
}

async function openAndLocateHit(row, snippet, term, { copyPhrase = false } = {}) {
  if (!row) return;
  const phrase = (snippet?.anchor || snippet?.hit || term || '').trim();
  const isDifferent = Boolean(bridge?.canOpen && row.id !== bridge.active());
  if (isDifferent) {
    const stepOpt = Number.isSafeInteger(snippet?.stepIndex) ? { stepIndex: snippet.stepIndex } : undefined;
    bridge.open(row.id, stepOpt).catch(() => tell(t('forkOpenFailed'), true));
  }
  if (copyPhrase && phrase) {
    try { await navigator.clipboard.writeText(phrase); } catch { /* clipboard optional */ }
  }
  jumpToSearchHit(row.id, snippet?.number ?? 1, term);
  const key = copyPhrase
    ? (isDifferent ? 'locateCopiedHost' : 'locateCopiedActive')
    : (isDifferent ? 'locateOpenedMainHost' : 'locateOpenedActive');
  tell(t(key, {
    phrase: phrase.slice(0, 32),
    n: snippet?.number ?? 1,
    turn: snippet?.turn || '?',
  }));
}

function forkFromLocation(row, { focusStep, mode = 'reply', turn = 0, number = 0 }) {
  if (!bridge || !row?.available || focusStep == null) return;
  const focusBanner = turn
    ? t('forkLockedHit', { turn, n: number || '?' })
    : '';
  nativeActions.openFork(row, { focusStep, mode, focusBanner });
}

let ctxMenuAnchor = null;

function positionContextMenu(event) {
  ctxMenuAnchor = event?.target instanceof Node ? event.target : null;
  ctxMenu.hidden = false;
  const rect = ctxMenu.getBoundingClientRect();
  const x = Math.min(event.clientX, window.innerWidth - rect.width - 8);
  const y = Math.min(event.clientY, window.innerHeight - rect.height - 8);
  ctxMenu.style.left = Math.max(8, x) + 'px';
  ctxMenu.style.top = Math.max(8, y) + 'px';
}

function showSearchHitContextMenu(hit, snippet, term, event) {
  event.preventDefault();
  event.stopPropagation();
  hideContextMenu();
  const row = state.rows.find((r) => r.id === hit.id);
  const targetSnippet = snippet ?? hit.snippets?.[0];
  if (!row || !targetSnippet) return;

  const frag = document.createDocumentFragment();
  const addItem = (labelText, glyph, action, disabled = false) => {
    const item = button(labelText, 'ctx-item', () => { hideContextMenu(); action(); }, glyph);
    item.setAttribute('role', 'menuitem');
    item.disabled = disabled;
    frag.append(item);
  };
  const divider = () => frag.append(el('div', '', 'ctx-divider'));

  if (bridge?.canOpen && row.available && row.id !== bridge.active()) {
    addItem(
      t('ctxOpenMainAtHit', { n: targetSnippet.number }),
      ArrowUpRight,
      () => void openAndLocateHit(row, targetSnippet, term),
    );
  }
  addItem(
    t('ctxJumpToHit', { n: targetSnippet.number }),
    LocateFixed,
    () => jumpToSearchHit(row.id, targetSnippet.number, term),
  );
  addItem(
    t('ctxCopyLocate'),
    Clipboard,
    () => void openAndLocateHit(row, targetSnippet, term, { copyPhrase: true }),
  );

  divider();

  if (bridge && row.available) {
    if (targetSnippet.forkAfter != null) {
      const label = targetSnippet.forkAfter === 'latest'
        ? t('ctxForkLatestHit')
        : t('ctxForkAfterHit', { turn: targetSnippet.turn });
      addItem(label, GitBranchPlus, () => forkFromLocation(row, {
        focusStep: targetSnippet.forkAfter,
        mode: 'reply',
        turn: targetSnippet.turn,
        number: targetSnippet.number,
      }));
    } else {
      addItem(
        targetSnippet.subagents ? t('ctxForkHitBlocked') : t('ctxForkHitUnavailable'),
        GitBranchPlus,
        () => {},
        true,
      );
    }
    if (targetSnippet.role === 'user' && targetSnippet.forkBefore != null) {
      addItem(
        t('ctxForkBeforeHit', { turn: targetSnippet.turn }),
        GitBranch,
        () => forkFromLocation(row, {
          focusStep: targetSnippet.forkBefore,
          mode: 'before',
          turn: targetSnippet.turn,
          number: targetSnippet.number,
        }),
      );
    }
  } else {
    addItem(t('ctxForkHitSidecarOnly'), GitBranchPlus, () => {}, true);
  }

  divider();

  addItem(t('ctxViewNotes'), Eye, () => select(row.id, 'notes'));
  addItem(t('ctxHandoff'), Sparkles, () => void openHandoffDialog(row));
  addItem(t('ctxExport'), FileDown, () => openExportDialog({
    project, projectTitle: selectedProject().title, targetId: row.id, targetTitle: row.title, initialScope: 'single',
  }));

  ctxMenu.replaceChildren(frag);
  positionContextMenu(event);
}

async function triggerFulltextSearch(immediate = false) {
  clearTimeout(fulltextTimer);
  if (!fulltextMode) return;
  const term = $('query').value.trim();
  const list = $('fulltext-results');
  const statusEl = $('fulltext-status');
  if (term.length < 2) {
    statusEl.textContent = t('fulltextMinChars');
    list.replaceChildren();
    return;
  }
  const exec = async () => {
    const seq = ++fulltextSeq;
    statusEl.textContent = t('fulltextSearching');
    try {
      const reply = await app.callServerTool({
        name: 'tree_chat_search',
        arguments: { project, query: term },
      }, { timeout: 12000 });
      if (seq !== fulltextSeq || !fulltextMode) return;
      if (reply.isError || !reply.structuredContent) {
        statusEl.textContent = t('err_load');
        list.replaceChildren();
        return;
      }
      const { results, scanned } = reply.structuredContent;
      statusEl.textContent = results.length
        ? `${t('fulltextSummary', { scanned, hits: results.length })} · ${t('fulltextRightClickHint')}`
        : t('fulltextSummary', { scanned, hits: results.length });
      if (!results.length) {
        list.replaceChildren(el('li', t('fulltextEmpty'), 'empty'));
        return;
      }
      const frag = document.createDocumentFragment();
      for (const hit of results) {
        const li = el('li');
        const card = el('div', undefined, 'ft-card');
        card.dataset.active = String(hit.id === selected);
        card.dataset.chatId = hit.id;
        const firstSnippet = hit.snippets[0];
        const headBtn = button('', 'ft-head-btn', () => {
          if (firstSnippet) jumpToSearchHit(hit.id, firstSnippet.number, term);
          else select(hit.id, 'preview');
        });
        headBtn.append(el('span', hit.title, 'ft-title'), el('span', t('fulltextHitCount', { n: hit.totalHits }), 'badge badge-count'));
        headBtn.addEventListener('contextmenu', (e) => showSearchHitContextMenu(hit, firstSnippet, term, e));
        if (bridge?.canOpen && hit.id !== bridge.active()) {
          headBtn.addEventListener('dblclick', () => {
            const row = state.rows.find((r) => r.id === hit.id);
            if (row) openChat(row);
          });
        }
        const snippets = el('div', undefined, 'ft-snippets');
        for (const s of hit.snippets) {
          const line = button('', 'ft-snippet', () => jumpToSearchHit(hit.id, s.number, term));
          line.dataset.number = String(s.number);
          if (s.turn) line.dataset.turn = String(s.turn);
          line.title = t('fulltextRightClickHint');
          const role = el('span', s.role === 'user' ? t('compareRoleUser') : t('compareRoleAi'),
            'role-tag ' + (s.role === 'user' ? 'role-user' : 'role-assistant'));
          line.append(role, document.createTextNode(` #${s.number} ${s.before}`));
          line.append(el('mark', s.hit), document.createTextNode(s.after));
          line.addEventListener('contextmenu', (e) => showSearchHitContextMenu(hit, s, term, e));
          if (bridge?.canOpen && hit.id !== bridge.active()) {
            line.addEventListener('dblclick', () => {
              const row = state.rows.find((r) => r.id === hit.id);
              if (row) void openAndLocateHit(row, s, term);
            });
          }
          snippets.append(line);
        }
        card.append(headBtn, snippets);
        li.append(card);
        frag.append(li);
      }
      list.replaceChildren(frag);
    } catch {
      if (seq === fulltextSeq) statusEl.textContent = t('err_connect');
    }
  };
  if (immediate) void exec();
  else fulltextTimer = setTimeout(exec, 260);
}

// Floating Context Menu
const ctxMenu = $('node-context-menu');
function hideContextMenu() {
  ctxMenuAnchor = null;
  ctxMenu.hidden = true;
  ctxMenu.replaceChildren();
}

function quickPatchNode(node, patch, successMsg) {
  if (pending || !keepChanges()) return;
  void run('tree_update', { id: node.id, revision: node.revision, ...patch }, undefined, successMsg);
}

function showContextMenu(node, event) {
  hideContextMenu();
  const frag = document.createDocumentFragment();
  const addItem = (labelText, glyph, action, disabled = false) => {
    const item = button(labelText, 'ctx-item', () => { hideContextMenu(); action(); }, glyph);
    item.setAttribute('role', 'menuitem');
    item.disabled = disabled;
    frag.append(item);
  };
  const divider = () => frag.append(el('div', '', 'ctx-divider'));

  if (bridge?.canOpen && node.available && node.id !== bridge.active()) {
    addItem(t('ctxOpen'), ArrowUpRight, () => openChat(node));
  }
  addItem(t('ctxPreview'), Eye, () => select(node.id, 'preview'));
  if (bridge && node.available) {
    addItem(t('ctxRename'), Pencil, () => openRenameDialog(node));
  }
  divider();

  // Quick 1-click status row
  const statusRow = el('div', undefined, 'ctx-status-row');
  statusRow.append(el('span', t('ctxStatusLabel'), 'meta'));
  const dots = el('div', undefined, 'ctx-status-dots');
  for (const code of statuses) {
    const dotBtn = button('', 'ctx-dot-btn', () => {
      hideContextMenu();
      quickPatchNode(node, {
        notes: { goal: node.goal, status: code, outcome: node.outcome, artifact: node.artifact },
      }, t('savedRecord'));
    });
    dotBtn.title = statusLabel(code);
    dotBtn.setAttribute('aria-label', statusLabel(code));
    dotBtn.setAttribute('aria-checked', String(node.status === code));
    const dot = el('span', '', 'status-dot');
    dot.dataset.state = code;
    dotBtn.append(dot);
    dots.append(dotBtn);
  }
  statusRow.append(dots);
  frag.append(statusRow);
  divider();

  addItem(node.pinned ? t('ctxUnpin') : t('ctxPin'), node.pinned ? PinOff : Pin, () =>
    quickPatchNode(node, { pinned: !node.pinned }, node.pinned ? t('unpinSaved') : t('pinSaved')));
  addItem(node.archived ? t('ctxUnarchive') : t('ctxArchive'), node.archived ? ArchiveRestore : Archive, () =>
    quickPatchNode(node, { archived: !node.archived }, node.archived ? t('unarchiveSaved') : t('archiveSaved')));

  const inCmp = compared.has(node.id);
  addItem(inCmp ? t('ctxCompareRemove') : t('ctxCompareAdd'), GitCompareArrows, () => {
    if (toggleCompare(node, !inCmp)) { renderList(); renderDetail(); }
  });
  divider();

  addItem(t('ctxHandoff'), Sparkles, () => void openHandoffDialog(node));
  addItem(t('ctxExport'), FileDown, () => openExportDialog({
    project, projectTitle: selectedProject().title, targetId: node.id, targetTitle: node.title, initialScope: 'single',
  }));
  addItem(t('ctxCopyId'), Clipboard, async () => {
    try { await navigator.clipboard.writeText(node.id); tell(t('copySuccess', { name: 'ID' })); }
    catch { /* ignore */ }
  });

  ctxMenu.replaceChildren(frag);
  positionContextMenu(event);
}

document.addEventListener('click', (event) => {
  for (const menu of document.querySelectorAll('.action-menu[open]')) {
    if (!menu.contains(event.target)) menu.open = false;
  }
  if (!ctxMenu.hidden && !ctxMenu.contains(event.target)) hideContextMenu();
});
document.addEventListener('scroll', (event) => {
  if (ctxMenu.hidden) return;
  if (event.target instanceof Node && ctxMenu.contains(event.target)) return;
  if (!ctxMenuAnchor || (event.target instanceof Node && event.target.contains(ctxMenuAnchor))) {
    hideContextMenu();
  }
}, true);

function renderStatusChips() {
  const host = $('tree-status-chips');
  const buttons = treeChipFilters.map((code) => {
    const labelText = code === 'all' ? t('statusAll') : statusLabel(code);
    const chip = button('', 'filter-chip', () => {
      if (treeStatusFilter === code) return;
      treeStatusFilter = code;
      renderList();
    });
    if (code !== 'all') {
      const dot = el('span', '', 'status-dot');
      dot.dataset.state = code;
      chip.append(dot);
    }
    chip.append(document.createTextNode(labelText));
    chip.setAttribute('aria-pressed', String(treeStatusFilter === code));
    return chip;
  });
  host.replaceChildren(...buttons);
}

function updateTabBadges() {
  const projectRows = state.rows.filter((node) => node.project === project);
  const visibleTotal = showArchived ? projectRows.length : projectRows.filter((n) => !n.archived).length;
  $('list-count').textContent = visibleTotal ? String(visibleTotal) : '';
  const archivedCount = projectRows.filter((n) => n.archived).length;
  const archBtn = $('tree-archived-toggle');
  archBtn.hidden = archivedCount === 0;
  archBtn.setAttribute('aria-pressed', String(showArchived));
  archBtn.replaceChildren(icon(Archive), el('span', String(archivedCount)));

  const sortBtn = $('tree-sort-mode');
  sortBtn.setAttribute('aria-pressed', String(treeSortMode === 'recent'));
  const sortTitle = treeSortMode === 'recent' ? t('sortRecentTitle') : t('sortHierarchyTitle');
  sortBtn.title = sortTitle;
  sortBtn.setAttribute('aria-label', sortTitle);
  sortBtn.replaceChildren(icon(treeSortMode === 'recent' ? Clock : ListTree));

  const searched = reviewRows(state.rows, { project, query: '', status: 'all', missing: false });
  const counts = reviewQueueCounts(searched);
  const attention = counts.missing_outcome + counts.check;
  const badge = $('review-badge');
  badge.textContent = attention ? String(attention) : '';
  badge.hidden = !attention || state.status !== 'ready';
}

function renderList() {
  updateTabBadges();
  if (fulltextMode) {
    $('tree-toolbar').hidden = true;
    $('tree').hidden = true;
    $('fulltext-panel').hidden = false;
    compareButton();
    return;
  }
  $('tree-toolbar').hidden = view !== 'tree';
  if (view === 'tree') {
    $('tree').hidden = false;
    renderStatusChips();
  }
  if (view === 'review') renderReview();
  else if (view === 'graph') {
    graph.render(state.rows, { project, query: query(), collapsed, selected, activeId: currentHostId(), showArchived });
  } else {
    renderTree();
  }
  compareButton();
}

function locateSelected() {
  if (!selected || view !== 'graph') return;
  if (!graph.contains(selected)) {
    const node = state.rows.find((row) => row.id === selected && row.project === project);
    if (!node) return;
    const byId = new Map(state.rows.filter((row) => row.project === project).map((row) => [row.id, row]));
    for (const ancestor of branchPath(node, byId).nodes) {
      if (ancestor.id !== selected) collapsed.delete(ancestor.id);
    }
    renderList();
    if (!graph.contains(selected)) {
      $('query').value = selected;
      $('query-clear').hidden = false;
      renderList();
    }
  }
  graph.center(selected);
}

function toggleCompare(node, checked) {
  if (checked && compared.size >= 2) {
    tell(t('compareMaxWarn'), true);
    return false;
  }
  if (checked) compared.add(node.id);
  else compared.delete(node.id);
  compareButton();
  return true;
}

function comparePick(node) {
  const pick = el('input', undefined, 'compare-check');
  pick.type = 'checkbox';
  pick.checked = compared.has(node.id);
  pick.title = t('addToCompare');
  pick.setAttribute('aria-label', t('compareAria', { title: node.title }));
  pick.addEventListener('change', () => {
    if (!toggleCompare(node, pick.checked)) {
      pick.checked = false;
      return;
    }
    if (selected === node.id) renderDetail();
  });
  return pick;
}

function setView(next, render = true) {
  if (fulltextMode && next !== 'tree') setFulltextMode(false, false);
  if (view === next) return;
  view = next;
  workspace.dataset.view = view;
  const backKey = { tree: 'backToTree', graph: 'backToGraph', review: 'backToReview' }[view];
  const backSpan = $('detail-back').querySelector('span');
  if (backSpan) {
    backSpan.dataset.i18n = backKey;
    backSpan.textContent = t(backKey);
  }
  for (const id of ['tree', 'review', 'graph']) {
    $('view-' + id).setAttribute('aria-pressed', String(id === view));
    $(id).hidden = id !== view;
  }
  if (view !== 'tree') $('tree').replaceChildren();
  if (view !== 'review') {
    bulk.reset(true);
    $('review-list').replaceChildren();
  }
  if (view !== 'graph') graph.clear();
  if (render) {
    renderList();
    if (view === 'graph') graph.center(selected);
  }
}

function statusBadge(status) {
  return el('span', statusLabel(status), `badge badge-${status}`);
}

function renderReview() {
  const ready = state.status === 'ready';
  if (!ready && reviewQueue !== 'all') {
    resetReviewFilters();
    bulk.reset();
  }
  const searched = reviewRows(state.rows, { project, query: query(), status: 'all', missing: false });
  const counts = reviewQueueCounts(searched);
  const filters = reviewFilters();
  for (const [key, control] of queueButtons) {
    control.firstElementChild.textContent = queueLabel(key);
    control.lastElementChild.textContent = ready || key === 'all' ? String(counts[key]) : '—';
    control.disabled = !project || (!ready && key !== 'all');
    control.setAttribute('aria-pressed', String(key === reviewQueue && filters.status === 'all' && !filters.missing));
  }
  const rows = reviewRows(state.rows, { project, ...filters, query: query() });
  bulk.setRows(rows);
  $('review-count').textContent = t('countRecords', { n: rows.length });
  const list = $('review-list');
  const items = document.createDocumentFragment();
  for (const node of rows) {
    const row = el('li', undefined, 'review-row');
    row.dataset.active = node.id === selected;
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); showContextMenu(node, e); });
    const name = button('', 'review-name', () => {
      select(node.id);
      if (!narrowLayout.matches) list.querySelector(`[data-review-node="${node.id}"]`)?.focus();
    });
    name.dataset.reviewNode = node.id;
    name.setAttribute('aria-pressed', String(node.id === selected));
    name.title = node.title;
    name.append(el('span', node.title, 'review-title'), el('span', node.outcome || t('noOutcome'), 'review-outcome'));
    if (node.outcome) name.lastElementChild.title = node.outcome;
    const statusCell = el('span', undefined, 'review-state');
    statusCell.append(node.status === 'undecided' ? el('span', statusLabel(node.status), 'meta') : statusBadge(node.status));
    if (needsOutcome(node) && reviewQueue !== 'check') statusCell.append(el('small', t('missingOutcomeBadge'), 'review-warning'));
    if (node.available === false) statusCell.append(el('small', node.moved ? t('movedBadge') : t('unavailableBadge'), 'review-warning'));
    row.append(name, statusCell, bulk.active() ? bulk.pick(node) : comparePick(node));
    items.append(row);
  }
  if (!rows.length) items.append(el('li', t('emptyReview'), 'empty'));
  list.replaceChildren(items);
}

function countAllDescendants(id, childrenMap) {
  let count = 0;
  const stack = [...(childrenMap.get(id) ?? [])];
  while (stack.length) {
    const item = stack.pop();
    count++;
    for (const child of childrenMap.get(item.id) ?? []) stack.push(child);
  }
  return count;
}

function buildTreeRowElement(node, depth, { descendants = [], expanded = true, forceOpen = false, children = null, container }) {
  const row = el('li', undefined, 'node-row');
  row.style.setProperty('--depth', String(Math.min(depth, 8)));
  row.dataset.depth = String(Math.min(depth, 8));
  row.dataset.active = node.id === selected;
  if (node.archived) row.dataset.archived = 'true';
  row.addEventListener('contextmenu', (e) => { e.preventDefault(); showContextMenu(node, e); });

  if (descendants.length) {
    const toggle = button('', 'toggle', () => {
      if (collapsed.has(node.id)) collapsed.delete(node.id); else collapsed.add(node.id);
      renderTree();
      container.querySelector(`[data-toggle="${node.id}"]`)?.focus();
    }, expanded ? ChevronDown : ChevronRight);
    toggle.dataset.toggle = node.id;
    toggle.disabled = forceOpen;
    toggle.title = expanded ? t('fold') : t('unfold');
    toggle.setAttribute('aria-label', `${toggle.title} ${node.title}`);
    toggle.setAttribute('aria-expanded', String(expanded));
    row.append(toggle);
  } else if (treeSortMode === 'hierarchy') {
    row.append(el('span', '', 'leaf'));
  }

  const titleBtn = button('', 'node-title', () => {
    select(node.id);
    if (!narrowLayout.matches) container.querySelector(`[data-node="${node.id}"]`)?.focus();
  });
  titleBtn.dataset.node = node.id;
  titleBtn.title = node.title;
  titleBtn.setAttribute('aria-pressed', String(node.id === selected));
  const isHostCurrent = node.id === state.activeId && node.available === true;
  titleBtn.dataset.hostCurrent = String(isHostCurrent);
  if (bridge?.canOpen && node.available && node.id !== bridge.active()) {
    titleBtn.addEventListener('dblclick', () => openChat(node));
  }

  const dot = el('span', '', 'status-dot');
  dot.dataset.state = node.status;
  const mainCol = el('span', undefined, 'node-main');
  const nameLine = el('span', undefined, 'node-name-line');
  if (node.pinned) {
    const pinIcon = icon(Pin);
    pinIcon.classList.add('node-pin-icon');
    nameLine.append(pinIcon);
  }
  nameLine.append(dot, el('span', node.title, 'node-name-text'));
  if (descendants.length && !expanded && children) {
    nameLine.append(el('span', t('hiddenChildren', { n: countAllDescendants(node.id, children) }), 'badge badge-count'));
  }
  mainCol.append(nameLine);

  const metaLine = el('span', undefined, 'node-meta-line');
  if (isHostCurrent) metaLine.append(el('small', t('hostCurrentBadge'), 'badge badge-current'));
  if (node.archived) metaLine.append(el('small', t('archivedBadge'), 'badge badge-paused'));
  if (node.available === false) metaLine.append(el('small', t('unavailableBadge'), 'badge badge-warn'));
  else if (node.status !== 'undecided') metaLine.append(statusBadge(node.status));
  if (metaLine.childElementCount) mainCol.append(metaLine);

  titleBtn.append(mainCol);
  row.append(titleBtn);

  const relTime = formatRelativeTime(node.updatedAt);
  if (relTime || (node.stepCount && node.stepCount > 0)) {
    const statText = relTime || t('stepsShort', { n: node.stepCount });
    const statEl = el('span', statText, 'node-stats');
    if (node.stepCount) statEl.title = t('stepsShort', { n: node.stepCount });
    row.append(statEl);
  }

  const rowActions = el('div', undefined, 'row-actions');
  if (bridge?.canOpen && node.available && node.id !== bridge.active()) {
    const open = button('', 'icon-button row-open-btn', () => openChat(node), ArrowUpRight);
    open.title = t('openChat');
    open.setAttribute('aria-label', t('openChat') + '：' + node.title);
    rowActions.append(open);
  }
  rowActions.append(comparePick(node));
  row.append(rowActions);
  return row;
}

function renderTree() {
  const container = $('tree');
  const scroll = container.scrollTop;
  const key = query();
  const rawRows = state.rows.filter((node) => node.project === project && (showArchived || !node.archived));
  const foldGroup = $('tree-fold-group');

  if (treeSortMode === 'recent') {
    foldGroup.hidden = true;
    const matched = rawRows.filter((row) =>
      (treeStatusFilter === 'all' || row.status === treeStatusFilter) && matchesSearch(row, key));
    const pinned = matched.filter((r) => r.pinned);
    const rest = matched.filter((r) => !r.pinned).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    const groups = [];
    if (pinned.length) groups.push([t('dateGroupPinned'), pinned]);
    const buckets = { today: [], week: [], older: [] };
    for (const r of rest) buckets[dateBucket(r.updatedAt)].push(r);
    if (buckets.today.length) groups.push([t('dateGroupToday'), buckets.today]);
    if (buckets.week.length) groups.push([t('dateGroupWeek'), buckets.week]);
    if (buckets.older.length) groups.push([t('dateGroupOlder'), buckets.older]);

    const items = document.createDocumentFragment();
    for (const [heading, rows] of groups) {
      const hdr = el('li', undefined, 'date-group-header');
      hdr.append(el('span', heading), el('span', String(rows.length)));
      items.append(hdr);
      for (const node of rows) items.append(buildTreeRowElement(node, 0, { container }));
    }
    if (!items.childNodes.length) appendEmptyTreeNotice(items, key);
    container.replaceChildren(items);
    container.scrollTop = scroll;
    return;
  }

  const byId = new Map(rawRows.map((node) => [node.id, node]));
  const allowed = new Set();
  for (const row of rawRows) {
    const statusOk = treeStatusFilter === 'all' || row.status === treeStatusFilter;
    if (statusOk && matchesSearch(row, key)) {
      for (let id = row.id; id && byId.has(id) && !allowed.has(id); id = byId.get(id).parent) allowed.add(id);
    }
  }
  const children = new Map([[null, []]]);
  for (const row of rawRows) {
    if (!allowed.has(row.id)) continue;
    const parent = allowed.has(row.parent) ? row.parent : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(row);
  }
  // Float pinned root items cleanly to the top
  const roots = children.get(null) ?? [];
  roots.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  const hasAnyParent = rawRows.some((row) => (children.get(row.id)?.length ?? 0) > 0);
  foldGroup.hidden = !hasAnyParent;
  $('tree-expand-all').disabled = !hasAnyParent || !collapsed.size;
  $('tree-collapse-all').disabled = !hasAnyParent;

  const items = document.createDocumentFragment();
  const queue = roots.map((node) => [node, 0]).reverse();
  const forceOpen = Boolean(key || treeStatusFilter !== 'all');
  while (queue.length) {
    const [node, depth] = queue.pop();
    const descendants = children.get(node.id) ?? [];
    const expanded = Boolean(forceOpen || !collapsed.has(node.id));
    items.append(buildTreeRowElement(node, depth, { descendants, expanded, forceOpen, children, container }));
    if (expanded) {
      for (let i = descendants.length - 1; i >= 0; i--) queue.push([descendants[i], depth + 1]);
    }
  }
  if (!items.childNodes.length) appendEmptyTreeNotice(items, key);
  container.replaceChildren(items);
  container.scrollTop = scroll;
}

function appendEmptyTreeNotice(items, key) {
  if (key || treeStatusFilter !== 'all') {
    const li = el('li', undefined, 'empty empty-row');
    li.append(el('span', t('emptyTreeSearch')), button(t('clearFiltersBtn'), 'pill-button', () => {
      $('query').value = '';
      $('query-clear').hidden = true;
      treeStatusFilter = 'all';
      renderList();
    }));
    if (key.length >= 2) {
      li.append(button(t('fulltextPromptHint'), 'pill-button', () => setFulltextMode(true, true), Search));
    }
    items.append(li);
  } else {
    items.append(el('li', t('emptyTree'), 'empty'));
  }
}

function compareButton() {
  const trigger = $('open-compare');
  const labelSpan = trigger.querySelector('span');
  const text = compared.size ? t('compareBtnCount', { n: compared.size }) : t('compareBtn');
  if (labelSpan) labelSpan.textContent = text;
  trigger.dataset.active = String(compared.size > 0);
  trigger.disabled = state.rows.filter((node) => node.project === project).length < 2 || bulk.active();
}

function openChat(node) {
  if (!node?.available || !bridge?.canOpen || !keepChanges()) return;
  void bridge.open(node.id).catch(() => tell(t('forkOpenFailed'), true));
}

function fieldLabel(text, control) {
  const wrapper = el('label');
  wrapper.append(el('span', text), control);
  control.setAttribute('aria-label', text);
  return wrapper;
}

function notesInput(kind, value, placeholder) {
  const control = el(kind);
  control.value = value;
  control.maxLength = 2000;
  if (placeholder) control.placeholder = placeholder;
  control.addEventListener('input', () => setDirtyFlag(true));
  return control;
}

function lineagePanel(node) {
  const { nodes, end, children, siblings } = branchFamily(node, state.rows);
  const nav = el('nav', undefined, 'lineage');
  nav.setAttribute('aria-label', t('branchRelations'));
  const path = el('ol', undefined, 'lineage-path');
  path.setAttribute('aria-label', t('lineagePath'));
  const heading = el('div', end === 'missing' ? t('lineageMissing') :
    end === 'cycle' ? t('lineageCycle') : t('lineagePath'), 'lineage-label');
  for (const ancestor of nodes) {
    const step = el('li');
    if (path.childElementCount) step.append(icon(ChevronRight));
    const current = ancestor.id === node.id;
    const item = current
      ? el('span', ancestor.title, 'lineage-name')
      : button(ancestor.title, 'jump lineage-name', () => navigate(ancestor));
    if (current) item.setAttribute('aria-current', 'true');
    item.title = ancestor.title;
    step.append(item);
    path.append(step);
  }
  const relations = (name, rows, open) => {
    const details = el('details', undefined, 'lineage-group');
    details.open = open;
    const summary = el('summary', `${name} · ${rows.length}`);
    const list = el('ul');
    list.setAttribute('aria-label', name);
    for (const item of rows) {
      const row = el('li');
      const jump = button('', 'jump lineage-link', () => navigate(item), ArrowUpRight);
      jump.append(el('span', item.title));
      jump.title = item.title;
      if (item.available === false) jump.append(el('small', t('unavailableBadge'), 'meta'));
      row.append(jump);
      list.append(row);
    }
    details.append(summary, list);
    return details;
  };
  nav.append(heading, path);
  if (children.length) nav.append(relations(t('childBranches'), children, true));
  if (siblings.length) nav.append(relations(t('siblingBranches'), siblings, false));
  return nav;
}

function appendHighlightedText(container, text, highlightQuery) {
  const needle = String(highlightQuery ?? '').trim();
  if (needle.length < 2) {
    container.textContent = text;
    return;
  }
  const lower = text.toLowerCase();
  const needleLower = needle.toLowerCase();
  let cursor = 0;
  let hits = 0;
  let pos = lower.indexOf(needleLower, cursor);
  if (pos === -1) {
    container.textContent = text;
    return;
  }
  while (pos !== -1 && hits < 40) {
    if (pos > cursor) container.append(document.createTextNode(text.slice(cursor, pos)));
    container.append(el('mark', text.slice(pos, pos + needle.length)));
    cursor = pos + needle.length;
    hits++;
    pos = lower.indexOf(needleLower, cursor);
  }
  if (cursor < text.length) container.append(document.createTextNode(text.slice(cursor)));
}

function showPreviewMsgContextMenu(node, msg, event) {
  event.preventDefault();
  event.stopPropagation();
  hideContextMenu();
  const frag = document.createDocumentFragment();
  const addItem = (labelText, glyph, action, disabled = false) => {
    const item = button(labelText, 'ctx-item', () => { hideContextMenu(); action(); }, glyph);
    item.setAttribute('role', 'menuitem');
    item.disabled = disabled;
    frag.append(item);
  };
  if (bridge && node.available) {
    if (msg.forkAfter != null) {
      const label = msg.forkAfter === 'latest'
        ? t('ctxForkLatestHit')
        : t('ctxForkAfterHit', { turn: msg.turn });
      addItem(label, GitBranchPlus, () => forkFromLocation(node, {
        focusStep: msg.forkAfter, mode: 'reply', turn: msg.turn, number: msg.number,
      }));
    } else {
      addItem(msg.subagents ? t('ctxForkHitBlocked') : t('ctxForkHitUnavailable'), GitBranchPlus, () => {}, true);
    }
    if (msg.role === 'user' && msg.forkBefore != null) {
      addItem(t('ctxForkBeforeHit', { turn: msg.turn }), GitBranch, () => forkFromLocation(node, {
        focusStep: msg.forkBefore, mode: 'before', turn: msg.turn, number: msg.number,
      }));
    }
  } else {
    addItem(t('ctxForkHitSidecarOnly'), GitBranchPlus, () => {}, true);
  }
  addItem(t('ctxCopyLocate'), Clipboard, async () => {
    const phrase = msg.text.replace(/\s+/g, ' ').trim().slice(0, 48);
    try { await navigator.clipboard.writeText(phrase); } catch { /* ignore */ }
    tell(t('locateCopiedActive', { phrase: phrase.slice(0, 32), n: msg.number }));
  });
  ctxMenu.replaceChildren(frag);
  positionContextMenu(event);
}

function scrollInsidePane(targetEl) {
  let scroller = targetEl?.parentElement;
  while (scroller && scroller !== document.body) {
    const oy = getComputedStyle(scroller).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && scroller.scrollHeight > scroller.clientHeight + 2) {
      const box = scroller.getBoundingClientRect();
      const rect = targetEl.getBoundingClientRect();
      const nextTop = scroller.scrollTop + (rect.top - box.top) - (box.height - rect.height) / 2;
      scroller.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
      return;
    }
    scroller = scroller.parentElement;
  }
}

async function mountPreviewPane(node, hostEl) {
  const seq = ++previewSeq;
  const focus = previewFocus?.id === node.id ? previewFocus : null;
  const focusNum = focus?.number ?? null;
  const highlightQuery = focus?.query ?? '';

  const defaultCached = previewCache.get(node.id);
  const coversFocus = (data) => !focusNum ||
    (data?.messages?.length && data.messages[0].number <= focusNum && data.messages.at(-1).number >= focusNum);
  const cacheKey = focusNum ? `${node.id}@${focusNum}` : node.id;
  const cached = coversFocus(defaultCached) ? defaultCached : previewCache.get(cacheKey);

  const renderData = (data) => {
    const frag = document.createDocumentFragment();
    const { stats, messages, totalMessages, truncated, windowStart, windowEnd } = data;
    const card = el('div', undefined, 'health-card');
    const top = el('div', undefined, 'health-top');
    const healthKey = stats.health === 'compaction_risk' ? 'healthRisk' : stats.health === 'heavy' ? 'healthHeavy' : 'healthHealthy';
    const healthPill = el('span', t(healthKey), 'health-pill');
    healthPill.dataset.health = stats.health;
    const tokenStr = (stats.tokenSource === 'telemetry' ? '' : '~') + formatTokenCount(stats.estimatedTokens);
    const metrics = el('span', t('metricsLine', {
      turns: stats.turns, msgs: stats.messageCount, tokens: tokenStr, tools: stats.toolCalls,
    }), 'health-metrics');
    if (stats.model) metrics.title = stats.model;
    top.append(healthPill, metrics);

    const actions = el('div', undefined, 'health-actions');
    const handoffBtn = button(t('handoffBtn'), 'pill-button', () => void openHandoffDialog(node), Sparkles);
    handoffBtn.title = t('handoffTitle');
    handoffBtn.dataset.active = String(stats.health === 'compaction_risk');
    actions.append(handoffBtn);
    card.append(top, actions);
    frag.append(card);

    if (truncated) {
      if (focusNum && windowStart && windowEnd && windowEnd < totalMessages) {
        const bar = el('div', undefined, 'preview-window-bar');
        bar.append(
          el('span', t('previewWindowRange', { start: windowStart, end: windowEnd, total: totalMessages, focus: focusNum })),
          button(t('previewBackLatest'), 'text-button compact-btn', () => {
            previewFocus = null;
            void mountPreviewPane(node, hostEl);
          }),
        );
        frag.append(bar);
      } else {
        frag.append(el('p', t('previewTruncated', { shown: messages.length, total: totalMessages }), 'meta'));
      }
    }
    const stream = el('div', undefined, 'preview-stream');
    let targetEl = null;
    if (!messages.length) {
      stream.append(el('p', t('previewEmpty'), 'empty'));
    } else {
      for (const m of messages) {
        const isTarget = focusNum != null && m.number === focusNum;
        const msgEl = el('article', undefined, 'preview-msg' + (isTarget ? ' preview-msg-target' : ''));
        msgEl.dataset.role = m.role;
        msgEl.dataset.number = String(m.number);
        if (m.turn) msgEl.dataset.turn = String(m.turn);
        if (isTarget) targetEl = msgEl;

        const head = el('div', undefined, 'preview-msg-head');
        const metaGroup = el('div', undefined, 'preview-msg-meta');
        metaGroup.append(
          el('span', m.role === 'user' ? t('compareRoleUser') : t('compareRoleAi'),
            'role-tag ' + (m.role === 'user' ? 'role-user' : 'role-assistant')),
          el('span', '#' + m.number, 'meta'),
        );
        head.append(metaGroup);
        if (bridge && node.available && m.forkAfter != null) {
          const forkBtn = button(t('previewForkHere'), 'preview-msg-fork', (e) => {
            e.stopPropagation();
            forkFromLocation(node, { focusStep: m.forkAfter, mode: 'reply', turn: m.turn, number: m.number });
          }, GitBranchPlus);
          forkBtn.title = m.forkAfter === 'latest'
            ? t('ctxForkLatestHit')
            : t('ctxForkAfterHit', { turn: m.turn });
          head.append(forkBtn);
        }

        const body = el('p', undefined, 'preview-msg-body');
        appendHighlightedText(body, m.text + (m.clipped ? t('compareTruncated') : ''), highlightQuery);
        msgEl.append(head, body);
        msgEl.addEventListener('contextmenu', (e) => showPreviewMsgContextMenu(node, m, e));
        stream.append(msgEl);
      }
    }
    frag.append(stream);
    hostEl.replaceChildren(frag);
    if (targetEl) {
      requestAnimationFrame(() => scrollInsidePane(targetEl));
    }
  };

  if (cached) { renderData(cached); return; }
  hostEl.replaceChildren(el('p', t('previewLoading'), 'meta'));
  try {
    const args = focusNum ? { id: node.id, focusNumber: focusNum } : { id: node.id };
    const reply = await app.callServerTool({ name: 'tree_chat_preview', arguments: args }, { timeout: 10000 });
    if (seq !== previewSeq) return;
    if (reply.isError || !reply.structuredContent) {
      hostEl.replaceChildren(el('p', t('previewEmpty'), 'empty'));
      return;
    }
    previewCache.set(cacheKey, reply.structuredContent);
    if (!focusNum || reply.structuredContent.windowEnd >= reply.structuredContent.totalMessages) {
      previewCache.set(node.id, reply.structuredContent);
    }
    renderData(reply.structuredContent);
  } catch {
    if (seq === previewSeq) hostEl.replaceChildren(el('p', t('previewEmpty'), 'empty'));
  }
}

function renderDetail() {
  const panel = $('detail');
  currentSaveHandler = null;
  const node = state.rows.find((row) => row.id === selected);
  if (!node) {
    delete panel.dataset.detailId;
    const emptyBox = el('div', undefined, 'detail-empty-box');
    const iconBox = el('div', undefined, 'detail-empty-icon');
    iconBox.append(icon(GitBranch));
    emptyBox.append(iconBox, el('p', t('noSelection'), 'detail-empty-title'), el('p', t('noSelectionHint'), 'detail-empty-hint'));
    panel.replaceChildren(emptyBox);
    return;
  }

  const relationOpen = panel.dataset.detailId === node.id && panel.querySelector('.relation-section')?.open;
  panel.dataset.detailId = node.id;
  const parent = state.rows.find((row) => row.id === node.parent && row.project === node.project);
  const family = branchFamily(node, state.rows);

  const fragments = [];

  if (family.nodes.length > 1) {
    const crumbs = el('div', undefined, 'detail-breadcrumb');
    for (const ancestor of family.nodes.slice(0, -1)) {
      const btn = button(ancestor.title, 'crumb-btn', () => navigate(ancestor));
      btn.title = ancestor.title;
      crumbs.append(btn, icon(ChevronRight));
    }
    fragments.push(crumbs);
  }

  const title = el('h3', node.title);
  title.id = 'detail-title';
  title.tabIndex = -1;
  const detailHeader = el('div', undefined, 'detail-header');
  const detailHeading = el('div', undefined, 'detail-heading');
  detailHeading.append(el('span', t('detailEyebrow'), 'eyebrow'), title);
  detailHeader.append(detailHeading);

  const idNode = el('p', node.id, 'meta editable-id');
  const copyBtn = (labelText, nameForToast, value, target) => button(labelText, 'text-button', async () => {
    try { await navigator.clipboard.writeText(value); tell(t('copySuccess', { name: nameForToast })); }
    catch {
      const range = document.createRange();
      range.selectNodeContents(target);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      tell(t('copySelected', { name: nameForToast }));
    }
  }, Clipboard);

  const info = el('details', undefined, 'action-menu');
  const menu = el('div', undefined, 'menu-items');
  const copyId = copyBtn(t('copyId'), '会话 ID', node.id, idNode);
  copyId.dataset.keepMenu = '';
  if (bridge && node.available) menu.append(button(t('ctxRename'), 'text-button', () => openRenameDialog(node), Pencil));
  menu.append(
    button(node.pinned ? t('ctxUnpin') : t('ctxPin'), 'text-button', () =>
      quickPatchNode(node, { pinned: !node.pinned }, node.pinned ? t('unpinSaved') : t('pinSaved')), node.pinned ? PinOff : Pin),
    button(node.archived ? t('ctxUnarchive') : t('ctxArchive'), 'text-button', () =>
      quickPatchNode(node, { archived: !node.archived }, node.archived ? t('unarchiveSaved') : t('archiveSaved')), node.archived ? ArchiveRestore : Archive),
    button(t('ctxHandoff'), 'text-button', () => void openHandoffDialog(node), Sparkles),
    button(t('ctxExport'), 'text-button', () => openExportDialog({
      project, projectTitle: selectedProject().title, targetId: node.id, targetTitle: node.title, initialScope: 'single',
    }), FileDown),
    el('div', '', 'menu-divider'),
    copyBtn(t('copyTitle'), '会话名称', node.title, title),
    copyId,
    idNode,
  );
  if (node.available) menu.append(button(t('otherCreateMethods'), 'text-button', () => openForkHandoff(node), GitBranchPlus));
  const optionsSummary = el('summary', undefined, 'icon-button');
  optionsSummary.setAttribute('aria-label', t('sessionOptions'));
  optionsSummary.title = t('sessionOptions');
  optionsSummary.append(icon(Ellipsis));
  info.append(optionsSummary, menu);
  setupMenu(info);
  detailHeader.append(info);
  fragments.push(detailHeader);

  // Quick action pills
  const quick = el('div', undefined, 'detail-quick');
  if (bridge?.canOpen && node.available && node.id !== bridge.active()) {
    const openPill = button(t('openChat'), 'pill-button', () => openChat(node), ArrowUpRight);
    openPill.dataset.active = 'true';
    quick.append(openPill);
  }
  const projectRows = state.rows.filter((row) => row.project === project);
  if (projectRows.length >= 2) {
    const inCmp = compared.has(node.id);
    const cmpPill = button(inCmp ? t('inCompare') : t('addToCompare'), 'pill-button', () => {
      if (toggleCompare(node, !compared.has(node.id))) {
        renderList();
        renderDetail();
      }
    }, inCmp ? Check : GitCompareArrows);
    cmpPill.dataset.active = String(inCmp);
    quick.append(cmpPill);
  }
  const exportQuick = button(t('exportChatBtn'), 'pill-button', () => openExportDialog({
    project, projectTitle: selectedProject().title, targetId: node.id, targetTitle: node.title, initialScope: 'single',
  }), FileDown);
  exportQuick.title = t('exportChatTitle');
  quick.append(exportQuick);
  fragments.push(quick);

  // Detail Sub-Tabs: Notes | Chat Preview
  const tabs = el('div', undefined, 'detail-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', t('detailEyebrow'));
  const notesTabBtn = button(t('detailTabNotes'), '', () => {
    if (detailTab === 'notes') return;
    detailTab = 'notes';
    renderDetail();
  });
  notesTabBtn.id = 'detail-tab-notes';
  notesTabBtn.setAttribute('aria-pressed', String(detailTab === 'notes'));
  const previewTabBtn = button(t('detailTabPreview'), '', () => {
    if (detailTab === 'preview' || !keepChanges()) return;
    detailTab = 'preview';
    renderDetail();
  });
  previewTabBtn.id = 'detail-tab-preview';
  previewTabBtn.setAttribute('aria-pressed', String(detailTab === 'preview'));
  tabs.append(notesTabBtn, previewTabBtn);
  fragments.push(tabs);

  if (detailTab === 'preview') {
    const previewPane = el('div', undefined, 'preview-pane');
    fragments.push(previewPane);
    panel.replaceChildren(...fragments);
    void mountPreviewPane(node, previewPane);
    return;
  }

  // Collapsible relations
  const choices = el('select');
  choices.add(new Option(t('noParent'), ''));
  for (const item of state.rows.filter((row) => row.project === project && row.id !== node.id && row.available)) {
    choices.add(new Option(item.title, item.id));
  }
  if (parent && !parent.available) choices.add(new Option(parent.title, parent.id));
  choices.value = node.parent ?? '';
  choices.disabled = !node.available || state.status !== 'ready';
  const attach = button(t('saveParent'), 'text-button', () => {
    if (keepChanges(true)) run('tree_update', { id: node.id, revision: node.revision, parent: choices.value || null });
  }, Link2);
  attach.disabled = choices.disabled || choices.value === (node.parent ?? '');
  choices.addEventListener('change', () => {
    setDirtyFlag(dirty, choices.value !== (node.parent ?? ''));
    attach.disabled = !parentDirty;
  });
  const relationship = el('div', undefined, 'parent-row');
  relationship.append(fieldLabel(t('parentLabel'), choices), attach);

  const relation = el('details', undefined, 'relation-section');
  relation.open = Boolean(relationOpen);
  const relationTitle = el('summary');
  relationTitle.append(icon(ChevronRight), el('span', t('branchRelations')));
  if (parent) {
    const source = el('span', parent.title, 'relation-source');
    source.title = parent.title;
    relationTitle.append(source);
  }
  relation.append(
    relationTitle,
    lineagePanel(node),
    ...(node.origin === 'fork_receipt' ? [el('p', t('originReceipt'), 'meta')]
      : node.origin === 'native_confirmed' ? [el('p', t('originNative'), 'meta')] : []),
    relationship,
  );
  fragments.push(relation);

  // Branch Notes Form with Interactive Status Pills
  let currentStatus = node.status;
  const statusGroup = el('div', undefined, 'status-pills');
  statusGroup.setAttribute('role', 'radiogroup');
  statusGroup.setAttribute('aria-label', t('statusLabel'));

  const pillMap = new Map();
  const selectStatus = (val, markDirty = true) => {
    currentStatus = val;
    for (const [k, btn] of pillMap) btn.setAttribute('aria-checked', String(k === val));
    if (markDirty) setDirtyFlag(true);
  };
  for (const code of statuses) {
    const pill = button('', 'status-pill', () => selectStatus(code, true));
    pill.setAttribute('role', 'radio');
    pill.dataset.state = code;
    pill.setAttribute('aria-checked', String(code === currentStatus));
    const dot = el('span', '', 'status-dot');
    dot.dataset.state = code;
    pill.append(dot, document.createTextNode(statusLabel(code)));
    pill.addEventListener('keydown', (e) => {
      const idx = statuses.indexOf(code);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = statuses[(idx + 1) % statuses.length];
        selectStatus(next, true);
        pillMap.get(next).focus();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = statuses[(idx - 1 + statuses.length) % statuses.length];
        selectStatus(prev, true);
        pillMap.get(prev).focus();
      }
    });
    pillMap.set(code, pill);
    statusGroup.append(pill);
  }

  const goal = notesInput('input', node.goal, t('goalPlaceholder'));
  const outcome = notesInput('textarea', node.outcome, t('outcomePlaceholder'));
  const artifact = notesInput('input', node.artifact, t('artifactPlaceholder'));

  const artifactWrap = el('div', undefined, 'artifact-row');
  const copyArtBtn = button('', 'icon-button mini-icon', async () => {
    if (!artifact.value.trim()) return;
    try { await navigator.clipboard.writeText(artifact.value.trim()); tell(t('copySuccess', { name: t('artifactLabel') })); }
    catch { artifact.focus(); artifact.select(); }
  }, Clipboard);
  copyArtBtn.title = t('copyArtifact');
  copyArtBtn.setAttribute('aria-label', t('copyArtifact'));

  const openArtBtn = button('', 'icon-button mini-icon', () => {
    void openArtifactTarget(app, contextual, artifact.value, tell);
  }, ExternalLink);

  const syncArtifactButtons = () => {
    const val = artifact.value.trim();
    const isUrl = /^https?:\/\//i.test(val);
    const isLocal = isLocalFilePath(val);
    copyArtBtn.hidden = !val;
    openArtBtn.hidden = !(isUrl || isLocal);
    if (isLocal) {
      openArtBtn.replaceChildren(icon(FolderOpen));
      openArtBtn.title = t('openFileInHost');
      openArtBtn.setAttribute('aria-label', t('openFileInHost'));
    } else {
      openArtBtn.replaceChildren(icon(ExternalLink));
      openArtBtn.title = t('openArtifact');
      openArtBtn.setAttribute('aria-label', t('openArtifact'));
    }
  };
  artifact.addEventListener('input', syncArtifactButtons);
  syncArtifactButtons();
  artifactWrap.append(artifact, copyArtBtn, openArtBtn);

  const statusBlock = el('div');
  statusBlock.append(el('div', t('statusLabel'), 'meta'), statusGroup);

  const doSave = () => {
    void run('tree_update', {
      id: node.id,
      revision: node.revision,
      ...(parentDirty ? { parent: choices.value || null } : {}),
      notes: { goal: goal.value, status: currentStatus, outcome: outcome.value, artifact: artifact.value },
    });
  };
  currentSaveHandler = doSave;

  const saveBtn = button(t('saveRecord'), 'primary', doSave, Save);
  saveBtn.append(el('span', 'Ctrl+S', 'kbd-hint'));
  const discardBtn = button(t('discardEdits'), 'text-button', () => {
    setDirtyFlag(false, false);
    renderDetail();
  });

  const notesHeader = el('div', undefined, 'notes-header');
  const dirtyBadge = el('span', t('unsavedChanges'), 'dirty-badge');
  dirtyBadge.id = 'detail-dirty-badge';
  dirtyBadge.hidden = !(dirty || parentDirty);
  notesHeader.append(el('h2', t('branchNotes')), dirtyBadge);

  const actions = el('div', undefined, 'actions');
  actions.append(saveBtn, discardBtn);

  const artifactLabelWrap = el('label');
  artifactLabelWrap.append(el('span', t('artifactLabel')), artifactWrap);
  artifact.setAttribute('aria-label', t('artifactLabel'));

  const fields = el('div', undefined, 'form');
  fields.append(
    notesHeader,
    statusBlock,
    fieldLabel(t('goalLabel'), goal),
    fieldLabel(t('outcomeLabel'), outcome),
    artifactLabelWrap,
    actions,
  );
  fragments.push(fields);

  panel.replaceChildren(...fragments);
}

function setupMenu(menu) {
  const summary = menu.querySelector('summary');
  menu.addEventListener('click', (event) => {
    if (event.target.closest('button:not(:disabled):not([data-keep-menu])')) menu.open = false;
  });
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.open) { event.preventDefault(); menu.open = false; summary.focus(); }
  });
}

setupMenu($('project-more'));

// Mount crisp Lucide icons
$('logo').append(icon(GitBranch));
$('project-icon').append(icon(FolderGit2));
$('search-icon').append(icon(Search));
$('query-clear').append(icon(X));
$('project-more').querySelector('summary').append(icon(Ellipsis));
$('open-project-export').prepend(icon(FileDown));
$('open-compare').prepend(icon(GitCompareArrows));
$('quick-fork').append(icon(Zap));
$('create-current').prepend(icon(GitBranchPlus));
$('refresh').append(icon(RefreshCw));
$('find-active').prepend(icon(LocateFixed));
$('detail-back').prepend(icon(ArrowLeft));
$('tree-expand-all').append(icon(ChevronsUpDown));
$('tree-collapse-all').append(icon(ChevronsDownUp));
$('compare-swap').append(icon(ArrowLeftRight));
$('close-compare').append(icon(X));

$('lang-toggle').addEventListener('click', () => toggleLang());

$('search-fulltext').addEventListener('click', () => {
  setFulltextMode(!fulltextMode, true);
  if (fulltextMode) $('query').focus();
});
$('tree-sort-mode').addEventListener('click', () => {
  treeSortMode = treeSortMode === 'hierarchy' ? 'recent' : 'hierarchy';
  renderList();
});
$('tree-archived-toggle').addEventListener('click', () => {
  showArchived = !showArchived;
  renderList();
});

$('find-active').addEventListener('click', () => {
  if (!keepChanges()) return;
  showDetails(false, false);
  navigate(state.rows.find((row) => row.id === state.activeId && row.available === true), 'tree');
});
$('detail-back').addEventListener('click', () => { if (keepChanges()) showDetails(false); });
narrowLayout.addEventListener('change', () => {
  if (narrowLayout.matches && (dirty || parentDirty || $('detail').contains(document.activeElement))) showDetails(true, false);
  else delete document.body.dataset.detailOpen;
});

$('tree-expand-all').addEventListener('click', () => {
  collapsed.clear();
  renderTree();
});
$('tree-collapse-all').addEventListener('click', () => {
  const rows = state.rows.filter((node) => node.project === project);
  const parents = new Set(rows.map((r) => r.parent).filter(Boolean));
  for (const id of parents) collapsed.add(id);
  renderTree();
});

$('query-clear').addEventListener('click', () => {
  $('query').value = '';
  $('query-clear').hidden = true;
  if (fulltextMode) void triggerFulltextSearch(true);
  else applyFilters();
  $('query').focus();
});

const openExportDialog = installExportChatDialog({ app, icon, notify: tell });
const openHandoffDialog = installHandoffDialog({ app, icon, notify: tell });
const openLocalizationDialog = installLocalizationDialog({ app, icon, notify: tell });
const openRenameDialog = installRenameDialog({
  bridge, icon, notify: tell,
  onRenamed: () => run('tree_state'),
});

$('open-project-export').addEventListener('click', () => {
  if (!project || !keepChanges()) return;
  openExportDialog({ project, projectTitle: selectedProject().title, initialScope: 'project' });
});
$('open-i18n').addEventListener('click', () => openLocalizationDialog());

const graph = createGraph({
  button, el, icon, comparePick,
  onSelect: select,
  onOpen: bridge?.canOpen ? openChat : null,
  onToggle: (id) => {
    if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
    renderList();
  },
  onLocate: locateSelected,
  onContextMenu: showContextMenu,
  notify: tell,
});

const bulk = installBulkStatus({
  app, el, icon, getProject: selectedProject,
  canOpen: () => !pending && keepChanges(),
  render: renderList,
  onApplied: (change, same) => run('tree_state', {}, undefined, t('bulkApplied', { change, same })),
});
installBulkUndo({
  app, el, icon, getProject: selectedProject,
  canOpen: () => !pending && keepChanges(),
  onApplied: (restored) => {
    bulk.reset(true);
    run('tree_state', {}, undefined, t('undoApplied', { n: restored }));
  },
});
installBackupDialog({
  app, selectedProject,
  canOpen: () => !pending && keepChanges(),
  refresh: () => run('tree_state'),
});
installReportDialog({
  app,
  context: () => ({ ...selectedProject(), filters: view === 'review' ? reviewFilters() : undefined }),
  canOpen: () => !pending && keepChanges(),
});

const revealFork = (id, projectId) => run('tree_state', {}, (data) => {
  const node = data.rows.find((row) => row.id === id && row.project === projectId);
  if (node) prepareTree(node, data.rows);
}, t('registeredToTree'));

const openForkRegistration = installForkDialog({
  app, canOpen: () => !pending && keepChanges(), reveal: revealFork,
});
const openNativeFork = installNativeFork({ app, icon, canOpen: () => !pending && keepChanges(), reveal: revealFork });
const openForkHandoff = installForkHandoff({
  icon, canOpen: () => !pending && keepChanges(), openRegistration: openForkRegistration, openNative: openNativeFork,
});

const nativeActions = installNativeActions({
  bridge, icon, closeIcon: X,
  canEdit: () => !pending && keepChanges(),
  notify: (msg, warn, action) => tell(msg, warn, action),
  onFork: async (id, parentId, initialGoal = '', hostId = parentId) => {
    for (const delay of [0, 350, 950, 1600]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (bridge.active() !== hostId || !await run('tree_state')) break;
      const createdRow = state.rows.find((node) => node.id === id && node.parent === parentId && node.available);
      if (createdRow) {
        if (initialGoal) {
          await run('tree_update', {
            id: createdRow.id,
            revision: createdRow.revision,
            notes: {
              goal: initialGoal,
              status: createdRow.status,
              outcome: createdRow.outcome,
              artifact: createdRow.artifact,
            },
          });
        }
        return true;
      }
    }
    return false;
  },
});

$('create-current').hidden = !bridge;
$('quick-fork').hidden = !bridge;
$('transfer-current').hidden = !bridge;
$('create-current').onclick = () => { const node = activeNode(); if (node) nativeActions.openFork(node); };
$('quick-fork').onclick = () => { const node = activeNode(); if (node) void nativeActions.quickFork(node); };
$('refresh').addEventListener('click', () => { if (keepChanges()) run('tree_state'); });

const applyFilters = () => {
  $('query-clear').hidden = !$('query').value;
  if (fulltextMode) {
    void triggerFulltextSearch(false);
    return;
  }
  bulk.reset();
  renderList();
};

const queueButtons = new Map(reviewQueues.map((key) => {
  const control = button('', 'queue-button', () => {
    if (key === reviewQueue && $('review-status').value === 'all' && !$('review-missing').checked) return;
    resetReviewFilters();
    reviewQueue = key;
    applyFilters();
  });
  control.setAttribute('aria-pressed', 'false');
  const titleSpan = el('span', queueLabel(key));
  const count = el('span');
  count.dataset.count = '';
  control.append(titleSpan, count);
  $('review-queues').append(control);
  return [key, control];
}));

function populateReviewStatusSelect() {
  const sel = $('review-status');
  const prev = sel.value || 'all';
  sel.replaceChildren(new Option(t('statusAllOption'), 'all'), ...statuses.map((k) => new Option(statusLabel(k), k)));
  sel.value = prev;
}
populateReviewStatusSelect();

$('query').addEventListener('input', applyFilters);
$('query').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && fulltextMode) {
    e.preventDefault();
    void triggerFulltextSearch(true);
  }
});
$('view-tree').addEventListener('click', () => setView('tree'));
$('view-graph').addEventListener('click', () => setView('graph'));
$('view-review').addEventListener('click', () => setView('review'));
for (const id of ['review-status', 'review-missing']) $(id).addEventListener('change', () => {
  reviewQueue = 'all';
  applyFilters();
});

$('projects').addEventListener('change', (ev) => {
  if (!keepChanges()) { ev.target.value = project; return; }
  graph.clear(true);
  bulk.reset(true);
  project = ev.target.value;
  selected = '';
  treeStatusFilter = 'all';
  showArchived = false;
  compared.clear();
  previewCache.clear();
  resetReviewFilters();
  if (fulltextMode) void triggerFulltextSearch(true);
  else renderList();
  renderDetail();
  showCatalogStatus();
});

// Compare Dialog
$('close-compare').addEventListener('click', () => $('comparison').close());
let compareMode = 'notes';

function renderComparison() {
  if (!comparison) {
    $('compare-relation').textContent = t('compareSelectTwo');
    $('compare-only').disabled = true;
    $('compared').replaceChildren();
    return;
  }
  $('compare-only').disabled = false;
  const { entries, ancestor, relation, fields } = comparison;
  const summaryKey = {
    left_ancestor: 'compareRelLeft',
    right_ancestor: 'compareRelRight',
    shared_ancestor: 'compareRelShared',
    unlinked: 'compareRelUnlinked',
  }[relation];
  $('compare-relation').textContent = ancestor ? `${t(summaryKey)}：${ancestor.title}` : t(summaryKey);
  const only = $('compare-only').checked;
  const table = el('table', undefined, 'compare-table');
  const head = table.createTHead().insertRow();
  const headers = [el('th', t('compareFieldHeader')), ...entries.map((node) => el('th', node.title))];
  for (const item of headers) item.scope = 'col';
  head.append(...headers);
  const body = table.createTBody();
  const fieldNames = {
    goal: t('goalLabel'),
    status: t('statusLabel'),
    outcome: t('outcomeLabel'),
    artifact: getLang() === 'en' ? 'Artifact' : '成果',
  };
  for (const field of fields) {
    if (only && !field.changed) continue;
    const tr = body.insertRow();
    tr.dataset.changed = field.changed;
    const lbl = el('th', fieldNames[field.key] ?? field.label);
    lbl.scope = 'row';
    const values = field.key === 'status'
      ? entries.map((entry) => statusLabel(entry.status))
      : entries.map((entry) => entry[field.key] || (getLang() === 'en' ? '—' : '暂无'));
    tr.append(lbl, ...values.map((text) => el('td', text)));
  }
  $('compared').replaceChildren(table);
  if (only && !body.rows.length) $('compared').append(el('p', t('compareNoDiff'), 'empty'));
}

$('compare-only').addEventListener('change', renderComparison);
const resetTranscriptCompare = installTranscriptCompare();
const pair = [$('compare-left'), $('compare-right')];

const setCompareMode = (mode) => {
  compareMode = mode;
  for (const kind of ['notes', 'chat']) $('compare-' + kind).setAttribute('aria-pressed', String(kind === mode));
  $('notes-compare').hidden = mode !== 'notes';
  $('transcript-compare').hidden = mode !== 'chat';
  if (mode === 'chat') resetTranscriptCompare.autoLoad?.();
};
for (const mode of ['notes', 'chat']) $('compare-' + mode).onclick = () => setCompareMode(mode);

function updateComparison() {
  const entries = pair.map((control) => state.rows.find((node) => node.project === project && node.id === control.value));
  const valid = entries.every(Boolean) && entries[0].id !== entries[1].id;
  comparison = valid ? { entries, ...compareBranches(...entries, state.rows) } : undefined;
  $('compare-only').checked = false;
  resetTranscriptCompare(valid ? entries : [], bridge);
  renderComparison();
  if (valid && compareMode === 'chat') resetTranscriptCompare.autoLoad?.();
}
for (const control of pair) control.onchange = updateComparison;

$('compare-swap').addEventListener('click', () => {
  const leftVal = pair[0].value;
  pair[0].value = pair[1].value;
  pair[1].value = leftVal;
  updateComparison();
});

$('open-compare').addEventListener('click', () => {
  if (pending) return;
  const rows = state.rows.filter((node) => node.project === project);
  const initial = compared.size ? [...compared] : [selected];
  pair.forEach((control, i) => {
    control.replaceChildren(new Option(t('compareChoose'), ''), ...rows.map((row) => new Option(row.title, row.id)));
    control.value = initial[i] || '';
  });
  setCompareMode('notes');
  $('comparison').showModal();
  updateComparison();
});

// Global Keyboard Shortcuts
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !ctxMenu.hidden) {
    event.preventDefault();
    hideContextMenu();
    return;
  }
  const hasOpenDialog = Boolean(document.querySelector('dialog[open]'));
  const activeTag = document.activeElement?.tagName;
  const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT' ||
    document.activeElement?.isContentEditable;

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    if (hasOpenDialog) return;
    event.preventDefault();
    $('query').focus();
    $('query').select();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    if (hasOpenDialog || !currentSaveHandler || pending) return;
    event.preventDefault();
    currentSaveHandler();
    return;
  }
  if (hasOpenDialog) return;

  if (event.key === 'Escape') {
    if (document.activeElement === $('query') && $('query').value) {
      $('query').value = '';
      $('query-clear').hidden = true;
      if (fulltextMode) void triggerFulltextSearch(true);
      else applyFilters();
      return;
    }
    if (fulltextMode) {
      setFulltextMode(false, true);
      return;
    }
    if (narrowLayout.matches && document.body.dataset.detailOpen === 'true' && !dirty && !parentDirty) {
      showDetails(false);
    }
    return;
  }

  if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return;

  if (event.key === '/') {
    event.preventDefault();
    $('query').focus();
    $('query').select();
  } else if (event.key === '1') {
    setView('tree');
  } else if (event.key === '2') {
    setView('graph');
  } else if (event.key === '3') {
    setView('review');
  } else if (event.key.toLowerCase() === 'f' && bridge) {
    const node = activeNode();
    if (node) {
      event.preventDefault();
      nativeActions.openFork(node);
    }
  }
});

// React to live language switch
onLangChange(() => {
  populateReviewStatusSelect();
  renderList();
  renderDetail();
  if ($('comparison').open) renderComparison();
  if (state.status !== 'loading') showCatalogStatus();
});
applyStaticTranslations();

const theme = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx?.locale) syncHostLocale(ctx.locale);
};

if (contextual) {
  if (bridge) void run('tree_state');
  else tell(t('hostDisconnected'), true);
} else {
  app.onhostcontextchanged = theme;
  app.connect(undefined, { timeout: 8000 }).then(() => {
    theme(app.getHostContext());
    return run('tree_state');
  }).catch(() => tell(t('hostDesktopOnly'), true));
}
