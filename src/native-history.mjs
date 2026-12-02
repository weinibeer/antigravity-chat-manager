import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { isId } from './fork-evidence.mjs';
import { readTranscriptSteps, transcriptLimit, transcriptMessages } from './transcript.mjs';

export function readLocalTranscript(home, id) {
  if (!isId(id)) throw Error('history_missing');
  let path = home;
  for (const piece of ['.gemini', 'antigravity', 'brain', id, '.system_generated', 'logs', 'transcript.jsonl']) {
    path = join(path, piece);
    if (lstatSync(path).isSymbolicLink()) throw Error('history_missing');
  }
  const file = openSync(path, 'r');
  try {
    const before = fstatSync(file);
    if (!before.isFile() || before.size > transcriptLimit) throw Error('history_limit');
    const bytes = Buffer.alloc(before.size);
    let offset = 0;
    while (offset < before.size) {
      const count = readSync(file, bytes, offset, before.size - offset, offset);
      if (!count) throw Error('history_busy');
      offset += count;
    }
    const after = fstatSync(file);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs)
      throw Error('history_busy');
    return bytes;
  } finally { closeSync(file); }
}

export function nativeHistory(home, row) {
  const bytes = readLocalTranscript(home, row.id);
  const steps = readTranscriptSteps(bytes.toString('utf8'));
  const lastStep = steps.at(-1);
  // Antigravity leaves historical background-task GENERIC steps marked RUNNING permanently after
  // completion (a later step records the result), so only treat the session as busy when the host
  // DB reports RUNNING, a PLANNER_RESPONSE is in-flight, or steps after the last completed reply
  // are still RUNNING/PENDING.
  const lastCompletedPlanner = steps.findLastIndex(
    (s) => s.type === 'PLANNER_RESPONSE' && (!s.status || s.status === 'DONE'),
  );
  const trailingActive = steps
    .slice(lastCompletedPlanner + 1)
    .some(({ status }) => status === 'RUNNING' || status === 'PENDING');
  const activePlanner = steps.some(
    (s) => s.type === 'PLANNER_RESPONSE' && (s.status === 'RUNNING' || s.status === 'PENDING'),
  );
  if (!row.steps || !steps.length || lastStep.step_index >= row.steps ||
      lastStep.type === 'USER_INPUT' ||
      lastStep.status === 'RUNNING' || lastStep.status === 'PENDING' ||
      row.runStatus === 'CASCADE_RUN_STATUS_RUNNING' ||
      activePlanner || trailingActive) throw Error('history_busy');
  const messages = new Map(transcriptMessages(steps).map(({ index, role, text }) =>
    [index, { role, excerpt: text.replace(/\s+/g, ' ').slice(0, 100) }]));
  const stops = [];
  let turn = 0, reply, subagents = false, latest = null;
  for (const item of steps) {
    if (item.type === 'USER_INPUT' && item.source === 'USER_EXPLICIT') {
      // The host expects the turn boundary immediately before the next user input.
      if (reply && !subagents) stops.push({ ...reply, step: item.step_index - 1,
        nextTurn: turn + 1, nextExcerpt: messages.get(item.step_index)?.excerpt ?? '' });
      reply = undefined;
      turn++;
    } else if (/SUBAGENT/i.test(item.type) || /SUBAGENT/i.test(String(item.source ?? '')) ||
      (Array.isArray(item.tool_calls) && item.tool_calls.some((tool) =>
        /^(?:invoke_subagent|swarm|run_workflow)$/i.test(String(tool?.name ?? ''))))) {
      subagents = true;
    } else if (turn && messages.get(item.step_index)?.role === 'assistant') {
      reply = { label: turn, excerpt: messages.get(item.step_index).excerpt };
    }
  }
  if (reply && !subagents) latest = row.steps - 1;
  return { latest, stops, subagents, revision: createHash('sha256').update(bytes).update(':' + row.steps).digest('hex') };
}
