import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444'];
export const projects = ['synthetic-bridge', 'synthetic-other'];
export const evidence = { source: ids[0], branch: ids[1], project: projects[0], journalBranch: ids[1], journalState: 'committed' };
export const titles = ['主线：简支桥校核', '方案 A：改用分层采样', '方案 B：检查敏感性', '其他项目会话'];

export function seedCatalog(home, liveWal = false) {
  const root = join(home, '.gemini');
  mkdirSync(join(root, 'antigravity'), { recursive: true });
  mkdirSync(join(root, 'config', 'projects'), { recursive: true });
  writeFileSync(join(root, 'config', 'projects', projects[0] + '.json'), JSON.stringify({ name: '桥梁分析（演示）' }));
  writeFileSync(join(root, 'config', 'projects', projects[1] + '.json'), JSON.stringify({ name: '另一个项目（演示）' }));
  const file = join(root, 'antigravity', 'conversation_summaries.db');
  const db = new DatabaseSync(file);
  if (liveWal) db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0');
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, project_id TEXT, last_modified_time INT, secret TEXT, step_count INT);');
  const insert = db.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?)');
  ids.forEach((id, i) => insert.run(id, titles[i], projects[i === 3 ? 1 : 0], 4 - i, 'never read this field', 2));
  return { db, file };
}
