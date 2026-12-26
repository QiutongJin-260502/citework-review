import { review, indexPaper, MAX_CHARS, MAX_CLAIMS } from './inference.mjs';
import { makeReport } from './report.mjs';
const $ = (id) => document.getElementById(id);
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt) n.textContent = txt;
  return n;
};
const paths = {
  down: 'M6 9l6 6 6-6',
  next: 'M9 6l6 6-6 6',
  plus: 'M5 12h14M12 5v14',
  x: 'M6 6l12 12M6 18 18 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  copy: 'M9 9h11v12H9zM15 6V3H4v12h2',
  pencil: 'M16 4l4 4M4 20l5-1L21 7l-4-4L5 15zM13 21h8',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  undo: 'M9 4 4 9l5 5M4 9h10a6 6 0 1 1 0 12h-3',
  notes: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
  document: 'M5 3h9l5 5v13H5ZM14 3v6h5',
  inspect: 'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM7 10l2 2 4-4',
  external: 'M14 4h6v6m0-6L9 15m0-10H4v15h15v-5',
  reset: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  swap: 'M3 8h17l-4-4M21 16H4l4 4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5M12 7v.4',
  ok: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  issue: 'M12 3 2 21h20ZM12 10v4m0 3v.4',
  unknown: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 3c-1 .4-1 1-1 1.6M12 17v.3',
};
function icon(name, node = el('i')) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    p = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', paths[name] || paths.info);
  svg.append(p);
  node.append(svg);
  return node;
}
document.querySelectorAll('[data-icon]').forEach((n) => icon(n.dataset.icon, n));
const seeds = {
  sleep: {
    title: '睡眠规律性与学业表现',
    source: 'sleep',
    number: 1,
    draft: '在这组本科生中，作息越规律，平均绩点往往越高[1]。\n因此，固定睡觉和起床时间能提高学生的绩点[1]。',
    preview: 65,
  },
  materials: {
    title: '不同硬件上的模型训练速度',
    source: 'materials',
    number: 1,
    draft:
      '在这次基准测试中，带类型嵌入的注意力模型在 GPU 上训练更快[1]。\n这种训练速度优势在 CPU 上也成立[1]。',
    preview: 153,
  },
};
const labels = { ok: '原文支持', issue: '原文不支持', unknown: '需复核', pending: '未核对' };
const short = { ok: '支持', issue: '不支持', unknown: '需复核', pending: '未核对' };
const draft = $('draft'),
  select = $('project'),
  title = $('title');
const key = 'citework.v1.';
let doc,
  paper,
  passages = [],
  items = [],
  at = 0,
  active = '',
  busy = null,
  undoList = [],
  sourceUrl = '',
  pendingPDF = null,
  pdfURLs = new Map(),
  timer,
  editSession = null,
  loading = 0,
  error = '';
