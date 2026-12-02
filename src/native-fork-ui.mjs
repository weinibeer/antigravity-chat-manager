import { GitPullRequestArrow, RefreshCw, X } from 'lucide';
import { isId } from './fork-evidence.mjs';

const errors = {
  native_active: '已有待登记任务。请用工具栏的「继续桌面派生登记」完成或放弃。',
  native_stale: '这项登记任务已变化。请刷新或重新打开。',
  native_candidate: '这条会话在登记开始前已存在，不能作为新分支。',
  fork_catalog: '会话目录暂不可读，请稍后刷新。',
  fork_missing: '未找到所选会话。请核对 ID 或稍后刷新。',
  fork_project: '源会话与新会话不在同一项目。',
  fork_conflict: '此会话已有不同的登记记录，未修改。',
  fork_stale: '核对后记录已变化，请重新核对。',
  cycle: '不能将分支关联到自己的后代。',
};

export function installNativeFork({ app, icon, canOpen, reveal }) {
  const $ = (id) => document.getElementById(id);
  const get = (name) => $('native-fork-' + name);
  const dialog = $('native-fork'), id = get('id'), candidates = get('candidates'), confirm = get('confirm');
  const verify = get('verify'), apply = get('apply'), refresh = get('refresh'), cancel = get('cancel');
  let task, busy = false, plan;
  $('open-native-fork').prepend(icon(GitPullRequestArrow));
  for (const [control, glyph] of [[get('close'), X], [refresh, RefreshCw]])
    control.append(icon(glyph));

  const tell = (message) => { get('status').textContent = message; };
  const describe = ({ title, id, projectName, project }) => [title, projectName ?? project, id].filter(Boolean).join(' · ');
  const updateControls = () => {
    get('close').disabled = cancel.disabled = refresh.disabled = id.disabled = candidates.disabled = confirm.disabled = busy;
    verify.disabled = busy || task?.status !== 'ready' || !isId(id.value.trim());
    apply.disabled = busy || !plan || !confirm.checked;
  };
  const clearPlan = () => {
    plan = undefined;
    confirm.checked = false;
    get('confirm-label').hidden = get('verified').hidden = true;
    get('verified').textContent = '';
    updateControls();
  };
  const render = (data) => {
    task = data.task ? data : undefined;
    clearPlan();
    if (!task) id.value = '';
    const ready = task?.status === 'ready';
    for (const node of [get('guide'), cancel, refresh]) node.hidden = !task;
    for (const node of [get('fields'), verify, apply]) node.hidden = !ready;
    get('source').textContent = task ? describe(task.source) : '无待登记的桌面派生';
    candidates.replaceChildren(new Option('选择待核对的新会话', ''), ...(task?.candidates ?? [])
      .map((row) => new Option(row.title + ' · ' + row.id, row.id)));
    candidates.value = id.value.trim();
    if (!candidates.value) candidates.selectedIndex = 0;
    tell(!task ? '请先从源会话的「创建分支」开始。' : !ready ? errors[task.status] :
      task.total > 50 ? '仅显示前 50 条候选，其余可输入完整 ID。' :
        task.total ? '请选择或输入新分支的 ID，再核对。' : '尚未发现新的会话。');
  };
  async function execute(tool, args, onResult) {
    if (busy) return;
    busy = true;
    updateControls();
    tell('处理中…');
    try {
      const result = await app.callServerTool({ name: 'tree_native_fork_' + tool, arguments: args }, { timeout: 8000 });
      if (!result.isError && result.structuredContent) await onResult(result.structuredContent);
      else tell(errors[result.structuredContent?.code] ?? '无法处理，请刷新后重试。');
    } catch { tell('无法连接桌面插件，请重试。'); }
    finally { busy = false; updateControls(); }
  }
  function open(source) {
    if (busy || dialog.open || !canOpen()) return;
    id.value = '';
    render({ task: null });
    dialog.showModal();
    execute(source ? 'start' : 'state', source ? { source } : {}, render);
  }
  $('open-native-fork').addEventListener('click', () => open());
  get('close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  refresh.addEventListener('click', () => {
    clearPlan();
    execute('state', {}, render);
  });
  cancel.addEventListener('click', () => {
    if (!task) return;
    execute('cancel', { task: task.task }, () => { render({ task: null }); tell('已放弃登记，不影响原生会话。'); });
  });
  candidates.addEventListener('change', () => { id.value = candidates.value; clearPlan(); tell(''); });
  id.addEventListener('input', () => {
    candidates.value = id.value.trim();
    if (!candidates.value) candidates.selectedIndex = 0;
    clearPlan();
    tell('');
  });
  verify.addEventListener('click', () => {
    if (!task || !isId(id.value.trim())) return;
    const args = { task: task.task, branch: id.value.trim() };
    clearPlan();
    execute('preview', args, (data) => {
      get('verified').textContent = '待登记分支：' + describe(data.branch);
      get('verified').hidden = false;
      if (data.status !== 'ready' && data.status !== 'same') {
        tell('这条会话已登记过，保留后续手动更改。');
        return;
      }
      get('source').textContent = describe(data.source);
      get('confirm-label').hidden = false;
      plan = { ...args, token: data.token };
      tell(data.status === 'same' ? '这条关系已存在，确认后结束任务。' : '核对完成，尚未登记。');
    });
  });
  confirm.addEventListener('change', updateControls);
  apply.addEventListener('click', () => {
    if (!plan || !confirm.checked) return;
    const args = plan;
    clearPlan();
    execute('register', args, async ({ branch, project }) => {
      render({ task: null });
      dialog.close();
      await reveal(branch, project);
    });
  });
  return open;
}
