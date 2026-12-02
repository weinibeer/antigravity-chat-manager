import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { isId, isProject } from './catalog.mjs';

export class ActionError extends Error {}
export const statuses = ['undecided', 'exploring', 'validated', 'paused', 'adopted'];
export const MAX_BACKUP_BYTES = 512 * 1024;
const maxRecords = 2500;
const text = z.string().max(2000).refine((value) => value === value.trim());
const record = z.strictObject({
  id: z.string().refine(isId), parent: z.string().refine(isId).nullable(),
  goal: text, status: z.enum(statuses), outcome: text, artifact: text,
});
const format = 'antigravity-chat-manager-project';
const schema = z.strictObject({
  format: z.literal(format), version: z.literal(1), project: z.string().refine(isProject),
  records: z.array(record).max(maxRecords),
});
export const meta = ({ id, parent, goal, status, outcome, artifact }) => ({ id, parent, goal, status, outcome, artifact });
export const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function decodeBackup(raw, project) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > MAX_BACKUP_BYTES) throw new ActionError('backup_limit');
  let document;
  try { document = JSON.parse(raw.replace(/^\uFEFF/, '')); }
  catch { throw new ActionError('backup_format'); }
  if (document?.format === format && document.version !== 1) throw new ActionError('backup_version');
  const parsed = schema.safeParse(document);
  if (!parsed.success) throw new ActionError('backup_format');
  const backup = parsed.data;
  if (backup.project !== project) throw new ActionError('backup_project');
  if (new Set(backup.records.map(({ id }) => id.toLowerCase())).size !== backup.records.length) {
    throw new ActionError('backup_duplicate');
  }
  checkAcyclic(new Map(backup.records.map(({ id, parent }) => [id.toLowerCase(), parent?.toLowerCase()])));
  return backup;
}

export function checkAcyclic(edges) {
  const visited = new Set();
  for (const start of edges.keys()) {
    const visiting = new Set();
    for (let id = start; id && !visited.has(id); id = edges.get(id)) {
      if (visiting.has(id)) throw new ActionError('cycle');
      visiting.add(id);
    }
    for (const id of visiting) visited.add(id);
  }
}

export function writeBackup(directory, project, rows) {
  if (!isProject(project)) throw new ActionError('backup_project');
  if (!rows.length) throw new ActionError('backup_empty');
  if (rows.length > maxRecords) throw new ActionError('backup_limit');
  const raw = JSON.stringify({ format, version: 1, project, records: rows }, null, 2) + '\n';
  decodeBackup(raw, project);
  const folder = join(directory, 'backups');
  mkdirSync(folder, { recursive: true });
  const filename = 'antigravity-chat-manager-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID() + '.json';
  const file = join(folder, filename);
  const temporary = file + '.tmp';
  try {
    writeFileSync(temporary, raw, { flag: 'wx', mode: 0o600, flush: true });
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  return { file, raw, count: rows.length };
}
