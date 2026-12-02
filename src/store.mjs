import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isId, isProject } from './catalog.mjs';
import { ActionError, checkAcyclic, decodeBackup, digest, meta, statuses, writeBackup } from './backup.mjs';
import { forkEvidence } from './fork-evidence.mjs';
import { decisionPlan, saveDecisionReport } from './report.mjs';
import { bulkStatusPlan, undoStatusPlan } from './bulk-status.mjs';

export { ActionError, statuses } from './backup.mjs';

export function openStore(dataPath, catalog) {
  if (!dataPath || !isAbsolute(dataPath)) throw Error('missing plugin data directory');
  mkdirSync(dataPath, { recursive: true });
  const db = new DatabaseSync(resolve(dataPath, 'tree-v1.db'), { enableDefensive: true });
  db.exec(`PRAGMA busy_timeout=3000;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS branch (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, project TEXT NOT NULL, projectName TEXT NOT NULL,
      parent TEXT, origin TEXT, goal TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'undecided',
      outcome TEXT NOT NULL DEFAULT '', artifact TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS fork_registration (
      branch TEXT PRIMARY KEY, source TEXT NOT NULL, project TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS native_fork_task (
      slot INTEGER PRIMARY KEY CHECK (slot = 1),
      task TEXT NOT NULL, source TEXT NOT NULL, project TEXT NOT NULL, baseline TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bulk_status_undo (
      project TEXT PRIMARY KEY, operation TEXT NOT NULL, appliedAt TEXT NOT NULL,
      target TEXT NOT NULL, changes TEXT NOT NULL
    );`);
  const branchCols = new Set(db.prepare("SELECT name FROM pragma_table_info('branch')").all().map((c) => c.name));
  if (!branchCols.has('pinned')) db.exec('ALTER TABLE branch ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0');
  if (!branchCols.has('archived')) db.exec('ALTER TABLE branch ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  const get = db.prepare('SELECT * FROM branch WHERE id = ?');
  const all = db.prepare('SELECT * FROM branch');
  const byProject = db.prepare('SELECT * FROM branch WHERE project = ? ORDER BY id');
  const insert = db.prepare('INSERT OR IGNORE INTO branch (id,title,project,projectName,revision) VALUES (?,?,?,?,0)');
  const update = db.prepare(`UPDATE branch SET title=?,projectName=?,parent=?,origin=?,goal=?,status=?,
                           outcome=?,artifact=?,pinned=?,archived=?,revision=revision+1 WHERE id=?`);
  const updateStatus = db.prepare('UPDATE branch SET status=?, revision=revision+1 WHERE id=? AND project=? AND revision=?');
  const pendingUndo = db.prepare('SELECT operation, appliedAt, target, changes FROM bulk_status_undo WHERE project=?');
  const rememberUndo = db.prepare(`INSERT INTO bulk_status_undo (project,operation,appliedAt,target,changes)
    VALUES (?,?,?,?,?) ON CONFLICT(project) DO UPDATE SET operation=excluded.operation,
    appliedAt=excluded.appliedAt,target=excluded.target,changes=excluded.changes`);
  const consumeUndo = db.prepare('DELETE FROM bulk_status_undo WHERE project=? AND operation=?');
  const registered = db.prepare('SELECT source, project FROM fork_registration WHERE branch = ?');
  const remember = db.prepare('INSERT INTO fork_registration (branch,source,project) VALUES (?,?,?)');
  const attachFork = db.prepare(`UPDATE branch SET title=?,projectName=?,parent=?,origin=?,
    revision=revision+1 WHERE id=? AND parent IS NULL`);
  const nativeTask = db.prepare('SELECT task,source,project,baseline FROM native_fork_task WHERE slot=1');
  const saveNativeTask = db.prepare('INSERT OR IGNORE INTO native_fork_task VALUES (1,?,?,?,?)');
  const removeNativeTask = db.prepare('DELETE FROM native_fork_task WHERE slot=1 AND task=?');
  const state = () => {
    const current = catalog();
    const records = new Map(all.all().map((rec) => [
      rec.id,
      { ...rec, pinned: Boolean(rec.pinned), archived: Boolean(rec.archived), available: current.status !== 'ready' ? null : false },
    ]));
    for (const item of current.rows) {
      const existing = records.get(item.id);
      if (existing && existing.project !== item.project) {
        records.set(item.id, { ...existing, available: false, moved: true });
        continue;
      }
      records.set(item.id, {
        parent: null, origin: null, goal: '', status: 'undecided', outcome: '', artifact: '',
        pinned: false, archived: false, revision: 0, ...existing, ...item, available: true,
      });
    }
    return { status: current.status, rows: [...records.values()] };
  };
  const projectBackup = (project) =>
    writeBackup(resolve(dataPath), project, byProject.all(project).filter((row) => row.revision > 0).map(meta));
  const previewDecision = (project, options) => decisionPlan(state(), project, options);
  const saveDecision = (project, options, token) =>
    saveDecisionReport(resolve(dataPath), previewDecision(project, options), token);
  const previewBulkStatus = (input) => bulkStatusPlan(state(), input).preview;
  function applyBulkStatus(input, expectedToken) {
    db.exec('BEGIN IMMEDIATE');
    try {
      // Recheck membership and all previewed revisions while holding the plugin write lock.
      const { candidates, preview } = bulkStatusPlan(state(), input);
      if (preview.token !== expectedToken) throw new ActionError('bulk_stale');
      if (!candidates.length) throw new ActionError('bulk_empty');
      for (const row of candidates) {
        insert.run(row.id, row.title, row.project, row.projectName);
        if (updateStatus.run(input.target, row.id, row.project, row.revision).changes !== 1)
          throw new ActionError('bulk_stale');
      }
      const changes = candidates.map((row) => ({ id: row.id, from: row.status, appliedRevision: row.revision + 1 }));
      rememberUndo.run(input.project, randomUUID(), new Date().toISOString(), input.target, JSON.stringify(changes));
      db.exec('COMMIT');
      return preview.counts;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function undoRecord(project) {
    if (!isProject(project)) throw new ActionError('undo_input');
    return pendingUndo.get(project);
  }
  function previewUndoStatus(project) {
    const record = undoRecord(project);
    return record ? undoStatusPlan(state(), project, record).preview : { status: 'empty' };
  }
  function applyUndoStatus(project, expectedToken) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const record = undoRecord(project);
      if (!record) throw new ActionError('undo_stale');
      const { changes, preview } = undoStatusPlan(state(), project, record);
      if (preview.conflicts) throw new ActionError('undo_conflict');
      if (preview.token !== expectedToken) throw new ActionError('undo_stale');
      for (const { id, from, appliedRevision } of changes) {
        if (updateStatus.run(from, id, project, appliedRevision).changes !== 1) throw new ActionError('undo_stale');
      }
      if (consumeUndo.run(project, record.operation).changes !== 1) throw new ActionError('undo_stale');
      db.exec('COMMIT');
      return { restored: changes.length };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function registrationPlan(evidence, live) {
    if (live.status !== 'ready') throw new ActionError('fork_catalog');
    const { source, branch, project } = evidence;
    const from = live.rows.find((row) => row.id === source);
    const to = live.rows.find((row) => row.id === branch);
    if (!from || !to) throw new ActionError('fork_missing');
    const savedFrom = get.get(source), savedTo = get.get(branch);
    if ([from, to, savedFrom, savedTo].some((row) => row && row.project !== project))
      throw new ActionError('fork_project');
    const previous = registered.get(branch);
    if ((savedTo?.parent && savedTo.parent !== source) ||
        (previous && (previous.source !== source || previous.project !== project)))
      throw new ActionError('fork_conflict');
    const status = savedTo?.parent === source ? 'same' : previous ? 'processed' : 'ready';
    if (status === 'ready') {
      const edges = new Map(byProject.all(project).map(({ id, parent }) => [id.toLowerCase(), parent?.toLowerCase()]));
      edges.set(branch, source);
      checkAcyclic(edges);
    }
    return { from, to, status, token: digest([evidence, from, to, status, savedTo?.revision ?? 0]) };
  }

  function previewFork(input) {
    const plan = registrationPlan(forkEvidence(input), catalog());
    return { status: plan.status, source: plan.from, branch: plan.to, token: plan.token };
  }
  function writeFork({ from, to }, origin) {
    for (const row of [from, to]) insert.run(row.id, row.title, row.project, row.projectName);
    if (attachFork.run(to.title, to.projectName, from.id, origin, to.id).changes !== 1)
      throw new ActionError('fork_conflict');
    remember.run(to.id, from.id, to.project);
  }
  function applyFork(evidence, token, origin, live) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const plan = registrationPlan(evidence, live);
      if (plan.status !== 'ready') {
        db.exec('COMMIT');
        return { status: plan.status, branch: evidence.branch };
      }
      if (token !== null && plan.token !== token) throw new ActionError('fork_stale');
      writeFork(plan, origin);
      db.exec('COMMIT');
      return { status: 'registered', branch: evidence.branch };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function registerFork(input, token) {
    return applyFork(forkEvidence(input), token, 'fork_receipt', catalog());
  }
  function registerHostFork(evidence, live = catalog()) {
    try {
      applyFork(evidence, null, 'native_confirmed', live);
      return true;
    } catch (error) {
      if (error instanceof ActionError && ['fork_conflict', 'fork_project', 'cycle'].includes(error.message)) return true;
      if (error instanceof ActionError && ['fork_catalog', 'fork_missing'].includes(error.message)) return false;
      throw error;
    }
  }

  function nativeForkState() {
    const task = nativeTask.get();
    if (!task) return { task: null };
    const live = catalog();
    const source = live.rows.find((row) => row.id === task.source && row.project === task.project);
    const base = { task: task.task, source: source ?? { id: task.source, project: task.project }, candidates: [] };
    if (live.status !== 'ready') return { ...base, status: 'fork_catalog' };
    if (!source) return { ...base, status: 'fork_missing' };
    const baseline = new Set(JSON.parse(task.baseline));
    const candidates = live.rows.filter((row) => row.project === task.project && !baseline.has(row.id));
    return { ...base, status: 'ready', candidates: candidates.slice(0, 50), total: candidates.length };
  }
  function startNativeFork(source) {
    if (!isId(source)) throw new ActionError('invalid_id');
    const active = nativeTask.get();
    if (active) {
      if (active.source !== source) throw new ActionError('native_active');
      return nativeForkState();
    }
    const live = catalog();
    if (live.status !== 'ready') throw new ActionError('fork_catalog');
    const row = live.rows.find((entry) => entry.id === source);
    if (!row) throw new ActionError('fork_missing');
    const task = randomUUID();
    if (!saveNativeTask.run(task, source, row.project, JSON.stringify(live.rows.map(({ id }) => id))).changes)
      throw new ActionError('native_active');
    return { task, source: row, candidates: [], status: 'ready', total: 0 };
  }
  function cancelNativeFork(task) {
    if (!isId(task) || !removeNativeTask.run(task).changes) throw new ActionError('native_stale');
    return { status: 'cancelled' };
  }
  function nativeForkPlan(taskId, branch) {
    const task = nativeTask.get();
    if (!isId(taskId) || !isId(branch) || task?.task !== taskId) throw new ActionError('native_stale');
    // A new catalog entry is only a candidate; the user still confirms the native fork.
    if (branch === task.source || JSON.parse(task.baseline).includes(branch)) throw new ActionError('native_candidate');
    const evidence = { source: task.source, project: task.project, branch };
    const plan = registrationPlan(evidence, catalog());
    return { ...plan, token: digest([taskId, plan.token]) };
  }
  function previewNativeFork(taskId, branch) {
    const { from, to, status, token } = nativeForkPlan(taskId, branch);
    return { source: from, branch: to, status, token };
  }
  function registerNativeFork(taskId, branch, token) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const plan = nativeForkPlan(taskId, branch);
      if (plan.token !== token) throw new ActionError('fork_stale');
      if (plan.status !== 'ready' && plan.status !== 'same') throw new ActionError('fork_conflict');
      if (plan.status === 'ready') writeFork(plan, 'native_confirmed');
      if (!removeNativeTask.run(taskId).changes) throw new ActionError('native_stale');
      db.exec('COMMIT');
      return { branch, project: plan.to.project, status: plan.status };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function restorePlan(backup, live) {
    if (live.status !== 'ready') throw new ActionError('backup_catalog');
    const project = backup.project;
    const liveRows = new Map(live.rows.map((row) => [row.id, row]));
    const local = byProject.all(project);
    const edges = new Map(local.map(({ id, parent }) => [id.toLowerCase(), parent?.toLowerCase()]));
    const candidates = [];
    const counts = { add: 0, same: 0, conflict: 0, unavailable: 0 };
    const inProject = (id) => liveRows.get(id)?.project === project &&
      (!get.get(id) || get.get(id).project === project);
    for (const row of backup.records) {
      const prior = get.get(row.id);
      if (!inProject(row.id) || (row.parent && !inProject(row.parent))) {
        counts.unavailable++;
      } else if (prior?.revision > 0) {
        counts[digest(meta(prior)) === digest(row) ? 'same' : 'conflict']++;
      } else {
        counts.add++;
        candidates.push(row);
        edges.set(row.id.toLowerCase(), row.parent?.toLowerCase());
      }
    }
    // Existing links can form a cycle with imported links even when the backup itself is acyclic.
    checkAcyclic(edges);
    return { counts, candidates, liveRows,
      token: digest([backup, counts, candidates.map(({ id }) => id), local.map(({ id, parent, revision }) => [id, parent, revision])]) };
  }

  function previewRestore(project, raw) {
    const { counts, token } = restorePlan(decodeBackup(raw, project), catalog());
    return { counts, token };
  }
  function restore(project, raw, expectedToken) {
    const backup = decodeBackup(raw, project);
    const live = catalog();
    db.exec('BEGIN IMMEDIATE');
    try {
      const { counts, token, candidates, liveRows } = restorePlan(backup, live);
      if (token !== expectedToken) throw new ActionError('backup_stale');
      for (const row of candidates) {
        const item = liveRows.get(row.id);
        if (row.parent) {
          const source = liveRows.get(row.parent);
          insert.run(source.id, source.title, source.project, source.projectName);
        }
        insert.run(item.id, item.title, item.project, item.projectName);
        update.run(item.title, item.projectName, row.parent, row.parent ? 'manual' : null,
          row.goal, row.status, row.outcome, row.artifact, 0, 0, row.id);
      }
      db.exec('COMMIT');
      return counts;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function modify({ id, revision, parent, notes, pinned, archived }) {
    if (!isId(id) || (parent && !isId(parent))) throw new ActionError('invalid_id');
    const live = catalog();
    const rows = new Map(live.rows.map((node) => [node.id, node]));
    db.exec('BEGIN IMMEDIATE');
    try {
      const prior = get.get(id);
      const item = rows.get(id) ?? prior;
      if (!item || (prior && prior.project !== item.project)) throw new ActionError('unavailable');
      if ((prior?.revision ?? 0) !== revision) throw new ActionError('stale');
      if (!prior && live.status !== 'ready') throw new ActionError('unavailable');
      let origin = prior?.origin ?? null;
      if (parent !== undefined && (prior?.parent ?? null) !== parent) {
        if (parent) {
          const source = rows.get(parent);
          const recordedSource = get.get(parent);
          if (live.status !== 'ready' || !rows.has(id) || !source) throw new ActionError('unavailable');
          if (source.project !== item.project || (recordedSource && recordedSource.project !== item.project))
            throw new ActionError('different_project');
          const seen = new Set([id]);
          for (let next = parent; next; next = get.get(next)?.parent) {
            if (seen.has(next)) throw new ActionError('cycle');
            seen.add(next);
          }
          insert.run(source.id, source.title, source.project, source.projectName);
        }
        origin = parent ? 'manual' : null;
      }
      const next = notes ?? prior ?? { goal: '', status: 'undecided', outcome: '', artifact: '' };
      if (!statuses.includes(next.status)) throw new ActionError('invalid_status');
      for (const key of ['goal', 'outcome', 'artifact']) {
        if (typeof next[key] !== 'string' || next[key].length > 2000) throw new ActionError('invalid_notes');
      }
      const nextPinned = pinned === undefined ? (prior?.pinned ? 1 : 0) : (pinned ? 1 : 0);
      const nextArchived = archived === undefined ? (prior?.archived ? 1 : 0) : (archived ? 1 : 0);
      insert.run(item.id, item.title, item.project, item.projectName);
      update.run(item.title, item.projectName, parent === undefined ? prior?.parent ?? null : parent,
        origin, next.goal.trim(), next.status, next.outcome.trim(), next.artifact.trim(), nextPinned, nextArchived, id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return state();
  }
  return { state, modify, projectBackup, previewRestore, restore, previewFork, registerFork, registerHostFork,
    nativeForkState, startNativeFork, cancelNativeFork, previewNativeFork, registerNativeFork,
    previewDecision, saveDecision, previewBulkStatus, applyBulkStatus, previewUndoStatus, applyUndoStatus,
    close: () => db.close() };
}
