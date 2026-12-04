import { isId } from './fork-evidence.mjs';
import { isEnglish, t } from './i18n.mjs';

const $ = (id) => document.getElementById(id);
const put = (id, text) => { $(id).textContent = text; };

const errorsZh = {
  native_unavailable: '此客户端未提供会话派生接口。',
  native_rejected: 'Antigravity 未接受派生请求。请先在桌面侧栏核对，再决定是否重试。',
  native_ambiguous: '未能确认创建结果。请先检查桌面侧栏，避免重复创建。',
  history_busy: '会话仍在生成，或日志尚未保存完整。请等它结束后再打开。',
  history_missing: '找不到可读取的本地会话日志。',
  history_limit: '会话日志超过 8 MiB。',
  source: '当前会话已变化。请重新打开这项操作。',
  stale: '会话已变化。请关闭此窗口后重新选择位置。',
  catalog: '暂时无法读取会话目录。',
  pending: '上一次创建结果尚未确认。请先检查桌面侧栏。',
  not_ready: '尚不能解除保护，请稍后重新打开。',
  compare_target: '请选择同一项目的两条可用会话。',
  transfer_target: '请选择目标项目，并填写新会话 ID。',
  transfer_invisible: '目标项目中还找不到该 ID，请先在桌面侧栏确认。',
  transfer_history: '副本正文与源会话未能核对一致，未保存关系。',
  transfer_conflict: '该目标会话已有其他来源，未覆盖。',
  title: '分支名称不合法。',
  step: '请选择可用的分支位置。',
};

const errorsEn = {
  native_unavailable: 'This host does not expose conversation forking.',
  native_rejected: 'Antigravity rejected the fork request. Check the sidebar before retrying.',
  native_ambiguous: 'Could not confirm fork creation. Check the sidebar to avoid duplicates.',
  history_busy: 'Conversation is still generating or syncing. Wait until idle and retry.',
  history_missing: 'Local conversation transcript not found.',
  history_limit: 'Conversation transcript exceeds 8 MiB.',
  source: 'Active conversation changed. Reopen this dialog.',
  stale: 'Conversation updated. Close and reselect a branch point.',
  catalog: 'Unable to read conversation catalog right now.',
  pending: 'Previous fork result is still unconfirmed. Check the sidebar first.',
  not_ready: 'Cannot unlock retry protection yet. Reopen shortly.',
  compare_target: 'Select two available conversations in the same project.',
  transfer_target: 'Choose a target project and valid conversation ID.',
  transfer_invisible: 'Conversation ID not found in target project yet.',
  transfer_history: 'Target transcript did not match source prefix; link not saved.',
  transfer_conflict: 'Target conversation already has another recorded source.',
  title: 'Invalid branch title.',
  step: 'Choose a valid branch point.',
};

export const nativeError = (error, fallback) => (isEnglish() ? errorsEn : errorsZh)[error.message] ?? fallback;

export function nativeBridge(host) {
  if (!host?.fetch || !isId(host.conversationId)) return null;
  const active = () => host.conversationId;
  function requestFor(source, path, args, query = {}) {
    if (source !== active() || !isId(source)) return Promise.reject(Error('source'));
    const init = args === undefined ? { method: 'GET' } : { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...args, source }) };
    const url = args === undefined ? path + '?' + new URLSearchParams({ ...query, source }) : path;
    return Promise.resolve(host.fetch(url, init)).then(async (response) => {
      const result = await response.json();
      if (source !== active()) throw Error('source');
      if (!response.ok || !result.ok) throw Error(result.code ?? 'local');
      return result;
    });
  }
  return {
    active,
    canOpen: typeof host.ui?.toggleConversation === 'function',
    open: async (id, options) => {
      if (isId(id) && id !== active()) await host.ui?.toggleConversation?.(id, options);
    },
    request: (path, args, query) => requestFor(active(), path, args, query),
    requestFor,
  };
}

