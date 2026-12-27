import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPaper, unpack, auditNumbers, review } from '../web/inference.mjs';
import { seeds } from '../web/examples.mjs';
import { records } from '../web/records.mjs';
import { makeReport } from '../web/report.mjs';

const sample = {
  title: '测试资料',
  sections: [
    { page: 5, text: 'We included 16 respondents. We cannot infer causation.' },
    { page: 7, text: '20 volunteers were enrolled.' },
  ],
};
const rows = indexPaper(sample);
const claim = '共有 16 人回答，足以证明干预有效[2]。';
const issue = {
  t: 1,
  v: 'issue',
  kind: 'overreach',
  valid: '共有 16 人回答',
  proof: [1],
  risk: '足以证明干预有效',
  patch: '无法据此推断因果',
  ids: [2],
};
const decode = (x) => unpack(JSON.stringify({ results: [x] }), rows, 1, [claim])[0];

test('措辞修改精确限于命中的片段，保留样本量与引用标号', () => {
  const result = decode(issue);
  assert.equal(result.fix, '共有 16 人回答，无法据此推断因果[2]。');
  assert.deepEqual(result.ids, [2, 1]);
  assert.equal(result.valid.text, claim.slice(result.valid.from, result.valid.to));
  assert.equal(result.risk.text, claim.slice(result.risk.from, result.risk.to));
  for (const risk of ['不存在的词', '干预有效[2]', '共有 16 人回答'])
    assert.equal(decode({ ...issue, risk }).fix, '');
});
test('数字无直接出处、伪造编号或同一条多个互相冲突的结果均不通过', () => {
  assert.equal(decode({ t: 1, v: 'ok', ids: [2] }).state, 'unknown');
  assert.equal(decode({ t: 1, v: 'ok', ids: [1, 880] }).state, 'unknown');
  assert.equal(unpack(JSON.stringify({ results: [issue, issue] }), rows, 1, [claim])[0], null);
});
test('固定段落只发送指定证据并保持原有编号，不能偷用其他段落', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const message = JSON.parse(init.body).messages[1].content;
    assert.ok(message.includes('3 20 volunteers'));
    assert.ok(!message.includes('16 respondents'));
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ results: [{ t: 1, v: 'ok', ids: [1] }] }) } }],
    });
  });
  const r = await review(sample, [rows[2]], ['志愿者都填写了问卷。']);
  assert.equal(r.results[0].state, 'unknown');
});
test('复查与首轮分歧时，作者能看到两处证据，不显示通过', async (t) => {
  const results = [{ state: 'ok', ids: [1], note: '样本量一致。' }];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    assert.ok(!init.body.includes('样本量一致'));
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ checks: [{ i: 0, v: 'issue', ids: [3], why: '20 名志愿者入组。' }] }),
          },
        },
      ],
    });
  });
  await auditNumbers(results, ['入组 16 人。'], rows);
  assert.equal(results[0].state, 'unknown');
  assert.deepEqual(results[0].ids, [3, 1]);
});
test('数字复查不可用时，已有引句留下供人检查', async (t) => {
  const results = [{ state: 'ok', ids: [1], note: '' }];
  t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 429 }));
  await auditNumbers(results, ['入组 16 人。'], rows);
  assert.equal(results[0].state, 'unknown');
  assert.deepEqual(results[0].ids, [1]);
});
test('三个公开示例的保存结果仍对应当前论文、物理页和原文内容', () => {
  const papers = {};
  for (const [k, example] of Object.entries(seeds)) {
    const record = records[k];
    assert.equal(example.draft, record.draft);
    const source = JSON.parse(
      readFileSync(new URL('../web/papers/' + example.source + '.json', import.meta.url), 'utf8'),
    );
    const paragraphs = indexPaper(source);
    papers[k] = record.results.map((r) => r.ids.map((id) => paragraphs[id - 1]));
    assert.ok(papers[k].flat().every((p) => p?.text));
  }
  assert.equal(papers.sleep[0][0].paragraph, papers.sleep[1][0].paragraph);
  assert.equal(papers.sleep[0][0].page, 6);
  assert.match(papers.sleep[1][0].text, /cannot determine causality/);
  assert.match(papers.mixed[0][1].text, /n = 59.+0.37.+Fig. 5A/);
  assert.equal(papers.mixed[0][1].page, 4);
  assert.equal(papers.materials[0][0].table.hw, 'A100');
  assert.equal(papers.materials[1][0].table.hw, 'EPYC');
  assert.equal(papers.materials[1][0].page, 17);
});
