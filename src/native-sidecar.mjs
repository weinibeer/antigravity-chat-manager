import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';
import { readCatalog } from './catalog.mjs';
import { isId, isProject } from './fork-evidence.mjs';
import { nativeHistory, readLocalTranscript } from './native-history.mjs';
import { compareTranscript, contextDraft, parseTranscript } from './transcript.mjs';
import { openNativeJournal, nativeDataPath } from './native-journal.mjs';
import { nativeRpc } from './native-rpc.mjs';
import { configuredProjects, planProjectTransfer } from './project-transfer.mjs';
import { createTreeService, desktopPluginData } from './tree-service.mjs';

const app = new SidecarApp();
const home = homedir();
let db;
const data = () => db ??= openNativeJournal(nativeDataPath(home));
const tree = createTreeService({ home, dataPath: process.env.PLUGIN_DATA || desktopPluginData(home) });
const rpc = nativeRpc();
const assets = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const asset = (name, contentType) => () => new Response(readFileSync(join(assets, name), 'utf8'), {
  contentType, headers: { 'Cache-Control': 'no-store' },
});
app.page('/', asset('native.html', 'text/html; charset=utf-8'));
app.api('/panel.js', asset('native-ui.js', 'text/javascript; charset=utf-8'), 'GET');
app.api('/panel.css', asset('native.css', 'text/css; charset=utf-8'), 'GET');

const safeErrors = new Set(['native_unavailable', 'native_rejected', 'native_ambiguous', 'history_busy', 'history_limit',
  'history_missing', 'catalog', 'source', 'stale', 'step', 'title', 'pending', 'not_ready', 'compare_target',
  'transfer_target', 'transfer_invisible', 'transfer_history', 'transfer_conflict']);
const bind = (path, method, action) => app.api(path, async (request) => {
  try { return { ok: true, ...await action(request ?? {}) }; }
  catch (error) {
    const code = safeErrors.has(error.message) ? error.message :
      error.code === 'ENOENT' || error instanceof SyntaxError || ['format', 'no_text'].includes(error.message)
        ? 'history_missing' : 'local';
    return { ok: false, code };
  }
}, method);
function sourceFrom(id) {
  if (!isId(id) || (isId(app.config?.conversationId) && app.config.conversationId !== id)) throw Error('source');
  const catalog = readCatalog(home, true);
  if (catalog.status !== 'ready') throw Error('catalog');
  const source = catalog.rows.find((row) => row.id === id);
  if (!source) throw Error('source');
  return { source, rows: catalog.rows };
}

function targetFrom(sourceId, targetId) {
  const { source, rows } = sourceFrom(sourceId);
  if (!targetId || targetId === source.id) return { source, target: source, rows };
  if (!isId(targetId)) throw Error('source');
  const target = rows.find((row) => row.id === targetId);
  if (!target || target.project !== source.project) throw Error('source');
  return { source, target, rows };
}

