'use strict';
// PDF page tools: merging PDFs and pictures into one PDF, and the page organiser (reorder, rotate, remove,
// extract, split) shown over a PDF tab. Uses the vendored pdf-lib (PdfLibs in pdfview.js).

// Lets the person pick files; resolves to refs ({ name, file } or { name, path } in the desktop apps).
function pickRefs({ accept = '', multiple = true } = {}) {
  return new Promise(res => {
    if (native) return nativeCall('pickFiles', { kind: '' }).then(f => res(f || [])).catch(() => res([]));
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept, multiple });
    inp.onchange = () => res([...inp.files].map(f => ({ name: f.name, file: f })));
    inp.oncancel = () => res([]);
    inp.click();
  });
}
const PDF_PICTURES = 'png jpg jpeg gif webp bmp avif svg'.split(' ');
const isPdfName = n => extOf(n) === 'pdf';
const isPictureName = n => PDF_PICTURES.includes(extOf(n));

// Adds one page holding a picture to a pdf-lib document.
// size: 'a4' | 'letter' (turned to suit the picture) | 'picture' (page the size of the picture); margin in points.
const PAGE_SIZES = { a4: [595, 842], letter: [612, 792] };
async function addPicturePage(PL, out, bytes, name, { size = 'a4', margin = 24 } = {}) {
  const e = extOf(name);
  let img;
  if (e === 'jpg' || e === 'jpeg') img = await out.embedJpg(bytes);
  else if (e === 'png') img = await out.embedPng(bytes);
  else { // anything else the browser can draw → PNG
    const url = URL.createObjectURL(new Blob([bytes], { type: MEDIA_MIME[e] || '' }));
    try {
      const pic = await loadImage(url);
      const c = newCanvas(pic.naturalWidth || 1000, pic.naturalHeight || 1000);
      c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
      img = await out.embedPng(base64ToBytes(c.toDataURL('image/png').split(',')[1]));
    } finally { URL.revokeObjectURL(url); }
  }
  if (size === 'picture') { // 96 dpi pictures → points, at most 200 inches a side (PDF limit)
    const k = Math.min(0.75, 14400 / Math.max(img.width, img.height));
    const W = img.width * k + 2 * margin, H = img.height * k + 2 * margin;
    out.addPage([W, H]).drawImage(img, { x: margin, y: margin, width: img.width * k, height: img.height * k });
    return;
  }
  const [w, h] = PAGE_SIZES[size] || PAGE_SIZES.a4, land = img.width > img.height;
  const W = land ? h : w, H = land ? w : h;
  const k = Math.min((W - 2 * margin) / img.width, (H - 2 * margin) / img.height, 1.5);
  out.addPage([W, H]).drawImage(img, { x: (W - img.width * k) / 2, y: (H - img.height * k) / 2, width: img.width * k, height: img.height * k });
}
// PDFs and pictures → one PDF (Uint8Array). Items are refs, optionally with their bytes already read.
async function combineToPdf(refs, onProgress = () => {}, picture = {}) {
  const PL = await PdfLibs.write();
  const out = await PL.PDFDocument.create();
  for (const [i, ref] of refs.entries()) {
    onProgress(i, ref);
    const bytes = ref.bytes || await readBytes(ref);
    if (isPdfName(ref.name)) {
      let doc;
      try { doc = await PL.PDFDocument.load(bytes, { updateMetadata: false }); }
      catch (e) { throw new Error(`${ref.name}: ${/encrypt/i.test(e.message) ? 'it is locked with a password' : e.message}`); }
      for (const p of await out.copyPages(doc, doc.getPageIndices())) out.addPage(p);
    } else if (isPictureName(ref.name)) await addPicturePage(PL, out, bytes, ref.name, picture);
  }
  return out.save();
}
async function openPdfBytes(name, bytes, { background = false, dirty = true } = {}) {
  const t = addTab('pdf', name, { background });
  try { await PdfView(t, bytes); if (dirty) setDirty(t); }
  catch (e) { t.el.innerHTML = `<div class="err"><b>Couldn't open ${esc(name)}</b>${esc(e.message || e)}</div>`; }
  return t;
}
const fmtBytes = n => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;

