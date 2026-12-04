import { join, resolve } from 'node:path';
import { z } from 'zod';
import { ForkEvidenceError, isId, isProject } from './fork-evidence.mjs';
import { ActionError, openStore, statuses } from './store.mjs';
import { MAX_BACKUP_BYTES } from './backup.mjs';
import { BULK_LIMIT, reviewQueues } from './review.mjs';
import { readCatalog } from './catalog.mjs';
import { deliverNativeForks, nativeDataPath } from './native-journal.mjs';
import { branchPath } from './lineage.mjs';
import {
  buildCleanHandoff, exportConversationsMarkdown, inspectTranscript,
  previewChat, saveExportMarkdown, searchProjectTranscripts,
} from './chat-tools.mjs';
import {
  checkUpstreamLocalization, detectAntigravityInstall,
  downloadAndVerifyPatch, launchDetachedLocalizationSwap,
} from './localization.mjs';

const text = z.string().max(2000);
const project = z.string().refine(isProject);
const backup = z.string().max(MAX_BACKUP_BYTES);
const id = z.string().length(36);
const nativeId = id.refine(isId);
const token = z.string().regex(/^[0-9a-f]{64}$/);
const evidence = z.object({ source: id, branch: id, project, journalBranch: id, journalState: z.string().max(32) });
const reportOptions = z.object({ includeNames: z.boolean(), filters: z.object({
  query: z.string().max(512).trim().toLowerCase(), status: z.enum(['all', ...statuses]), missing: z.boolean(),
  queue: z.enum(reviewQueues).optional(),
}).optional() });
const bulk = z.object({ project, ids: z.array(nativeId).min(1).max(BULK_LIMIT), target: z.enum(statuses) });
const langOpt = z.enum(['zh-CN', 'en']).optional();

