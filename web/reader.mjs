// PDF.js supplies both the rendered page and its text runs. Only a unique match
// on the cited physical page may create a highlight. Never guess a nearby page.
const asset = (name) => new URL('./import/pdfjs/' + name, import.meta.url).href;
let active, sheet;
function stylesheet() {
  if (!sheet) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('./reader.css', import.meta.url).href;
    sheet = new Promise((resolve, reject) => {
      link.onload = resolve;
      link.onerror = () => {
        sheet = undefined;
        reject(new Error('PDF 预览样式未加载'));
      };
    });
    document.head.append(link);
  }
  return sheet;
}

const canonical = (s) =>
  s
    .normalize('NFKC')
    .replace(/[\s\u00ad\u200b\ufeff]/gu, '')
    .replace(/[‘’]/gu, "'")
    .replace(/[“”]/gu, '"')
    .replace(/[‐‑]/gu, '-');

// Keep number signs, exponents, case, and punctuation. Only allow dehyphenation
// across an actual line break between letters, never inside numeric values.
export function locateQuote(items, text, links = []) {
  const exact = matchRuns(items, text);
  if (exact || !links.length) return exact;
  // In journal PDFs citation markers can interrupt a sentence. Omit only
  // small numeric runs anchored to an internal bibliography link. Never
  // suppress a digit because its size or baseline looks like a footnote.
  const refs = links.filter(
    (a) => typeof a.dest === 'string' && /^(c|bib|ref)\d+$/i.test(a.dest) && a.rect?.length === 4,
  );
  if (!refs.length) return null;
  const prose = items.filter((it) => {
    if (!it.str || it.height >= 8 || !/^\d+([,–-]\d+)*$/u.test(it.str.trim())) return true;
    const x = it.transform[4] + 0.5,
      y = it.transform[5] + 1;
    return !refs.some(({ rect: [x1, y1, x2, y2] }) => x1 <= x && x <= x2 && y1 <= y && y <= y2);
  });
  return matchRuns(prose, text);
}
function matchRuns(items, text) {
  const target = canonical(text);
  if ((target.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 4) return null;
  let source = '';
  const runs = [];
  for (const item of items) {
    const value = canonical(item.str || '');
    if (!value) {
      if (runs.length && item.hasEOL) runs.at(-1).lineEnd = true;
      continue;
    }
    runs.push({ item, lineEnd: item.hasEOL, begin: source.length, value });
    source += value;
    if (source.length > 600000) return null;
  }
  function unique(s) {
    const start = s.indexOf(target);
    if (start < 0) return null;
    if (s.indexOf(target, start + 1) >= 0) return null;
    return [start, start + target.length];
  }
  let range = unique(source);
  if (!range && !source.includes(target)) {
    source = '';
    for (const [i, run] of runs.entries()) {
      run.begin = source.length;
      if (run.lineEnd && /\p{L}-$/u.test(run.value) && /^\p{L}/u.test(runs[i + 1]?.value || '')) {
        run.value = run.value.slice(0, -1);
      }
      source += run.value;
    }
    range = unique(source);
  }
  if (!range) return null;
  const [first, last] = range;
  const found = [];
  for (const { item, begin, value } of runs) {
    if (begin >= last) break;
    if (begin + value.length <= first) continue;
    // Map normalized offsets back to UTF-16 boundaries, retaining ligatures.
    let index = 0,
      pos = begin,
      left,
      right;
    for (const ch of item.str) {
      const count = canonical(ch).length;
      if (count && pos < last && pos + count > first) {
        left ??= index;
        right = index + ch.length;
      }
      index += ch.length;
      pos += count;
    }
    if (left === undefined || right === undefined) return null;
    found.push({ item, left, right });
  }
  return found.length ? found : null;
}

// Table III uses grouped headers: loc_frame (2 columns), 3 descriptors
// (4 columns each), then se_atten (2). Resolve columns, HEA group and
// device from PDF text on each load. No pre-set values or painted coordinates.
export function tableCells(items, device) {
  if (!['A100', 'EPYC'].includes(device)) return null;
  const runs = items
    .filter((it) => it.str?.trim())
    .map((item) => ({
      item,
      word: item.str.trim(),
      cx: item.transform[4] + item.width / 2,
      y: item.transform[5],
    }));
  const find = (word) => runs.filter((run) => run.word === word);
  const [system] = find('HEA'),
    [head] = find('Hardware');
  if (
    !system ||
    !head ||
    find('TABLE III.').length !== 1 ||
    find('HEA').length !== 1 ||
    find('Hardware').length !== 1
  )
    return null;
  const asc = (a, b) => a.cx - b.cx;
  const units = runs.filter((r) => Math.abs(r.y - head.y) < 1 && /^FP(32|64)c?$/.test(r.word)).sort(asc);
  const groups = runs.filter((r) => r.y > head.y && /^(loc_frame|se_e2_a|se_atten)$/.test(r.word)).sort(asc);
  const spec = 'FP64 FP32 ' + 'FP64 FP32 FP64c FP32c '.repeat(3) + 'FP64 FP32';
  if (
    units.map((v) => v.word).join(' ') !== spec ||
    groups.map((v) => v.word).join(' ') !== 'loc_frame se_e2_a se_e2_a se_e2_a se_atten'
  )
    return null;
  const columns = [units[2], units[14]];
  if (
    ![1, 4].every((group, i) => groups[group].cx > columns[i].cx && groups[group].cx < units[i ? 15 : 5].cx)
  )
    return null;
  const members = runs
    .filter((r) => Math.abs(r.cx - head.cx) < 2 && Math.abs(r.y - system.y) < system.item.height * 2.7)
    .sort((a, b) => b.y - a.y);
  if (members.map((r) => r.word).join('|') !== 'EPYC|3080 Ti|V100|A100|MI250') return null;
  const row = members.find((r) => r.word === device);
  const cells = [];
  for (const c of columns) {
    const numbers = runs.filter(
      (r) => Math.abs(r.y - row.y) < 1 && Math.abs(r.cx - c.cx) < 2 && /^\d+(?:\.\d+)?$/.test(r.word),
    );
    if (numbers.length !== 1) return null;
    const { item } = numbers[0];
    cells.push({ item, left: 0, right: item.str.length });
  }
  return { cells, heading: groups[0].item, row: row.item };
}

function rectangles(lib, view, content, matches) {
  if (!matches) return [];
  const pen = document.createElement('canvas').getContext('2d');
  const boxes = [];
  for (const { item, left, right } of matches) {
    const [a, b, c, d, x, y] = lib.Util.transform(view.transform, item.transform);
    const font = content.styles[item.fontName];
    if (
      !font ||
      item.dir !== 'ltr' ||
      font.vertical ||
      a <= 0 ||
      Math.abs(b) > a * 0.02 ||
      Math.abs(c) > a * 0.02
    )
      return [];
    const height = Math.abs(d);
    const width = item.width * view.scale;
    if (!height || !width || !Number.isFinite(width + height + x + y)) return [];
    // PDF text can contain a whole line in one run. Measure the endpoints using
    // the proportional typeface and constrain the line width to the PDF metrics.
    let x1 = x,
      x2 = x + width;
    if (left > 0 || right < item.str.length) {
      const family = ['monospace', 'serif', 'sans-serif'].includes(font.fontFamily)
        ? font.fontFamily
        : 'serif';
      pen.font = '100px ' + family;
      const w = pen.measureText(item.str).width;
      if (!w) return [];
      x1 = x + (width * pen.measureText(item.str.slice(0, left)).width) / w;
      x2 = x + (width * pen.measureText(item.str.slice(0, right)).width) / w;
    }
    const top = y - height * 0.86;
    if (x1 < 0 || x2 > view.width + 1 || x1 >= x2 || top < 0 || y > view.height + 1) return [];
    const tail = boxes.at(-1);
    if (
      tail &&
      Math.abs(tail.y - top) < height * 0.18 &&
      x1 >= tail.x &&
      x1 - tail.x - tail.w < height * 0.5
    ) {
      tail.w = Math.max(tail.w, x2 - tail.x);
      tail.h = Math.max(tail.h, height * 1.08);
    } else boxes.push({ x: x1, y: top, w: x2 - x1, h: height * 1.08 });
  }
  return boxes;
}

const icons = {
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  less: 'M5 12h14',
  more: 'M5 12h14m-7-7v14',
  close: 'M6 6l12 12M6 18 18 6',
  external: 'M14 4h6v6m0-6L9 15m0-10H4v15h15v-5',
  locate: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M8 12h8',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[name]);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(path);
  return svg;
}
function element(kind, name, text) {
  const node = document.createElement(kind);
  if (name) node.className = 'cwp-' + name;
  if (text) node.textContent = text;
  return node;
}
function control(name, label, showText = false) {
  const node = element('button', name);
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  if (icons[name]) node.append(icon(name));
  if (showText) node.append(label);
  return node;
}
function build(title, text) {
  const dialog = element('dialog', 'reader');
  dialog.setAttribute('aria-label', 'PDF 原文核查');
  const heading = element('div', 'heading');
  const headingText = element('strong', 'title', title || '论文原文');
  headingText.title = headingText.textContent;
  const original = element('a', 'original', '打开 PDF');
  original.target = '_blank';
  original.rel = 'noopener noreferrer';
  original.append(icon('external'));
  const close = control('close', '关闭预览');
  close.autofocus = true;
  heading.append(headingText, original, close);

  const bar = element('div', 'bar');
  const pages = element('div', 'group');
  const prev = control('prev', '上一页'),
    next = control('next', '下一页');
  const number = element('span', 'page', '读取中');
  number.setAttribute('aria-live', 'polite');
  pages.append(prev, number, next);
  const zoom = element('div', 'group');
  const less = control('less', '缩小'),
    more = control('more', '放大'),
    fit = control('fit', '适合页宽');
  fit.textContent = '100%';
  zoom.append(less, fit, more);
  const locate = control('locate', '定位原句', true);
  bar.append(pages, locate, zoom);

  const scroll = element('div', 'scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', '论文页面，可滚动查看更多内容');
  const stage = element('div', 'stage');
  const status = element('div', 'status', '正在读取 PDF…');
  status.setAttribute('role', 'status');
  scroll.append(stage);
  const excerpt = element('div', 'excerpt');
  const quote = element('blockquote', 'quote', text);
  excerpt.append(quote);
  excerpt.hidden = !text;
  dialog.append(heading, bar, status, scroll, excerpt);
  for (const node of [prev, next, less, more, fit, locate]) node.disabled = true;
  return {
    dialog,
    original,
    close,
    scroll,
    stage,
    status,
    prev,
    next,
    less,
    more,
    fit,
    locate,
    number,
    quote,
    excerpt,
  };
}

export async function openReader({ url, page, text = '', title = '', tableRow }) {
  const link = new URL(url, document.baseURI);
  if (!['https:', 'http:', 'blob:'].includes(link.protocol) || link.origin !== location.origin)
    throw Error('仅可预览本站或本机导入的 PDF');
  link.hash = '';
  const cited = Number(page);
  if (!Number.isSafeInteger(cited) || cited < 1) throw Error('请先核对 PDF 页码');
  const table = cited === 17 && ['EPYC', 'A100'].includes(tableRow);
  const request = build(title, table ? '表 III · HEA · ' + tableRow + ' · FP64' : text);
  let tableTop = 0;
  if (active) active.close();
  const { dialog, original, close, scroll, stage, status, prev, next, less, more, fit, locate, number } =
    request;
  active = dialog;
  original.href = link.href + '#page=' + cited;
  const controller = new AbortController();
  let doc,
    lib,
    task,
    painting,
    sequence = 0,
    current = cited,
    zoom = 1,
    observer,
    resizeTimer,
    boxes = [],
    fitWidth;
  const expired = () => active !== dialog || !dialog.open;
  const cancel = () => {
    if (active === dialog) active = null;
    controller.abort();
    clearTimeout(resizeTimer);
    observer?.disconnect();
    painting?.cancel();
    task?.destroy().catch(() => {});
    dialog.remove();
  };
  close.onclick = () => dialog.close();
  dialog.addEventListener('close', cancel, { once: true });
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
      dialog.close();
  });
  const note = (msg = '') => {
    status.textContent = msg;
    status.hidden = !msg;
  };
  function controls() {
    number.textContent = current + ' / ' + doc.numPages;
    original.href = link.href + '#page=' + current;
    prev.disabled = current < 2;
    next.disabled = current >= doc.numPages;
    locate.disabled = current === cited && !boxes.length;
    const tag = boxes.length ? (table ? '定位表格' : '定位原句') : '回到引文页';
    locate.lastChild.textContent = tag;
    locate.setAttribute('aria-label', tag);
    locate.title = tag;
    fit.textContent = Math.round(zoom * 100) + '%';
    fit.disabled = false;
    less.disabled = zoom <= 0.75;
    more.disabled = zoom >= 3;
  }
  function center() {
    if (!boxes.length) {
      scroll.scrollTo({ top: 0, left: 0 });
      return;
    }
    const left = Math.min(...boxes.map((b) => b.x));
    const right = Math.max(...boxes.map((b) => b.x + b.w));
    const pageRect = stage.getBoundingClientRect(),
      scroller = scroll.getBoundingClientRect();
    const offsetX = pageRect.left - scroller.left + scroll.scrollLeft;
    const offsetY = pageRect.top - scroller.top + scroll.scrollTop;
    const x = right - left > scroll.clientWidth ? left - 14 : (left + right - scroll.clientWidth) / 2;
    const mid = (boxes[0].y + tableTop) / 2;
    const y = table
      ? Math.max(mid - scroll.clientHeight * 0.5, boxes[0].y + boxes[0].h + 18 - scroll.clientHeight)
      : boxes[0].y - scroll.clientHeight * 0.4;
    scroll.scrollTo({ left: table && zoom <= 1.1 ? 0 : offsetX + x, top: offsetY + y });
  }
  async function draw(to, { initial = false, reset = false } = {}) {
    const run = ++sequence;
    const outdated = () => expired() || run !== sequence;
    painting?.cancel();
    current = to;
    boxes = [];
    controls();
    stage.replaceChildren();
    stage.style.width = '';
    stage.style.height = '';
    note('正在渲染第 ' + to + ' 页…');
    try {
      const pdfPage = await doc.getPage(to);
      if (outdated()) return;
      const natural = pdfPage.getViewport({ scale: 1 });
      const shouldFind = to === cited && (table || text);
      const content = shouldFind ? await pdfPage.getTextContent().catch(() => null) : null;
      if (outdated()) return;
      const selected = content && table ? tableCells(content.items, tableRow) : null;
      let matches = table ? selected?.cells : content && locateQuote(content.items, text);
      if (content && !table && !matches) {
        const links = await pdfPage.getAnnotations({ intent: 'display' }).catch(() => []);
        if (outdated()) return;
        matches = locateQuote(content.items, text, links);
      }
      const originalBoxes = matches ? rectangles(lib, natural, content, matches) : [];
      fitWidth = Math.max(220, scroll.clientWidth - (scroll.clientWidth < 650 ? 14 : 32));
      if (reset) zoom = 1;
      if (initial && !table && originalBoxes.length && fitWidth < 650) {
        const area =
          Math.max(...originalBoxes.map((b) => b.x + b.w)) - Math.min(...originalBoxes.map((b) => b.x));
        zoom = Math.min(2, Math.max(1, Math.floor((10 * natural.width) / (area + 24)) / 10));
      }
      const scale = (fitWidth * zoom) / natural.width;
      const view = pdfPage.getViewport({ scale });
      if (!Number.isFinite(view.height) || view.height <= 0 || view.height > 26000)
        throw Error('PDF 页面尺寸异常');
      const dpr = Math.min(
        Math.max(window.devicePixelRatio, 1.7),
        Math.sqrt(11e6 / (view.width * view.height)),
        7600 / view.height,
      );
      const canvas = element('canvas', 'sheet');
      canvas.width = Math.floor(view.width * dpr);
      canvas.height = Math.floor(view.height * dpr);
      canvas.setAttribute('aria-label', '原文第 ' + current + ' 页');
      const context = canvas.getContext('2d', { alpha: false });
      painting = pdfPage.render({
        canvasContext: context,
        viewport: view,
        transform: [dpr, 0, 0, dpr, 0, 0],
        annotationMode: lib.AnnotationMode.DISABLE,
      });
      await painting.promise;
      if (outdated()) return;
      painting = null;
      stage.style.width = view.width + 'px';
      stage.style.height = view.height + 'px';
      stage.append(canvas);
      if (table && selected && originalBoxes.length === 2) {
        tableTop =
          lib.Util.transform(view.transform, selected.heading.transform)[5] - selected.heading.height * scale;
        const summary = element('div', 'dimensions', '表 III · HEA · ' + tableRow + ' · FP64');
        request.quote.className = 'cwp-values';
        request.quote.replaceChildren(summary);
        selected.cells.forEach(({ item }, i) => {
          const pair = element('span', 'pair');
          const field = i ? 'se_atten' : 'se_e2_a';
          pair.append(
            element('code', 'axis', field),
            ' ',
            element('strong', 'value', item.str.trim()),
            ' ms/step',
          );
          request.quote.append(pair);
        });
      }
      for (const rect of originalBoxes) {
        const { x, y, w, h } = rect;
        const box = { x: x * scale, y: y * scale, w: w * scale, h: h * scale };
        const layer = element('span', 'highlight');
        Object.assign(layer.style, {
          left: box.x + 'px',
          top: box.y + 'px',
          width: box.w + 'px',
          height: box.h + 'px',
        });
        if (table) {
          layer.classList.add('cwp-cell');
          layer.title =
            (boxes.length ? 'se_atten' : 'se_e2_a') +
            ' · ' +
            tableRow +
            ' · FP64 · ' +
            selected.cells[boxes.length].item.str.trim() +
            ' ms/step';
        }
        stage.append(layer);
        boxes.push(box);
      }
      controls();
      note(
        shouldFind && !boxes.length
          ? table
            ? '未能唯一定位数据格，请在表 III 的 HEA 组核对 FP64 列。'
            : '本页未能唯一定位原句，请对照下方摘录核实。'
          : '',
      );
      center();
    } catch {
      if (!outdated()) note('本页预览失败，请点“打开 PDF”查看原件。');
    }
  }

  prev.onclick = () => {
    if (current > 1) draw(current - 1);
  };
  next.onclick = () => {
    if (current < doc.numPages) draw(current + 1);
  };
  less.onclick = () => {
    zoom = Math.max(0.75, zoom - 0.25);
    draw(current);
  };
  more.onclick = () => {
    zoom = Math.min(3, zoom + 0.25);
    draw(current);
  };
  fit.onclick = () => draw(current, { reset: true });
  locate.onclick = () => {
    if (current !== cited) draw(cited, { initial: true });
    else center();
  };
  dialog.addEventListener('keydown', (e) => {
    if (!e.altKey && !e.metaKey && !e.ctrlKey) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        (e.key === 'ArrowLeft' ? prev : next).click();
      }
    }
  });
  await stylesheet();
  if (active !== dialog) return;
  document.body.append(dialog);
  dialog.showModal();
  try {
    lib = await import('./import/pdfjs/pdf.min.mjs');
    if (expired()) return;
    lib.GlobalWorkerOptions.workerSrc = asset('pdf.worker.min.mjs');
    const response = await fetch(link.href, {
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
    });
    if (!response.ok) throw Error('PDF 读取失败');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (expired()) return;
    if (bytes.length > 20 * 1024 * 1024) throw Error('文件过大');
    task = lib.getDocument({
      data: bytes,
      enableXfa: false,
      useWasm: false,
      disableWorkerRendering: true,
      cMapUrl: asset('cmaps/'),
      cMapPacked: true,
      standardFontDataUrl: asset('standard_fonts/'),
      verbosity: lib.VerbosityLevel.ERRORS,
    });
    doc = await task.promise;
    if (expired()) return;
    if (cited > doc.numPages) {
      note('引用页超出 PDF 页数，请核对文献版本。');
      number.textContent = '共 ' + doc.numPages + ' 页';
      return;
    }
    observer = new ResizeObserver(() => {
      const available = Math.max(220, scroll.clientWidth - (scroll.clientWidth < 650 ? 14 : 32));
      if (fitWidth === undefined || Math.abs(available - fitWidth) <= 1) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!expired()) draw(current, { initial: true, reset: true });
      }, 160);
    });
    observer.observe(scroll);
    await draw(cited, { initial: true });
  } catch {
    if (!expired()) {
      number.textContent = '第 ' + cited + ' 页';
      note('预览不可用，请点“打开 PDF”核对原文。');
    }
  }
}
