import { Clipboard, FileCheck, GitBranchPlus, TextCursorInput, X } from 'lucide';

export function installForkHandoff({ icon, canOpen, openRegistration, openNative }) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('fork-handoff');
  const id = $('handoff-source-id');
  const status = $('handoff-status');
  let source;
  for (const [control, glyph] of [['handoff-close', X], ['handoff-copy', Clipboard], ['handoff-select', TextCursorInput],
    ['handoff-register', FileCheck], ['handoff-native', GitBranchPlus]])
    $(control).prepend(icon(glyph));

  const selectId = () => {
    id.focus();
    id.select();
    status.textContent = '已选中源会话 ID，可按 Ctrl+C 复制。';
  };
  $('handoff-select').addEventListener('click', selectId);
  $('handoff-copy').addEventListener('click', async () => {
    const current = source;
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.id);
      if (source === current && dialog.open) status.textContent = '已复制源会话 ID。';
    } catch {
      if (source !== current || !dialog.open) return;
      selectId();
    }
  });
  $('handoff-close').addEventListener('click', () => dialog.close());
  $('handoff-register').addEventListener('click', () => {
    if (!source || !canOpen()) return;
    const selected = source;
    dialog.close();
    openRegistration(selected);
  });
  $('handoff-native').addEventListener('click', () => {
    if (!source || !canOpen()) return;
    const selected = source.id;
    dialog.close();
    openNative(selected);
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    source = undefined;
    for (const control of ['handoff-source', 'handoff-project', 'handoff-status']) $(control).textContent = '';
    id.value = '';
  });

  return (row) => {
    if (!row?.available || !canOpen() || dialog.open) return;
    source = { id: row.id, title: row.title, project: row.project, projectName: row.projectName };
    $('handoff-source').textContent = source.title;
    $('handoff-project').textContent = source.projectName;
    id.value = source.id;
    status.textContent = '';
    dialog.showModal();
  };
}
