import { createElement, Clipboard, FileDown, FileText, X } from 'lucide';

const errors = {
  report_empty: '没有符合条件的决策记录。',
  report_limit: '摘要超出容量。请缩小决策筛选范围后重试。',
  report_project: '找不到此项目，请关闭摘要并刷新。',
  report_catalog: '无法核对整理队列。请关闭摘要，刷新会话目录后重试。',
  report_stale: '摘要内容在预览后已改变。请重新预览。',
  storage: '无法访问本地摘要，请检查插件数据目录。',
};

export function installReportDialog({ app, context, canOpen }) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('report-dialog');
  const scope = $('report-scope');
  const names = $('report-names');
  const output = $('report-output');
  const footer = $('report-status');
  let project, preview, busy = false;

  const tell = (message, warn = false) => {
    footer.textContent = message;
    footer.dataset.warning = warn;
  };
  const controls = () => {
    for (const id of ['report-scope', 'report-names', 'close-report', 'preview-report']) $(id).disabled = busy;
    $('save-report').disabled = $('copy-report').disabled = busy || !preview?.count;
  };
  const clear = () => {
    preview = undefined;
    output.value = $('report-path').value = '';
    $('report-result').hidden = $('report-saved').hidden = true;
  };
  const options = () => ({ includeNames: names.checked,
    ...(scope.value === 'filtered' ? { filters: project.filters } : {}) });

  async function request(mode) {
    if (busy || (mode === 'save' && !preview?.count)) return;
    const reportOptions = options();
    const args = { project: project.id, options: reportOptions,
      ...(mode === 'save' ? { token: preview.token } : {}) };
    if (mode === 'preview') clear();
    busy = true;
    controls();
    tell(mode === 'preview' ? '正在生成预览…' : '正在保存…');
    try {
      const result = await app.callServerTool({ name: 'tree_report_' + mode, arguments: args }, { timeout: 8000 });
      if (result.isError) {
        const code = result.structuredContent?.code;
        if (['report_stale', 'report_project', 'report_catalog'].includes(code)) clear();
        tell(errors[code] ?? '无法生成摘要，请重试。', true);
        return;
      }
      const data = result.structuredContent;
      if (mode === 'preview') {
        preview = data;
        output.value = preview.raw;
        $('report-result').hidden = !preview.count;
        tell(preview.count ? `预览包含 ${preview.count} 条记录，尚未保存。` : errors.report_empty);
      } else {
        $('report-path').value = data.file;
        $('report-saved').hidden = false;
        tell(`已保存 ${data.count} 条记录的 Markdown 摘要。`);
      }
    } catch { tell('无法连接桌面插件，请重试。', true); }
    finally { busy = false; controls(); }
  }

  for (const [id, glyph] of [['open-report', FileText], ['close-report', X],
    ['copy-report', Clipboard], ['save-report', FileDown]]) {
    $(id).prepend(createElement(glyph, { 'aria-hidden': 'true' }));
  }
  $('open-report').addEventListener('click', () => {
    if (!canOpen()) return;
    project = context();
    if (!project.id) return;
    scope.value = 'all';
    scope.options[1].disabled = !project.filters;
    names.checked = false;
    $('report-project').textContent = project.title;
    clear();
    tell('');
    controls();
    dialog.showModal();
  });
  $('close-report').addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  for (const field of [scope, names]) field.addEventListener('change', () => {
    clear();
    tell('');
    controls();
  });
  $('preview-report').addEventListener('click', () => request('preview'));
  $('save-report').addEventListener('click', () => request('save'));
  $('copy-report').addEventListener('click', async () => {
    const plan = preview;
    try {
      await navigator.clipboard.writeText(plan.raw);
      if (preview === plan && dialog.open) tell('已复制 Markdown。');
    } catch {
      if (preview !== plan || !dialog.open) return;
      output.focus();
      output.select();
      tell('已选中 Markdown，可手动复制。');
    }
  });
}
