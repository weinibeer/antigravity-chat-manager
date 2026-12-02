import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { isId, isProject } from './fork-evidence.mjs';
export { isId, isProject } from './fork-evidence.mjs';

export function normalizeTimestamp(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Ignore tiny synthetic fixture integers (e.g. 1..10000); treat real epoch values cleanly.
    if (raw >= 1e14) return Math.round(raw / 1000);       // microseconds -> ms
    if (raw >= 1e11) return Math.round(raw);              // milliseconds
    if (raw >= 1e9) return Math.round(raw * 1000);        // seconds -> ms
    return null;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) return normalizeTimestamp(Number(trimmed));
    let parsed = Date.parse(trimmed);
    if (!Number.isFinite(parsed)) {
      const normalized = trimmed
        .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/, '$1T$2')
        .replace(/(\.\d{3})\d+/, '$1')
        .replace(/\s+UTC$/i, 'Z');
      parsed = Date.parse(normalized);
    }
    return Number.isFinite(parsed) && parsed >= 1e12 ? parsed : null;
  }
  return null;
}

function fingerprint(path) {
  const files = ['', '-wal', '-journal'].map((suffix) =>
    statSync(path + suffix, { bigint: true, throwIfNoEntry: false }));
  if (!files[0]?.isFile()) throw Error('missing');
  if (files[2]?.size) throw Error('busy');
  if (files.some((info) => info?.size > 128n * 1024n * 1024n)) throw Error('limit');
  return { wal: Boolean(files[1]?.size), stamp: files.map((info) =>
    info ? [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':') : '-').join('/') };
}

export function readCatalog(home = homedir(), includeSteps = false) {
  const path = join(home, '.gemini', 'antigravity', 'conversation_summaries.db');
  const projects = new Map();
  let snapshot;
  try {
    const before = fingerprint(path);
    let source = path;
    // A live WAL must never be replayed or locked in the host profile.
    if (before.wal) {
      snapshot = mkdtempSync(join(tmpdir(), 'antigravity-chat-manager-catalog-'));
      source = join(snapshot, 'catalog.db');
      copyFileSync(path, source);
      copyFileSync(path + '-wal', source + '-wal');
      if (fingerprint(path).stamp !== before.stamp) throw Error('busy');
    }
    const url = pathToFileURL(source);
    if (!snapshot) url.searchParams.set('immutable', '1');
    const db = new DatabaseSync(url, { readOnly: !snapshot, enableDefensive: true });
    let rows;
    try {
      const cols = new Set(db.prepare("SELECT name FROM pragma_table_info('conversation_summaries')").all().map((c) => c.name));
      const hasSteps = cols.has('step_count');
      const hasModified = cols.has('last_modified_time');
      const hasStatus = cols.has('status');
      const hasNesting = cols.has('nesting_depth');
      const stepsExpr = hasSteps ? 'step_count' : '0';
      const modExpr = hasModified ? 'last_modified_time' : 'NULL';
      const statusExpr = hasStatus ? 'status' : 'NULL';
      const nestingFilter = hasNesting ? ' AND (nesting_depth IS NULL OR nesting_depth = 0)' : '';
      const orderExpr = hasModified ? 'ORDER BY last_modified_time DESC' : '';
      rows = db.prepare(`SELECT conversation_id AS id, substr(title,1,512) AS title, project_id AS project,
        ${stepsExpr} AS steps, ${modExpr} AS updatedAtRaw, ${statusExpr} AS runStatus
        FROM conversation_summaries WHERE (title <> '' ${hasSteps ? 'OR step_count > 0' : ''}) AND project_id <> 'default-cli-project'${nestingFilter}
        ${orderExpr} LIMIT 25001`).all();
    } finally { db.close(); }
    if (!snapshot && fingerprint(path).stamp !== before.stamp) throw Error('busy');
    if (rows.length > 25000) return { status: 'limit', rows: [] };
    rows = rows.filter(({ id, title, project, steps }) => isId(id) && isProject(project) &&
        ((typeof title === 'string' && title.trim()) || (Number.isSafeInteger(steps) && steps > 0)))
      .map(({ id, title, project, steps, updatedAtRaw, runStatus }) => {
        if (!projects.has(project)) {
          let name = project;
          try {
            const file = join(home, '.gemini', 'config', 'projects', project + '.json');
            if (statSync(file).size <= 256 * 1024) {
              const value = JSON.parse(readFileSync(file, 'utf8')).name;
              if (typeof value === 'string' && value.trim()) name = value.slice(0, 200);
            }
          } catch { /* Use the project ID if its label is unavailable. */ }
          projects.set(project, name);
        }
        const label = typeof title === 'string' && title.trim() ? title : '\u672a\u547d\u540d\u4f1a\u8bdd (' + id.slice(0, 8) + ')';
        const updatedAt = normalizeTimestamp(updatedAtRaw);
        return {
          id,
          title: label,
          project,
          projectName: projects.get(project),
          ...(updatedAt != null ? { updatedAt } : {}),
          ...(Number.isSafeInteger(steps) && steps > 0 ? { stepCount: steps } : {}),
          ...(includeSteps && Number.isSafeInteger(steps) && steps > 0 ? { steps } : {}),
          ...(includeSteps && typeof runStatus === 'string' && runStatus ? { runStatus } : {}),
        };
      });
    return { status: 'ready', rows };
  } catch (error) {
    const status = ['busy', 'missing', 'limit'].includes(error.message) ? error.message : error.code === 'ENOENT' ? 'busy' : 'format';
    return { status, rows: [] };
  } finally { if (snapshot) rmSync(snapshot, { recursive: true, force: true }); }
}