// Command: the Combine screen. Choose PDFs and pictures, put them in order, get one PDF in a new tab.
async function mergeFilesToPdf({ pictures = false } = {}) {
  const refs = (await pickRefs({ accept: pictures ? 'image/*' : '.pdf,image/*' })).filter(r => isPdfName(r.name) || isPictureName(r.name));
  if (!refs.length) return;
  PdfCombine(refs, { pictures });
}
function PdfCombine(initial, { pictures = false } = {}) {
  const items = []; // { ref, bytes, pages, thumb, err }
  let dragFrom = null, busy = false;
  const el = document.createElement('div');
  el.className = 'combine-back';
  el.innerHTML = `<div class="combine" role="dialog" aria-modal="true" aria-label="Combine into one PDF">
    <header>
      <div class="cb-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v6M7 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4M14 3v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M17 15v6M14 18h6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></div>
      <div><h2>${pictures ? 'Make a PDF from pictures' : 'Combine into one PDF'}</h2>
      <p>Drag to put the files in order. Drop more files here, or add them with the last tile.</p></div>
      <button class="icon cb-x" data-a="cancel" aria-label="Close">✕</button>
    </header>
    <div class="cb-grid" tabindex="-1"></div>
    <footer>
      <label title="Page size for pictures">Pictures on <select data-a="size"><option value="a4">A4</option><option value="letter">US Letter</option><option value="picture">Same size as picture</option></select></label>
      <label class="check"><input type="checkbox" data-a="margin" checked> White border</label>
      <label class="cb-name">Name <input data-a="name" spellcheck="false"></label>
      <span class="sp"></span>
      <span class="cb-total"></span>
      <button data-a="cancel">Cancel</button>
      <button class="primary" data-a="go">Combine</button>
      <div class="cb-progress" hidden><i></i></div>
    </footer>
  </div>`;
  document.body.append(el);
  const q = s => el.querySelector(s), grid = q('.cb-grid');
  if (/-(US|CA|MX|PH)$/.test(navigator.language)) q('[data-a=size]').value = 'letter'; // where Letter paper is usual
  q('[data-a=name]').value = initial.length === 1 ? baseName(initial[0].name) : pictures ? 'Pictures' : 'Combined';

  async function load(ref) {
    const it = { ref, bytes: null, pages: null, thumb: null, err: null };
    items.push(it);
    render();
    try {
      it.bytes = await readBytes(ref);
      if (isPdfName(ref.name)) {
        const lib = await PdfLibs.render();
        const doc = await lib.getDocument({ data: it.bytes.slice(), isEvalSupported: false }).promise;
        it.pages = doc.numPages;
        const page = await doc.getPage(1), vp0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(150 / vp0.width, 190 / vp0.height) * (devicePixelRatio || 1) });
        const c = newCanvas(vp.width, vp.height);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        it.thumb = c.toDataURL('image/jpeg', 0.8);
        doc.destroy();
      } else {
        it.pages = 1;
        it.thumb = URL.createObjectURL(new Blob([it.bytes], { type: MEDIA_MIME[extOf(ref.name)] || '' }));
      }
    } catch (e) { it.err = /password/i.test(e.message) ? 'Locked with a password' : 'Can\'t be read'; }
    render();
  }
  function render() {
    const total = items.reduce((n, it) => n + (it.pages || 0), 0);
    grid.innerHTML = items.map((it, i) => `<div class="cb-card${it.err ? ' bad' : ''}" draggable="true" data-i="${i}">
        <div class="cb-pic">${it.thumb ? `<img src="${it.thumb}" alt="">` : it.err ? '<span class="cb-warn">!</span>' : '<span class="spin"></span>'}
          <span class="cb-no">${i + 1}</span>
          <button class="cb-rm" data-rm="${i}" title="Remove" aria-label="Remove ${esc(it.ref.name)}">✕</button></div>
        <b title="${esc(it.ref.name)}">${esc(it.ref.name)}</b>
        <span class="cb-meta">${it.err ? esc(it.err) : it.pages == null ? 'Reading…' : `${isPdfName(it.ref.name) ? `${it.pages} page${it.pages === 1 ? '' : 's'}` : 'Picture'} · ${fmtBytes(it.bytes.length)}`}</span>
      </div>`).join('') + `<button class="cb-add" data-a="add"><span>＋</span>Add files</button>`;
    const ok = items.filter(it => !it.err);
    q('.cb-total').textContent = items.length ? `${ok.length} file${ok.length === 1 ? '' : 's'} · ${total} page${total === 1 ? '' : 's'}` : '';
    q('[data-a=go]').disabled = busy || !ok.length || items.some(it => it.pages == null && !it.err);
    q('[data-a=go]').textContent = ok.length > 1 ? `Combine ${ok.length} files` : 'Make PDF';
  }
  function close() {
    for (const it of items) if (it.thumb?.startsWith('blob:')) URL.revokeObjectURL(it.thumb);
    el.remove(); removeEventListener('keydown', onKey, true);
  }
  const onKey = e => { if (e.key === 'Escape' && !busy) { e.preventDefault(); e.stopPropagation(); close(); } };
  addEventListener('keydown', onKey, true);
  el.addEventListener('mousedown', e => { if (e.target === el && !busy) close(); });
  el.addEventListener('click', async e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { const [it] = items.splice(+rm.dataset.rm, 1); if (it.thumb?.startsWith('blob:')) URL.revokeObjectURL(it.thumb); return render(); }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'cancel') close();
    else if (a === 'add') for (const r of (await pickRefs({ accept: '.pdf,image/*' })).filter(r => isPdfName(r.name) || isPictureName(r.name))) load(r);
    else if (a === 'go') {
      const ok = items.filter(it => !it.err);
      busy = true; render();
      const bar = q('.cb-progress'), fill = bar.querySelector('i');
      bar.hidden = false;
      try {
        const bytes = await combineToPdf(ok.map(it => ({ ...it.ref, bytes: it.bytes })), i => { fill.style.width = `${Math.round(100 * (i + 1) / (ok.length + 1))}%`; },
          { size: q('[data-a=size]').value, margin: q('[data-a=margin]').checked ? 24 : 0 });
        fill.style.width = '100%';
        const name = (q('[data-a=name]').value.trim() || 'Combined').replace(/\.pdf$/i, '') + '.pdf';
        close();
        await openPdfBytes(name, bytes);
        toast(`Made ${name} from ${ok.length} file${ok.length === 1 ? '' : 's'}. Save to keep it.`);
      } catch (err) { busy = false; bar.hidden = true; render(); toast(`Couldn't combine: ${err.message}`, 6000); }
    }
  });
  // reorder by dragging cards; files dropped from outside are added
  grid.addEventListener('dragstart', e => { const c = e.target.closest('.cb-card'); if (!c) return; dragFrom = +c.dataset.i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'cb'); c.classList.add('dragging'); });
  grid.addEventListener('dragend', () => { dragFrom = null; render(); });
  const clearMarks = () => grid.querySelectorAll('.drop-before, .drop-after').forEach(c => c.classList.remove('drop-before', 'drop-after'));
  el.addEventListener('dragover', e => {
    e.preventDefault(); e.stopPropagation();
    if (dragFrom == null) { el.classList.add('dropping'); return; }
    clearMarks();
    const c = e.target.closest('.cb-card');
    if (c) { const r = c.getBoundingClientRect(); c.classList.add(e.clientX > r.left + r.width / 2 ? 'drop-after' : 'drop-before'); }
  });
  el.addEventListener('dragleave', e => { if (e.target === el) el.classList.remove('dropping'); });
  el.addEventListener('drop', e => {
    e.preventDefault(); e.stopPropagation();
    el.classList.remove('dropping');
    if (dragFrom == null) {
      for (const f of e.dataTransfer.files) if (isPdfName(f.name) || isPictureName(f.name)) load({ name: f.name, file: f });
      return;
    }
    const c = e.target.closest('.cb-card');
    let at = items.length;
    if (c) { const r = c.getBoundingClientRect(); at = +c.dataset.i + (e.clientX > r.left + r.width / 2 ? 1 : 0); }
    const [it] = items.splice(dragFrom, 1);
    items.splice(at > dragFrom ? at - 1 : at, 0, it);
    dragFrom = null;
    render();
  });
  initial.forEach(load);
  render();
}

