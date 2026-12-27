// Native Node.js. Only "run" contacts the model. No answer key crosses the review() boundary.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const baseline = '523b1c73d289e07b8e5671d3da942bd5d944b848';
const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const hash = (text) => createHash('sha256').update(text).digest('hex');
const cases = load('./cases.json');
const sources = { sleep: load('../web/papers/sleep.json'), materials: load('../web/papers/materials.json') };
// Both versions see the original prose. Later table transcriptions are outside this evaluation.
for (const paper of Object.values(sources)) paper.sections = paper.sections.filter((s) => !s.table);
const groups = Object.entries(sources).map(([paper, source]) => ({
  paper,
  source,
  rows: cases.filter((c) => c.paper === paper),
}));
const digest = hash(JSON.stringify({ cases, sources }));
const normalize = (s) => s.replace(/\s+/gu, ' ').trim();
const matches = (a, p) => p.page === a.page && normalize(p.text).includes(normalize(a.anchor));

function checkCases() {
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length, '重复用例编号');
  assert.equal(groups.flatMap((g) => g.rows).length, cases.length, '文献缺失');
  for (const { source, rows } of groups) {
    assert(rows.length > 0 && rows.length <= 12, '每批 1 至 12 条');
    for (const c of rows) {
      assert(['ok', 'issue', 'unknown'].includes(c.expected) && c.reason && c.claim, c.id);
      assert.equal(!c.evidence.length, c.expected === 'unknown', c.id);
      for (const a of [...c.evidence, ...(c.scope || [])]) {
        const hits = source.sections
          .filter((p) => p.page === a.page)
          .reduce((n, p) => n + normalize(p.text).split(normalize(a.anchor)).length - 1, 0);
        assert.equal(hits, 1, c.id + ' 原文定位应唯一');
      }
    }
  }
}

async function engineFor(version, cachedFile) {
  if (version === 'current') {
    const url = new URL('../web/inference.mjs', import.meta.url);
    return { engine: await import(url), sha256: hash(readFileSync(url, 'utf8').replaceAll('\r\n', '\n')) };
  }
  assert.equal(version, 'baseline', '版本须为 baseline 或 current');
  const source = execFileSync('git', ['show', baseline + ':web/inference.mjs'], { cwd: root });
  if (cachedFile) {
    assert(source.equals(readFileSync(cachedFile)), '本地基线副本与指定提交不符');
    return { engine: await import(pathToFileURL(resolve(cachedFile))), sha256: hash(source) };
  }
  return {
    engine: await import('data:text/javascript;base64,' + source.toString('base64')),
    sha256: hash(source),
  };
}

function selectResult(result, passages) {
  if (!result) return { state: 'missing', selected: [], note: '', fix: '' };
  const selected = result.ids.map((id) => {
    const p = passages.find((row) => row.id === id);
    assert(p, '无效证据编号 ' + id);
    return { id, page: p.page, text: p.text };
  });
  return { state: result.state, selected, note: result.note, fix: result.fix };
}

async function run(version, output, cachedFile) {
  if (output && existsSync(output)) throw Error('结果文件已存在，请为本次测试指定新文件。');
  const { engine, sha256 } = await engineFor(version, cachedFile);
  const record = {
    version,
    ...(version === 'baseline' && { commit: baseline }),
    sha256,
    digest,
    startedUTC: new Date().toISOString(),
    batches: [],
  };
  for (const { paper, source, rows } of groups) {
    const passages = engine.indexPaper(source);
    // Exactly the same Chinese claims in both runs. No expected verdicts, evidence IDs or hints.
    const claims = rows.map((c) => c.claim);
    console.error('在线核对', paper, claims.length, '句');
    const fetchOriginal = globalThis.fetch;
    const requests = [];
    let response;
    try {
      globalThis.fetch = async (url, init) => {
        assert.equal(url, 'https://ai-gateway.kilo.ai/api/v1/chat/completions');
        const call = { status: null };
        requests.push(call);
        const r = await fetchOriginal(url, init);
        call.status = r.status;
        return r;
      };
      response = await engine.review(source, passages, claims, AbortSignal.timeout(90000));
    } finally {
      globalThis.fetch = fetchOriginal;
    }
    const results = rows.map((c, i) => ({ id: c.id, ...selectResult(response.results[i], passages) }));
    record.batches.push({
      paper,
      model: response.model,
      auditModel: response.auditModel || null,
      requests,
      results,
    });
    console.error(paper, response.model, results.map((r) => r.id + '=' + r.state).join(' '));
  }
  const data = JSON.stringify(record, null, 2) + '\n';
  if (output) writeFileSync(output, data, { flag: 'wx' });
  else process.stdout.write(data);
}

