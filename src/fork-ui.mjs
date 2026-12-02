import { createElement, GitPullRequest, X } from 'lucide';
import { FORK_FILE_LIMIT, RECEIPT_FILE_LIMIT, ForkEvidenceError, parseForkFiles, parseForkReceipt } from './fork-evidence.mjs';

const errors = {
  fork_format: '文件格式不受支持，请选择独立工具生成的两份 JSON 文件。',
  receipt_format: '请选择独立工具生成的登记凭证，不要选择运行日志。',
  receipt_version: '这个登记凭证版本不受支持。',
  fork_mismatch: '两份文件的分支 ID 不同，请选择同一次运行的文件。',
  fork_uncommitted: '这次创建尚未提交或已回滚，不能登记。',
  fork_catalog: '会话目录暂不可读，请刷新后重试。',
  fork_missing: '未在桌面目录中找到父会话或子分支。请确认独立工具已完成创建，并刷新。',
  fork_project: '父会话、子分支与清单所列项目不一致，未登记。',
  fork_source_selection: '凭证的源会话或项目与当前选择不一致，未登记。',
  fork_conflict: '已有不同的父子关系，未覆盖。',
  fork_stale: '预览后记录已变化，请重新核对。',
  cycle: '这条关联会形成循环，未登记。',
};
const describe = (node) => node.title + ' · ' + node.id;

export function installForkDialog({ app, canOpen, reveal }) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('fork-dialog');
  const fields = { receipt: [$('fork-receipt')], legacy: [$('fork-manifest'), $('fork-journal')] };
  const switches = { receipt: $('fork-mode-receipt'), legacy: $('fork-mode-legacy') };
  const inputs = Object.values(fields).flat();
  const close = $('close-fork'), verify = $('verify-fork'), apply = $('apply-fork');
  const preview = $('fork-preview');
  let pending = false, plan, mode = 'receipt', expected;
  for (const [element, glyph] of [[$('open-fork'), GitPullRequest], [close, X]]) {
    element.prepend(createElement(glyph, { 'aria-hidden': 'true' }));
  }
  const tell = (text, warn = false) => {
    $('fork-status').textContent = text;
    $('fork-status').dataset.warning = warn;
  };
  const controls = () => {
    for (const element of [close, ...inputs, ...Object.values(switches)]) element.disabled = pending;
    verify.disabled = pending || fields[mode].some((input) => !input.files.length);
    apply.disabled = pending || !plan;
  };
  const clear = () => {
    plan = undefined;
    preview.hidden = true;
    for (const id of ['fork-project', 'fork-source', 'fork-branch']) $(id).textContent = '';
    tell('');
    controls();
  };
  const choose = (next) => {
    mode = next;
    for (const name of Object.keys(fields)) {
      $('fork-' + name + '-fields').hidden = name !== mode;
      switches[name].setAttribute('aria-pressed', String(name === mode));
    }
    for (const input of inputs) input.value = '';
    clear();
  };
  for (const [name, control] of Object.entries(switches)) {
    control.addEventListener('click', () => { if (name !== mode) choose(name); });
  }
  async function execute(waiting, action) {
    if (pending) return;
    pending = true;
    controls();
    tell(waiting);
    try { await action(); }
    catch (error) {
      tell(error instanceof ForkEvidenceError ? errors[error.message] : '未能确认结果，请重新核对。', true);
    } finally {
      pending = false;
      controls();
    }
  }
  async function call(name, args) {
    const reply = await app.callServerTool({ name, arguments: args }, { timeout: 12000 });
    if (!reply.isError && reply.structuredContent) return reply.structuredContent;
    tell(errors[reply.structuredContent?.code] ?? '本地登记操作未完成。', true);
  }
  function open(source) {
    if (pending || dialog.open || !canOpen()) return;
    expected = source;
    $('fork-expected').hidden = !source;
    $('fork-expected').textContent = source ? '所选源会话：' + source.title + ' · ' + source.projectName : '';
    choose('receipt');
    dialog.showModal();
  }
  $('open-fork').addEventListener('click', () => open());
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => { if (pending) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    expected = undefined;
    $('fork-expected').textContent = '';
    $('fork-expected').hidden = true;
    for (const input of inputs) input.value = '';
    clear();
  });
  for (const input of inputs) input.addEventListener('change', clear);
  verify.addEventListener('click', () => {
    const single = mode === 'receipt';
    const files = fields[mode].map((input) => input.files[0]);
    clear();
    if (files.some((file) => !file || file.size > (single ? RECEIPT_FILE_LIMIT : FORK_FILE_LIMIT))) {
      tell(single ? '登记凭证不能超过 4 KiB。' : '每份文件须小于或等于 2 MiB。', true);
      return;
    }
    execute('正在核对…', async () => {
      const raw = await Promise.all(files.map((file) => file.text()));
      const evidence = single ? parseForkReceipt(raw[0]) : parseForkFiles(...raw);
      if (expected && (evidence.source !== expected.id.toLowerCase() || evidence.project !== expected.project))
        throw new ForkEvidenceError('fork_source_selection');
      const data = await call('tree_fork_preview', { evidence });
      if (!data) return;
      $('fork-project').textContent = data.branch.projectName;
      $('fork-source').textContent = describe(data.source);
      $('fork-branch').textContent = describe(data.branch);
      preview.hidden = false;
      if (data.status === 'ready') {
        plan = { evidence, token: data.token };
        tell('核对完成，尚未写入。');
      } else if (data.status === 'same') tell('这条父子关系已存在。');
      else tell('这次创建已登记过，保留后续手动更改。');
    });
  });
  apply.addEventListener('click', () => {
    const args = plan;
    if (!args) return;
    plan = undefined;
    execute('正在登记…', async () => {
      const data = await call('tree_fork_register', args);
      if (!data) return;
      if (data.status === 'processed') {
        tell('这次创建已登记过，保留后续手动更改。');
        return;
      }
      tell(data.status === 'registered' ? '已登记到分支树。' : '这条父子关系已存在。');
      await reveal(data.branch, args.evidence.project);
    });
  });
  return open;
}
