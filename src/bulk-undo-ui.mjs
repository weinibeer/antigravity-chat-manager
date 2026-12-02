import { Undo2, X } from 'lucide';
import { statusName } from './review.mjs';
import { statusChangeRow } from './bulk-ui.mjs';

const conflictText = { moved: '会话已移出本项目', unavailable: '会话不可用', edited: '记录已被编辑' };
const errors = {
  undo_catalog: '无法核对会话目录。请稍后重新预览。',
  undo_conflict: '发现冲突，本次未撤销。',
  undo_stale: '最近一次批量操作已变化，本次未撤销。',
  undo_data: '本地撤销记录无效，本次未撤销。',
  storage: '无法完成撤销，请刷新核对。',
};

export function installBulkUndo({ app, el, icon, getProject, canOpen, onApplied }) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('undo-dialog');
  const open = $('undo-open'), close = $('undo-close'), apply = $('undo-apply'), refresh = $('undo-preview');
  const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hour12: false });
  let snapshot, plan, busy = false;

  const tell = (text, warning = false) => {
    $('undo-status').textContent = text;
    $('undo-status').dataset.warning = warning;
  };
  const controls = () => {
    refresh.disabled = close.disabled = busy;
    apply.disabled = busy || !plan || plan.conflicts > 0;
  };
  function clear() {
    plan = undefined;
    $('undo-impact').hidden = true;
    $('undo-plan').replaceChildren();
  }
  function show(data, context) {
    const lead = context ? context + ' ' : '';
    if (data.status === 'empty') {
      tell(lead + '当前项目没有可撤销的批量整理。', Boolean(context));
      return;
    }
    plan = data;
    const applied = new Date(data.appliedAt);
    $('undo-saved-at').textContent = Number.isNaN(applied.getTime()) ? '' : '原批量操作：' + date.format(applied);
    $('undo-summary').textContent = data.conflicts ?
      `${data.items.length} 条记录中 ${data.conflicts} 条有冲突，整批不可撤销。` :
      `将恢复 ${data.items.length} 条原状态。`;
    $('undo-plan').replaceChildren(...data.items.map((item) => statusChangeRow(el, { ...item,
      transition: statusName[item.from] + ' → ' + statusName[item.to], warning: conflictText[item.conflict],
    })));
    $('undo-impact').hidden = false;
    tell(lead + (data.conflicts ? '未修改任何记录。' : '预览完成，尚未写入。'), Boolean(context || data.conflicts));
  }
  async function preview(context) {
    clear();
    const result = await app.callServerTool({ name: 'tree_bulk_undo_preview',
      arguments: { project: snapshot.id } }, { timeout: 8000 });
    if (result.isError) tell(errors[result.structuredContent?.code] ?? '无法预览撤销。', true);
    else show(result.structuredContent, context);
  }
  async function load() {
    if (busy) return;
    busy = true;
    controls();
    tell('正在核对…');
    try { await preview(); }
    catch { tell('无法预览撤销，请重试。', true); }
    finally { busy = false; controls(); }
  }
  async function submit() {
    if (busy || !plan || plan.conflicts) return;
    busy = true;
    controls();
    tell('正在撤销…');
    try {
      const result = await app.callServerTool({ name: 'tree_bulk_undo_apply',
        arguments: { project: snapshot.id, token: plan.token } }, { timeout: 8000 });
      if (result.isError) {
        const code = result.structuredContent?.code;
        clear();
        if (code === 'undo_conflict' || code === 'undo_stale') {
          try { await preview(errors[code]); }
          catch { tell(errors[code] + ' 请重新预览。', true); }
        } else tell(errors[code] ?? '无法撤销批量整理。', true);
      } else {
        dialog.close();
        onApplied(result.structuredContent.restored);
      }
    } catch {
      clear();
      tell('未能确认撤销结果，请关闭并刷新后核对。', true);
    } finally {
      busy = false;
      controls();
    }
  }

  open.prepend(icon(Undo2));
  close.append(icon(X));
  open.addEventListener('click', () => {
    if (!canOpen()) return;
    snapshot = getProject();
    if (!snapshot.id) return;
    clear();
    $('undo-project').textContent = snapshot.title;
    dialog.showModal();
    load();
  });
  refresh.addEventListener('click', load);
  apply.addEventListener('click', submit);
  close.addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
}