export function installNativeActions({ bridge, icon, closeIcon, canEdit, onFork, notify }) {
  const fork = $('live-fork'), transfer = $('transfer');
  const point = $('point'), mode = $('point-mode'), title = $('live-fork-title'), goal = $('live-fork-goal');
  const pointList = $('point-list'), autoOpen = $('live-fork-auto-open'), autoRow = $('live-fork-auto-row');
  const modeReply = $('point-mode-reply'), modeBefore = $('point-mode-before');
  const project = $('transfer-project'), target = $('transfer-target');
  const openChat = (id, status) => bridge.open(id).catch(() => {
    if (status) put(status, t('forkOpenFailed'));
    else notify?.(t('forkOpenFailed'), true);
  });

  let forkSession, transferSession, quickBusy = false;

  for (const [dialog, close, session] of [[fork, 'live-fork-close', () => forkSession], [transfer, 'transfer-close', () => transferSession]]) {
    $(close).append(icon(closeIcon));
    $(close).onclick = () => { if (!session()?.locked) dialog.close(); };
    dialog.addEventListener('cancel', (event) => { if (session()?.locked) event.preventDefault(); });
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      if (dialog === fork) forkSession = undefined;
      else transferSession = undefined;
    });
  }

  const current = (dialog, session) => dialog.open && (dialog === fork ? forkSession : transferSession) === session;
  const call = (session, path, args, query) => {
    const targetParam = session.targetId && session.targetId !== session.id ? { target: session.targetId } : {};
    return args === undefined
      ? bridge.requestFor(session.id, path, undefined, { ...targetParam, ...(query ?? {}) })
      : bridge.requestFor(session.id, path, { ...targetParam, ...args });
  };

  function syncPointCards() {
    const val = point.value;
    for (const card of pointList.querySelectorAll('.turn-card')) {
      const checked = card.dataset.value === val;
      card.setAttribute('aria-checked', String(checked));
    }
  }

  function forkControls() {
    const { busy, locked, state, history, result } = forkSession ?? {};
    const disabled = !!busy || !history || !!result;
    $('live-fork-close').disabled = !!locked;
    $('live-fork-unlock').hidden = !state?.resettable || !!result;
    $('live-fork-unlock').disabled = !!busy;
    $('live-fork-open').hidden = !result || !bridge?.canOpen;
    $('live-fork-create').hidden = !!result;
    $('live-fork-create').disabled = !!busy || !history || !point.value || !!state?.blocked || !!result;
    mode.disabled = modeReply.disabled = modeBefore.disabled = disabled;
    point.disabled = disabled || !point.value;
    title.disabled = goal.disabled = autoOpen.disabled = !!busy || !!result;
    autoRow.hidden = !bridge?.canOpen || !!result;
    for (const card of pointList.querySelectorAll('.turn-card')) card.disabled = disabled;
    $('history-pages').hidden = !history || history.pages < 2 || !!result;
    $('history-prev').disabled = !!busy || !history?.page;
    $('history-next').disabled = !!busy || !history || history.page + 1 >= history.pages;
  }

  function renderHistory(history) {
    const before = mode.value === 'before';
    modeReply.setAttribute('aria-pressed', String(!before));
    modeBefore.setAttribute('aria-pressed', String(before));

    const entries = [];
    if (!before && history.latest != null) {
      entries.push({
        value: 'latest',
        optionText: t('forkLatest'),
        tag: 'LATEST',
        title: t('forkLatest'),
        excerpt: t('forkLatestDesc'),
      });
    }
    for (const { step, label, excerpt, nextTurn, nextExcerpt } of history.stops) {
      entries.push({
        value: String(step),
        optionText: before
          ? t('forkTurnBefore', { turn: nextTurn, excerpt: nextExcerpt })
          : t('forkTurnAfter', { turn: label, excerpt }),
        tag: before ? t('forkTurnBadgeBefore', { turn: nextTurn }) : t('forkTurnBadgeAfter', { turn: label }),
        title: before ? nextExcerpt || '—' : excerpt || '—',
        excerpt: before ? (excerpt ? '← ' + excerpt : '') : (nextExcerpt ? '→ ' + nextExcerpt : ''),
      });
    }

    const options = entries.map((item) => new Option(item.optionText, item.value));
    const hasLatest = !before && history.latest != null;
    if (history.page > 0 && options.length > (hasLatest ? 1 : 0)) options[hasLatest ? 1 : 0].selected = true;
    point.replaceChildren(...options);

    const desiredFocus = forkSession?.focusStep != null ? String(forkSession.focusStep) : null;
    if (desiredFocus && entries.some((item) => item.value === desiredFocus)) {
      point.value = desiredFocus;
    }

    const cards = document.createDocumentFragment();
    let focusedCard = null;
    for (const item of entries) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'turn-card' + (desiredFocus && item.value === desiredFocus ? ' turn-card-focus' : '');
      card.setAttribute('role', 'radio');
      card.dataset.value = item.value;
      card.setAttribute('aria-checked', String(point.value === item.value));
      if (desiredFocus && item.value === desiredFocus) focusedCard = card;
      const tag = document.createElement('span');
      tag.className = 'turn-tag';
      tag.textContent = item.tag;
      const body = document.createElement('span');
      body.className = 'turn-body';
      const head = document.createElement('span');
      head.className = 'turn-title';
      head.textContent = item.title;
      body.append(head);
      if (item.excerpt) {
        const sub = document.createElement('span');
        sub.className = 'turn-excerpt';
        sub.textContent = item.excerpt;
        body.append(sub);
      }
      card.append(tag, body);
      card.addEventListener('click', () => {
        if (forkSession?.busy || forkSession?.result) return;
        point.value = item.value;
        syncPointCards();
        forkControls();
      });
      cards.append(card);
    }
    pointList.replaceChildren(cards);
    if (focusedCard) {
      requestAnimationFrame(() => focusedCard.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    }

    put('history-page', (history.page + 1) + ' / ' + history.pages);
    put('history-notice', options.length ? '' : history.subagents ? t('forkSubagentsBlocked') : t('forkNoStops'));
  }

  async function loadFork(session, page = 0, loadState = true, focusStep = null) {
    session.busy = true;
    forkControls();
    put('live-fork-status', t('forkLoadingStops'));
    try {
      if (loadState) session.state = await call(session, '/state');
      if (!current(fork, session)) return;
      const histQuery = focusStep != null ? { page, focusStep: String(focusStep) } : { page };
      session.history = await call(session, '/history', undefined, histQuery);
      if (!current(fork, session)) return;
      renderHistory(session.history);
      put(
        'live-fork-status',
        session.state?.blocked ? nativeError(Error('pending'), '') : (session.focusBanner || ''),
      );
    } catch (error) {
      session.history = undefined;
      if (current(fork, session)) {
        point.replaceChildren();
        pointList.replaceChildren();
        put('live-fork-status', nativeError(error, t('forkLoadingStops')));
      }
    } finally {
      session.busy = false;
      if (current(fork, session)) forkControls();
    }
  }

  const setMode = (next) => {
    if (mode.value === next) return;
    mode.value = next;
    if (forkSession?.history) renderHistory(forkSession.history);
    forkControls();
  };
  mode.onchange = () => {
    if (forkSession?.history) renderHistory(forkSession.history);
    forkControls();
  };
  modeReply.onclick = () => setMode('reply');
  modeBefore.onclick = () => setMode('before');
  point.onchange = () => { syncPointCards(); forkControls(); };

  for (const [name, delta] of [['prev', -1], ['next', 1]]) $('history-' + name).onclick = () => {
    if (forkSession?.history && !forkSession.busy) void loadFork(forkSession, forkSession.history.page + delta, false);
  };

  $('live-fork-unlock').onclick = async () => {
    const session = forkSession;
    if (!session?.state?.resettable || session.busy || !window.confirm(t('forkUnlockConfirm'))) return;
    session.busy = session.locked = true;
    forkControls();
    try {
      await call(session, '/unlock', {});
      if (current(fork, session)) await loadFork(session);
    } catch (error) { if (current(fork, session)) put('live-fork-status', nativeError(error, nativeError(Error('pending'), ''))); }
    finally { session.busy = session.locked = false; if (current(fork, session)) forkControls(); }
  };

  $('live-fork-open').onclick = () => void openChat(forkSession?.result, 'live-fork-status');

  $('live-fork-form').onsubmit = async (event) => {
    event.preventDefault();
    const session = forkSession;
    if (!session?.history || session.busy || session.result || !point.value || session.state?.blocked) return;
    session.busy = session.locked = true;
    forkControls();
    put('live-fork-status', t('forkCreating'));
    try {
      const name = title.value.trim();
      const branchGoal = goal.value.trim();
      const output = await call(session, '/fork', {
        point: point.value === 'latest' ? 'latest' : Number(point.value),
        revision: session.history.revision,
        title: name,
      });
      session.result = output.branch;
      const created = (output.reused ? t('forkReused') : t('forkCreated')) +
        (name && !output.renamed && !output.reused ? t('forkRenameFailed') : '');
      put('live-fork-status', created + (output.canRegister ? t('forkVerifyingRel') : t('forkProjectMismatch')));
      if (output.canRegister) {
        const registered = await onFork(output.branch, session.targetId ?? session.id, branchGoal, session.id);
        put('live-fork-status', created + (registered ? t('forkAddedToTree') : t('forkPendingSync')));
      }
      if (autoOpen.checked && bridge?.canOpen && current(fork, session)) {
        void openChat(output.branch, 'live-fork-status');
      }
    } catch (error) {
      if (current(fork, session)) {
        session.history = undefined;
        put('live-fork-status', nativeError(error, nativeError(Error('native_ambiguous'), '')));
      }
    } finally {
      session.busy = session.locked = false;
      if (current(fork, session)) forkControls();
    }
  };

  // True 1-click Instant Fork from latest turn
  async function quickFork(row) {
    if (!bridge || !row || row.id !== bridge.active() || !canEdit() || quickBusy || fork.open) return;
    const btn = $('quick-fork');
    quickBusy = true;
    btn.disabled = true;
    btn.classList.add('spinning');
    notify?.(t('forkQuickCreating'), false);
    try {
      const source = row.id;
      const state = await bridge.requestFor(source, '/state');
      if (state.blocked) throw Error('pending');
      const history = await bridge.requestFor(source, '/history', undefined, { page: 0 });
      if (history.latest == null) throw Error(history.subagents ? 'step' : 'history_busy');
      const output = await bridge.requestFor(source, '/fork', {
        point: 'latest', revision: history.revision, title: '',
      });
      if (output.canRegister) await onFork(output.branch, source, '');
      notify?.(
        t('forkQuickDone'),
        false,
        bridge.canOpen ? { label: t('forkOpenNew'), action: () => void openChat(output.branch) } : undefined,
      );
    } catch (error) {
      notify?.(nativeError(error, nativeError(Error('native_ambiguous'), '')), true);
    } finally {
      quickBusy = false;
      btn.classList.remove('spinning');
      btn.disabled = false;
    }
  }

  // Cross-project transfer
  function transferControls(session) {
    const busy = !!session?.busy;
    $('transfer-close').disabled = !!session?.locked;
    project.disabled = busy || project.options.length < 2;
    target.disabled = busy;
    $('transfer-fields').hidden = !project.value;
    $('transfer-check').disabled = busy || !project.value || !isId(target.value.trim());
    $('transfer-save').disabled = busy || !session?.preview;
  }
  function invalidateTransfer() {
    if (!transferSession) return;
    transferSession.preview = undefined;
    put('transfer-status', '');
    transferControls(transferSession);
  }
  project.onchange = () => {
    target.value = '';
    $('transfer-command').value = project.value && transferSession
      ? 'agy --conversation=' + transferSession.id + '\n/fork ' + project.value : '';
    invalidateTransfer();
  };
  target.oninput = invalidateTransfer;

  const copyCmdBtn = $('transfer-copy-cmd');
  if (copyCmdBtn) {
    copyCmdBtn.onclick = async () => {
      const field = $('transfer-command');
      if (!field.value) return;
      try {
        await navigator.clipboard.writeText(field.value);
        put('transfer-status', t('transferCmdCopied'));
      } catch {
        field.focus();
        field.select();
      }
    };
  }

  async function loadTransfer(session) {
    const data = await call(session, '/state');
    if (!current(transfer, session)) return;
    put('transfer-source', data.source.projectName + ' / ' + data.source.title);
    project.replaceChildren(new Option(t('transferSelectProject'), ''), ...data.projects.map(({ id, name }) => new Option(name, id)));
    $('transfers').replaceChildren(...data.transfers.map(({ id, title, projectName, incoming }) => {
      const li = document.createElement('li'), button = document.createElement('button');
      button.className = 'jump';
      button.type = 'button';
      button.textContent = (incoming ? t('transferOpenSource') : t('transferOpenCopy')) + projectName + ' / ' + title;
      button.disabled = !bridge.canOpen;
      button.onclick = () => void openChat(id, 'transfer-status');
      li.append(button);
      return li;
    }));
    put('transfer-status', data.projects.length ? '' : t('transferNoProjects'));
  }

  async function sendTransfer(save) {
    const session = transferSession;
    if (!session || session.busy || !project.value || !isId(target.value.trim()) || (save && !session.preview)) return;
    const args = {
      project: project.value,
      target: target.value.trim().toLowerCase(),
      ...(save ? { token: session.preview.token } : {}),
    };
    session.preview = undefined;
    session.busy = true;
    session.locked = save;
    transferControls(session);
    put('transfer-status', t('transferChecking'));
    try {
      const output = await call(session, save ? '/transfer_register' : '/transfer_preview', args);
      if (!current(transfer, session)) return;
      if (save) {
        await loadTransfer(session).catch(() => {});
        target.value = '';
        put('transfer-status', t('transferSaved'));
      } else {
        session.preview = output;
        put('transfer-status', t('transferVerified', { title: output.targetTitle, n: output.messages }));
      }
    } catch (error) { if (current(transfer, session)) put('transfer-status', nativeError(error, t('transferChecking'))); }
    finally { session.busy = session.locked = false; if (current(transfer, session)) transferControls(session); }
  }

  $('transfer-check').onclick = () => void sendTransfer(false);
  $('transfer-save').onclick = () => void sendTransfer(true);
  $('transfer-current').onclick = async () => {
    if (!bridge || !canEdit() || transfer.open) return;
    const session = transferSession = { id: bridge.active(), busy: true };
    target.value = '';
    project.replaceChildren();
    $('transfers').replaceChildren();
    put('transfer-source', '');
    put('transfer-status', t('transferLoadingProjects'));
    transferControls(session);
    transfer.showModal();
    try { await loadTransfer(session); }
    catch (error) { if (current(transfer, session)) put('transfer-status', nativeError(error, t('transferLoadingProjects'))); }
    finally { session.busy = false; if (current(transfer, session)) transferControls(session); }
  };

  function openFork(row, options = {}) {
    if (!bridge || !row?.available || !canEdit() || fork.open || quickBusy) return;
    const hostId = bridge.active();
    const { focusStep = null, mode: initialMode = 'reply', focusBanner = '' } = options ?? {};
    const session = forkSession = { id: hostId, targetId: row.id, focusStep, focusBanner };
    point.replaceChildren();
    pointList.replaceChildren();
    title.value = '';
    goal.value = '';
    mode.value = initialMode === 'before' ? 'before' : 'reply';
    autoOpen.checked = Boolean(bridge?.canOpen);
    put('live-fork-source', (row.projectName ? row.projectName + ' / ' : '') + row.title);
    put('history-notice', '');
    fork.showModal();
    void loadFork(session, 0, true, focusStep);
  }

  return { openFork, quickFork };
}
