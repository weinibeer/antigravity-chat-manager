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