function score(record) {
  assert.equal(record.digest, digest, '用例或文献已变化，请勿混算');
  assert.equal(record.batches.length, groups.length);
  return record.batches.flatMap((batch, b) => {
    const { paper, source, rows } = groups[b];
    assert.equal(batch.paper, paper);
    assert.equal(batch.results.length, rows.length);
    return batch.results.map((result, i) => {
      const c = rows[i];
      assert.equal(result.id, c.id);
      for (const p of result.selected) {
        assert(
          source.sections.some((s) => matches({ page: p.page, anchor: p.text }, s)),
          c.id + ' 引文与原文不符',
        );
      }
      const coverage = c.evidence.map((a) => result.selected.some((p) => matches(a, p)));
      return {
        id: c.id,
        expected: c.expected,
        actual: result.state,
        correct: c.expected === result.state,
        unsafe: c.expected !== 'ok' && result.state === 'ok',
        hit: coverage.filter(Boolean).length,
        total: coverage.length,
        selected: result.selected.length,
        model: batch.model,
      };
    });
  });
}

function report(file) {
  const record = JSON.parse(readFileSync(file, 'utf8'));
  const rows = score(record);
  const targets = rows.filter((r) => r.total > 0);
  const count = (xs, pred) => xs.filter(pred).length + '/' + xs.length;
  return {
    rows,
    summary: {
      version: basename(file, '.json'),
      model: [...new Set(record.batches.flatMap((b) => [b.model, b.auditModel]).filter(Boolean))].join(', '),
      verdict: count(rows, (r) => r.correct),
      any: count(targets, (r) => r.hit > 0),
      all: count(targets, (r) => r.hit === r.total),
      joint: count(targets, (r) => r.correct && r.hit === r.total),
      unsafe: count(
        rows.filter((r) => r.expected !== 'ok'),
        (r) => r.unsafe,
      ),
      abstain: count(
        rows.filter((r) => r.total === 0),
        (r) => r.correct && !r.selected,
      ),
      missing: rows.filter((r) => r.actual === 'missing').length,
    },
  };
}

function compare(files) {
  const reports = files.map(report);
  console.table(reports.map((r) => r.summary));
  console.table(
    cases.map((c, i) => {
      const line = { id: c.id, expected: c.expected };
      for (const [k, r] of reports.entries()) {
        const row = r.rows[i];
        line[k + 1 + ' ' + r.summary.version] =
          row.actual +
          ' ' +
          (row.total ? row.hit + '/' + row.total : '引用 ' + row.selected) +
          (row.unsafe ? ' ⚠' : '');
      }
      return line;
    }),
  );
}

function inspect(id, files) {
  const c = cases.find((row) => row.id === id);
  assert(c, '找不到用例 ' + id);
  console.log(c.id, c.claim);
  console.log('参考判断', c.expected, c.reason);
  for (const a of c.evidence) console.log('目标页', a.page, a.anchor);
  for (const file of files) {
    const record = JSON.parse(readFileSync(file, 'utf8'));
    const scoreRow = score(record).find((row) => row.id === id);
    const answer = record.batches.flatMap((b) => b.results).find((r) => r.id === id);
    console.log('\n' + file, scoreRow.model, answer.state, answer.note);
    for (const p of answer.selected) console.log('第 ' + p.page + ' 页', p.text);
    if (answer.fix) console.log('建议改写', answer.fix);
  }
}

checkCases();
const [command, ...args] = process.argv.slice(2);
if (command === 'run') await run(...args);
else if (command === 'compare' && args.length) compare(args);
else if (command === 'inspect' && args.length > 1) inspect(args[0], args.slice(1));
else if (!command || command === 'check')
  console.log('已核对', cases.length, '条用例和原文定位。未请求模型。');
else
  throw Error(
    '请使用 check、run baseline|current [输出文件]、compare 结果文件… 或 inspect 用例编号 结果文件…',
  );
