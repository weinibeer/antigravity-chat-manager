import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ActionError, digest } from './backup.mjs';
import { needsOutcome, reviewQueueNames, reviewRows, statusName } from './review.mjs';

const maxRows = 500;
const maxBytes = 256 * 1024;
const priority = ['adopted', 'validated', 'exploring', 'paused', 'undecided'];
const full = { query: '', status: 'all', missing: false };
const localPath = /(?:^|[^\p{L}\p{N}])[a-z]:[\\/]|\\\\[^\\\s]+\\|\bfile:[\\/]|(?:^|[^\p{L}\p{N}/])\/(?:Users|home|mnt|tmp|private|Volumes|var|opt|root|etc|srv|data|workspace)\//iu;
const uuid = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;
const markdown = /[\\`*_[\]{}!#|+~()-]/g;

function redact(text) {
  return text.trim().split(/\r\n?|\n|\u2028|\u2029/).map((line) => {
    if (localPath.test(line)) return '（含本地路径的行已隐藏）';
    return line.trim().replace(uuid, '（ID 已隐藏）')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(markdown, '\\$&');
  }).join(' ').trim() || '未填写';
}

export function decisionPlan({ rows, status }, project, { includeNames, filters }) {
  if (!rows.some((row) => row.project === project)) throw new ActionError('report_project');
  const queue = filters?.queue === 'all' ? undefined : filters?.queue;
  if (queue && status !== 'ready') throw new ActionError('report_catalog');
  const items = reviewRows(rows, { project, ...(filters ?? full) });
  if (items.length > maxRows) throw new ActionError('report_limit');
  const counts = Object.fromEntries(priority.map((key) => [key, 0]));
  for (const row of items) counts[row.status]++;
  const missing = items.filter(needsOutcome).length;
  const unavailable = items.filter((row) => row.available === false).length;
  const lines = [
    '# 项目分支决策摘要', '',
    '范围：' + (filters ? '当前决策筛选' : '整个项目的决策记录'),
    ...(queue ? ['整理队列：' + reviewQueueNames[queue]] : []), '',
    '记录总数：' + items.length,
    ...priority.map((key) => '- ' + statusName[key] + '：' + counts[key]),
    '- 待补结论：' + missing,
    '- 会话不可用：' + (status === 'ready' ? unavailable : '未核验'),
  ];
  if (status !== 'ready') lines.push('', '会话目录不可用，本摘要仅依据保存的记录。');
  for (const [index, row] of items.entries()) {
    const number = '分支 ' + (index + 1);
    lines.push('', '## ' + number + (includeNames ? '：' + redact(row.title) : ''),
      '', '- 状态：' + statusName[row.status],
      '- 目标：' + redact(row.goal), '- 结论：' + redact(row.outcome));
    if (needsOutcome(row)) lines.push('- 待补结论');
    if (row.available === false) lines.push('- 会话不可用');
  }
  const raw = lines.join('\n') + '\n';
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) throw new ActionError('report_limit');
  return { raw, count: items.length, token: digest([project, includeNames, filters ?? null, raw]) };
}

export function saveDecisionReport(dataPath, plan, expectedToken) {
  if (plan.token !== expectedToken) throw new ActionError('report_stale');
  if (!plan.count) throw new ActionError('report_empty');
  const folder = join(dataPath, 'reports');
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'decision-report-' + randomUUID() + '.md');
  const temp = file + '.tmp';
  writeFileSync(temp, plan.raw, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  try { renameSync(temp, file); }
  catch (error) { rmSync(temp, { force: true }); throw error; }
  return { file, count: plan.count };
}
