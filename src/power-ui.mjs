import { Clipboard, Download, FileDown, X } from 'lucide';
import { z } from 'zod';
import { getLang, t } from './i18n.mjs';
import { nativeError } from './native-panel.mjs';

const $ = (id) => document.getElementById(id);

export function formatRelativeTime(ms, lang = getLang()) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return lang === 'en' ? 'now' : '刚刚';
  if (mins < 60) return lang === 'en' ? `${mins}m` : `${mins}分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return lang === 'en' ? `${hours}h` : `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return lang === 'en' ? `${days}d` : `${days}天前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function dateBucket(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return 'older';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ms >= startOfToday) return 'today';
  if (ms >= startOfToday - 6 * 86400000) return 'week';
  return 'older';
}

export function formatTokenCount(n) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  return n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
}

export function isLocalFilePath(value) {
  const s = String(value ?? '').trim();
  if (!s || /^https?:\/\//i.test(s)) return false;
  return /^(?:[A-Za-z]:[\\/]|file:\/\/\/|\/(?!\/)[^\s]+)/.test(s);
}

export function toFileUri(raw) {
  const s = String(raw ?? '').trim();
  if (/^file:\/\/\//i.test(s)) return s;
  if (/^[A-Za-z]:[\\/]/.test(s)) {
    const normalized = s.replace(/\\/g, '/');
    return 'file:///' + encodeURI(normalized).replace(/#/g, '%23');
  }
  if (s.startsWith('/')) {
    return 'file://' + encodeURI(s).replace(/#/g, '%23');
  }
  return null;
}

export async function openArtifactTarget(app, contextual, raw, notify) {
  const value = String(raw ?? '').trim();
  if (!value) return;
  if (/^https?:\/\//i.test(value)) {
    try {
      if (!contextual && typeof app.openLink === 'function') await app.openLink({ url: value });
      else window.open(value, '_blank', 'noopener,noreferrer');
    } catch { /* ignore */ }
    return;
  }
  const uri = toFileUri(value);
  if (!uri) return;
  if (!contextual && typeof app.request === 'function') {
    try {
      const res = await app.request(
        { method: 'com.google.antigravity/toggle-aux-pane', params: { tabType: 'fileView', uri } },
        z.object({ isError: z.boolean().optional() }).passthrough(),
      );
      if (!res?.isError) return;
    } catch { /* fall back to clipboard copy */ }
  }
  try { await navigator.clipboard.writeText(value); } catch { /* ignore */ }
  notify?.(t('openFileFailed'), true);
}

export function installExportChatDialog({ app, icon, notify }) {
  const dialog = $('export-chat-dialog');
  const scope = $('export-chat-scope');
  const output = $('export-chat-output');
  const status = $('export-chat-status');
  const copyBtn = $('export-chat-copy');
  const dlBtn = $('export-chat-download');
  const saveBtn = $('export-chat-save');
  const closeBtn = $('export-chat-close');
  closeBtn.append(icon(X));
  copyBtn.prepend(icon(Clipboard));
  dlBtn.prepend(icon(Download));
  saveBtn.prepend(icon(FileDown));

  let ctx = null, lastResult = null, busy = false;

  const setControls = () => {
    closeBtn.disabled = scope.disabled = busy;
    const ready = !busy && Boolean(lastResult?.markdown);
    copyBtn.disabled = dlBtn.disabled = saveBtn.disabled = !ready;
  };

  async function load(save = false) {
    if (!ctx || busy) return;
    busy = true;
    if (!save) {
      lastResult = null;
      output.value = '';
    }
    setControls();
    status.textContent = t('loading');
    try {
      const args = {
        project: ctx.project,
        scope: scope.value,
        ...(ctx.targetId && scope.value !== 'project' ? { targetId: ctx.targetId } : {}),
        ...(save ? { save: true } : {}),
        lang: getLang(),
      };
      const reply = await app.callServerTool({ name: 'tree_chat_export', arguments: args }, { timeout: 15000 });
      if (reply.isError || !reply.structuredContent?.markdown) {
        status.textContent = t('exportEmptyErr');
        return;
      }
      lastResult = reply.structuredContent;
      output.value = lastResult.markdown;
      if (save && lastResult.file) {
        status.textContent = t('exportSavedMsg', { n: lastResult.count, file: lastResult.file });
        notify?.(t('exportSavedMsg', { n: lastResult.count, file: lastResult.file }));
      } else {
        status.textContent = `${lastResult.count} ${getLang() === 'en' ? 'chat(s) ready' : '条会话已生成预览'}`;
      }
    } catch {
      status.textContent = t('err_connect');
    } finally {
      busy = false;
      setControls();
    }
  }

  scope.addEventListener('change', () => void load(false));
  closeBtn.addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  copyBtn.addEventListener('click', async () => {
    if (!lastResult?.markdown) return;
    try {
      await navigator.clipboard.writeText(lastResult.markdown);
      status.textContent = t('exportCopiedMsg', { n: lastResult.count });
      notify?.(t('exportCopiedMsg', { n: lastResult.count }));
    } catch {
      output.focus();
      output.select();
    }
  });
  dlBtn.addEventListener('click', () => {
    if (!lastResult?.markdown) return;
    const blob = new Blob([lastResult.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = (ctx.label || ctx.project || 'antigravity-chat-manager').replace(/[^A-Za-z0-9\u4e00-\u9fa5_-]+/g, '-').slice(0, 48);
    a.download = `${safeName}-${scope.value}.md`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = t('exportDownloadedMsg');
  });
  saveBtn.addEventListener('click', () => void load(true));

  return function openExport({ project, projectTitle, targetId, targetTitle, initialScope = 'single' }) {
    if (!project || dialog.open) return;
    ctx = { project, targetId, label: targetTitle || projectTitle };
    $('export-chat-target').textContent = targetTitle ? `${projectTitle} / ${targetTitle}` : projectTitle;
    scope.options[0].disabled = !targetId;
    scope.options[1].disabled = !targetId;
    scope.value = targetId ? initialScope : 'project';
    output.value = '';
    status.textContent = '';
    lastResult = null;
    setControls();
    dialog.showModal();
    void load(false);
  };
}

export function installHandoffDialog({ app, icon, notify }) {
  const dialog = $('handoff-dialog');
  const output = $('handoff-dialog-output');
  const status = $('handoff-dialog-status');
  const copyBtn = $('handoff-dialog-copy');
  const selectBtn = $('handoff-dialog-select');
  const closeBtn = $('handoff-dialog-close');
  closeBtn.append(icon(X));
  copyBtn.prepend(icon(Clipboard));

  let busy = false;
  closeBtn.addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  selectBtn.addEventListener('click', () => { output.focus(); output.select(); });
  copyBtn.addEventListener('click', async () => {
    if (!output.value.trim()) return;
    try {
      await navigator.clipboard.writeText(output.value);
      status.textContent = t('handoffCopied');
      notify?.(t('handoffCopied'));
    } catch {
      output.focus();
      output.select();
    }
  });

  return async function openHandoff(node) {
    if (!node || dialog.open) return;
    busy = true;
    output.value = '';
    copyBtn.disabled = true;
    status.textContent = t('loading');
    dialog.showModal();
    try {
      const reply = await app.callServerTool({
        name: 'tree_chat_handoff',
        arguments: { id: node.id, lang: getLang() },
      }, { timeout: 10000 });
      if (reply.isError || !reply.structuredContent?.draft) {
        status.textContent = t('previewEmpty');
        return;
      }
      output.value = reply.structuredContent.draft;
      copyBtn.disabled = false;
      status.textContent = '';
    } catch {
      status.textContent = t('err_connect');
    } finally {
      busy = false;
    }
  };
}

export function installRenameDialog({ bridge, icon, notify, onRenamed }) {
  const dialog = $('rename-dialog');
  const form = $('rename-form');
  const input = $('rename-input');
  const submit = $('rename-submit');
  const status = $('rename-status');
  const closeBtn = $('rename-dialog-close');
  closeBtn.append(icon(X));

  let targetNode = null, busy = false;
  closeBtn.addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!bridge || !targetNode || busy) return;
    const nextTitle = input.value.trim();
    if (!nextTitle) return;
    busy = true;
    submit.disabled = input.disabled = closeBtn.disabled = true;
    status.textContent = t('saving');
    try {
      await bridge.request('/rename', { target: targetNode.id, title: nextTitle });
      dialog.close();
      notify?.(t('renameSuccess'));
      await onRenamed?.();
    } catch (err) {
      status.textContent = nativeError(err, t('renameFailed'));
    } finally {
      busy = false;
      submit.disabled = input.disabled = closeBtn.disabled = false;
    }
  });

  return function openRename(node) {
    if (!bridge || !node?.available || dialog.open) return;
    targetNode = node;
    input.value = node.title;
    status.textContent = '';
    submit.disabled = input.disabled = closeBtn.disabled = false;
    dialog.showModal();
    input.focus();
    input.select();
  };
}

export function installLocalizationDialog({ app, icon, notify }) {
  const dialog = $('i18n-dialog');
  const card = $('i18n-info-card');
  const customWrap = $('i18n-custom-wrap');
  const customInput = $('i18n-custom-path');
  const confirmBox = $('i18n-confirm');
  const forceWrap = $('i18n-force-wrap');
  const forceBox = $('i18n-force-confirm');
  const forceLabel = $('i18n-force-label');
  const status = $('i18n-status');
  const recheckBtn = $('i18n-recheck');
  const restoreBtn = $('i18n-restore');
  const applyBtn = $('i18n-apply');
  const closeBtn = $('i18n-dialog-close');
  closeBtn.append(icon(X));

  let busy = false;
  let lastData = null;

  const currentCustomPath = () => customInput?.value?.trim() || '';
  const isForceEligible = () => lastData?.status === 'version_mismatch' && Boolean(lastData?.canForceApply);

  const row = (label, valueNode) => {
    const line = document.createElement('div');
    line.className = 'i18n-row';
    const k = document.createElement('span');
    k.className = 'i18n-row-key';
    k.textContent = label;
    const v = document.createElement('span');
    v.className = 'i18n-row-val';
    if (typeof valueNode === 'string') v.textContent = valueNode;
    else v.append(valueNode);
    line.append(k, v);
    return line;
  };

  const syncButtons = () => {
    const confirmed = confirmBox.checked;
    const forceMode = isForceEligible();
    const forceConfirmed = !forceMode || Boolean(forceBox?.checked);
    recheckBtn.disabled = busy;
    closeBtn.disabled = busy;
    if (customInput) customInput.disabled = busy;
    if (forceBox) forceBox.disabled = busy;
    const canApplyNow = lastData?.status === 'ready' || (forceMode && forceConfirmed);
    applyBtn.disabled = busy || !confirmed || !canApplyNow;
    applyBtn.classList.toggle('i18n-apply-force', forceMode);
    applyBtn.textContent = forceMode
      ? t('i18nForceApplyBtn', { tag: lastData.releaseTag || lastData.latestTag || '?' })
      : t('i18nApplyBtn');
    restoreBtn.disabled = busy || !confirmed || !lastData?.local?.backupExists;
  };

  const renderCard = (data) => {
    card.replaceChildren();
    if (!data) {
      const p = document.createElement('p');
      p.className = 'meta';
      p.textContent = t('i18nChecking');
      card.append(p);
      return;
    }

    const badge = document.createElement('span');
    badge.className = 'i18n-badge';
    if (data.status === 'ready') {
      badge.dataset.state = 'ready';
      badge.textContent = t('i18nStatusReady');
    } else if (data.status === 'already_localized') {
      badge.dataset.state = 'done';
      badge.textContent = t('i18nStatusDone');
    } else if (data.status === 'version_mismatch') {
      badge.dataset.state = 'warn';
      badge.textContent = t('i18nStatusMismatch');
    } else if (data.status === 'install_not_found') {
      badge.dataset.state = 'warn';
      badge.textContent = t('i18nStatusNotFound');
    } else {
      badge.dataset.state = 'warn';
      badge.textContent = t('i18nStatusNetErr');
    }
    card.append(badge);

    if (customWrap) {
      customWrap.hidden = data.status !== 'install_not_found' && !currentCustomPath();
    }
    if (forceWrap) {
      const showForce = data.status === 'version_mismatch' && Boolean(data.canForceApply);
      forceWrap.hidden = !showForce;
      if (showForce && forceLabel) {
        forceLabel.textContent = t('i18nForceConfirmWithTag', { tag: data.releaseTag || data.latestTag || '?' });
      }
      if (!showForce && forceBox) forceBox.checked = false;
    }

    if (data.local?.found) {
      card.append(row(t('i18nLocalVer'), `Antigravity v${data.local.version} (${data.local.platform})`));
      if (data.local.appDir) {
        const dirCode = document.createElement('code');
        dirCode.textContent = data.local.appDir;
        card.append(row(t('i18nLocalPath'), dirCode));
      }
    } else if (data.local?.lastError) {
      const note = document.createElement('p');
      note.className = 'meta';
      note.textContent = String(data.local.lastError);
      card.append(note);
    }

    if (data.matched || (data.status === 'version_mismatch' && data.canForceApply)) {
      const link = document.createElement('a');
      link.href = data.releaseUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = `${data.releaseTag} · ${t('i18nOpenRelease')}`;
      card.append(row(t('i18nUpstreamVer'), link));
      if (data.expectedSha256) {
        const code = document.createElement('code');
        code.textContent = `${data.expectedSha256.slice(0, 16)}…`;
        code.title = data.expectedSha256;
        card.append(row(t('i18nShaLabel'), code));
      }
    }
    if (data.status === 'version_mismatch') {
      const note = document.createElement('p');
      note.className = 'meta';
      note.textContent = t('i18nMismatchHint', {
        local: data.local?.version || '?',
        latest: data.latestTag || '?',
      });
      card.append(note);
    } else if (data.status === 'network_error' && data.error) {
      const note = document.createElement('p');
      note.className = 'meta';
      note.textContent = String(data.error);
      card.append(note);
    }

    if (data.local?.found) {
      const bkName = data.local.backupPath?.split(/[\\/]/).pop() || `app.asar.bak.${data.local.version}`;
      card.append(row(
        t('i18nBackupLabel'),
        data.local.backupExists ? t('i18nBackupYes', { file: bkName }) : t('i18nBackupNo'),
      ));
      if (data.local.macosNeedsResign) {
        const mw = document.createElement('p');
        mw.className = 'meta';
        mw.textContent = t('i18nMacWarn');
        card.append(mw);
      }
    }
  };

  async function runCheck() {
    busy = true;
    lastData = null;
    status.textContent = '';
    renderCard(null);
    syncButtons();
    const customPath = currentCustomPath();
    try {
      const reply = await app.callServerTool({
        name: 'tree_i18n_check',
        arguments: customPath ? { customPath } : {},
      }, { timeout: 35000 });
      if (reply.isError || !reply.structuredContent) {
        status.textContent = t('i18nErrGeneric', { code: reply.structuredContent?.code || 'check_failed' });
        return;
      }
      lastData = reply.structuredContent;
      renderCard(lastData);
    } catch {
      status.textContent = t('i18nStatusNetErr');
    } finally {
      busy = false;
      syncButtons();
    }
  }

  closeBtn.addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  confirmBox.addEventListener('change', syncButtons);
  forceBox?.addEventListener('change', syncButtons);
  recheckBtn.addEventListener('click', () => { if (!busy) void runCheck(); });
  customInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !busy) { e.preventDefault(); void runCheck(); }
  });

  applyBtn.addEventListener('click', async () => {
    const forceMode = isForceEligible();
    if (busy || !confirmBox.checked) return;
    if (lastData?.status !== 'ready' && !(forceMode && forceBox?.checked)) return;
    busy = true;
    status.textContent = t('i18nApplying');
    syncButtons();
    const customPath = currentCustomPath();
    try {
      const reply = await app.callServerTool({
        name: 'tree_i18n_apply',
        arguments: {
          expectedVersion: lastData.local.version,
          expectedSha256: lastData.expectedSha256,
          confirm: true,
          ...(forceMode ? { forceVersionMismatch: true } : {}),
          ...(customPath ? { customPath } : {}),
        },
      }, { timeout: 150000 });
      if (reply.isError || !reply.structuredContent?.launched) {
        status.textContent = t('i18nErrGeneric', { code: reply.structuredContent?.code || 'apply_failed' });
        return;
      }
      status.textContent = t('i18nLaunchedApply');
      notify?.(t('i18nLaunchedApply'));
    } catch {
      status.textContent = t('i18nErrGeneric', { code: 'timeout_or_network' });
    } finally {
      busy = false;
      syncButtons();
    }
  });

  restoreBtn.addEventListener('click', async () => {
    if (busy || !confirmBox.checked || !lastData?.local?.backupExists) return;
    busy = true;
    status.textContent = t('loading');
    syncButtons();
    const customPath = currentCustomPath();
    try {
      const reply = await app.callServerTool({
        name: 'tree_i18n_restore',
        arguments: {
          expectedVersion: lastData.local.version,
          confirm: true,
          ...(customPath ? { customPath } : {}),
        },
      }, { timeout: 25000 });
      if (reply.isError || !reply.structuredContent?.launched) {
        status.textContent = t('i18nErrGeneric', { code: reply.structuredContent?.code || 'restore_failed' });
        return;
      }
      status.textContent = t('i18nLaunchedRestore');
      notify?.(t('i18nLaunchedRestore'));
    } catch {
      status.textContent = t('i18nErrGeneric', { code: 'restore_failed' });
    } finally {
      busy = false;
      syncButtons();
    }
  });

  return function openLocalization() {
    if (dialog.open) return;
    confirmBox.checked = false;
    if (forceBox) forceBox.checked = false;
    if (forceWrap) forceWrap.hidden = true;
    status.textContent = '';
    dialog.showModal();
    void runCheck();
  };
}
