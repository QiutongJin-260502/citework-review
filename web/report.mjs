// All manuscript, paper and model fields are untrusted plain text.
const scalar = (value) => (['string', 'number'].includes(typeof value) ? String(value) : '');
const clean = (value) =>
  scalar(value)
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff]/g, '');
const line = (value) => clean(value).replace(/\s+/gu, ' ').trim();
const escapeText = (value) =>
  value
    .replace(/[\\`*_{}[\]()<>#!|~$^@]/g, '\\$&')
    .replace(/&(?=#|[A-Za-z])/g, '\\&')
    .replace(/:/g, '\\:')
    .replace(/\bwww\./gi, (match) => match.slice(0, 3) + '\\.')
    .replace(/^(\d{1,9})\.(?=\s|$)/, '$1\\.')
    .replace(/^[-+=]/, '\\$&');
const text = (value) => escapeText(line(value));
const list = (value) => (Array.isArray(value) ? value : []);
const number = (value) => (/^[1-9]\d{0,7}$/.test(scalar(value)) ? scalar(value) : '');
const bodyText = (value) =>
  clean(value)
    .split('\n')
    .map((part) => escapeText(part.trim().replace(/\t/g, ' ')))
    .join('\n')
    .trim()
    .replace(/\n{2,}/g, '\n\n')
    .replace(/([^\n])\n(?=[^\n])/g, '$1  \n');

function doiLink(value) {
  const doi = line(value).replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '');
  // Only construct links on the DOI resolver. Never interpolate a supplied URL.
  if (
    !/^10\.\d{4,9}\/[A-Za-z0-9._;()/:+-]+$/.test(doi) ||
    doi.split('/').some((part) => !part || part === '.' || part === '..')
  )
    return '';
  const path = doi
    .split('/')
    .map((part) => encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29'))
    .join('/');
  return '[DOI ' + text(doi) + '](https://doi.org/' + path + ')';
}

export function makeReport({ title, paper, passages, draft, items, history, model } = {}) {
  const authors = Array.isArray(paper?.authors)
    ? paper.authors.map(text).filter(Boolean).join('、')
    : text(paper?.authors);
  const source = [authors, text(paper?.year), text(paper?.title), doiLink(paper?.doi)]
    .filter(Boolean)
    .join(' · ');
  const index = new Map();
  list(passages).forEach((p, i) => {
    const key = line(p?.id);
    if (!key || !line(p?.text)) return;
    const page = number(p.page),
      paragraph = number(p.paragraph);
    const location =
      [
        page && '第 ' + page + ' 页',
        p.table ? '表 III · HEA · FP64 · ' + text(p.table.hw) : paragraph && '第 ' + paragraph + ' 段',
      ]
        .filter(Boolean)
        .join(' · ') || '原文片段 ' + (i + 1);
    index.set(key, { location, quote: text(p.text) });
  });
  function scopeLabel(scope) {
    if (!number(scope)) return '';
    const page = number(paper?.sections?.[scope - 1]?.page);
    return page ? '仅核对第 ' + page + ' 页选段' : '仅核对第 ' + number(scope) + ' 段';
  }
  const cited = new Map();
  function evidence(ids) {
    const keys = [...new Set(list(ids).map(line))];
    const refs = [];
    for (const k of keys) {
      if (!index.has(k)) continue;
      if (!cited.has(k)) cited.set(k, 'E' + (cited.size + 1));
      refs.push(cited.get(k));
    }
    const missing = refs.length !== keys.length;
    return { label: refs.join('、'), incomplete: missing || !refs.length };
  }

  const rows = list(items)
    .filter((i) => line(i?.text))
    .map((i, n) => {
      const r = i.result;
      const refs = evidence(r?.ids);
      const state = !r
        ? '未核对'
        : r.state === 'issue'
          ? '有疑点'
          : r.state === 'ok' && !i.partial && !refs.incomplete
            ? '有依据'
            : '需复核';
      const marks = [
        state,
        r?.archived && '示例记录',
        r?.manual && '人工核对',
        scopeLabel(r?.scope),
        r?.audited && '已复查数字',
        i.partial && '其余引文待查',
        i.kept && '已保留原句',
        refs.label,
        r && refs.incomplete && '缺少可定位依据',
      ]
        .filter(Boolean)
        .join(' · ');
      const note = text(r?.note);
      const fix = r?.state === 'issue' && !i.kept && !i.partial && !refs.incomplete && text(r.fix);
      return {
        state,
        detail: [
          '**句 ' + (n + 1) + '　' + marks + '**',
          text(i.text),
          r?.valid && '可保留　' + text(r.valid.text) + '　' + evidence(r.proof).label,
          r?.risk &&
            '需复核　' +
              text(r.risk.text) +
              '　' +
              evidence(r.ids.filter((id) => !r.proof?.includes(id))).label,
          note,
          fix && '建议改为「' + fix + '」',
        ]
          .filter(Boolean)
          .join('  \n'),
      };
    });
  const entries = list(history)
    .filter((h) => line(h?.before) || line(h?.after))
    .map((h, n) => {
      const refs = evidence(h.ids);
      const kind =
        h.kind === 'keep'
          ? '保留原句'
          : h.kind === 'replace'
            ? '采用建议'
            : h.kind === 'judge' || (h.kind === 'manual' && h.before === h.after)
              ? '人工核对'
              : '手动修改';
      const before = text(h.before),
        after = text(h.after);
      return [
        '**' + [String(n + 1), kind, refs.label].filter(Boolean).join(' · ') + '**',
        before && '原句　' + before,
        h.kind !== 'keep' && after && before !== after && '改为　' + after,
        h.valid && '已核实部分　' + text(h.valid) + '　' + evidence(h.proof).label,
        h.risk &&
          '核对片段　' + text(h.risk) + '　' + evidence(h.ids.filter((id) => !h.proof?.includes(id))).label,
        scopeLabel(h.scope),
        text(h.note),
      ]
        .filter(Boolean)
        .join('  \n');
    });
  const quotes = [...cited].map(([key, ref]) => {
    const { location, quote } = index.get(key);
    return '**' + ref + '　' + location + '**  \n' + quote;
  });
  const counts = ['有疑点', '需复核', '未核对', '有依据']
    .map((state) => {
      const n = rows.filter((row) => row.state === state).length;
      return n && state + ' ' + n + ' 句';
    })
    .filter(Boolean);
  const method = text(model) || text(model?.name);
  return (
    [
      '# ' + (text(title) || '综述草稿'),
      '## 正文',
      bodyText(draft) || '（正文为空）',
      '---',
      '## 引文核对记录',
      source && '核对文献　' + source,
      '仅核对当前文献，其他引文需另查。' + (method ? '辅助模型为 ' + method + '。' : ''),
      counts.length ? counts.join(' · ') : '暂无逐句核对记录。',
      ...rows.map((row) => row.detail),
      entries.length && '### 修改与取舍',
      ...entries,
      quotes.length && '### 原文依据',
      ...quotes,
    ]
      .filter(Boolean)
      .join('\n\n') + '\n'
  );
}
