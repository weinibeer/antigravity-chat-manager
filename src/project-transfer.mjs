import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isId, isProject } from './fork-evidence.mjs';
import { readLocalTranscript } from './native-history.mjs';
import { parseTranscript } from './transcript.mjs';

export function configuredProjects(home, exclude) {
  const dir = join(home, '.gemini', 'config', 'projects');
  try {
    if (lstatSync(dir).isSymbolicLink()) return [];
    return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .slice(0, 1000).flatMap(({ name: file }) => {
        const id = file.slice(0, -5);
        if (id === exclude || !isProject(id)) return [];
        try {
          const path = join(dir, file);
          if (lstatSync(path).size > 256 * 1024) return [];
          const name = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')).name;
          return [{ id, name: typeof name === 'string' && name.trim() ? name.slice(0, 200) : id }];
        } catch { return []; }
      });
  } catch { return []; }
}

export function planProjectTransfer(home, source, rows, project, destination) {
  if (!isProject(project) || project === source.project || !isId(destination) || destination === source.id)
    throw Error('transfer_target');
  const target = rows.find(({ id, project: itemProject }) => id === destination && itemProject === project);
  if (!target) throw Error('transfer_invisible');
  const [left, right] = [source, target].map(({ id }) =>
    parseTranscript(readLocalTranscript(home, id).toString('utf8')).map(({ role, text }) => [role, text]));
  if (left.length < 2 || !left.some(([role]) => role === 'assistant') ||
      right.length < left.length || left.some(([role, text], i) => role !== right[i][0] || text !== right[i][1]))
    throw Error('transfer_history');
  const record = { source: source.id, target: target.id, fromProject: source.project, toProject: target.project };
  const token = createHash('sha256').update(JSON.stringify([record, left])).digest('hex');
  return { record, token, messages: left.length, sourceTitle: source.title, targetTitle: target.title };
}
