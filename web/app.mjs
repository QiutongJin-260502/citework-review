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
import { seeds } from './examples.mjs';
import { records } from './records.mjs';
let selectedPart = 'risk',
  pinned = 0,
  visibleEvidence = null;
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
const undoByDoc = new Map();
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
    layer.append(doc.draft.slice(offset, s.from));
    const r = s.result,
      chosen = i === at;
    const row = el('span', 'row' + (chosen ? ' current' : ''));
    if (r?.risk && !s.partial) {
      const spans = [{ ...r.risk, k: 'issue', on: selectedPart !== 'valid' }];
      if (r.valid) spans.push({ ...r.valid, k: 'ok', on: selectedPart === 'valid' });
      let start = 0;
      for (const x of spans.sort((a, b) => a.from - b.from)) {
        row.append(
          s.text.slice(start, x.from),
          el('span', x.k + (chosen && x.on ? ' active' : ''), s.text.slice(x.from, x.to)),
        );
        start = x.to;
      }
      row.append(s.text.slice(start));
    } else row.append(el('span', state(s) + (chosen ? ' active' : ''), s.text));
    layer.append(row);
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
  doc.history.push({
    kind,
    before,
    after,
    note: r?.note || '',
    ids: r?.ids || [],
    risk: r?.risk?.text,
    valid: r?.valid?.text,
    proof: r?.proof,
    scope: r?.scope,
  });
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
async function openPage(p) {
  try {
    const url = sourceUrl,
      title = paper.title;
    const { openReader } = await import('./reader.mjs');
    await openReader({ url, title, page: p.page, text: p.text, tableRow: p.table?.hw });
  } catch {
    notify('原页预览加载失败，可用全文 PDF 对照。');
  }
}
function quote(p, preview = false, container = $('evidence'), limit = false) {
  if (!p) return;
  const loc = el('div', 'loc'),
    label = p.table ? '表 III · HEA' : preview ? '原文节选' : limit ? '证据边界' : '原文依据';
  const position = p.page ? '第 ' + p.page + ' 页' : '第 ' + p.paragraph + ' 段';
  loc.append(el('span', '', label + ' · ' + position));
  if (sourceUrl && p.page) {
    const view = el('button', 'flat viewpage', p.table ? '查看两格 FP64' : '查看原页');
    view.prepend(icon('book'));
    view.onclick = () => openPage(p);
    loc.append(view);
  }
  const box = el('div', 'quotation' + (limit ? ' limit' : ''));
  if (p.table) {
    const table = el('table', 'bench'),
      head = el('thead'),
      hr = el('tr'),
      body = el('tbody');
    for (const label of ['设备', 'se_e2_a', 'se_atten']) hr.append(el('th', '', label));
    head.append(hr);
    for (const row of passages.filter((x) => x.table)) {
      const { hw, a, b } = row.table,
        tr = el('tr', row.id === p.id ? 'selected' : '');
      const name = el('button', 'row-name', hw);
      name.title = '在原表中定位这两格';
      name.onclick = () => openPage(row);
      const label = el('th');
      label.append(name);
      tr.append(label, el('td', '', a), el('td', '', b));
      body.append(tr);
    }
    table.append(head, body);
    box.append(
      el('p', 'caption', 'FP64 训练耗时 · 毫秒 / 步，越低越快'),
      table,
      el('p', 'tablenote', '节选自表 III，未压缩模型。EPYC 使用 128 个核心。'),
    );
  } else {
    const q = el('blockquote'),
      lines = p.context,
      idx = p.offset;
    if (lines.join(' ').length <= 560) {
      lines.forEach((line, i) => {
        if (i) q.append(' ');
        q.append(!preview && i === idx ? el('mark', '', line) : line);
      });
    } else {
      q.append(preview ? p.text : el('mark', '', p.text));
      const more = el('details');
      more.append(el('summary', '', '查看上下文'), el('p', 'caption', lines.join(' ')));
      box.append(more);
    }
    box.prepend(q);
  }
  container.append(loc, box);
  if (p.caution) {
    const hint = el('p', 'caption', p.caution.message + ' ');
    if (sourceUrl) hint.append(link(sourceUrl + '#page=' + p.caution.page, '对照原页'));
    container.append(hint);
  }
}
function copySource(p) {
  const ref = [
    paper.authors,
    paper.year,
    paper.title,
    p.page ? 'p. ' + p.page : '第 ' + p.paragraph + ' 段',
    paper.doi ? 'https://doi.org/' + paper.doi : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return p.text + '\n' + ref;
}
$('copyQuote').onclick = async () => {
  if (!visibleEvidence) return;
  try {
    await navigator.clipboard.writeText(copySource(visibleEvidence));
    notify('已复制原文和出处');
  } catch {
    notify('无法访问剪贴板，请选中原文复制。');
  }
};
$('pin').onclick = () => {
  if (pinned) {
    pinned = 0;
    draw();
    notify('已恢复整篇文献核对');
    return;
  }
  if (!visibleEvidence) return;
  pinned = visibleEvidence.paragraph;
  draw();
  notify('已锁定。解除前只用该段核对当前句。');
};
function reveal(p, preview = false, limit = false) {
  visibleEvidence = p;
  $('copyQuote').hidden = !p;
  $('pin').hidden = (!p || !!p.table) && !pinned;
  $('pin').textContent = pinned ? '解除段落锁定' : '锁定本段';
  $('pin').title = '锁定后只把该段作为证据核对当前句';
  if (p) quote(p, preview, $('evidence'), limit);
}
function pinnedPassage() {
  return pinned ? passages.find((p) => p.paragraph === pinned) : null;
}
function revised(s) {
  const fix = s?.result?.fix;
  if (!fix || s.partial || s.kept || s.result.state !== 'issue') return '';
  if (s.result.patch && s.result.risk) {
    const { from, to, text } = s.result.risk;
    if (s.text.slice(from, to) !== text || fix !== s.text.slice(0, from) + s.result.patch + s.text.slice(to))
      return '';
    return fix;
  }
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
    line = $('paint').querySelector('.current');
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
  selectedPart = 'risk';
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
  if (!items[at]?.result?.valid) selectedPart = 'risk';
  paint();
  const desktop = window.matchMedia('(min-width:961px)').matches;
  const target = desktop ? $('toolsLeft') : $('toolsRight');
  if ($('editing').parentElement !== target) target.append($('editing'));
  $('demoTabs').hidden = !seeds[active] || !!select.querySelector('option[value^="draft-"]');
  $('switch').classList.toggle('minimal', !$('demoTabs').hidden);
  for (const button of $('demoTabs').children)
    button.setAttribute('aria-pressed', String(button.dataset.demo === active));
  $('jumpEvidence').hidden = true;
  $('facets').hidden = true;
  $('facets').replaceChildren();
  $('trail').hidden = true;
  visibleEvidence = null;
  $('copyQuote').hidden = true;
  $('pin').hidden = !pinned;
  $('pin').textContent = pinned ? '解除段落锁定' : '锁定本段';
  $('pin').disabled = !!busy;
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
  $('reset').disabled =
    !!isSample() &&
    items.every((s) => s.result?.archived) &&
    !doc.history.length &&
    doc.title === seeds[active].title;
  $('check').disabled = !items.length;
  const complete = checked === items.length && checked;

  $('one').hidden = !!pinned || items.length <= 1 || !!busy || (isSample() && !current?.result?.manual);
  $('one').textContent = '只核对本句';
  $('check').querySelector('span').textContent = busy
    ? '停止核对'
    : pinned
      ? '用锁定段落核对本句'
      : complete
        ? items.length > MAX_CLAIMS
          ? '重查本句'
          : '在线重新核对'
        : items.length > MAX_CLAIMS
          ? '核对下一批'
          : '在线核对';
  $('mode').textContent = pinned
    ? '已锁定第 ' + (pinnedPassage()?.page ? pinnedPassage().page + ' 页选段' : pinned + ' 段')
    : r?.archived
      ? '示例核对记录'
      : checked
        ? '已核对 ' + checked + ' / ' + items.length + ' 句'
        : '待核对';
  $('tip').textContent = busy
    ? '核对中…'
    : isSample()
      ? '点句子看依据，也可直接改写'
      : desktop
        ? 'Ctrl + Enter 核对本句'
        : '点正文直接改写';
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
  $('hint').hidden = true;
  $('progress').hidden = !checked || items.length === 1;
  $('progress').classList.toggle('compact', items.length <= 3);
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
    if (pinned) reveal(pinnedPassage(), true);
    else if (r?.ids?.length) quote(passages[r.ids[0] - 1], true);
    return;
  }
  if (!r) {
    const prior =
      (editSession && editSession.index === at ? editSession.r : null) ||
      doc.history.findLast((h) => h.after === current?.text && h.before !== h.after);
    const oldEvidence = prior?.ids?.length ? passages[prior.ids[0] - 1] : null;
    const target =
      pinnedPassage() ||
      passages.find((p) => p.paragraph === (seeds[doc.source]?.preview || 1)) ||
      passages[0];
    if (error) live.append(el('p', 'reason', '本次核对未完成，请重试。'));
    if (!isSample())
      live.append(
        el(
          'p',
          'caption',
          current
            ? oldEvidence
              ? '新句尚未核对，修改前的依据仍可查阅。'
              : '本句尚未核对。'
            : '填写正文后开始核对。',
        ),
      );
    if (pinned) reveal(target, true);
    else if (oldEvidence) {
      reveal(oldEvidence, true);
      $('evidence').querySelector('.loc span').textContent =
        '修改前依据 · ' +
        (oldEvidence.page ? '第 ' + oldEvidence.page + ' 页' : '第 ' + oldEvidence.paragraph + ' 段');
      $('jumpEvidence').hidden = false;
      $('jumpEvidence').textContent = '查看修改前的依据';
    } else if (isSample()) reveal(target, true);
    else if (current) live.append(el('p', 'caption', '也可在原文中查找并手选依据。'));
    showChange(current);
    return;
  }
  const goodPart = !!r.valid && selectedPart === 'valid' && !current.partial;
  const kind = goodPart ? 'ok' : state(current);
  const status = el('div', 'status ' + kind);
  const verdict = r.manual
    ? '人工核对 · ' + labels[kind]
    : current.partial
      ? '引文范围需复核'
      : goodPart
        ? '这一部分有依据'
        : r.kind === 'overreach'
          ? '原文不支持这一推断'
          : r.kind === 'conflict'
            ? '与原文不符'
            : r.kind === 'missing'
              ? '未找到直接依据'
              : labels[kind];
  status.append(icon(kind), verdict);
  live.append(status);
  if (r.audited) live.append(el('p', 'scope', '两次模型核对结果一致，仍请核实原文。'));
  if (r.scope) {
    const page = paper.sections[r.scope - 1]?.page;
    live.append(el('p', 'scope', page ? '仅依据第 ' + page + ' 页的选段核对' : '仅依据第 ' + r.scope + ' 段核对'));
  }
  if (r.valid && r.risk && !current.partial) {
    $('facets').hidden = false;
    for (const [k, title] of [
      ['valid', '可保留'],
      ['risk', '需修改'],
    ]) {
      const b = el('button', 'part ' + k, title);
      b.setAttribute('aria-pressed', String(selectedPart === k));
      b.title = r[k].text;
      b.onclick = () => {
        selectedPart = k;
        draw();
      };
      $('facets').append(b);
    }
  }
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
  if (goodPart) live.append(el('p', 'reason', r.valid.text));
  else if (r.note && (!r.manual || r.note.includes('。')))
    live.append(el('p', 'reason', r.manual ? r.note.slice(r.note.indexOf('。') + 1) : r.note));
  const ids = goodPart ? r.proof : r.ids;
  const first = passages[ids[0] - 1];
  if (first) {
    reveal(first, false, kind === 'issue');
    $('jumpEvidence').hidden = false;
    $('jumpEvidence').textContent =
      (goodPart ? '可保留' : r.risk ? '需修改' : short[kind]) +
      ' · 查看' +
      (first.page ? '第 ' + first.page + ' 页' : '第 ' + first.paragraph + ' 段') +
      '依据';
  }
  if (ids.length > 1) {
    const details = el('details', 'extra');
    details.append(
      el(
        'summary',
        '',
        '补充依据 · ' +
          ids
            .slice(1)
            .map((id) =>
              passages[id - 1]?.page
                ? '第 ' + passages[id - 1].page + ' 页'
                : '第 ' + passages[id - 1]?.paragraph + ' 段',
            )
            .filter((v, i, l) => l.indexOf(v) === i)
            .join('、'),
      ),
    );
    for (const id of ids.slice(1)) quote(passages[id - 1], false, details);
    $('evidence').append(details);
  }
  showChange(current);
  const proposal = goodPart ? '' : revised(current);
  if (proposal) {
    $('fixHead').textContent =
      r.patch && r.risk.text.length + 4 < current.text.length ? '只修改划出的部分' : '建议改写';
    $('removed').textContent = r.risk?.text || '';
    $('removed').hidden = !r.patch;
    $('proposal').textContent = r.patch || proposal;
    $('apply').textContent = r.patch ? '采用修改' : '替换本句';
    $('revise').hidden = false;
  } else if (current.kept) {
    $('under').textContent = '已保留原句，核对记录仍会注明原文限制。';
    $('under').hidden = false;
  } else if (goodPart) {
    const action = el('button', 'sub', '查看需修改的部分');
    action.onclick = () => {
      selectedPart = 'risk';
      draw();
    };
    $('under').replaceChildren(action);
    $('under').hidden = false;
  } else if (r.state !== 'ok' && !current.other) {
    const keep = el('button', 'flat', '保留原句并记录');
    keep.onclick = keepCurrent;
    $('under').replaceChildren(keep);
    $('under').hidden = false;
  }
}

