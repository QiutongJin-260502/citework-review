// Browser-only text extraction. PDF.js 6.5.438 and its asset licences are in ./pdfjs/.
const asset = name => new URL('./pdfjs/' + name, import.meta.url).href;
const MAX_FILE = 20 * 1024 * 1024;
const MAX_PAGES = 80;
const MAX_ITEMS = 120000;
const MAX_CHARS = 3000000;
const noText = '没有找到可提取的正文。扫描件请先做文字识别（OCR），再导入可搜索的 PDF。';
const tooComplex = '这份 PDF 的文本层过于复杂。请另存为较小的 PDF，或只导入需要核对的章节。';
class Notice extends Error {}

async function loadLibrary() {
  try {
    const lib = await import('./pdfjs/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = asset('pdf.worker.min.mjs');
    return lib;
  } catch {
    throw new Notice('未能加载本地 PDF 组件。请从网站打开本页，使用新版浏览器后重试。');
  }
}

const clean = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\ufeff]/g, '')
  .replace(/[\ufb00-\ufb06]/g, ch => ch.normalize('NFKC')).replace(/\s+/gu, ' ');
const east = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const letter = /\p{L}/u;
const endsSentence = /[。！？；.!?;:：][”’」"'）)\]]*$/u;
const compound = /(?:^|\s)(?:non|pre|post|self|well|multi|anti|cross|semi|mid|high|long|low|short|near|real|time|co|de|ex|single|double|one|two|three|four|first|second|third|day|open|inter|state|machine|deep|data|end|full|user|task|right|left|type|attention|large|fine|model|human|zero|few|wide|sleep|wake|light|dark|off|on)-$/i;
function spaceBetween(a, b) {
  if (!a || !b || /[\s(\[“‘「（【《/-]$/u.test(a) || /^[\s,.;:!?%）。，：、；！？）》」】’”\])]$/u.test(b[0])) return '';
  if (east.test(a.at(-1)) || east.test(b[0])) return '';
  return ' ';
}
function stitch(a, b, sameLine=false) {
  if (a.endsWith('\u00ad')) return a.slice(0,-1) + b;
  if (!sameLine && /[a-z]{2}-$/i.test(a) && /^[a-z]/.test(b) && !compound.test(a)) return a.slice(0,-1) + b;
  return a + spaceBetween(a,b) + b;
}

// Keep physical text runs in file order. Do not merge side-by-side columns
// that happen to share a baseline, even when a generated blank separates them.
function rowsFrom(items, view, lib) {
  const rows = [];
  let row, blank = false;
  function finish() {
    if (row) {
      row.text = row.text.trim();
      if (row.text) rows.push(row);
    }
    row = null;
    blank = false;
  }
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const str = clean(it.str);
    if (!str.trim()) {
      if (it.hasEOL) finish();
      else if (str) blank = true;
      continue;
    }
    const [a,b,,,x,y] = lib.Util.transform(view.transform, it.transform);
    const h = Math.max(1,it.height || Math.hypot(a,b) || 9);
    const rtl = it.dir === 'rtl';
    const gap = row ? x-row.end : 0;
    const dy = row ? y-row.y : 0;
    const size = row ? Math.max(row.h,h) : h;
    const raises = row && h < row.h*.87 && dy < -.16*row.h && dy > -.66*row.h;
    if (row && ((!raises && Math.abs(dy) > size*.56) ||
        (!rtl && gap < -size*.9) || gap > size*1.58)) finish();
    if (!row) {
      row = {x,y,h,end:x+it.width,text:str.trimStart()};
    } else {
      let value = str;
      if (raises && /^[+−\-\d]+$/.test(str) &&
          /(?:\d|⁻|⁺|[⁰¹²³⁴⁵⁶⁷⁸⁹])$/u.test(row.text)) {
        value = str.replace(/[+−\-\d]/g, c => /[−-]/.test(c) ? '⁻' : c === '+' ? '⁺' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]);
      }
      if (blank || gap > .12*size) row.text += spaceBetween(row.text,value);
      row.text += value;
      row.end = Math.max(row.end,x+it.width);
      row.x = Math.min(row.x,x);
      if (h > row.h) { row.h=h; row.y=y; }
    }
    blank = false;
    if (it.hasEOL) finish();
  }
  finish();
  return rows;
}

// Restore reading order only when there are repeated prose lines on both
// sides of a central gutter. Blocks with full-width lines keep their layout.
function readingOrder(rows,width) {
  const center = width/2;
  const kind = r => r.end < center+1 ? -1 : r.x > center-1 ? 1 : 0;
  const runs = rows.filter(r => r.end-r.x > width*.26 && r.text.length > 18);
  const left = runs.filter(r=>kind(r)<0), right = runs.filter(r=>kind(r)>0);
  if (left.length < 3 || right.length < 3) return rows;
  const y0 = Math.max(Math.min(...left.map(r=>r.y-r.h)),Math.min(...right.map(r=>r.y-r.h)));
  const y1 = Math.min(Math.max(...left.map(r=>r.y+r.h)),Math.max(...right.map(r=>r.y+r.h)));
  if (y1 <= y0) return rows;
  let crossings=0, prev=0;
  for (const r of runs) {
    const k=kind(r);
    if (!k || r.y<y0 || r.y>y1) continue;
    if (k!==prev && prev) crossings++;
    prev=k;
  }
  if (crossings<3) return rows;
  const out=[], halves=[[],[]];
  const flush=()=>{
    for (const group of halves) {
      for (const row of group) out.push(row);
      group.length=0;
    }
  };
  for (const r of rows.slice().sort((a,b)=>a.y-b.y || a.x-b.x)) {
    const k=kind(r);
    if (!k || r.y < y0 || r.y>y1) { flush(); out.push(r); }
    else halves[k<0?0:1].push(r);
  }
  flush();
  return out;
}

