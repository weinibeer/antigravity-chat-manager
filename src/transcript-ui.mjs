import { compareTranscript, contextDraft, parseTranscript, transcriptLimit } from './transcript.mjs';
import { mergeDraftControls, renderTranscript } from './transcript-view.mjs';
import { nativeError } from './native-panel.mjs';
import { isEnglish, t } from './i18n.mjs';

const isWin = () => typeof navigator !== 'undefined' && /win/i.test(navigator.userAgent ?? navigator.platform ?? '');

export function installTranscriptCompare() {
  const $ = (id) => document.getElementById(id);
  const dialog = $('comparison'), panel = $('transcript-files'), run = $('transcript-run');
  const local = $('transcript-local'), target = $('transcript-target');
  const files = [0, 1].map((i) => $('transcript-file-' + i));
  const paths = [0, 1].map((i) => $('transcript-path-' + i));
  const status = $('transcript-status'), output = $('transcript-result');
  const draft = mergeDraftControls($('transcript-draft-show'), $('transcript-draft-box'),
    $('transcript-draft'), $('transcript-draft-select'));
  let revision = 0, entries = [], bridge, loadedKey = '';

  const pairKey = () => entries.map((e) => e.id).join(':');

  const refresh = () => {
    revision++;
    loadedKey = '';
    status.textContent = '';
    output.replaceChildren();
    draft();
    local.disabled = entries.length !== 2 || entries.some((row) => !row.available);
    run.disabled = entries.length !== 2 || files.some((input) => !input.files?.length);
  };
  const reset = () => {
    for (const input of files) input.value = '';
    for (const input of paths) input.value = '';
    panel.open = !bridge;
    refresh();
  };
  for (const input of files) input.addEventListener('change', refresh);
  for (const input of paths) input.addEventListener('focus', () => input.select());
  dialog.addEventListener('close', () => { if (!dialog.open) { entries = []; reset(); } });

  function display(comparison, text) {
    renderTranscript(comparison, status, output);
    draft(text);
    target.replaceChildren(...entries.map((entry) => new Option(entry.title, entry.id)));
    target.value = entries[1].id;
  }

  async function loadLocalDiff() {
    if (!bridge || entries.length !== 2 || entries.some((row) => !row.available)) return;
    const current = ++revision;
    const [left, right] = entries.map((row) => row.id);
    const key = pairKey();
    output.replaceChildren();
    draft();
    local.disabled = true;
    status.textContent = t('compareLoadingChat');
    try {
      const result = await bridge.request('/compare', { left, right });
      if (revision !== current || !dialog.open) return;
      loadedKey = key;
      display(result.comparison, result.draft);
    } catch (error) {
      if (revision === current && dialog.open) {
        status.textContent = nativeError(error, isEnglish() ? 'Unable to load transcripts.' : '无法读取两条会话的正文。');
      }
    } finally {
      if (revision === current && dialog.open) local.disabled = false;
    }
  }

  local.onclick = () => void loadLocalDiff();

  $('transcript-copy').onclick = async () => {
    const field = $('transcript-draft');
    if (!field.value.trim()) return;
    const current = revision;
    try {
      await navigator.clipboard.writeText(field.value);
      if (revision === current) status.textContent = t('compareDraftCopied');
    } catch {
      if (revision !== current) return;
      field.focus();
      field.select();
      status.textContent = t('compareDraftSelected');
    }
  };
  $('transcript-open').onclick = async () => {
    if (!entries.some(({ id, available }) => target.value === id && available)) return;
    try { await bridge?.open(target.value); }
    catch { status.textContent = t('forkOpenFailed'); }
  };
  run.addEventListener('click', async () => {
    const selection = files.map((input) => input.files?.[0]);
    if (selection.some((file) => !file)) return;
    const request = ++revision;
    output.replaceChildren();
    draft();
    local.disabled = true;
    run.disabled = true;
    status.textContent = t('compareLoadingFiles');
    const errors = isEnglish()
      ? { limit: 'Exceeds 8 MiB limit.', format: 'Not a valid JSONL transcript.', no_text: 'No comparable text found.' }
      : { limit: '超过 8 MiB 上限。', format: '不是可读取的 JSONL 会话日志。', no_text: '没有识别出可比较的聊天正文。' };
    try {
      const results = await Promise.all(selection.map(async (file) => {
        try {
          if (file.size > transcriptLimit) throw Error('limit');
          return { messages: parseTranscript(await file.text()) };
        } catch (error) { return { error: errors[error.message] ?? (isEnglish() ? 'Read failed.' : '文件读取失败。') }; }
      }));
      if (request !== revision || !dialog.open) return;
      const missing = results.flatMap(({ error }, i) => error ? [(i ? (isEnglish() ? 'Right: ' : '右侧：') : (isEnglish() ? 'Left: ' : '左侧：')) + error] : []);
      if (missing.length) { status.textContent = missing.join(' '); return; }
      const [left, right] = results.map(({ messages }) => messages);
      const comparison = compareTranscript(left, right);
      display(comparison, contextDraft(left, right, comparison));
    } finally {
      if (request === revision && dialog.open) {
        run.disabled = false;
        local.disabled = !bridge || entries.some((row) => !row.available);
      }
    }
  });

  const controller = (selection, nextBridge) => {
    entries = selection;
    bridge = nextBridge;
    reset();
    local.hidden = !bridge;
    $('transcript-open').hidden = $('transcript-recipient').hidden = !bridge?.canOpen;
    panel.hidden = entries.length !== 2;
    for (let i = 0; i < 2; i++) $('transcript-title-' + i).textContent = '';
    const win = isWin();
    entries.forEach((entry, i) => {
      $('transcript-title-' + i).textContent = entry.title;
      const id = entry.id;
      paths[i].value = win
        ? `%USERPROFILE%\\.gemini\\antigravity\\brain\\${id}\\.system_generated\\logs\\transcript.jsonl`
        : `~/.gemini/antigravity/brain/${id}/.system_generated/logs/transcript.jsonl`;
    });
  };
  controller.autoLoad = () => {
    if (bridge && entries.length === 2 && entries.every((row) => row.available) && loadedKey !== pairKey()) {
      void loadLocalDiff();
    }
  };
  return controller;
}