function showChange(s) {
  if (!s) return;
  const h = doc.history.findLast((x) => x.after === s.text && x.before !== x.after && x.before);
  if (!h) return;
  $('trail').hidden = false;
  const details = el('details', 'history');
  details.append(
    el('summary', '', s.result ? '查看修改前后' : '已修改 · 新句尚未核对'),
    el('p', 'was', h.before),
    el('p', 'now', h.after),
  );
  if (h.note) details.append(el('p', 'caption', h.note));
  $('trail').replaceChildren(details);
  if (!s.result)
    $('check').querySelector('span').textContent = pinned
      ? '用锁定段落核对本句'
      : items.length === 1
        ? '复核修改后的句子'
        : '在线核对';
}
async function run(only = false, viaClick = false) {
  only = !!pinned || only;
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
      '本次和此稿后续的在线核对会将所选正文、前一句和文献文本发给 Kilo 及模型供应商，内容可能用于训练。确认只使用公开材料？',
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
  const start = Date.now();
  const ticker = setInterval(() => {
    const seconds = Math.floor((Date.now() - start) / 1000);
    const line = $('live').querySelector('.loading');
    if (line && busy === controller)
      line.replaceChildren(icon('inspect'), '正在核对 ' + batch.length + ' 句 · ' + seconds + ' 秒');
  }, 1000);
  const timeout = setTimeout(() => controller.abort('timeout'), 100000);
  try {
    const response = await review(
      paper,
      pinned ? passages.filter((p) => p.paragraph === pinned) : passages,
      batch.map((item) => item.text),
      controller.signal,
      isSample() && active !== 'materials' ? seeds[active].preview : 0,
      batch.map((item) => (only && items.indexOf(item) > 0 ? items[items.indexOf(item) - 1].text : '')),
    );
    if (busy !== controller) return;
    doc.model = response.model;
    batch.forEach((s, i) => {
      if (response.results[i]) {
        s.result = {
          ...response.results[i],
          scope: pinned || undefined,
          model: response.model,
          auditModel: response.auditModel,
        };
        selectedPart = 'risk';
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
    clearInterval(ticker);
    if (busy === controller) {
      busy = null;
      draw();
      revealSentence();
      if (innerWidth <= 960 && !error) {
        draft.blur();
        $('live').scrollIntoView({ block: 'start' });
      }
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
$('write').onclick = () => {
  const s = items[at],
    part = s?.result?.risk;
  if (!s) return;
  draft.focus();
  draft.setSelectionRange(s.from + (part?.from || 0), s.from + (part?.to || s.text.length));
  revealSentence();
};
$('apply').onclick = () => {
  const s = items[at],
    replacement = revised(s);
  if (!replacement) return;
  snapshot();
  history('replace', s.text, replacement, s.result);
  draft.value = doc.draft = doc.draft.slice(0, s.from) + replacement + doc.draft.slice(s.to);
  parse();
  at = cursor(s.from);
  selectedPart = 'risk';
  storage();
  draw();
  revealSentence();
  notify('已应用修改，可以撤销。');
  if (innerWidth <= 960) draft.scrollIntoView({ block: 'center' });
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
draft.addEventListener('beforeinput', () => {
  if (!items.length) return;
  const i = cursor(draft.selectionStart);
  if (i !== at && draft.selectionStart !== draft.selectionEnd) {
    stopEdit();
    at = i;
  }
});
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
function syncSelection() {
  if (!items.length || draft.selectionStart !== draft.selectionEnd) return;
  const i = cursor(draft.selectionStart);
  const part = items[i].result?.valid,
    where = draft.selectionStart - items[i].from;
  const nextPart = part && where >= part.from && where <= part.to ? 'valid' : 'risk';
  if (i !== at) stopEdit();
  at = i;
  selectedPart = nextPart;
  draw();
}
draft.addEventListener('click', syncSelection);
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
  if (/^(Home|End|ArrowLeft|ArrowRight|ArrowUp|ArrowDown|PageUp|PageDown)$/.test(e.key)) syncSelection();
};
title.oninput = () => {
  doc.title = title.value;
  $('reset').disabled = false;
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
const previousMaterials =
  '在这次基准测试中，带类型嵌入的注意力模型在 GPU 上训练更快[1]。\n这种训练速度优势在 CPU 上也成立[1]。';
async function openDoc(id, fresh) {
  resetBusy();
  const nonce = ++loading;
  let next = fresh || load(id);
  if (!next && seeds[id])
    next = { ...seeds[id], items: [], history: [], model: '', indexVersion: 2, init: true };
  if (
    id === 'materials' &&
    next &&
    !next.indexVersion &&
    !next.history?.length &&
    next.draft === previousMaterials &&
    next.title === '不同硬件上的模型训练速度' &&
    !next.items?.some((s) => s.result?.manual)
  )
    next = { ...seeds[id], items: [], history: [], model: '', indexVersion: 2, init: true };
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
  pinned = 0;
  selectedPart = 'risk';
  passages = indexPaper(paper);
  if (!doc.indexVersion) {
    const previous = indexPaper(paper, true);
    const remap = (ids) =>
      Array.from(
        new Set(
          (ids || [])
            .map((id) => {
              const old = previous[id - 1];
              return old
                ? passages.find((p) => p.paragraph === old.paragraph && p.text.includes(old.text))?.id
                : null;
            })
            .filter(Boolean),
        ),
      );
    for (const h of doc.history) h.ids = remap(h.ids);
    for (const s of doc.items)
      if (s.result) {
        const ids = remap(s.result.ids);
        if (s.result.ids.length && ids.length !== s.result.ids.length) s.result = null;
        else s.result.ids = ids;
      }
    doc.indexVersion = 2;
  }
  sourceUrl = doc.source === 'own' ? pdfURLs.get(id) || '' : './papers/' + doc.source + '.pdf';
  if (!Array.from(select.options).some((o) => o.value === id)) select.add(new Option(doc.title, id));
  select.value = id;
  title.value = doc.title;
  draft.value = doc.draft;
  at = 0;
  if (fresh) undoByDoc.delete(id);
  undoList = undoByDoc.get(id) || [];
  undoByDoc.set(id, undoList);
  parse();
  if (doc.init && records[id]?.draft === doc.draft && doc.source === records[id].source) {
    const record = records[id];
    if (
      record.results.length === items.length &&
      record.results.every((r) => r?.ids.every((n) => passages[n - 1]))
    ) {
      doc.model = record.model;
      items.forEach((s, i) => {
        s.result = { ...structuredClone(record.results[i]), archived: true, model: record.model };
      });
    }
  }
  delete doc.init;
  const issue = items.findIndex((s) => s.result?.state === 'issue' && !s.kept);
  if (issue >= 0) at = issue;
  ref();
  storage();
  draw();
  draft.parentElement.scrollTop = 0;
}
select.onchange = () => openDoc(select.value);
for (const b of $('demoTabs').children) b.onclick = () => openDoc(b.dataset.demo);
window.matchMedia('(min-width:961px)').addEventListener('change', () => {
  if (doc) draw();
});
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
    openDoc(active, { ...seeds[active], history: [], items: [], model: '', init: true, indexVersion: 2 }),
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
  '在线模型会阅读文献文本和待查结论，返回判断及原句编号。涉及数字时可能再向同一服务独立核验。文字证据取自论文，表 III 为人工转录，重要数据请回看原页。服务有请求限额，短时间内请优先使用整段核对。';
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

$('jumpEvidence').onclick = () => {
  draft.blur();
  $('live').scrollIntoView({ block: 'start' });
};
$('backDraft').onclick = () => {
  draft.scrollIntoView({ block: 'center' });
  revealSentence();
};
const entry = new URLSearchParams(location.search).get('paper');
let initial = ['materials', 'mixed'].includes(entry) ? entry : 'sleep';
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