const map = new Map();
function notify(t) {
  $('toast').textContent = t;
  $('toast').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('toast').hidden = true), 3300);
}
function load(k) {
  try {
    return JSON.parse(localStorage.getItem(key + k));
  } catch {
    return null;
  }
}
function put(k, data) {
  try {
    localStorage.setItem(key + k, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
function storage() {
  const ok = put(active, doc);
  $('stored').textContent = ok ? '已存至本机' : '仅本次会话';
  if (!ok) $('info').textContent = '本机存储空间不足，离开前请导出。';
  if (!seeds[active]) {
    const idx = load('projects') || {};
    idx[active] = doc.title;
    put('projects', idx);
    if (select.selectedOptions[0]) select.selectedOptions[0].textContent = doc.title || '未命名草稿';
  }
}
function split(s) {
  let start = 0;
  const parts = [];
  function add(end) {
    const raw = s.slice(start, end),
      text = raw.trim();
    if (text && !/^[。！？,.?!，；;“”]+$/.test(text)) {
      const from = start + raw.indexOf(text);
      parts.push({ from, to: from + text.length, text });
    }
    start = end;
  }
  for (let i = 0; i < s.length; i++) {
    if (!/[。！？!?\n.]/.test(s[i])) continue;
    if (
      s[i] === '.' &&
      (/[0-9a-z]/i.test(s[i + 1] || '') || /(?:et al|fig|e\.g|i\.e|dr|vs|no|vol)\.$/i.test(s.slice(0, i + 1)))
    )
      continue;
    if (s[i] !== '\n') while (/[。”’」』？！?!]/.test(s[i + 1] || '')) i++;
    add(i + 1);
  }
  add(s.length);
  return parts;
}
function parse() {
  const old = doc.items || [],
    newItems = split(doc.draft);
  let tail = 0;
  while (
    tail < Math.min(old.length, newItems.length) &&
    old.at(-tail - 1).text === newItems.at(-tail - 1).text
  )
    tail++;
  items = newItems.map((s, i) => {
    // A manual decision belongs to the selected sentence. Model results may also depend on the preceding claim.
    const prev = i >= newItems.length - tail ? old[old.length - newItems.length + i] : old[i];
    const unchanged =
      prev?.text === s.text && (prev.result?.manual || i === 0 || old[i - 1]?.text === newItems[i - 1]?.text);
    const refs = [...s.text.matchAll(/[\[［]([\d\s,，、;；–-]+)[\]］]/g)]
      .flatMap((m) => m[1].match(/\d+/g) || [])
      .map(Number);
    const years = s.text.match(/[（(][^()（）]*(?:19|20)\d\d[^()（）]*[）)]/g) || [];
    const partial =
      refs.some((n) => n !== doc.number) || years.length > 1 || years.some((s) => /[;；]/.test(s));
    return {
      ...s,
      result: unchanged ? prev.result : null,
      kept: unchanged ? prev.kept : false,
      partial,
      other: refs.length > 0 && !refs.includes(doc.number),
    };
  });
  doc.items = items;
  at = Math.max(0, Math.min(items.length - 1, at));
}
function cursor(pos) {
  const i = items.findIndex((s) => s.to > pos);
  return i < 0 ? Math.max(items.length - 1, 0) : i;
}
function resize() {
  const box = draft.parentElement,
    top = box.scrollTop;
  draft.style.height = 'auto';
  draft.style.height = draft.scrollHeight + 1 + 'px';
  box.scrollTop = top;
}
function state(s) {
  return s?.result ? (s.partial ? 'unknown' : s.result.state) : 'pending';
}
function paint() {
  let offset = 0;
  const layer = $('paint');
  layer.replaceChildren();
  items.forEach((s, i) => {
    layer.append(doc.draft.slice(offset, s.from), el('span', state(s) + (i === at ? ' active' : ''), s.text));
    offset = s.to;
  });
  layer.append(doc.draft.slice(offset));
  resize();
}
function resetBusy() {
  if (busy) busy.abort();
  busy = null;
  error = '';
}
function snapshot() {
  const { items, draft, history, model, title } = doc;
  undoList.push(structuredClone({ items, draft, history, model, title, at }));
  if (undoList.length > 40) undoList.shift();
}
function history(kind, before, after, r) {
  doc.history.push({ kind, before, after, note: r?.note || '', ids: r?.ids || [] });
}
function stopEdit() {
  if (!editSession) return;
  const e = editSession;
  editSession = null;
  const updated = items[e.index]?.text || '';
  if (e.r && e.before !== updated) history('manual', e.before, updated, e.r);
  storage();
}
function link(url, name) {
  const a = el('a', '', name);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.append(icon('external'));
  return a;
}
function ref() {
  $('cite').textContent = '[' + doc.number + ']';
  $('meta').textContent = paper.authors
    ? paper.authors.replace(/ et al\.$/, '') + ' 等 · ' + paper.year
    : paper.sections.some((s) => s.page)
      ? '本地 PDF'
      : '粘贴原文';
  $('paperTitle').textContent = paper.title;
  if (paper.doi) $('paperTitle').href = 'https://doi.org/' + paper.doi;
  else $('paperTitle').removeAttribute('href');
  $('reconnect').hidden = !!sourceUrl || !paper.sections.some((s) => s.page);
  $('full').hidden = !sourceUrl;
  if (sourceUrl) $('full').href = sourceUrl;
}
function quote(p, preview = false, container = $('evidence')) {
  if (!p) return;
  const loc = el('div', 'loc');
  const name = p.page ? '第 ' + p.page + ' 页' : '第 ' + p.paragraph + ' 段';
  loc.append(el('span', '', (preview ? '原文节选' : '原文依据') + ' · ' + name));
  if (sourceUrl) loc.append(link(sourceUrl + '#page=' + p.page, '查看原页'));
  const box = el('div', 'quotation'),
    q = el('blockquote');
  let lines = p.context;
  const idx = p.offset;
  if (lines.join(' ').length <= 595) {
    lines.forEach((s, i) => {
      if (i) q.append(' ');
      q.append(!preview && i === idx ? el('mark', '', s) : s);
    });
  } else {
    q.append(preview ? p.text : el('mark', '', p.text));
    const more = el('details');
    more.append(el('summary', '', '查看上下文'), el('p', 'caption', lines.join(' ')));
    box.append(more);
  }
  box.prepend(q);
  container.append(loc, box);
  if (p.caution) {
    const hint = el('p', 'caption', p.caution.message + ' ');
    if (sourceUrl) hint.append(link(sourceUrl + '#page=' + p.caution.page, '对照原页'));
    container.append(hint);
  }
}
function revised(s) {
  const fix = s?.result?.fix;
  if (!fix || s.partial || s.kept || s.result.state !== 'issue') return '';
  const citation = s.text.match(
    /(?:\s*[\[［]\s*\d+\s*[\]］]|\s*[（(][^（）()\n]*(?:19|20)\d{2}\s*[)）])(?=[。.!?！？]?[”’」』]?$)/,
  );
  if (/[\[［]|(?:19|20)\d{2}|[¹²³]/.test(citation ? s.text.replace(citation[0], '') : s.text)) return '';
  const cleaned = fix
    .trim()
    .replace(/[\[［]\s*\d+\s*[\]］]/g, '')
    .replace(/[。.!?！？]+$/, '');
  if (!cleaned || /[\r\n]/.test(cleaned)) return '';
  return cleaned + (citation?.[0] || '') + '。';
}
function revealSentence() {
  const box = draft.parentElement,
    line = $('paint').querySelector('.active');
  if (!line) return;
  const delta = line.getBoundingClientRect().top - box.getBoundingClientRect().top;
  if (delta < 0 || delta + line.getBoundingClientRect().height > box.clientHeight)
    box.scrollTop += delta - 20;
  const chip = $('sentenceNav').querySelector('.chosen');
  if (chip) chip.parentElement.scrollTop = chip.offsetTop - 6;
}
function focusAt(i) {
  if (!items[i]) return;
  at = i;
  error = '';
  draw();
  draft.setSelectionRange(items[i].from, items[i].from);
  revealSentence();
  if (innerWidth <= 960) $('live').scrollIntoView({ block: 'center' });
}
function isSample() {
  return seeds[active] && doc.draft === seeds[active].draft && doc.source === seeds[active].source;
}
function draw() {
  paint();
  $('manual').disabled = !items[at] || items[at].other || !!busy;
  $('cloud').textContent = doc.model
    ? 'Kilo · ' + doc.model.split('/').at(-1).slice(0, 36) + ' · 使用与隐私'
    : '在线模型 · 使用与隐私';
  const checked = items.filter((s) => s.result).length;
  const unresolved = items.filter((s) => s.result && state(s) !== 'ok' && !s.kept);
  const current = items[at],
    r = current?.result;
  $('undo').disabled = !undoList.length;
  $('reset').hidden = !seeds[active];
  $('reset').disabled = !!isSample() && !checked && !doc.history.length;
  $('check').disabled = !items.length;
  $('one').hidden = (isSample() && !items[at]?.result?.manual) || items.length <= 1 || !!busy;
  $('check').querySelector('span').textContent = busy
    ? '停止核对'
    : checked === items.length && checked
      ? items.length > MAX_CLAIMS
        ? '重查本句'
        : '重新核对'
      : items.length > MAX_CLAIMS
        ? '核对下一批'
        : '核对全文';
  $('total').textContent =
    items.length +
    ' 句  ·  ' +
    doc.draft.replace(/\s/g, '').length +
    ' 字  ·  ' +
    doc.history.length +
    ' 条处理记录';
  $('info').className = 'small' + (error ? ' error' : '');
  $('info').textContent =
    error ||
    (!isSample() ? '点击核对会将正文和原文发送至 Kilo 及模型供应商。限公开资料，内容可能用于训练。' : '');
  $('hint').hidden = !!checked || !!busy || !isSample();
  $('progress').hidden = !checked;
  $('progressLabel').textContent =
    '已核对 ' +
    checked +
    '/' +
    items.length +
    ' 句' +
    (unresolved.length
      ? ' · ' + unresolved.length + ' 句待处理'
      : checked === items.length
        ? ' · 核对完成'
        : '');
  $('nextIssue').hidden = unresolved.length === 0;
  $('sentenceNav').replaceChildren();
  if (checked)
    items.forEach((s, i) => {
      const kind = state(s),
        b = el('button', kind + (i === at ? ' chosen' : ''));
      b.append(icon(s.kept ? 'notes' : kind), '第 ' + (i + 1) + ' 句 · ' + (s.kept ? '已保留' : short[kind]));
      b.title = s.text;
      b.onclick = () => focusAt(i);
      $('sentenceNav').append(b);
    });
  const live = $('live');
  live.replaceChildren();
  $('evidence').replaceChildren();
  $('revise').hidden = true;
  $('under').hidden = true;
  if (busy) {
    const msg = el('div', 'status loading');
    msg.append(icon('inspect'), '正在对照论文原文…');
    live.append(msg, el('p', 'caption', '修改正文会停止本次核对。'));
    return;
  }
  if (!r) {
    const target = passages.find((p) => p.paragraph === (seeds[doc.source]?.preview || 1)) || passages[0];
    if (error) live.append(el('p', 'reason', '本次核对未完成，请重试。'));
    if (!isSample())
      live.append(
        el('p', 'caption', current ? '本句尚未核对。按 Ctrl + Enter 核对本句。' : '填写正文后开始核对。'),
      );
    if (!error && !r) quote(target, true);
    return;
  }
  const kind = state(current),
    status = el('div', 'status ' + kind);
  status.append(
    icon(kind),
    r.manual ? '人工核对 · ' + labels[kind] : current.partial ? '引文范围需复核' : labels[kind],
  );
  live.append(status);
  if (current.partial)
    live.append(
      el(
        'p',
        'reason',
        current.other
          ? '本句的引文编号与当前文献不符，请更换文献。'
          : '仅核对了当前文献 [' + doc.number + ']，其他引文仍待查。',
      ),
    );
  if (r.note && (!r.manual || r.note.includes('。')))
    live.append(el('p', 'reason', r.manual ? r.note.slice(r.note.indexOf('。') + 1) : r.note));
  if (r.ids.length) quote(passages[r.ids[0] - 1]);
  if (r.ids.length > 1) {
    const extra = passages[r.ids[1] - 1],
      details = el('details', 'extra');
    details.append(
      el(
        'summary',
        '',
        '补充依据 · ' + (extra.page ? '第 ' + extra.page + ' 页' : '第 ' + extra.paragraph + ' 段'),
      ),
    );
    quote(extra, false, details);
    $('evidence').append(details);
  }
  const proposal = revised(current);
  if (proposal) {
    $('proposal').textContent = proposal;
    $('revise').hidden = false;
  } else if (current.kept) {
    $('under').textContent = '已保留原句，核对记录仍会注明原文限制。';
    $('under').hidden = false;
  } else if (r.state !== 'ok' && !current.other) {
    const keep = el('button', 'flat', '保留原句并记录');
    keep.onclick = keepCurrent;
    $('under').replaceChildren(keep);
    $('under').hidden = false;
  }
}

async function run(only = false, viaClick = false) {
  if (busy) {
    if (!viaClick) {
      resetBusy();
      draw();
    }
    return;
  }
  stopEdit();
  if (!items.length) return;
  const eligible = items.filter((s) => !s.result?.manual && !s.kept);
  const chosen = only
    ? [items[at]]
    : items.length > MAX_CLAIMS
      ? eligible.filter((s) => !s.result).slice(0, MAX_CLAIMS)
      : eligible;
  if (!chosen.length) {
    notify('已保留人工判断。要重查某句，请选中后按 Ctrl + Enter。');
    return;
  }
  if (!isSample() && !doc.acceptedCloud) {
    ask(
      '将本次核对的正文与原文发送至 Kilo 和模型供应商？内容可能用于训练。请确认这份草稿和文献仅含公开测试材料。',
      () => {
        doc.acceptedCloud = true;
        storage();
        run(only, viaClick);
      },
    );
    return;
  }
  const batch = chosen.filter((x) => !x.other);
  for (const item of chosen.filter((x) => x.other))
    item.result = { state: 'unknown', note: '', ids: [], fix: '' };
  if (!batch.length) {
    storage();
    draw();
    return;
  }
  const controller = new AbortController();
  busy = controller;
  error = '';
  draw();
  const timeout = setTimeout(() => controller.abort('timeout'), 75000);
  try {
    const response = await review(
      paper,
      passages,
      batch.map((item) => item.text),
      controller.signal,
      isSample() ? seeds[active].preview : 0,
    );
    if (busy !== controller) return;
    doc.model = response.model;
    batch.forEach((s, i) => {
      if (response.results[i]) {
        s.result = response.results[i];
        s.kept = false;
      }
    });
    if (response.results.includes(null)) error = '有句子未能核对，请单独重试。';
    if (!viaClick && !only) {
      const target = chosen.find((s) => state(s) === 'issue') || chosen.find((s) => state(s) === 'unknown');
      if (target) at = items.indexOf(target);
    }
    storage();
  } catch (e) {
    if (busy !== controller) return;
    error = controller.signal.aborted
      ? '核对超时，稍后可重新核对。'
      : e instanceof TypeError
        ? '暂时连接不到在线模型，请稍后重试或手选依据。'
        : e instanceof SyntaxError
          ? '在线模型返回格式异常。请重试，或手选依据。'
          : e.message;
    if (batch.some((s) => s.result)) error += ' 上一次核对记录已保留。';
    storage();
  } finally {
    clearTimeout(timeout);
    if (busy === controller) {
      busy = null;
      draw();
      revealSentence();
      if (innerWidth <= 960 && !error) $('live').scrollIntoView({ block: 'center' });
    }
  }
}
function keepCurrent() {
  const s = items[at];
  if (!s?.result) return;
  snapshot();
  history('keep', s.text, s.text, s.result);
  s.kept = true;
  storage();
  draw();
  notify('已记录保留原句');
}
$('keep').onclick = keepCurrent;
$('apply').onclick = () => {
  const s = items[at],
    replacement = revised(s);
  if (!replacement) return;
  snapshot();
  history('replace', s.text, replacement, s.result);
  draft.value = doc.draft = doc.draft.slice(0, s.from) + replacement + doc.draft.slice(s.to);
  parse();
  at = cursor(s.from);
  storage();
  draw();
  revealSentence();
  notify('已替换，请核对新句。可撤销。');
};
$('undo').onclick = () => {
  stopEdit();
  resetBusy();
  const last = undoList.pop();
  if (!last) return;
  at = last.at;
  delete last.at;
  Object.assign(doc, last);
  draft.value = doc.draft;
  title.value = doc.title;
  parse();
  storage();
  draw();
  notify('已撤销');
};
$('nextIssue').onclick = () => {
  for (let i = 1; i <= items.length; i++) {
    const j = (i + at) % items.length,
      s = items[j];
    if (s.result && state(s) !== 'ok' && !s.kept) {
      focusAt(j);
      return;
    }
  }
};
$('check').onclick = () => run(items.length > MAX_CLAIMS && items.every((s) => s.result));
$('one').onclick = () => run(true);
draft.oninput = () => {
  resetBusy();
  if (!editSession) {
    const old = items[at];
    snapshot();
    editSession = { index: at, before: old?.text || '', r: old?.result };
  }
  doc.draft = draft.value;
  parse();
  at = cursor(Math.max(0, draft.selectionStart - 1));
  storage();
  draw();
};
draft.onblur = stopEdit;
draft.addEventListener('click', () => {
  if (!items.length || draft.selectionEnd !== draft.selectionStart) return;
  const i = cursor(draft.selectionStart);
  if (i !== at) stopEdit();
  at = i;
  draw();
  if (!items[at]?.result && isSample()) run(false, true);
});
draft.onkeydown = (e) => {
  if (e.isComposing) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    if (!busy) run(true);
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !editSession) {
    e.preventDefault();
    $('undo').click();
  }
};
draft.onkeyup = (e) => {
  if (/^(Home|End|ArrowLeft|ArrowRight|ArrowUp|ArrowDown|PageUp|PageDown)$/.test(e.key)) {
    const i = cursor(draft.selectionStart);
    if (i !== at) {
      stopEdit();
      at = i;
      draw();
    }
  }
};
title.oninput = () => {
  doc.title = title.value;
  storage();
};
async function getSource(value) {
  if (value.source === 'own') return value.paper;
  if (!map.has(value.source)) {
    const res = await fetch('./papers/' + value.source + '.json');
    if (!res.ok) throw Error('论文加载失败，请刷新后重试。');
    map.set(value.source, await res.json());
  }
  return map.get(value.source);
}
async function openDoc(id, fresh) {
  resetBusy();
  const nonce = ++loading;
  const next = fresh || load(id) || (seeds[id] ? { ...seeds[id], items: [], history: [], model: '' } : null);
  if (!next) {
    notify('未能恢复这份草稿。');
    return;
  }
  let source;
  try {
    source = await getSource(next);
  } catch (e) {
    $('info').textContent = e.message;
    return;
  }
  if (nonce !== loading) return;
  paper = source;
  doc = next;
  active = id;
  try {
    sessionStorage.setItem(key + 'last', id);
  } catch {
    /* Browsers can disable session storage. */
  }
  editSession = null;
  delete doc.acceptedCloud;
  passages = indexPaper(paper);
  sourceUrl = doc.source === 'own' ? pdfURLs.get(id) || '' : './papers/' + doc.source + '.pdf';
  if (!Array.from(select.options).some((o) => o.value === id)) select.add(new Option(doc.title, id));
  select.value = id;
  title.value = doc.title;
  draft.value = doc.draft;
  at = 0;
  undoList = [];
  parse();
  ref();
  storage();
  draw();
  draft.parentElement.scrollTop = 0;
}
select.onchange = () => openDoc(select.value);
function ask(msg, cb) {
  $('question').textContent = msg;
  $('confirmAction').onclick = () => {
    $('confirm').close();
    cb();
  };
  $('confirm').showModal();
}
$('reset').onclick = () =>
  ask('恢复示例并清除这份草稿的修改记录？', () =>
    openDoc(active, { ...seeds[active], history: [], items: [], model: '' }),
  );
function sourceDisplay() {
  $('own').hidden = $('source').value !== 'own';
  $('importError').textContent = '';
}
function showImport(change) {
  $('import').reset();
  pendingPDF = null;
  $('createName').textContent = change ? '为当前正文更换文献' : '新建核对';
  $('newPart').hidden = change;
  $('open').textContent = change ? '保留旧稿，另开副本' : '进入工作台';
  $('num').value = change ? doc.number : 1;
  $('source').value = 'own';
  $('sourceText').readOnly = false;
  $('pick').disabled = false;
  $('fileState').textContent = '可选，需可复制文本的 PDF';
  $('open').disabled = false;
  sourceDisplay();
  $('create').showModal();
}
$('source').onchange = sourceDisplay;
$('change').onclick = () => showImport(true);
$('newDoc').onclick = () => showImport(false);
$('pick').onclick = () => {
  $('pdf').value = '';
  $('pdf').click();
};
let fileSerial = 0;
$('create').onclose = () => fileSerial++;
// Keep original PDFs out of storage. Reconnect only if the same page text can be reproduced.
$('reconnect').onclick = () => {
  $('reopen').value = '';
  $('reopen').click();
};
$('reopen').onchange = async () => {
  const file = $('reopen').files[0];
  if (!file) return;
  const target = doc;
  $('reconnect').disabled = true;
  $('reconnect').textContent = '正在比对…';
  try {
    const { readPDF } = await import('./import/filekit.js');
    const pages = await readPDF(file, () => {});
    if (doc !== target) return;
    const sections = pages.flatMap((p) => paragraphs(p.text, p.page));
    if (
      sections.length !== paper.sections.length ||
      sections.some((s, i) => s.page !== paper.sections[i].page || s.text !== paper.sections[i].text)
    ) {
      notify('页码或文字与原文不一致，请选择原来的 PDF。');
      return;
    }
    sourceUrl = URL.createObjectURL(file);
    pdfURLs.set(active, sourceUrl);
    ref();
    draw();
    notify('已关联，可查看原页');
  } catch (e) {
    if (doc === target) notify(e.message);
  } finally {
    $('reconnect').disabled = false;
    $('reconnect').textContent = '重新关联 PDF';
  }
};
$('pdf').onchange = async () => {
  const file = $('pdf').files[0];
  if (!file) return;
  const serial = ++fileSerial;
  pendingPDF = null;
  $('importError').textContent = '';
  $('fileState').textContent = '正在本机提取文字…';
  $('pick').disabled = $('open').disabled = true;
  try {
    const { readPDF } = await import('./import/filekit.js');
    const pages = await readPDF(file, (i, n) => {
      if (serial === fileSerial) $('fileState').textContent = '正在读取第 ' + i + ' / ' + n + ' 页';
    });
    if (serial !== fileSerial) return;
    const parts = pages.filter((p) => p.text.trim());
    const text = parts.map((p) => p.text).join('\n\n');
    $('sourceText').value = text;
    $('sourceName').value = file.name.replace(/\.pdf$/i, '').slice(0, 190);
    pendingPDF = { file, sections: parts.flatMap((p) => paragraphs(p.text, p.page)) };
    $('fileState').textContent = pages.length + ' 页 · ' + text.length + ' 字符';
    if (text.length > 70000)
      $('importError').textContent = '全文过长。请在文本框只保留相关章节，编辑后会按段落定位。';
  } catch (e) {
    if (serial === fileSerial) {
      $('importError').textContent = e.message;
      $('fileState').textContent = '也可直接粘贴原文';
    }
  } finally {
    if (serial === fileSerial) $('pick').disabled = $('open').disabled = false;
  }
};
$('sourceText').oninput = () => {
  pendingPDF = null;
  $('fileState').textContent = '按文本段落定位';
  $('importError').textContent = '';
};
function paragraphs(text, page = 0) {
  return text
    .trim()
    .split(/\n[ \t]*\n+/)
    .map((s) => s.trim().replace(/\n/g, ' '))
    .filter(Boolean)
    .map((text) => ({ text, page }));
}
$('import').onsubmit = async (e) => {
  e.preventDefault();
  const changing = $('newPart').hidden;
  const next = {
    source: $('source').value,
    number: Number($('num').value),
    title: changing ? doc.title + ' · 副本' : $('docName').value.trim() || '未命名草稿',
    draft: changing ? doc.draft : $('manuscript').value.trim(),
    history: [],
    items: [],
    model: '',
  };
  const fail = (m) => ($('importError').textContent = m);
  if (!Number.isInteger(next.number) || next.number < 1 || next.number > 999)
    return fail('请填写 1 到 999 之间的引文编号。');
  if (next.source === 'own') {
    const sections = pendingPDF?.sections || paragraphs($('sourceText').value);
    if (!sections.length) return fail('请粘贴文献原文或导入一份可读取的 PDF。');
    next.paper = { title: $('sourceName').value.trim() || '我的文献节选', sections };
    if (indexPaper(next.paper).reduce((n, x) => n + x.text.length + 6, 0) > MAX_CHARS)
      return fail('原文太长，请在文本框只保留相关方法、结果和讨论。');
  }
  const id = 'draft-' + crypto.randomUUID();
  if (next.paper && pendingPDF) pdfURLs.set(id, URL.createObjectURL(pendingPDF.file));
  $('create').close();
  await openDoc(id, next);
  notify('已打开新草稿');
  if (!next.draft) draft.focus();
};
document.querySelectorAll('.close').forEach((btn) => (btn.onclick = () => btn.closest('dialog').close()));
function menu(on) {
  $('exports').hidden = !on;
  $('export').setAttribute('aria-expanded', String(on));
}
$('export').onclick = () => menu($('exports').hidden);
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu-wrap')) menu(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') menu(false);
});
$('copy').onclick = async () => {
  menu(false);
  try {
    await navigator.clipboard.writeText(doc.draft);
    notify('已复制正文');
  } catch {
    draft.focus();
    draft.select();
    notify('已选中正文，请按 Ctrl + C');
  }
};
function saveFile(text, suffix) {
  menu(false);
  const a = el('a'),
    url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/plain;charset=utf-8' }));
  a.href = url;
  a.download = (doc.title || '草稿').replace(/[\\/:*?"<>|]/g, '_') + suffix;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
$('saveText').onclick = () => saveFile(doc.draft, '.txt');
$('saveReport').onclick = () =>
  saveFile(makeReport({ ...doc, items, paper, passages, model: doc.model }), ' · 核对记录.md');
$('clear').onclick = () =>
  ask('清除本机的核对草稿和记录？无法撤销。', () => {
    resetBusy();
    for (const k of Object.keys(localStorage)) if (k.startsWith(key)) localStorage.removeItem(k);
    for (const u of pdfURLs.values()) URL.revokeObjectURL(u);
    location.reload();
  });
$('about').onclick = () => $('help').showModal();
$('cloud').textContent = '在线模型 · 使用与隐私';
$('how').textContent =
  '在线模型会阅读文献文本和待查结论，返回判断及原句编号。高亮文字直接来自文献。服务有请求限额，短时间内请优先使用整段核对。';
for (const [k, name] of Object.entries(load('projects') || {}))
  if (/^draft-[a-f0-9-]+$/.test(k) && load(k)) select.add(new Option(name, k));
window.addEventListener('resize', resize);

let picks = [];
function pickerState() {
  $('pickCount').textContent = '已选 ' + picks.length + '/2 条';
  $('confirmEvidence').disabled = picks.length === 0;
}
function listChoices() {
  const box = $('choices'),
    q = $('filter').value.toLocaleLowerCase().trim();
  box.replaceChildren();
  for (const p of passages) {
    if (q && !p.text.toLocaleLowerCase().includes(q)) continue;
    const b = el('button', 'sourceChoice');
    b.append(
      el('span', 'mini', p.page ? '第 ' + p.page + ' 页' : '第 ' + p.paragraph + ' 段'),
      el('span', '', p.text),
    );
    b.setAttribute('aria-pressed', String(picks.includes(p.id)));
    b.onclick = () => {
      if (picks.includes(p.id)) picks = picks.filter((n) => n !== p.id);
      else if (picks.length < 2) picks.push(p.id);
      else {
        $('pickCount').textContent = '最多选两条';
        return;
      }
      b.setAttribute('aria-pressed', String(picks.includes(p.id)));
      pickerState();
    };
    box.append(b);
  }
  if (!box.childElementCount) box.append(el('p', 'caption', '没找到这个词，请试试原文中的其他写法。'));
  box.scrollTop = 0;
  pickerState();
}
$('filter').oninput = listChoices;
$('manual').onclick = () => {
  const s = items[at];
  if (!s) return;
  resetBusy();
  draw();
  $('manualClaim').textContent = s.text;
  $('memo').value =
    s.result?.manual && s.result.note.includes('。')
      ? s.result.note.slice(s.result.note.indexOf('。') + 1)
      : '';
  $('filter').value = '';
  $('judgment').value = s.result?.state || 'unknown';
  picks = s.result?.manual ? [...s.result.ids] : [];
  listChoices();
  $('manualDialog').showModal();
  $('filter').focus();
};
$('confirmEvidence').onclick = () => {
  const s = items[at];
  if (!s || !picks.length) return;
  snapshot();
  const note = '人工核对 · ' + labels[$('judgment').value] + ($('memo').value ? '。' + $('memo').value : '');
  s.result = { state: $('judgment').value, note, ids: [...picks], manual: true, fix: '' };
  s.kept = false;
  history('judge', s.text, s.text, s.result);
  $('manualDialog').close();
  storage();
  draw();
};

$('backDraft').onclick = () => {
  draft.scrollIntoView({ block: 'center' });
  revealSentence();
};
let initial = new URLSearchParams(location.search).get('paper') === 'materials' ? 'materials' : 'sleep';
try {
  const last = sessionStorage.getItem(key + 'last');
  if (
    performance.getEntriesByType('navigation')[0]?.type === 'reload' &&
    Array.from(select.options).some((o) => o.value === last)
  )
    initial = last;
} catch {
  /* A fresh visit opens the selected public example. */
}
await openDoc(initial);