function marginKey(r,height) {
  if (r.text.length>115 || (r.y>height*.08 && r.y<height*.92)) return null;
  return (r.y>height*.5?'bottom/':'top/') + r.text.replace(/\d+/g,'#').replace(/\s+/g,' ').toLowerCase();
}
function toPages(raw) {
  const freq=new Map();
  for (const pg of raw) {
    const keys=new Set(pg.rows.map(r=>marginKey(r,pg.height)).filter(Boolean));
    for (const key of keys) freq.set(key,(freq.get(key)||0)+1);
  }
  return raw.map(({page,width,height,rows})=>{
    const kept=rows.filter(r=>(freq.get(marginKey(r,height))||0)<Math.max(3,Math.ceil(raw.length*.55)));
    let prev, str='';
    const parts=[];
    for (const r of readingOrder(kept,width)) {
      if (prev) {
        const dy=r.y-prev.y, dx=r.x-prev.x, size=Math.max(r.h,prev.h,1);
        const reset=dy < -size*.56;
        const end=endsSentence.test(prev.text);
        const sameLine=Math.abs(dy)<size*.45 && r.x>=prev.end;
        const column=reset && r.x>prev.x+width*.26 && r.y<height*.78 && prev.y>height*.5;
        const continues=column && !end && (/^[a-z]/.test(r.text) || /[-,\u00ad]$/.test(prev.text));
        const boundary=((reset && !continues) || dy>size*1.58 ||
          (sameLine && r.x-prev.end > size*4) ||
          (end && dx>size*.75 && !sameLine) ||
          (dy>size*.52 && Math.min(r.h,prev.h)<size*.78) ||
          (str.length>1750 && end));
        if (boundary) { parts.push(str); str=r.text; }
        else str=stitch(str,r.text,sameLine);
      } else str=r.text;
      prev=r;
    }
    if (str) parts.push(str);
    return {page,text:parts.join('\n\n').replace(/\u00ad/g,'').replace(/[ \t]+/g,' ').trim()};
  });
}

/** Read a local File/Blob into physical PDF pages. Empty individual pages
 * remain in the result so citations never shift when a scan is interleaved.
 * progress(completedPageCount, totalPageCount) is called once per page. */
export async function readPDF(file, progress) {
  if (!file || !Number.isFinite(file.size) || typeof file.arrayBuffer !== 'function') throw new Notice('请先选择一份本地 PDF 文件。');
  if (!file.size) throw new Notice('文件为空，请重新选择 PDF。');
  if (file.size>MAX_FILE) throw new Notice('文件超过 20 MB，请压缩 PDF 或只导入需要的章节。');
  let bytes;
  try { bytes=new Uint8Array(await file.arrayBuffer()); }
  catch { throw new Notice('读取本地文件失败。请确认文件仍然可用，再重新选择。'); }
  if (bytes.length>MAX_FILE) throw new Notice('文件超过 20 MB，请压缩 PDF 后重试。');
  if (!new TextDecoder('latin1').decode(bytes.subarray(0,1024)).includes('%PDF-')) {
    throw new Notice('这份文件没有有效的 PDF 文件头。请检查格式后重新选择。');
  }
  const lib=await loadLibrary();
  let task;
  const raw=[];
  try {
    task=lib.getDocument({
      data:bytes, disableRange:true, disableStream:true, disableAutoFetch:true,
      enableXfa:false, disableFontFace:true, useSystemFonts:false,
      useWasm:false, disableWorkerRendering:true,
      cMapUrl:asset('cmaps/'), cMapPacked:true, standardFontDataUrl:asset('standard_fonts/'),
      verbosity:lib.VerbosityLevel.ERRORS
    });
    const doc=await task.promise;
    if (!doc.numPages) throw new Notice('这份 PDF 没有可读取的页面。');
    if (doc.numPages>MAX_PAGES) throw new Notice('这份 PDF 共 '+doc.numPages+' 页，超过 80 页。请拆分后再导入。');
    let count=0;
    for (let page=1;page<=doc.numPages;page++) {
      const pg=await doc.getPage(page);
      try {
        const view=pg.getViewport({scale:1});
        const reader=pg.streamTextContent().getReader();
        const items=[];
        try {
          while (true) {
            const {value,done}=await reader.read();
            if (done) break;
            for (const it of value.items) {
              count+=(it.str?.length||0)+1;
              if (count>MAX_CHARS || items.length>=MAX_ITEMS) throw new Notice(tooComplex);
              items.push(it);
            }
          }
        } catch (e) {
          await reader.cancel().catch(()=>{});
          throw e;
        } finally { reader.releaseLock(); }
        raw.push({page,width:view.width,height:view.height,rows:rowsFrom(items,view,lib)});
      } finally { pg.cleanup(); }
      if (typeof progress==='function') progress(page,doc.numPages);
    }
    const pages=toPages(raw);
    if (!pages.some(p=>letter.test(p.text))) throw new Notice(noText);
    return pages;
  } catch (err) {
    if (err instanceof Notice) throw err;
    if (err?.name==='PasswordException') throw new Notice('这份 PDF 需要密码。请改用你有权阅读且无需密码的版本。');
    if (/worker|dynamically imported module/i.test(err?.message||'')) {
      throw new Notice('PDF 解析组件未能启动。请检查本地组件是否齐全，并从网站重新打开本页。');
    }
    throw new Notice('无法解析这份 PDF。文件可能已损坏，或使用了不支持的格式，请重新导出后再试。');
  } finally {
    if (task) await task.destroy().catch(()=>{});
  }
}