bind('/tree', 'POST', async ({ source, tool, args }) => {
  // Use the same conversation check as the native operations before opening the plugin store.
  if (!isId(source) || (isId(app.config?.conversationId) && app.config.conversationId !== source))
    throw Error('source');
  return { result: await tree(tool, args, source) };
});
bind('/state', 'GET', ({ source: id, target: targetId }) => {
  const { source, target, rows } = targetFrom(id, targetId);
  const live = new Map(rows.map((row) => [row.id, row]));
  const transfers = data().transfer(id).flatMap(({ source: from, target: to, fromProject, toProject }) => {
    if (live.get(from)?.project !== fromProject || live.get(to)?.project !== toProject) return [];
    const peer = live.get(id === from ? to : from);
    return [{ id: peer.id, title: peer.title, projectName: peer.projectName, incoming: id === to }];
  });
  const pending = data().openOperation();
  return { source, target, available: Boolean(rpc), blocked: Boolean(pending),
    resettable: pending?.source === target.id && Date.now() - pending.started > 120000,
    transfers, projects: configuredProjects(home, source.project) };
});
bind('/history', 'GET', ({ source: id, target: targetId, page, focusStep }) => {
  if (!rpc) throw Error('native_unavailable');
  const { target } = targetFrom(id, targetId);
  const { stops, ...history } = nativeHistory(home, target);
  const ordered = stops.reverse();
  const pages = Math.max(1, Math.ceil(ordered.length / 80));
  let position = 0;
  const focusNum = focusStep != null && focusStep !== '' && focusStep !== 'latest' ? Number(focusStep) : null;
  if (Number.isSafeInteger(focusNum)) {
    const idx = ordered.findIndex((s) => s.step === focusNum);
    position = idx >= 0 ? Math.floor(idx / 80) : 0;
  } else {
    const current = Number(page);
    position = Number.isSafeInteger(current) && current >= 0 ? Math.min(current, pages - 1) : 0;
  }
  return { ...history, stops: ordered.slice(position * 80, (position + 1) * 80), page: position, pages };
});
bind('/compare', 'POST', ({ source, left, right }) => {
  const { rows } = sourceFrom(source);
  const pair = [left, right].map((id) => isId(id) && rows.find((row) => row.id === id));
  if (left === right || pair.some((row) => !row) || pair[0].project !== pair[1].project)
    throw Error('compare_target');
  const [a, b] = pair.map(({ id }) => parseTranscript(readLocalTranscript(home, id).toString('utf8')));
  const comparison = compareTranscript(a, b);
  return { comparison, draft: contextDraft(a, b, comparison) };
});
function transferPlan(id, project, target) {
  const { source, rows } = sourceFrom(id);
  if (!configuredProjects(home, source.project).some(({ id: item }) => item === project))
    throw Error('transfer_target');
  return planProjectTransfer(home, source, rows, project, target);
}
bind('/transfer_preview', 'POST', ({ source, project, target }) => {
  const { token, messages, sourceTitle, targetTitle } = transferPlan(source, project, target);
  return { token, messages, sourceTitle, targetTitle };
});
bind('/transfer_register', 'POST', ({ source, project, target, token }) => {
  const plan = transferPlan(source, project, target);
  if (token !== plan.token) throw Error('stale');
  data().recordTransfer(plan.record);
  return {};
});
bind('/fork', 'POST', async ({ source: id, target: targetId, point, revision, title = '' }) => {
  if (!rpc) throw Error('native_unavailable');
  if (typeof title !== 'string' || title.length > 120 || /[\x00-\x1F]/.test(title)) throw Error('title');
  title = title.trim();
  const { target } = targetFrom(id, targetId);
  const history = nativeHistory(home, target);
  if (revision !== history.revision) throw Error('stale');
  const step = point === 'latest' ? history.latest : point;
  if (!Number.isSafeInteger(step) || step < 0 || (point !== 'latest' && !history.stops.some((stop) => stop.step === step)))
    throw Error('step');
  const stamp = createHash('sha256').update(JSON.stringify([target.id, target.project, step, revision, title])).digest('hex');
  const op = data().reserve(target.id, target.project, step, stamp);
  if (!op.fresh) {
    if (op.branch) return { branch: op.branch, reused: true, canRegister: op.actualProject === target.project };
    throw Error('pending');
  }
  const result = await rpc('ForkConversation', { sourceCascadeId: target.id, forkAtStepIndex: step, targetForkWorkspace: 1 });
  const branch = typeof result?.newCascadeId === 'string' ? result.newCascadeId.toLowerCase() : '';
  if (!isId(branch) || branch === target.id) throw Error('native_ambiguous');
  // Record the ID returned by the host before optional work such as renaming.
  const project = result.forkedAtStepIndex != null && result.forkedAtStepIndex !== step ? null :
    !result.newProjectId ? target.project : isProject(result.newProjectId) ? result.newProjectId : null;
  data().commit(op.op, branch, project);
  let renamed = false;
  if (title && project === target.project) {
    try {
      await rpc('UpdateConversationAnnotations', { cascadeId: branch, annotations: { title }, mergeAnnotations: true });
      renamed = true;
    } catch { /* Creation remains committed. */ }
  }
  return { branch, parent: target.id, canRegister: project === target.project, renamed };
});
bind('/unlock', 'POST', ({ source: id, target: targetId }) => {
  const { target } = targetFrom(id, targetId);
  if (!data().releaseUncertain(target.id)) throw Error('not_ready');
  return {};
});
bind('/rename', 'POST', async ({ source: id, target, title = '' }) => {
  if (!rpc) throw Error('native_unavailable');
  if (typeof title !== 'string' || /[\x00-\x1F]/.test(title)) throw Error('title');
  title = title.trim();
  if (!title || title.length > 120) throw Error('title');
  const { rows } = sourceFrom(id);
  const dest = isId(target) ? rows.find((row) => row.id === target) : null;
  if (!dest) throw Error('source');
  await rpc('UpdateConversationAnnotations', { cascadeId: dest.id, annotations: { title }, mergeAnnotations: true });
  return { id: dest.id, title };
});
app.run();
