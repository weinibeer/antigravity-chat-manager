import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readCatalog } from '../src/catalog.mjs';
import { decisionPlan } from '../src/report.mjs';
import { openStore } from '../src/store.mjs';
import { ids, projects, seedCatalog, titles } from './fixture.mjs';

const plain = { includeNames: false };
const note = (details) => ({ goal: '', status: 'exploring', outcome: '', artifact: '', ...details });

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'conversation-tree-report-'));
  const { db, file } = seedCatalog(home);
  db.close();
  const data = join(home, 'plugin-data');
  const store = openStore(data, () => readCatalog(home));
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }); });
  return { file, data, store, folder: join(data, 'reports') };
}

test('report omits private fields, escapes markup and uses decision filters without echoing the query', (t) => {
  const { store } = fixture(t);
  store.modify({ id: ids[1], revision: 0, parent: ids[0], notes: note({
    goal: '公开目标\n路径：A:\\Local Example\\personal.txt\n引用 ' + ids[1] + '\n![image](test) <script> &',
    outcome: '结果保留\n路径：/home/fake-user/personal.txt\n参考：\\\\host\\share\\unpublished.pdf',
    artifact: 'privateArtifact',
    status: 'validated',
  }) });
  store.modify({ id: ids[2], revision: 0, notes: note({ status: 'adopted' }) });
  store.modify({ id: ids[3], revision: 0, notes: note({ goal: 'otherProject', status: 'paused' }) });

  const all = store.previewDecision(projects[0], plain);
  assert.equal(all.count, 3);
  assert.match(all.raw, /记录总数：3/);
  assert.match(all.raw, /- 已采用：1\n- 已验证：1/);
  assert.match(all.raw, /- 待补结论：1/);
  assert.match(all.raw, /公开目标 （含本地路径的行已隐藏） 引用 （ID 已隐藏）/);
  assert.equal(all.raw.match(/含本地路径的行已隐藏/g).length, 3);
  assert.ok(all.raw.includes('\\!\\[image\\]\\(test\\) &lt;script&gt; &amp;'));
  for (const term of [...ids, ...projects, ...titles, '桥梁分析（演示）', 'privateArtifact', 'otherProject', 'personal.txt', 'unpublished.pdf']) {
    assert.ok(!all.raw.includes(term), term);
  }
  const settings = { includeNames: true, filters: { query: 'privateartifact', status: 'validated', missing: false } };
  const usingFilter = store.previewDecision(projects[0], settings);
  assert.equal(usingFilter.count, 1);
  assert.ok(usingFilter.raw.includes('## 分支 1：' + titles[1]));
  assert.ok(!usingFilter.raw.toLowerCase().includes(settings.filters.query));
  assert.equal(store.previewDecision(projects[0], { ...settings, filters: { ...settings.filters, missing: true } }).count, 0);
  assert.equal(store.previewDecision(projects[0], settings).token, usingFilter.token);
});

test('report preview writes nothing, stale previews do not save, and saved markdown does not change either database', (t) => {
  const { store, file, data, folder } = fixture(t);
  const dbFile = join(data, 'tree-v1.db');
  const original = readFileSync(file);
  const empty = store.previewDecision(projects[0], plain);
  assert.equal(empty.count, 0);
  assert.throws(() => store.saveDecision(projects[0], plain, empty.token), /report_empty/);
  assert.throws(() => store.previewDecision('absent-project', plain), /report_project/);
  store.modify({ id: ids[1], revision: 0, notes: note({ goal: 'before', status: 'paused' }) });
  const old = store.previewDecision(projects[0], plain);
  store.modify({ id: ids[1], revision: 1, notes: note({ goal: 'after', status: 'paused' }) });
  assert.throws(() => store.saveDecision(projects[0], plain, old.token), /report_stale/);
  assert.equal(existsSync(folder), false);
  const current = store.previewDecision(projects[0], plain);
  const pluginDb = readFileSync(dbFile);
  const saved = store.saveDecision(projects[0], plain, current.token);
  assert.equal(saved.count, 1);
  assert.equal(readFileSync(saved.file, 'utf8'), current.raw);
  assert.ok(!saved.file.includes(projects[0]));
  assert.deepEqual(readdirSync(folder), [saved.file.split(/[\\/]/).at(-1)]);
  assert.deepEqual(readFileSync(file), original);
  assert.deepEqual(readFileSync(dbFile), pluginDb);
  rmSync(file);
  const offline = store.previewDecision(projects[0], plain);
  assert.equal(offline.count, 1);
  assert.match(offline.raw, /会话不可用：未核验/);
  assert.match(offline.raw, /仅依据保存的记录/);
});

test('report limits fail explicitly instead of exporting a partial report', () => {
  const base = { revision: 1, project: projects[0], parent: null, available: true, ...note({}) };
  const byLength = Array.from({ length: 25 }, () => ({ ...base, outcome: '测'.repeat(2000), goal: '试'.repeat(2000) }));
  const byCount = Array.from({ length: 501 }, () => base);
  for (const rows of [byLength, byCount]) {
    assert.throws(() => decisionPlan({ rows, status: 'ready' }, projects[0], plain), /report_limit/);
  }
});

test('queue report exports only matching records and rejects stale or unavailable queue data', (t) => {
  const { store, file, folder } = fixture(t);
  const project = projects[0];
  store.modify({ id: ids[1], revision: 0, parent: ids[0], notes: note({ status: 'adopted', goal: 'included goal' }) });
  store.modify({ id: ids[2], revision: 0, notes: note({ status: 'validated', outcome: 'already recorded' }) });
  const options = { includeNames: false, filters: { status: 'all', query: 'included', missing: false, queue: 'missing_outcome' } };
  const plan = store.previewDecision(project, options);
  assert.equal(plan.count, 1);
  assert.match(plan.raw, /整理队列：待补结论/);
  assert.match(plan.raw, /included goal/);
  assert.doesNotMatch(plan.raw, /already recorded/);
  store.modify({ id: ids[1], revision: 1, notes: note({ status: 'adopted', goal: 'included goal', outcome: 'finished' }) });
  assert.throws(() => store.saveDecision(project, options, plan.token), /report_stale/);
  rmSync(file);
  assert.throws(() => store.previewDecision(project, options), /report_catalog/);
  assert.throws(() => store.saveDecision(project, options, plan.token), /report_catalog/);
  assert.equal(existsSync(folder), false);
});
