import { createElement, ArchiveRestore, FileDown, Clipboard, X } from 'lucide';

const maxBytes = 512 * 1024;
const errors = {
  backup_empty: '当前项目没有可备份的已保存记录。',
  backup_limit: '备份超过 512 KiB 或 2500 条记录，未处理。',
  backup_format: '文件不是有效的分支树备份。',
  backup_version: '该备份格式的版本不受支持。',
  backup_project: '该备份不属于当前项目。',
  backup_duplicate: '备份包含重复的会话 ID。',
  backup_catalog: '会话目录不可读，暂时不能验证恢复目标。',
  backup_stale: '本地记录已更新，请重新预览。',
  cycle: '备份与现有关系会形成循环，未写入任何记录。',
};

export function installBackupDialog({ app, selectedProject, canOpen, refresh }) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('backup-dialog'), input = $('backup-input'), file = $('backup-file');
  const result = $('backup-preview'), save = $('save-backup'), copy = $('copy-backup');
  const preview = $('preview-backup'), apply = $('apply-backup'), close = $('close-backup');
  let project = '', pending = false, plan;
  for (const [element, icon] of [[$('open-backup'), ArchiveRestore], [save, FileDown], [copy, Clipboard], [close, X]]) {
    element.prepend(createElement(icon, { 'aria-hidden': 'true' }));
  }
  const tell = (text, warn = false) => {
    $('backup-status').textContent = text;
    $('backup-status').dataset.warning = warn;
  };
  const controls = () => {
    save.disabled = copy.disabled = close.disabled = file.disabled = input.disabled = pending;
    preview.disabled = pending || !input.value.trim();
    apply.disabled = pending || !plan?.counts.add;
  };
  const resetPlan = () => {
    plan = undefined;
    result.hidden = true;
    controls();
  };
  const showCounts = (counts) => {
    result.replaceChildren(...[['add', '可添加'], ['same', '已相同'], ['conflict', '保留现有'], ['unavailable', '会话不可用']].map(([key, title]) => {
      const group = document.createElement('div');
      const name = document.createElement('dt');
      const number = document.createElement('dd');
      name.textContent = title;
      number.textContent = String(counts[key]);
      group.append(name, number);
      return group;
    }));
    result.hidden = false;
  };
  async function execute(name, args, waiting, finish) {
    if (pending) return;
    pending = true;
    controls();
    tell(waiting);
    try {
      const reply = await app.callServerTool({ name, arguments: { project, ...args } }, { timeout: 12000 });
      if (reply.isError || !reply.structuredContent) {
        tell(errors[reply.structuredContent?.code] ?? '本地备份操作未完成。', true);
        return;
      }
      await finish(reply.structuredContent);
    } catch {
      tell('未能确认备份操作的结果，请刷新后核对记录。', true);
    } finally {
      pending = false;
      controls();
    }
  }
  $('open-backup').addEventListener('click', () => {
    if (!canOpen()) return;
    const item = selectedProject();
    if (!item.id) return;
    project = item.id;
    $('backup-project').textContent = item.title;
    $('export-result').hidden = copy.hidden = true;
    $('backup-path').value = $('backup-output').value = file.value = input.value = '';
    resetPlan();
    tell('');
    dialog.showModal();
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => { if (pending) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    $('backup-path').value = $('backup-output').value = file.value = input.value = '';
    resetPlan();
  });
  save.addEventListener('click', () => execute('tree_backup', {}, '正在保存备份…', (data) => {
    $('backup-path').value = data.file;
    $('backup-output').value = data.raw;
    $('export-result').hidden = copy.hidden = false;
    tell(`已保存 ${data.count} 条本地记录。`);
  }));
  copy.addEventListener('click', async () => {
    const output = $('backup-output');
    try { await navigator.clipboard.writeText(output.value); tell('已复制备份 JSON。'); }
    catch { output.closest('details').open = true; output.focus(); output.select(); tell('已选中 JSON，可手动复制。'); }
  });
  input.addEventListener('input', () => { file.value = ''; resetPlan(); tell(''); });
  file.addEventListener('change', async () => {
    const chosen = file.files[0];
    input.value = '';
    resetPlan();
    tell('');
    if (!chosen) return;
    if (chosen.size > maxBytes) { file.value = ''; tell(errors.backup_limit, true); return; }
    try {
      const raw = await chosen.text();
      if (!dialog.open || file.files[0] !== chosen) return;
      input.value = raw;
      controls();
    } catch { tell('无法读取选中的文件。', true); }
  });
  preview.addEventListener('click', () => {
    resetPlan();
    if (new TextEncoder().encode(input.value).byteLength > maxBytes) { tell(errors.backup_limit, true); return; }
    execute('tree_restore_preview', { backup: input.value }, '正在校验备份…', (data) => {
      plan = data;
      showCounts(data.counts);
      tell(data.counts.add ? '预览完成，尚未写入。' : '没有可添加的记录。');
    });
  });
  apply.addEventListener('click', () => {
    if (!plan?.counts.add) return;
    const { token } = plan;
    resetPlan();
    execute('tree_restore_apply', { backup: input.value, token }, '正在恢复…', (data) => {
      tell(`已恢复 ${data.counts.add} 条记录，未覆盖现有记录。`);
      refresh();
    });
  });
}