// ---------------------------------------------------------------- page organiser
// ctx: { pages() → [{ src, rot }], thumb(i, maxW, maxH) → Promise<canvas>, apply(newPages, note), addPdf(at), addPictures(at),
//        extract(indices), split(size), close() }
function PdfOrganizer(host, ctx) {
  let selected = new Set(), anchor = null, dragFrom = null;
  const el = document.createElement('div');
  el.className = 'pdf-org';
  el.innerHTML = `
    <div class="toolbar">
      <b class="org-title">Pages</b>
      <span class="info" data-a="count"></span>
      <span class="sep"></span>
      <button data-a="all">Select all</button>
      <button data-a="rotL" class="icon" title="Rotate selected pages left">⟲</button>
      <button data-a="rotR" class="icon" title="Rotate selected pages right">⟳</button>
      <button data-a="dup" title="Duplicate selected pages">Duplicate</button>
      <button data-a="del" title="Remove selected pages (⌫)">Remove</button>
      <span class="sep"></span>
      <button data-a="addPdf" title="Insert all pages of another PDF after the selection">＋ PDF…</button>
      <button data-a="addPic" title="Insert pictures as new pages after the selection">＋ Pictures…</button>
      <span class="sep"></span>
      <button data-a="extract" title="Open the selected pages as a new PDF">Extract…</button>
      <button data-a="split" title="Cut this PDF into several PDFs">Split…</button>
      <span class="sp"></span>
      <button data-a="done" class="primary">Done</button>
    </div>
    <p class="org-hint">Drag pages to reorder · click to select, Shift/${MOD.replace('+', '')}-click for more · changes are kept when you save</p>
    <div class="org-grid" tabindex="0"></div>`;
  host.append(el);
  const grid = el.querySelector('.org-grid'), q = s => el.querySelector(s);
  // thumbnails by page source + rotation; drawing is async and the cards may be rebuilt meanwhile,
  // so a finished thumbnail goes to whichever current cards show that page
  const thumbUrl = new Map(), thumbJob = new Map();
  const keyOf = p => `${p.src}:${p.rot}`;
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); drawThumb(e.target); } }), { root: grid, rootMargin: '300px' });

  async function drawThumb(card) {
    const i = +card.dataset.i, p = ctx.pages()[i];
    if (!p) return;
    const key = keyOf(p);
    if (!thumbJob.has(key)) {
      thumbJob.set(key, ctx.thumb(i, 150, 190).then(c => { const u = c.toDataURL('image/jpeg', 0.8); thumbUrl.set(key, u); return u; })
        .catch(e => { thumbJob.delete(key); console.warn('page thumbnail', e); return null; }));
    }
    const url = await thumbJob.get(key);
    if (!url) return;
    const pages = ctx.pages();
    grid.querySelectorAll('.org-card').forEach(c => { const q = pages[+c.dataset.i]; if (q && keyOf(q) === key) c.querySelector('img').src = url; });
  }
  function render() {
    io.disconnect();
    const pages = ctx.pages();
    selected = new Set([...selected].filter(i => i < pages.length));
    grid.replaceChildren(...pages.map((p, i) => {
      const card = document.createElement('div');
      card.className = 'org-card' + (selected.has(i) ? ' on' : '');
      card.dataset.i = i;
      card.draggable = true;
      card.innerHTML = `<div class="org-pic"><img alt="">
          <div class="org-acts"><button data-act="rotL" title="Rotate left" aria-label="Rotate page ${i + 1} left">⟲</button><button data-act="rotR" title="Rotate right" aria-label="Rotate page ${i + 1} right">⟳</button><button data-act="del" title="Remove page" aria-label="Remove page ${i + 1}">✕</button></div>
          <span class="org-check" aria-hidden="true">✓</span></div><span class="org-no">${i + 1}</span>`;
      const url = thumbUrl.get(keyOf(p));
      if (url) card.querySelector('img').src = url; else io.observe(card);
      return card;
    }));
    q('[data-a=count]').textContent = `${pages.length} page${pages.length === 1 ? '' : 's'}${selected.size ? ` · ${selected.size} selected` : ''}`;
    for (const a of ['rotL', 'rotR', 'dup', 'del', 'extract']) q(`[data-a=${a}]`).disabled = !selected.size;
  }
  const sel = () => [...selected].sort((a, b) => a - b);
  const after = () => selected.size ? Math.max(...selected) + 1 : ctx.pages().length;

  grid.addEventListener('click', e => {
    const act = e.target.closest('[data-act]');
    if (act) { // the buttons on a page act on that page only
      const i = +act.closest('.org-card').dataset.i, pages = ctx.pages();
      if (act.dataset.act === 'del') {
        if (pages.length < 2) return toast('A PDF needs at least one page');
        selected = new Set([...selected].filter(k => k !== i).map(k => k > i ? k - 1 : k));
        ctx.apply(pages.filter((_, k) => k !== i), `Removed page ${i + 1}`);
      } else ctx.rotate([i], act.dataset.act === 'rotL' ? -1 : 1);
      return;
    }
    const card = e.target.closest('.org-card');
    if (!card) { selected.clear(); render(); return; }
    const i = +card.dataset.i;
    if (e.shiftKey && anchor != null) { selected = new Set(); for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) selected.add(k); }
    else if (isMac ? e.metaKey : e.ctrlKey) { selected.has(i) ? selected.delete(i) : selected.add(i); anchor = i; }
    else { selected = new Set([i]); anchor = i; }
    render();
  });
  grid.addEventListener('dblclick', e => { const card = e.target.closest('.org-card'); if (card) ctx.close(+card.dataset.i); });
  grid.addEventListener('dragstart', e => {
    const card = e.target.closest('.org-card');
    if (!card) return;
    dragFrom = +card.dataset.i;
    if (!selected.has(dragFrom)) { selected = new Set([dragFrom]); anchor = dragFrom; }
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'pages');
    requestAnimationFrame(() => grid.querySelectorAll('.org-card').forEach(c => c.classList.toggle('dragging', selected.has(+c.dataset.i))));
  });
  const dropIndex = e => {
    const card = e.target.closest('.org-card');
    if (!card) return ctx.pages().length;
    const r = card.getBoundingClientRect();
    return +card.dataset.i + (e.clientX > r.left + r.width / 2 ? 1 : 0);
  };
  grid.addEventListener('dragover', e => {
    if (dragFrom == null) return;
    e.preventDefault();
    grid.querySelectorAll('.drop-before, .drop-after').forEach(c => c.classList.remove('drop-before', 'drop-after'));
    const card = e.target.closest('.org-card');
    if (card) { const r = card.getBoundingClientRect(); card.classList.add(e.clientX > r.left + r.width / 2 ? 'drop-after' : 'drop-before'); }
  });
  grid.addEventListener('dragend', () => { dragFrom = null; render(); });
  grid.addEventListener('drop', e => {
    if (dragFrom == null) return;
    e.preventDefault();
    const at = dropIndex(e), moving = sel(), pages = ctx.pages().slice();
    const picked = moving.map(i => pages[i]);
    const before = moving.filter(i => i < at).length;
    const rest = pages.filter((_, i) => !selected.has(i));
    rest.splice(at - before, 0, ...picked);
    dragFrom = null;
    if (rest.every((p, i) => p === pages[i])) return render();
    selected = new Set(picked.map((_, k) => at - before + k));
    ctx.apply(rest, 'Moved');
    render();
  });
  grid.addEventListener('keydown', e => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) { e.preventDefault(); q('[data-a=del]').click(); }
    else if ((isMac ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); q('[data-a=all]').click(); }
    else if (e.key === 'Escape') ctx.close();
  });

  q('.toolbar').addEventListener('click', async e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    const pages = ctx.pages();
    if (a === 'done') ctx.close();
    else if (a === 'all') { selected = new Set(pages.map((_, i) => i)); render(); }
    else if (a === 'rotL' || a === 'rotR') ctx.rotate(sel(), a === 'rotL' ? -1 : 1);
    else if (a === 'dup') {
      const list = pages.slice(), ids = sel(), at = Math.max(...ids) + 1;
      list.splice(at, 0, ...ids.map(i => ({ ...structuredClone(pages[i]) })));
      selected = new Set(ids.map((_, k) => at + k));
      ctx.apply(list, 'Duplicated');
    }
    else if (a === 'del') {
      if (selected.size >= pages.length) return toast('A PDF needs at least one page');
      const ids = sel();
      ctx.apply(pages.filter((_, i) => !selected.has(i)), `Removed ${ids.length} page${ids.length === 1 ? '' : 's'}`);
      selected.clear();
    }
    else if (a === 'addPdf') await ctx.addPdf(after());
    else if (a === 'addPic') await ctx.addPictures(after());
    else if (a === 'extract') await ctx.extract(sel());
    else if (a === 'split') splitDialog();
  });
  // Split: every N pages, or custom ranges, with a live preview of the files it makes
  function splitDialog() {
    const n = ctx.pages().length;
    const box = document.createElement('div');
    box.className = 'org-modal';
    box.innerHTML = `<form class="org-dlg">
      <h3>Split into several PDFs</h3>
      <label class="opt"><input type="radio" name="how" value="every" checked> Every <input type="number" data-k="size" min="1" max="${n}" value="${Math.min(n, n > 10 ? 10 : 1)}"> page(s)</label>
      <label class="opt"><input type="radio" name="how" value="ranges"> Page ranges <input data-k="ranges" placeholder="1-3, 4-9, 10-" spellcheck="false"></label>
      <div class="org-preview"></div>
      <div class="row"><span class="sp"></span><button type="button" data-k="cancel">Cancel</button><button class="primary" data-k="go">Split</button></div>
    </form>`;
    el.append(box);
    const f = box.querySelector('form'), get = k => box.querySelector(`[data-k=${k}]`);
    const groupsOf = () => {
      if (f.how.value === 'every') {
        const size = Math.max(1, Math.floor(+get('size').value || 1)), g = [];
        for (let i = 0; i < n; i += size) g.push(Array.from({ length: Math.min(size, n - i) }, (_, k) => i + k));
        return g;
      }
      return parseRanges(get('ranges').value, n);
    };
    const label = g => g.length === 1 ? `p. ${g[0] + 1}` : `pp. ${g[0] + 1}–${g[g.length - 1] + 1}`;
    const update = () => {
      const g = groupsOf();
      get('go').disabled = !g?.length;
      get('go').textContent = g?.length ? `Make ${g.length} PDF${g.length === 1 ? '' : 's'}` : 'Split';
      box.querySelector('.org-preview').innerHTML = !g ? '<span class="bad">Use page numbers and ranges, like 1-3, 5, 8-</span>'
        : g.slice(0, 24).map((x, i) => `<span class="chip">${i + 1}<small>${label(x)}</small></span>`).join('') + (g.length > 24 ? `<span class="more">+${g.length - 24} more</span>` : '');
    };
    f.addEventListener('input', e => { if (e.target.dataset.k) f.how.value = e.target.dataset.k === 'size' ? 'every' : 'ranges'; update(); });
    const done = () => { box.remove(); grid.focus(); };
    get('cancel').onclick = done;
    box.addEventListener('mousedown', e => { if (e.target === box) done(); });
    box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); done(); } });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const g = groupsOf();
      if (!g?.length) return;
      if (g.length > 30 && !confirm(`This opens ${g.length} new tabs. Continue?`)) return;
      done();
      await ctx.split(g);
    });
    update();
    get('size').select();
  }
  render();
  grid.focus();
  return {
    refresh() { render(); },
    selectRange(a, b) { selected = new Set(); for (let k = a; k < b; k++) selected.add(k); render(); },
    dispose() { io.disconnect(); el.remove(); },
  };
}
// "1-3, 5, 8-" → [[0,1,2],[4],[7…n-1]] (page numbers start at 1)
function parseRanges(text, n) {
  const out = [];
  for (const part of text.split(/[,;]/)) {
    const m = /^\s*(\d+)?\s*(-)?\s*(\d+)?\s*$/.exec(part);
    if (!m || (!m[1] && !m[3])) { if (part.trim()) return null; continue; }
    const a = m[1] ? +m[1] : 1, b = m[2] ? (m[3] ? +m[3] : n) : a;
    if (a < 1 || b > n || a > b) return null;
    out.push(Array.from({ length: b - a + 1 }, (_, k) => a - 1 + k));
  }
  return out;
}