export const treeTools = new Map([
  ['tree_state', 'Read tree', {}, false, (s, _, ctx) => ctx.state(s)],
  ['tree_update', 'Update branch record', {
    id, revision: z.number().int().nonnegative(), parent: id.nullable().optional(),
    pinned: z.boolean().optional(), archived: z.boolean().optional(),
    notes: z.object({ goal: text, status: z.enum(statuses), outcome: text, artifact: text }).optional(),
  }, false, (s, data) => s.modify(data)],
  ['tree_backup', 'Save project backup', { project }, false, (s, data) => s.projectBackup(data.project)],
  ['tree_restore_preview', 'Preview project restore', { project, backup }, true,
    (s, data) => s.previewRestore(data.project, data.backup)],
  ['tree_restore_apply', 'Apply project restore', { project, backup, token }, false,
    (s, data) => ({ counts: s.restore(data.project, data.backup, data.token) })],
  ['tree_fork_preview', 'Verify completed fork', { evidence }, true, (s, data) => s.previewFork(data.evidence)],
  ['tree_fork_register', 'Record completed fork', { evidence, token }, false, (s, data) => s.registerFork(data.evidence, data.token)],
  ['tree_native_fork_state', 'Read native fork task', {}, true, (s) => s.nativeForkState()],
  ['tree_native_fork_start', 'Prepare native fork task', { source: nativeId }, false, (s, data) => s.startNativeFork(data.source)],
  ['tree_native_fork_cancel', 'Cancel native fork task', { task: nativeId }, false, (s, data) => s.cancelNativeFork(data.task)],
  ['tree_native_fork_preview', 'Review native fork candidate', { task: nativeId, branch: nativeId }, true,
    (s, data) => s.previewNativeFork(data.task, data.branch)],
  ['tree_native_fork_register', 'Record confirmed native fork', { task: nativeId, branch: nativeId, token }, false,
    (s, data) => s.registerNativeFork(data.task, data.branch, data.token)],
  ['tree_report_preview', 'Preview project decision report', { project, options: reportOptions }, true,
    (s, data) => s.previewDecision(data.project, data.options)],
  ['tree_report_save', 'Save project decision report', { project, options: reportOptions, token }, false,
    (s, data) => s.saveDecision(data.project, data.options, data.token)],
  ['tree_bulk_preview', 'Preview batch branch status edit', { bulk }, true, (s, data) => s.previewBulkStatus(data.bulk)],
  ['tree_bulk_apply', 'Apply batch branch status edit', { bulk, token }, false,
    (s, data) => ({ counts: s.applyBulkStatus(data.bulk, data.token) })],
  ['tree_bulk_undo_preview', 'Preview undo of latest batch status edit', { project }, true, (s, data) => s.previewUndoStatus(data.project)],
  ['tree_bulk_undo_apply', 'Undo latest batch branch status edit', { project, token }, false,
    (s, data) => s.applyUndoStatus(data.project, data.token)],
  // v1.1.0 local zero-token conversation intelligence tools
  ['tree_chat_preview', 'Read local conversation transcript preview and context health', {
    id: nativeId,
    focusNumber: z.number().int().positive().max(100000).optional(),
  }, true,
    (s, data, ctx) => {
      const row = s.state().rows.find((r) => r.id === data.id && r.available !== false);
      if (!row) throw new ActionError('history_missing');
      try { return previewChat(ctx.home, data.id, { focusNumber: data.focusNumber }); }
      catch (err) { throw new ActionError(['history_limit', 'history_busy'].includes(err.message) ? err.message : 'history_missing'); }
    }],
  ['tree_chat_search', 'Full-text search across project conversation transcripts', {
    project, query: z.string().min(2).max(200),
  }, true, (s, data, ctx) => searchProjectTranscripts(ctx.home, s.state().rows, data.project, data.query)],
  ['tree_chat_handoff', 'Build clean context handoff prompt for a branch', {
    id: nativeId, lang: langOpt,
  }, true, (s, data, ctx) => {
    const allRows = s.state().rows;
    const row = allRows.find((r) => r.id === data.id);
    if (!row) throw new ActionError('history_missing');
    let messages = [], stats = null;
    try { ({ messages, stats } = inspectTranscript(ctx.home, data.id)); } catch { /* metadata-only handoff still useful */ }
    const byId = new Map(allRows.filter((r) => r.project === row.project).map((r) => [r.id, r]));
    const lineageTitles = branchPath(row, byId).nodes.map((n) => n.title);
    return { draft: buildCleanHandoff(row, messages, stats, { lineageTitles, lang: data.lang ?? 'zh-CN' }), stats };
  }],
  ['tree_chat_export', 'Export single chat, subtree, or project archive to Markdown', {
    project, targetId: nativeId.optional(), scope: z.enum(['single', 'subtree', 'project']),
    save: z.boolean().optional(), lang: langOpt,
  }, false, (s, data, ctx) => {
    let result;
    try {
      result = exportConversationsMarkdown(ctx.home, s.state().rows, {
        project: data.project, targetId: data.targetId, scope: data.scope, lang: data.lang ?? 'zh-CN',
      });
    } catch (err) {
      throw new ActionError(['export_target', 'export_empty'].includes(err.message) ? err.message : 'storage');
    }
    const file = data.save && ctx.dataPath ? saveExportMarkdown(resolve(ctx.dataPath), result.markdown, data.scope) : undefined;
    return { ...result, ...(file ? { file } : {}) };
  }],
  // v1.2.0 optional Chinese UI localization bridge (upstream: Antigravity-Chinese-Localization, MIT)
  ['tree_i18n_check', 'Check Antigravity client version against upstream Chinese localization release', {
    customPath: z.string().max(512).optional(),
  }, true,
    async (_s, data, ctx) => {
      const customPath = data?.customPath?.trim() || undefined;
      const local = ctx.i18n.detect({ home: ctx.home, ...(customPath ? { overrideResourcesDir: customPath } : {}) });
      return ctx.i18n.check(local);
    }],
  ['tree_i18n_apply', 'Download, SHA256-verify, backup, and launch detached Chinese localization swap', {
    expectedVersion: z.string().min(1).max(64),
    expectedSha256: z.string().regex(/^[0-9a-f]{64}$/),
    confirm: z.literal(true),
    forceVersionMismatch: z.boolean().optional(),
    customPath: z.string().max(512).optional(),
  }, false, async (_s, data, ctx) => {
    const customPath = data?.customPath?.trim() || undefined;
    const force = Boolean(data?.forceVersionMismatch);
    const local = ctx.i18n.detect({ home: ctx.home, ...(customPath ? { overrideResourcesDir: customPath } : {}) });
    if (!local?.found) throw new ActionError('i18n_install_not_found');
    if (local.version !== data.expectedVersion) throw new ActionError('i18n_version_mismatch');
    const checked = await ctx.i18n.check(local);
    const canProceed = Boolean(checked?.matched) || (force && checked?.status === 'version_mismatch' && Boolean(checked?.canForceApply));
    if (!canProceed) throw new ActionError(checked?.status || 'i18n_not_ready');
    if (checked.alreadyLocalized) return { alreadyLocalized: true, version: local.version };
    if (checked.expectedSha256 !== data.expectedSha256) throw new ActionError('i18n_checksum_mismatch');
    let downloaded;
    try { downloaded = await ctx.i18n.download(checked, { home: ctx.home, forceVersionMismatch: force }); }
    catch (err) { throw new ActionError(err?.message?.startsWith('i18n_') ? err.message : 'i18n_download_failed'); }
    try {
      const launched = ctx.i18n.swap({
        mode: 'install',
        localInfo: local,
        stagedAsar: downloaded.stagedAsar,
        expectedSha256: checked.expectedSha256,
        stageDir: downloaded.stageDir,
        home: ctx.home,
      });
      return {
        launched: true, mode: 'install', version: local.version,
        patchTag: checked.releaseTag, forced: force,
        backupPath: launched.backupPath, logPath: launched.logPath,
      };
    } catch (err) {
      throw new ActionError(err?.message?.startsWith('i18n_') ? err.message : 'i18n_swap_failed');
    }
  }],
  ['tree_i18n_restore', 'Restore pristine backed-up English app.asar via detached helper', {
    expectedVersion: z.string().min(1).max(64),
    confirm: z.literal(true),
    customPath: z.string().max(512).optional(),
  }, false, async (_s, data, ctx) => {
    const customPath = data?.customPath?.trim() || undefined;
    const local = ctx.i18n.detect({ home: ctx.home, ...(customPath ? { overrideResourcesDir: customPath } : {}) });
    if (!local?.found) throw new ActionError('i18n_install_not_found');
    if (local.version !== data.expectedVersion) throw new ActionError('i18n_version_mismatch');
    if (!local.backupExists) throw new ActionError('i18n_backup_missing');
    try {
      const launched = ctx.i18n.swap({
        mode: 'restore', localInfo: local, home: ctx.home, allowCrossVersionRestore: true,
      });
      return { launched: true, mode: 'restore', version: local.backupVersion || local.version, logPath: launched.logPath };
    } catch (err) {
      throw new ActionError(err?.message?.startsWith('i18n_') ? err.message : 'i18n_restore_failed');
    }
  }],
].map(([name, title, schema, readOnlyHint, action]) => [name, { title, schema, input: z.strictObject(schema), readOnlyHint, action }]));

