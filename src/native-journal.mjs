import { randomUUID } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isId, isProject } from './fork-evidence.mjs';

export const nativeDataPath = (home) => join(home, '.gemini', 'antigravity', 'sidecar_data', 'antigravity-chat-manager', 'native', 'data');
const dbPath = (dir) => join(dir, 'native-v1.db');

function initialize(db) {
  db.exec(`PRAGMA busy_timeout=2000; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS native_operation (
      op TEXT PRIMARY KEY, source TEXT NOT NULL, project TEXT NOT NULL, step INTEGER NOT NULL,
      stamp TEXT NOT NULL UNIQUE, started INTEGER NOT NULL, branch TEXT UNIQUE, actualProject TEXT, delivered INTEGER NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX IF NOT EXISTS only_unresolved ON native_operation ((1)) WHERE branch IS NULL;
    CREATE TABLE IF NOT EXISTS project_transfer (
      target TEXT PRIMARY KEY, source TEXT NOT NULL, fromProject TEXT NOT NULL,
      toProject TEXT NOT NULL, recordedAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS project_transfer_source ON project_transfer (source);`);
}

export function openNativeJournal(dir) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(dbPath(dir), { enableDefensive: true });
  initialize(db);
  const reserve = db.prepare('INSERT OR IGNORE INTO native_operation (op,source,project,step,stamp,started) VALUES (?,?,?,?,?,?)');
  const find = db.prepare('SELECT op,source,project,branch,actualProject FROM native_operation WHERE stamp=?');
  const commit = db.prepare('UPDATE native_operation SET branch=?,actualProject=? WHERE op=? AND branch IS NULL');
  return {
    reserve(source, project, step, stamp) {
      const op = randomUUID();
      const fresh = reserve.run(op, source, project, step, stamp, Date.now()).changes === 1;
      return fresh ? { op, fresh } : { ...find.get(stamp), fresh };
    },
    commit(op, branch, project) {
      if (commit.run(branch, project, op).changes !== 1) throw Error('journal');
    },
    openOperation: () => db.prepare('SELECT source,started FROM native_operation WHERE branch IS NULL').get(),
    releaseUncertain(source) {
      return db.prepare('DELETE FROM native_operation WHERE source=? AND branch IS NULL AND started < ?')
        .run(source, Date.now() - 120000).changes;
    },
    transfer(id) {
      return db.prepare(`SELECT source,target,fromProject,toProject FROM project_transfer
        WHERE target=? OR source=? ORDER BY recordedAt DESC LIMIT 100`).all(id, id);
    },
    recordTransfer({ source, target, fromProject, toProject }) {
      db.prepare('INSERT OR IGNORE INTO project_transfer VALUES (?,?,?,?,?)')
        .run(target, source, fromProject, toProject, Date.now());
      const saved = db.prepare('SELECT source, fromProject, toProject FROM project_transfer WHERE target=?').get(target);
      if (saved?.source !== source || saved.fromProject !== fromProject || saved.toProject !== toProject)
        throw Error('transfer_conflict');
    },
    close: () => db.close(),
  };
}

export function deliverNativeForks(dir, register) {
  const path = dbPath(dir);
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return;
  const db = new DatabaseSync(path, { enableDefensive: true });
  try {
    db.exec('PRAGMA busy_timeout=900;');
    const mark = db.prepare('UPDATE native_operation SET delivered=1 WHERE op=?');
    const rows = db.prepare(`SELECT op, source, project, branch, actualProject
      FROM native_operation WHERE branch IS NOT NULL AND delivered=0 ORDER BY rowid LIMIT 32`).all();
    for (const { op, source, project, branch, actualProject } of rows) {
      if (!isId(op) || !isId(source) || !isId(branch) || source === branch || !isProject(project) || project !== actualProject) {
        mark.run(op);
        continue;
      }
      if (register({ source, project, branch })) mark.run(op);
    }
  } finally { db.close(); }
}
