import { ListChecks, X } from 'lucide';
import { BULK_LIMIT, statusName } from './review.mjs';
import { onLangChange, statusLabel, t } from './i18n.mjs';

const errors = {
  bulk_catalog: '无法核对当前会话目录。请刷新后重试。',
  bulk_unavailable: '有会话不可用或已不在当前项目的决策清单中。请刷新后重新选择。',
  bulk_stale: '记录在预览后已变化。本次未写入，请重新预览。',
  bulk_empty: '所选记录的状态均无需更改。',
  bulk_input: '批量选择无效，请重新选择。',
  storage: '无法完成本地批量操作，请刷新后核对。',
};

export function statusChangeRow(el, { id, title, transition, warning }) {
  const row = el('li', undefined, 'bulk-plan-row');
  const label = el('div', title || '会话标题不可用', 'bulk-plan-title');
  label.append(el('small', 'ID 末八位：' + id.slice(-8), 'meta'));
  const change = el('div', transition, 'bulk-transition');
  if (warning) change.append(el('small', warning, 'review-warning'));
  row.append(label, change);
  return row;
}

export function installBulkStatus({ app, el, icon, getProject, canOpen, render, onApplied }) {
  const $ = (id) => document.getElementById(id);
  const modeButton = $('bulk-mode'), dialog = $('bulk-dialog'), target = $('bulk-target');
  const selected = new Set();
  let enabled = false, eligible = [], snapshot, preview, busy = false;

  const controls = () => {
    $('bulk-bar').hidden = !enabled;
    modeButton.setAttribute('aria-pressed', String(enabled));
    modeButton.lastElementChild.textContent = enabled ? t('bulkModeExit') : t('bulkModeEnter');
    $('bulk-count').textContent = t('bulkSelected', { n: selected.size, max: BULK_LIMIT });
    $('bulk-all').disabled = !eligible.length || selected.size === eligible.length;
    $('bulk-clear').disabled = !selected.size;
    $('bulk-open').disabled = !selected.size;
  };
  const reset = (exit = false) => {
    selected.clear();
    if (exit) enabled = false;
    $('bulk-feedback').textContent = '';
    controls();
  };
  function setRows(rows) {
    eligible = rows.filter((row) => row.available === true).map((row) => row.id);
    if (selected.size) {
      const available = new Set(eligible);
      for (const id of selected) if (!available.has(id)) selected.delete(id);
    }
    controls();
  }
  function pick(row) {
    const input = el('input');
    input.type = 'checkbox';
    input.checked = selected.has(row.id);
    input.disabled = row.available !== true;
    input.setAttribute('aria-label', '批量选择 ' + row.title);
    input.addEventListener('change', () => {
      $('bulk-feedback').textContent = '';
      if (input.checked && selected.size >= BULK_LIMIT) {
        input.checked = false;
        $('bulk-feedback').textContent = `一次最多选择 ${BULK_LIMIT} 条记录。`;
        return;
      }
      if (input.checked) selected.add(row.id); else selected.delete(row.id);
      controls();
    });
    return input;
  }

  const tell = (text, warning = false) => {
    $('bulk-status').textContent = text;
    $('bulk-status').dataset.warning = warning;
  };
  const dialogControls = () => {
    $('bulk-close').disabled = target.disabled = busy;
    $('bulk-preview').disabled = busy || !target.value;
    $('bulk-apply').disabled = busy || !preview?.counts.change;
  };
  const clearPreview = () => {
    preview = undefined;
    $('bulk-impact').hidden = true;
    $('bulk-plan').replaceChildren();
  };
  function showPreview(plan) {
    preview = plan;
    const { change, same, missing } = plan.counts;
    $('bulk-summary').textContent = `${change} 条将更改，${same} 条不变` + (missing ? `，${missing} 条待补结论` : '');
    $('bulk-plan').replaceChildren(...plan.items.map((item) => statusChangeRow(el, { ...item,
      transition: item.change ? statusName[item.from] + ' → ' + statusName[target.value] :
        statusName[item.from] + '（不变）',
      warning: item.missing ? '待补结论' : '',
    })));
    $('bulk-impact').hidden = false;
  }

  async function request(mode) {
    if (busy || !target.value || (mode === 'apply' && !preview?.counts.change)) return;
    const args = { bulk: { project: snapshot.id, ids: snapshot.ids, target: target.value },
      ...(mode === 'apply' ? { token: preview.token } : {}) };
    if (mode === 'preview') clearPreview();
    busy = true;
    dialogControls();
    tell(mode === 'preview' ? '正在核对…' : '正在保存…');
    try {
      const result = await app.callServerTool({ name: 'tree_bulk_' + mode, arguments: args }, { timeout: 8000 });
      if (result.isError) {
        clearPreview();
        tell(errors[result.structuredContent?.code] ?? '无法完成批量操作。', true);
      } else if (mode === 'preview') {
        showPreview(result.structuredContent);
        tell(preview.counts.change ? '预览完成，尚未写入。' : errors.bulk_empty);
      } else {
        const { change, same } = result.structuredContent.counts;
        dialog.close();
        reset(true);
        onApplied(change, same);
      }
    } catch {
      clearPreview();
      tell(mode === 'apply' ? '未能确认写入结果。请关闭并刷新后核对。' : '无法生成预览，请重试。', true);
    } finally {
      busy = false;
      dialogControls();
    }
  }

  modeButton.append(icon(ListChecks), el('span', t('bulkModeEnter')));
  $('bulk-close').append(icon(X));
  $('bulk-open').append(icon(ListChecks), el('span', t('bulkSetStatus')));
  const populateTarget = () => {
    const prev = target.value;
    target.replaceChildren(new Option(t('bulkTargetLabel'), ''));
    for (const value of Object.keys(statusName)) target.add(new Option(statusLabel(value), value));
    target.value = prev;
  };
  populateTarget();
  onLangChange(() => {
    populateTarget();
    $('bulk-open').lastElementChild.textContent = t('bulkSetStatus');
    controls();
  });
  modeButton.addEventListener('click', () => {
    if (!enabled && !canOpen()) return;
    if (enabled) reset(true); else enabled = true;
    render();
  });
  $('bulk-all').addEventListener('click', () => {
    if (eligible.length > BULK_LIMIT) {
      $('bulk-feedback').textContent = `筛选结果超过 ${BULK_LIMIT} 条，请缩小范围或逐条勾选。`;
      return;
    }
    reset();
    for (const id of eligible) selected.add(id);
    render();
  });
  $('bulk-clear').addEventListener('click', () => { reset(); render(); modeButton.focus(); });
  $('bulk-open').addEventListener('click', () => {
    if (!selected.size || !canOpen()) return;
    snapshot = { ...getProject(), ids: [...selected] };
    $('bulk-project').textContent = `${snapshot.title} · ${snapshot.ids.length} 条记录`;
    target.value = '';
    clearPreview();
    tell('');
    dialogControls();
    dialog.showModal();
    target.focus();
  });
  $('bulk-close').addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  target.addEventListener('change', () => { clearPreview(); tell(''); dialogControls(); });
  $('bulk-preview').addEventListener('click', () => request('preview'));
  $('bulk-apply').addEventListener('click', () => request('apply'));
  controls();
  return { active: () => enabled, setRows, pick, reset };
}