export const desktopPluginData = (home) => join(home, '.gemini', 'antigravity', 'plugin_data', 'antigravity-chat-manager');

export function createTreeService({
  home, dataPath, journal = nativeDataPath(home), catalog = () => readCatalog(home), i18n = {},
}) {
  let store;
  const state = (s) => {
    try {
      let live;
      deliverNativeForks(journal, (item) => s.registerHostFork(item, live ??= catalog()));
    } catch { /* A busy native journal must not block the project tree. */ }
    return s.state();
  };
  const i18nOps = {
    detect: i18n.detect ?? detectAntigravityInstall,
    check: i18n.check ?? checkUpstreamLocalization,
    download: i18n.download ?? downloadAndVerifyPatch,
    swap: i18n.swap ?? launchDetachedLocalizationSwap,
  };
  const ctx = { home, dataPath, state, i18n: i18nOps };
  function call(name, args, activeId) {
    const tool = treeTools.get(name);
    const input = tool?.input.safeParse(args);
    const reject = (code) => ({ isError: true, structuredContent: { code } });
    if (!input?.success) return reject('invalid_request');
    const wrap = (output) => ({
      structuredContent: ['tree_state', 'tree_update'].includes(name)
        ? { ...output, activeId: isId(activeId) ? activeId : null } : output,
    });
    try {
      const targetStore = name.startsWith('tree_i18n_') ? null : (store ??= openStore(dataPath, catalog));
      const output = tool.action(targetStore, input.data, ctx);
      if (output && typeof output.then === 'function') {
        return output.then(wrap, (error) =>
          reject(error instanceof ActionError || error instanceof ForkEvidenceError ? error.message : 'storage'));
      }
      return wrap(output);
    } catch (error) {
      return reject(error instanceof ActionError || error instanceof ForkEvidenceError ? error.message : 'storage');
    }
  }
  call.close = () => { store?.close(); store = undefined; };
  return call;
}
