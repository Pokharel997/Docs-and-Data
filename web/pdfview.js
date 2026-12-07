'use strict';
// PDF tab: pages are drawn with pdf.js; signatures, text, pictures, drawings, white-out and highlights sit on top
// as movable items until the file is saved. Pages can be rotated or removed. Saving writes the items into the
// original PDF with pdf-lib. Both libraries are vendored (pdfjs*.min.js, pdf-lib.min.js) and load on first use.

const PdfLibs = (() => {
  const loaded = {};
  const script = src => loaded[src] ||= new Promise((res, rej) => {
    const s = Object.assign(document.createElement('script'), { src });
    s.onload = res;
    s.onerror = () => { delete loaded[src]; rej(new Error(`Couldn't load ${src}`)); };
    document.head.append(s);
  });
  return {
    async render() {
      await script('pdfjs.min.js');
      const lib = window.pdfjsLib;
      if (!lib.GlobalWorkerOptions.workerSrc) {
        lib.GlobalWorkerOptions.workerSrc = 'pdfjs.worker.min.js';
        // pages opened from file:// can't start workers, so the worker code runs on the page instead
        if (location.protocol === 'file:') await script('pdfjs.worker.min.js');
      }
      return lib;
    },
    async write() { await script('pdf-lib.min.js'); return window.PDFLib; },
  };
})();

// ---------------------------------------------------------------- saved signatures (kept in this app)
const Signatures = {
  list() { try { return JSON.parse(localStorage.getItem('dd.signatures') || '[]'); } catch { return []; } },
  store(list) {
    try { localStorage.setItem('dd.signatures', JSON.stringify(list)); return true; }
    catch { toast('Not enough room to keep this signature. Delete one you no longer use.', 5000); return false; }
  },
  add(sig) {
    const s = { id: 's' + Date.now().toString(36), ...sig };
    return this.store([s, ...this.list()]) ? s : null;
  },
  remove(id) { this.store(this.list().filter(s => s.id !== id)); },
  rename(id, name) { this.store(this.list().map(s => s.id === id ? { ...s, name } : s)); },
};

const loadImage = src => new Promise((res, rej) => {
  const i = new Image();
  i.onload = () => res(i);
  i.onerror = () => rej(new Error('This picture can’t be read. Use PNG, JPEG, WebP, GIF or SVG.'));
  i.src = src;
});
const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

// Scales a picture down to `max` px, optionally makes the paper behind the ink transparent, and trims empty edges.
// → { url (PNG data URL), w, h } in px
function cleanPicture(img, { removeBg = false, trim = true, max = 1400 } = {}) {
  const iw = img.naturalWidth || img.width || 300, ih = img.naturalHeight || img.height || 150;
  const k = Math.min(1, max / Math.max(iw, ih));
  const c = newCanvas(iw * k, ih * k), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height), p = d.data;
  if (removeBg) {
    // the paper is the bright end of the picture; anything close to it goes, darker ink keeps a soft edge
    const hist = new Uint32Array(256);
    let n = 0;
    for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 200) { hist[(p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 | 0]++; n++; }
    let paper = 255;
    for (let acc = 0, v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.4) { paper = v; break; } }
    const hi = paper - 18, lo = Math.max(0, paper - 110);
    for (let i = 0; i < p.length; i += 4) {
      const l = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000;
      const a = l >= hi ? 0 : l <= lo ? 1 : (hi - l) / (hi - lo);
      p[i + 3] = Math.round(p[i + 3] * a);
    }
    ctx.putImageData(d, 0, 0);
  }
  let x0 = 0, y0 = 0, x1 = c.width - 1, y1 = c.height - 1;
  if (trim) {
    x0 = c.width; y0 = c.height; x1 = -1; y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      if (p[(y * c.width + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) throw new Error('Nothing was found in this picture. Try it without removing the background.');
    const pad = 4;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
  }
  const out = newCanvas(x1 - x0 + 1, y1 - y0 + 1);
  out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return { url: out.toDataURL('image/png'), w: out.width, h: out.height };
}

// the same picture with all its ink in one colour (signatures in black or blue)
const tintCache = new Map();
async function tintPicture(url, color) {
  if (!color) return url;
  const key = color + url.length + url.slice(-40);
  if (tintCache.has(key)) return tintCache.get(key);
  const img = await loadImage(url), c = newCanvas(img.naturalWidth, img.naturalHeight), ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  const out = c.toDataURL('image/png');
  tintCache.set(key, out);
  return out;
}

// A picture from this device → { blob, name } (native apps use their own file picker)
function pickPicture() {
  if (native) {
    return nativeCall('pickFiles', { kind: '' }).then(async files => {
      const f = files?.[0];
      if (!f) return null;
      const type = MEDIA_MIME[extOf(f.name)];
      if (!type?.startsWith('image/')) throw new Error(`${f.name} isn’t a picture`);
      return { name: f.name, blob: new Blob([await readBytes(f)], { type }) };
    });
  }
  return new Promise(res => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg' });
    inp.onchange = () => res(inp.files[0] ? { name: inp.files[0].name, blob: inp.files[0] } : null);
    inp.addEventListener('cancel', () => res(null));
    inp.click();
  });
}

const SIG_FONTS = ['"Snell Roundhand", "Segoe Script", cursive', '"Brush Script MT", "Brush Script Std", cursive', '"Bradley Hand", "Lucida Handwriting", cursive', '"Savoye LET", "Edwardian Script ITC", cursive', 'Georgia, "Times New Roman", serif'];
const INK = { Black: '#111111', Blue: '#1a3fa8' };

// New signature dialog: draw it, type it, or import a picture of it. → { url, w, h, name, keep } or null
function signatureDialog() {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'sigdlg';
    const n = Signatures.list().length + 1;
    d.innerHTML = `
      <h2>New signature</h2>
      <div class="sig-tabs" role="tablist">
        <button type="button" data-t="draw" class="on">Draw</button><button type="button" data-t="type">Type</button><button type="button" data-t="import">Import picture</button>
      </div>
      <div class="sig-pane" data-p="draw">
        <canvas class="sig-pad" aria-label="Draw your signature here"></canvas>
        <div class="row">
          ${Object.entries(INK).map(([k, v], i) => `<button type="button" class="swatch${i ? '' : ' on'}" data-ink="${v}" title="${k}" style="--c:${v}"></button>`).join('')}
          <label class="info">Pen <select data-a="pen"><option value="2">Fine</option><option value="3" selected>Medium</option><option value="5">Bold</option></select></label>
          <span class="sp"></span><button type="button" data-a="clear">Clear</button>
        </div>
      </div>
      <div class="sig-pane hide" data-p="type">
        <input type="text" data-a="typed" placeholder="Your name" spellcheck="false">
        <div class="sig-fonts">${SIG_FONTS.map((f, i) => `<button type="button" data-font="${i}"${i ? '' : ' class="on"'} style="font-family:${esc(f)}">Signature</button>`).join('')}</div>
      </div>
      <div class="sig-pane hide" data-p="import">
        <div class="sig-drop" data-a="drop"><button type="button" data-a="choose">Choose a picture…</button><span class="info">or drop a PNG, JPEG or photo of your signature here</span></div>
        <div class="sig-preview checker hide"><img alt="Imported signature"></div>
        <label class="row"><input type="checkbox" data-a="bg" checked> Remove the paper background</label>
        <label class="row"><input type="checkbox" data-a="ink"> Make the ink black</label>
      </div>
      <label>Name <input type="text" data-a="name" value="Signature ${n}"></label>
      <label class="row"><input type="checkbox" data-a="keep" checked> Save it for next time</label>
      <div class="row-end"><button type="button" data-a="cancel">Cancel</button><button type="button" class="primary" data-a="ok">Add to page</button></div>`;
    document.body.append(d);
    const q = s => d.querySelector(s);
    let mode = 'draw', ink = INK.Black, font = 0, imported = null, importedImg = null;
    const done = v => { d.close(); d.remove(); resolve(v); };
    d.addEventListener('cancel', e => { e.preventDefault(); done(null); });
    q('[data-a=cancel]').onclick = () => done(null);
    d.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
      mode = b.dataset.t;
      d.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b));
      d.querySelectorAll('[data-p]').forEach(p => p.classList.toggle('hide', p.dataset.p !== mode));
      if (mode === 'type') q('[data-a=typed]').focus();
    });

    // --- draw
    const pad = q('.sig-pad'), dpr = devicePixelRatio || 1;
    const PW = 560, PH = 200;
    pad.width = PW * dpr; pad.height = PH * dpr;
    const pc = pad.getContext('2d');
    pc.scale(dpr, dpr);
    pc.lineCap = pc.lineJoin = 'round';
    let drawn = false, last = null, mid = null;
    const at = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * PW / r.width, (e.clientY - r.top) * PH / r.height]; };
    pad.onpointerdown = e => {
      pad.setPointerCapture(e.pointerId);
      last = mid = at(e);
      pc.strokeStyle = pc.fillStyle = ink;
      pc.lineWidth = +q('[data-a=pen]').value;
      pc.beginPath(); pc.arc(last[0], last[1], pc.lineWidth / 2, 0, 7); pc.fill();
      drawn = true;
    };
    pad.onpointermove = e => {
      if (!last) return;
      const p = at(e), m = [(last[0] + p[0]) / 2, (last[1] + p[1]) / 2];
      pc.beginPath(); pc.moveTo(mid[0], mid[1]); pc.quadraticCurveTo(last[0], last[1], m[0], m[1]); pc.stroke();
      last = p; mid = m;
    };
    pad.onpointerup = pad.onpointercancel = () => { last = null; };
    q('[data-a=clear]').onclick = () => { pc.clearRect(0, 0, PW, PH); drawn = false; };
    d.querySelectorAll('[data-ink]').forEach(b => b.onclick = () => {
      ink = b.dataset.ink;
      d.querySelectorAll('[data-ink]').forEach(x => x.classList.toggle('on', x === b));
    });

    // --- type
    const typed = q('[data-a=typed]');
    typed.oninput = () => d.querySelectorAll('[data-font]').forEach(b => b.textContent = typed.value || 'Signature');
    d.querySelectorAll('[data-font]').forEach(b => b.onclick = () => {
      font = +b.dataset.font;
      d.querySelectorAll('[data-font]').forEach(x => x.classList.toggle('on', x === b));
    });

    // --- import
    const showImport = async () => {
      if (!importedImg) return;
      try {
        imported = cleanPicture(importedImg, { removeBg: q('[data-a=bg]').checked });
        if (q('[data-a=ink]').checked) imported.url = await tintPicture(imported.url, INK.Black);
        q('.sig-preview img').src = imported.url;
        q('.sig-preview').classList.remove('hide');
      } catch (e) { imported = null; q('.sig-preview').classList.add('hide'); toast(e.message, 4000); }
    };
    const takeFile = async f => {
      if (!f) return;
      const url = URL.createObjectURL(f.blob);
      try { importedImg = await loadImage(url); } catch (e) { toast(e.message, 4000); return; } finally { URL.revokeObjectURL(url); }
      if (/^Signature \d+$/.test(q('[data-a=name]').value)) q('[data-a=name]').value = baseName(f.name);
      showImport();
    };
    q('[data-a=choose]').onclick = () => pickPicture().then(takeFile).catch(e => toast(e.message, 4000));
    q('[data-a=bg]').onchange = q('[data-a=ink]').onchange = showImport;
    const drop = q('[data-a=drop]');
    drop.ondragover = e => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => {
      e.preventDefault(); e.stopPropagation(); drop.classList.remove('over');
      const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/'));
      f ? takeFile({ name: f.name, blob: f }) : toast('Drop a picture file');
    };

    q('[data-a=ok]').onclick = async () => {
      let pic = null;
      try {
        if (mode === 'draw') {
          if (!drawn) return toast('Draw your signature first');
          pic = cleanPicture(pad);
        } else if (mode === 'type') {
          const text = typed.value.trim();
          if (!text) { typed.focus(); return toast('Type your name first'); }
          const size = 96, c = newCanvas(10, 10), ctx = c.getContext('2d');
          const f = `${size}px ${SIG_FONTS[font]}`;
          ctx.font = f;
          c.width = Math.ceil(ctx.measureText(text).width + size); c.height = size * 1.8;
          ctx.font = f; ctx.fillStyle = ink; ctx.textBaseline = 'middle';
          ctx.fillText(text, size / 2, c.height / 2);
          pic = cleanPicture(c);
        } else {
          if (!imported) return toast('Choose a picture of your signature');
          pic = imported;
        }
      } catch (e) { return toast(e.message, 4000); }
      done({ ...pic, name: q('[data-a=name]').value.trim() || 'Signature', keep: q('[data-a=keep]').checked });
    };
    d.showModal();
  });
}

// ---------------------------------------------------------------- the PDF tab
const PDF_FONTS = { Helvetica: 'Arial, Helvetica, "Liberation Sans", sans-serif', Times: '"Times New Roman", Times, "Liberation Serif", serif', Courier: '"Courier New", Courier, "Liberation Mono", monospace' };
const PDF_ASCENT = { Helvetica: 0.947, Times: 0.938, Courier: 0.866 }; // baseline position in a 1.2 line, as a share of the size
const TEXT_PAD = 2;
const hexRGB = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

async function PdfView(tab, bytes) {
  const lib = await PdfLibs.render();
  let doc;
  try {
    doc = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false, disableAutoFetch: true }).promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new Error('This PDF is protected with a password.');
    throw new Error(`This PDF can’t be read: ${e.message || e}`);
  }
  // every page that can appear: the file's own pages, then pages added from other PDFs (src[i] = pdf.js page)
  const src = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
  const docs = [{ bytes, pdf: doc }], srcDoc = src.map(() => 0), srcNo = src.map((_, i) => i);
  const edit = !VIEWER;

  // ---- form fields (text boxes, check boxes, radio buttons, lists) shown as real inputs over the page
  const widgets = []; // src index → [{ key, kind, rect, … }]
  const formVals = new Map(), formChanged = new Set(); // key = doc index + field name
  async function loadWidgets(si) {
    let ann = [];
    try { ann = await src[si].getAnnotations({ intent: 'display' }); } catch { /* none */ }
    widgets[si] = ann.filter(a => a.subtype === 'Widget' && a.fieldName && !a.hidden && ['Tx', 'Btn', 'Ch'].includes(a.fieldType) && !a.pushButton).map(a => {
      const key = srcDoc[si] + '\u0000' + a.fieldName;
      const kind = a.fieldType === 'Tx' ? 'text' : a.fieldType === 'Ch' ? 'choice' : a.radioButton ? 'radio' : 'check';
      if (!formVals.has(key)) {
        const v = a.fieldValue;
        formVals.set(key, kind === 'check' ? !!v && v !== 'Off' : kind === 'radio' ? (v && v !== 'Off' ? v : '') : Array.isArray(v) ? v[0] ?? '' : v ?? '');
      }
      return { key, name: a.fieldName, kind, rect: a.rect, multi: !!a.multiLine, max: a.maxLen || 0, readOnly: !!a.readOnly,
        on: a.radioButton ? a.buttonValue : a.exportValue, options: (a.options || []).map(o => ({ v: o.exportValue ?? o.displayValue, label: o.displayValue ?? o.exportValue })),
        align: ['left', 'center', 'right'][a.textAlignment || 0] };
    });
  }
  await Promise.all(src.map((_, i) => loadWidgets(i)));
  const hasFields = si => widgets[si]?.length > 0;
  function renderFields(i, el) {
    const layer = el.querySelector('.pdf-form'), p = pages[i];
    if (!layer || !hasFields(p.src)) return;
    const vp = viewport(p);
    layer.replaceChildren(...widgets[p.src].map(w => {
      const [x1, y1, x2, y2] = vp.convertToViewportRectangle(w.rect);
      const box = { left: Math.min(x1, x2) * zoom, top: Math.min(y1, y2) * zoom, width: Math.abs(x2 - x1) * zoom, height: Math.abs(y2 - y1) * zoom };
      let f;
      const v = formVals.get(w.key);
      if (w.kind === 'text') {
        f = document.createElement(w.multi ? 'textarea' : 'input');
        f.value = v;
        if (w.max) f.maxLength = w.max;
        f.style.fontSize = Math.max(7, Math.min(w.multi ? 12 : box.height / zoom * 0.62, 14)) * zoom + 'px';
        f.style.textAlign = w.align;
      } else if (w.kind === 'choice') {
        f = document.createElement('select');
        f.innerHTML = `<option value=""></option>` + w.options.map(o => `<option value="${esc(o.v)}">${esc(o.label)}</option>`).join('');
        f.value = v;
        f.style.fontSize = Math.max(7, Math.min(box.height / zoom * 0.6, 13)) * zoom + 'px';
      } else {
        f = document.createElement('input');
        f.type = w.kind === 'radio' ? 'radio' : 'checkbox';
        if (w.kind === 'radio') { f.name = `pdf${tab.id}-${w.key}`; f.checked = v === w.on; } else f.checked = !!v;
      }
      f.className = `pdf-field pf-${w.kind}`;
      f.title = w.name;
      f.disabled = !edit || w.readOnly;
      f.dataset.key = w.key;
      Object.assign(f.style, Object.fromEntries(Object.entries(box).map(([k, x]) => [k, x + 'px'])));
      const set = () => {
        const val = w.kind === 'check' ? f.checked : w.kind === 'radio' ? (f.checked ? w.on : formVals.get(w.key)) : f.value;
        formVals.set(w.key, val);
        formChanged.add(w.key);
        changed();
        // the same field can sit on several pages
        wrap.querySelectorAll('.pdf-field').forEach(o => {
          if (o === f || o.dataset.key !== w.key) return;
          if (o.type === 'checkbox') o.checked = !!val; else if (o.type === 'radio') o.checked = o.dataset.on === val; else o.value = val;
        });
      };
      if (w.kind === 'radio') f.dataset.on = w.on;
      f.addEventListener(w.kind === 'text' ? 'input' : 'change', set);
      return f;
    }));
  }
  async function applyForms(PL, loadDoc) {
    const byDoc = new Map();
    for (const key of formChanged) { const [d, name] = key.split('\u0000'); if (!byDoc.has(d)) byDoc.set(d, []); byDoc.get(d).push(name); }
    for (const [d, names] of byDoc) {
      const form = (await loadDoc(+d)).getForm();
      for (const name of names) {
        const v = formVals.get(d + '\u0000' + name);
        try {
          const f = form.getField(name);
          if (f instanceof PL.PDFTextField) f.setText(String(v ?? ''));
          else if (f instanceof PL.PDFCheckBox) v ? f.check() : f.uncheck();
          else if (f instanceof PL.PDFRadioGroup) v ? f.select(v) : f.clear();
          else if (f instanceof PL.PDFDropdown || f instanceof PL.PDFOptionList) v ? f.select(v) : f.clear();
        } catch (e) { console.warn('form field', name, e); }
      }
    }
  }
  // pages added from another PDF (bytes), placed before index `at`
  async function insertPdf(data, at, name = 'the PDF') {
    let d;
    try { d = await lib.getDocument({ data: data.slice(), isEvalSupported: false, disableAutoFetch: true }).promise; }
    catch (e) { toast(`Couldn't read ${name}: ${e?.name === 'PasswordException' ? 'it is locked with a password' : e.message || e}`, 5000); return 0; }
    const di = docs.push({ bytes: data, pdf: d }) - 1, added = [];
    for (let n = 1; n <= d.numPages; n++) {
      src.push(await d.getPage(n)); srcDoc.push(di); srcNo.push(n - 1);
      await loadWidgets(src.length - 1);
      added.push({ src: src.length - 1, rot: 0, items: [] });
    }
    remember();
    pages.splice(at, 0, ...added);
    renderAll();
    changed();
    return added.length;
  }

  // ---- state. Item positions are in points on the page as shown (after rotation), top-left origin.
  // turn: quarter turns (clockwise) of the item's content, added when its page is rotated.
  let pages = src.map((_, i) => ({ src: i, rot: 0, items: [] }));
  const images = new Map(); // picture id → PNG/JPEG data URL
  let zoom = 1, fitted = true, tool = 'select', sel = null, undoStack = [], redoStack = [], seq = 0, curPage = 0;

  const rotOf = p => (src[p.src].rotate + p.rot) % 360;
  const viewport = (p, scale = 1) => src[p.src].getViewport({ scale, rotation: rotOf(p) });
  const sizeOf = p => { const v = viewport(p); return [v.width, v.height]; };
  const local = it => it.turn % 2 ? [it.h, it.w] : [it.w, it.h];
  const findItem = id => { for (const [pi, p] of pages.entries()) { const it = p.items.find(x => x.id === id); if (it) return [it, pi]; } return [null, -1]; };
  const snapshot = () => JSON.stringify({ pages, sel });
  function remember() { undoStack.push(snapshot()); if (undoStack.length > 100) undoStack.shift(); redoStack = []; }
  function changed() { setDirty(tab); }

  tab.el.innerHTML = `
    <div class="toolbar">
      <button data-a="save" class="primary" title="Save (${MOD}S)">Save</button>
      <button data-a="more">More ▾</button>
      ${edit ? `<span class="sep"></span>
      <span class="pdf-tools" role="toolbar" aria-label="PDF tools">
        <button data-tool="select" class="on" title="Select and move items">Select</button>
        <button data-a="sig" title="Add a saved signature, draw one, or import a picture of it">Signature ▾</button>
        <button data-tool="text" title="Click on a page to type">Text</button>
        <button data-a="pic" title="Add a picture from this device">Picture</button>
        <button data-tool="draw" title="Draw freehand on the page">Draw</button>
        <button data-tool="white" title="Drag over something to cover it with white">White-out</button>
        <button data-tool="mark" title="Drag over text to highlight it">Highlight</button>
      </span>
      <span class="pdf-props" data-a="props"></span>` : ''}
      <span class="sp"></span>
      ${edit ? `<button data-a="rotL" class="icon" title="Rotate this page left">⟲</button><button data-a="rotR" class="icon" title="Rotate this page right">⟳</button>
      <button data-a="delPage" title="Remove this page">Remove page</button>
      <button data-a="organize" title="Reorder, rotate, remove, add, extract or split pages">Pages…</button><span class="sep"></span>` : ''}
      <button class="icon" data-a="zoomOut" title="Zoom out">−</button>
      <button data-a="zoom" title="Fit to width" class="pdf-zoom">100%</button>
      <button class="icon" data-a="zoomIn" title="Zoom in">＋</button>
      <span class="info" data-a="pageno"></span>
    </div>
    <div class="body pdf-body"><div class="pdf-pages"></div></div>`;
  const q = s => tab.el.querySelector(s);
  const body = q('.pdf-body'), wrap = q('.pdf-pages');

  // ---- drawing pages
  const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && paint(e.target)), { root: body, rootMargin: '800px 0px' });
  function renderAll() {
    io.disconnect();
    wrap.replaceChildren(...pages.map((p, i) => {
      const [w, h] = sizeOf(p);
      const el = document.createElement('div');
      el.className = 'pdf-page';
      el.dataset.i = i;
      el.style.width = w * zoom + 'px';
      el.style.height = h * zoom + 'px';
      el.innerHTML = '<canvas></canvas><div class="pdf-layer"></div><div class="pdf-form"></div>';
      io.observe(el);
      renderItems(i, el);
      renderFields(i, el);
      return el;
    }));
    q('[data-a=zoom]').textContent = Math.round(zoom * 100) + '%';
    updatePageNo();
    renderProps();
    org?.refresh();
  }
  async function paint(el) {
    const p = pages[+el.dataset.i];
    if (!p) return;
    const key = `${p.src}:${rotOf(p)}:${zoom}`;
    if (el.dataset.painted === key) return;
    el.dataset.painted = key;
    const [w, h] = sizeOf(p);
    const scale = Math.min(zoom * (devicePixelRatio || 1), Math.sqrt(16e6 / (w * h)));
    const vp = viewport(p, scale);
    const c = newCanvas(vp.width, vp.height);
    try {
      el.task?.cancel();
      // pages with form fields leave them out of the picture: they are drawn as inputs on top
      el.task = src[p.src].render({ canvasContext: c.getContext('2d'), viewport: vp, annotationMode: hasFields(p.src) ? lib.AnnotationMode.ENABLE_FORMS : lib.AnnotationMode.ENABLE });
      await el.task.promise;
      el.querySelector('canvas').replaceWith(c);
    } catch (e) { if (e?.name !== 'RenderingCancelledException') console.warn(e); }
  }
  const pageEl = i => wrap.children[i];

  // ---- items
  function itemEl(it) {
    const el = document.createElement('div');
    el.className = `pa pa-${it.type}${it.id === sel ? ' sel' : ''}`;
    el.dataset.id = it.id;
    const [lw, lh] = local(it);
    let inner = '';
    if (it.type === 'image') inner = `<img alt="" draggable="false">`;
    else if (it.type === 'text') inner = `<div class="pt" spellcheck="false" style="font-size:${it.size * zoom}px;color:${it.color};font-family:${esc(PDF_FONTS[it.font])};padding:${TEXT_PAD * zoom}px">${esc(it.text)}</div>`;
    else if (it.type === 'ink') inner = `<svg viewBox="0 0 ${lw} ${lh}" preserveAspectRatio="none"><path d="${inkPath(it, lw, lh)}" fill="none" stroke="${it.color}" stroke-width="${it.width}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    el.innerHTML = `<div class="pc">${inner}</div>${edit && it.id === sel ? '<span class="ph" title="Drag to resize"></span><button class="px" title="Delete (⌫)" aria-label="Delete">×</button>' : ''}`;
    if (it.type === 'image') tintPicture(images.get(it.img), it.tint).then(u => { const img = el.querySelector('img'); if (img) img.src = u; });
    if (it.type === 'white') el.querySelector('.pc').style.background = '#fff';
    if (it.type === 'mark') el.querySelector('.pc').style.background = it.color;
    place(el, it);
    return el;
  }
  function place(el, it) {
    const [lw, lh] = local(it);
    Object.assign(el.style, { left: it.x * zoom + 'px', top: it.y * zoom + 'px', width: it.w * zoom + 'px', height: it.h * zoom + 'px' });
    Object.assign(el.querySelector('.pc').style, {
      width: lw * zoom + 'px', height: lh * zoom + 'px',
      left: (it.w - lw) / 2 * zoom + 'px', top: (it.h - lh) / 2 * zoom + 'px',
      transform: it.turn ? `rotate(${it.turn * 90}deg)` : '',
    });
  }
  function inkPath(it, lw, lh) {
    return it.strokes.map(s => {
      let d = '';
      for (let k = 0; k < s.length; k += 2) d += `${k ? 'L' : 'M'}${(s[k] * lw).toFixed(2)} ${(s[k + 1] * lh).toFixed(2)}`;
      return s.length === 2 ? d + 'l0.01 0' : d;
    }).join('');
  }
  function renderItems(i, el = pageEl(i)) {
    if (!el) return;
    el.querySelector('.pdf-layer').replaceChildren(...pages[i].items.map(itemEl));
  }
  function addItem(i, it, { select = true } = {}) {
    remember();
    it.id = 'a' + ++seq;
    it.turn ||= 0;
    pages[i].items.push(it);
    if (select) sel = it.id;
    renderItems(i);
    renderProps();
    changed();
    return it;
  }
  function deleteItem(id = sel) {
    const [it, pi] = findItem(id);
    if (!it) return;
    remember();
    pages[pi].items = pages[pi].items.filter(x => x !== it);
    if (sel === id) sel = null;
    renderItems(pi);
    renderProps();
    changed();
  }
  function select(id) {
    if (sel === id) return;
    const old = findItem(sel)[1];
    sel = id;
    if (old >= 0) renderItems(old);
    const now = findItem(id)[1];
    if (now >= 0 && now !== old) renderItems(now);
    renderProps();
  }
  // measures a text item from its rendered size
  function fitText(el, it) {
    const pt = el.querySelector('.pt');
    const lw = Math.max(pt.offsetWidth / zoom, 12), lh = Math.max(pt.offsetHeight / zoom, it.size * 1.2);
    [it.w, it.h] = it.turn % 2 ? [lh, lw] : [lw, lh];
    place(el, it);
  }
  function editText(el, it, selectAll = true, before = snapshot()) {
    const pt = el.querySelector('.pt');
    pt.contentEditable = 'plaintext-only';
    if (pt.contentEditable !== 'plaintext-only') pt.contentEditable = 'true';
    el.classList.add('editing');
    pt.focus();
    const r = document.createRange();
    r.selectNodeContents(pt);
    if (!selectAll) r.collapse(false);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    pt.oninput = () => { it.text = pt.innerText.replace(/\n$/, ''); fitText(el, it); };
    pt.onkeydown = e => { if (e.key === 'Escape') pt.blur(); e.stopPropagation(); };
    pt.onblur = () => {
      pt.contentEditable = 'false';
      el.classList.remove('editing');
      it.text = pt.innerText.replace(/\n$/, '');
      const [, pi] = findItem(it.id);
      if (!it.text.trim()) { pages[pi].items = pages[pi].items.filter(x => x !== it); if (sel === it.id) sel = null; renderItems(pi); renderProps(); }
      if (snapshot() !== before) { undoStack.push(before); redoStack = []; changed(); }
    };
  }

  // ---- adding things
  function visibleCenter(i) {
    const el = pageEl(i), [w, h] = sizeOf(pages[i]);
    const top = Math.max(0, body.scrollTop - el.offsetTop), bottom = Math.min(el.offsetHeight, body.scrollTop + body.clientHeight - el.offsetTop);
    return [w / 2, Math.min(h, Math.max(0, (top + bottom) / 2 / zoom))];
  }
  function addPicture(i, url, pw, ph, { maxW, sig = false } = {}) {
    const [W, H] = sizeOf(pages[i]);
    const id = 'img' + Date.now().toString(36) + seq;
    images.set(id, url);
    let w = Math.min(maxW, pw), h = w * ph / pw;
    if (h > H * 0.6) { h = H * 0.6; w = h * pw / ph; }
    const [cx, cy] = visibleCenter(i);
    addItem(i, { type: 'image', img: id, sig, tint: null, x: clamp(cx - w / 2, 0, W - w), y: clamp(cy - h / 2, 0, H - h), w, h });
    setTool('select');
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const placeSignature = s => addPicture(curPage, s.url, s.w, s.h, { maxW: 170, sig: true });
  async function addPictureFromDevice() {
    try {
      const f = await pickPicture();
      if (!f) return;
      const url = URL.createObjectURL(f.blob);
      let pic;
      try { pic = cleanPicture(await loadImage(url), { trim: false, max: 2400 }); } finally { URL.revokeObjectURL(url); }
      addPicture(curPage, pic.url, pic.w, pic.h, { maxW: Math.min(320, pic.w * 0.75) });
    } catch (e) { toast(e.message, 4000); }
  }
  async function newSignature() {
    const s = await signatureDialog();
    if (!s) return;
    if (s.keep) Signatures.add({ name: s.name, url: s.url, w: s.w, h: s.h });
    placeSignature(s);
  }
  function signatureMenu(anchor) {
    document.querySelector('.sigmenu')?.remove();
    const m = document.createElement('div');
    m.className = 'sigmenu';
    const list = Signatures.list();
    m.innerHTML = `${list.length ? `<div class="sig-grid">${list.map(s => `
        <div class="sig-item" data-id="${s.id}" title="Add “${esc(s.name)}” to this page">
          <div class="checker"><img src="${s.url}" alt="${esc(s.name)}"></div>
          <span>${esc(s.name)}</span>
          <button class="icon" data-ren="${s.id}" title="Rename" aria-label="Rename">✎</button><button class="icon" data-del="${s.id}" title="Delete this saved signature" aria-label="Delete">×</button>
        </div>`).join('')}</div>` : '<p class="info">No saved signatures yet.</p>'}
      <button data-a="new" class="primary">New signature…</button>`;
    document.body.append(m);
    const r = anchor.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = r.bottom + 4 + 'px';
    const close = () => { m.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = e => { if (!m.contains(e.target) && e.target !== anchor) close(); };
    document.addEventListener('mousedown', outside, true);
    m.onkeydown = e => { if (e.key === 'Escape') close(); };
    m.onclick = e => {
      const del = e.target.closest('[data-del]'), ren = e.target.closest('[data-ren]'), it = e.target.closest('[data-id]');
      if (del) { if (confirm('Delete this saved signature? Signatures already on pages stay.')) { Signatures.remove(del.dataset.del); close(); signatureMenu(anchor); } return; }
      if (ren) {
        const s = Signatures.list().find(x => x.id === ren.dataset.ren);
        const name = prompt('Signature name', s?.name || '');
        if (name?.trim()) { Signatures.rename(ren.dataset.ren, name.trim()); close(); signatureMenu(anchor); }
        return;
      }
      if (it) { const s = Signatures.list().find(x => x.id === it.dataset.id); close(); if (s) placeSignature(s); return; }
      if (e.target.closest('[data-a=new]')) { close(); newSignature(); }
    };
    m.querySelector('.sig-item, [data-a=new]')?.focus();
  }

  // ---- selected item's settings
  function renderProps() {
    const box = q('[data-a=props]');
    if (!box) return;
    const [it, pi] = findItem(sel);
    if (!it) {
      box.innerHTML = tool !== 'draw' ? '' : `<span class="sep"></span>
        <label class="info">Ink <select data-p="ink">${Object.entries(INK).map(([k, v]) => `<option value="${v}"${penInk() === v ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
        <select data-p="pen" title="Line width">${[1, 2, 3, 5].map(w => `<option value="${w}"${penWidth() === w ? ' selected' : ''}>${w} pt</option>`).join('')}</select>`;
      box.querySelector('[data-p=ink]')?.addEventListener('change', e => localStorage.setItem('dd.pdfInk', e.target.value));
      box.querySelector('[data-p=pen]')?.addEventListener('change', e => localStorage.setItem('dd.pdfPen', e.target.value));
      return;
    }
    const colorIn = (v, title = 'Colour') => `<input type="color" data-p="color" value="${v}" title="${title}" aria-label="${title}">`;
    let h = '<span class="sep"></span>';
    if (it.type === 'image') {
      h += `<label class="info">Ink <select data-p="tint"><option value="">As is</option>${Object.entries(INK).map(([k, v]) => `<option value="${v}"${it.tint === v ? ' selected' : ''}>${k}</option>`).join('')}</select></label>`;
    } else if (it.type === 'text') {
      h += `<select data-p="font" title="Font">${Object.keys(PDF_FONTS).map(f => `<option${f === it.font ? ' selected' : ''}>${f}</option>`).join('')}</select>
        <input type="number" data-p="size" min="4" max="200" step="1" value="${Math.round(it.size)}" title="Size (pt)" aria-label="Size" class="pdf-num">${colorIn(it.color)}
        <button data-p="edit">Edit text</button>`;
    } else if (it.type === 'ink') {
      h += `${colorIn(it.color)}<select data-p="width" title="Line width">${[1, 2, 3, 5, 8].map(w => `<option value="${w}"${w === it.width ? ' selected' : ''}>${w} pt</option>`).join('')}</select>`;
    } else if (it.type === 'mark') {
      h += colorIn(it.color.slice(0, 7), 'Highlight colour');
    }
    h += `<button data-p="dup" title="Make a copy">Duplicate</button>`;
    if (pages.length > 1) h += `<button data-p="all" title="Put a copy in the same place on every other page">On every page</button>`;
    h += `<button data-p="del">Delete</button>`;
    box.innerHTML = h;
    const set = (fn, rerender = true) => { remember(); fn(); if (it.type === 'text') { renderItems(pi); fitText(layerItem(it.id), it); } else if (rerender) renderItems(pi); changed(); };
    box.querySelector('[data-p=tint]')?.addEventListener('change', e => set(() => it.tint = e.target.value || null));
    box.querySelector('[data-p=font]')?.addEventListener('change', e => set(() => it.font = e.target.value));
    box.querySelector('[data-p=size]')?.addEventListener('change', e => set(() => it.size = clamp(+e.target.value || 12, 4, 200)));
    box.querySelector('[data-p=width]')?.addEventListener('change', e => set(() => it.width = +e.target.value));
    box.querySelector('[data-p=color]')?.addEventListener('change', e => set(() => it.color = it.type === 'mark' ? e.target.value + '66' : e.target.value));
    box.querySelector('[data-p=edit]')?.addEventListener('click', () => editText(layerItem(it.id), it, false));
    box.querySelector('[data-p=del]').onclick = () => deleteItem(it.id);
    box.querySelector('[data-p=dup]').onclick = () => {
      const [W, H] = sizeOf(pages[pi]);
      const copy = JSON.parse(JSON.stringify(it));
      copy.x = clamp(it.x + 14, 0, W - it.w); copy.y = clamp(it.y + 14, 0, H - it.h);
      addItem(pi, copy);
    };
    box.querySelector('[data-p=all]')?.addEventListener('click', () => {
      remember();
      const [W0, H0] = sizeOf(pages[pi]);
      pages.forEach((p, i) => {
        if (i === pi) return;
        const [W, H] = sizeOf(p);
        const copy = JSON.parse(JSON.stringify(it));
        copy.id = 'a' + ++seq;
        // same distance from the nearest edges as on this page
        copy.x = clamp(it.x + it.w / 2 > W0 / 2 ? W - (W0 - it.x) : it.x, 0, W - it.w);
        copy.y = clamp(it.y + it.h / 2 > H0 / 2 ? H - (H0 - it.y) : it.y, 0, H - it.h);
        p.items.push(copy);
        renderItems(i);
      });
      changed();
      toast(`Added to ${pages.length - 1} more page${pages.length === 2 ? '' : 's'}`);
    });
  }
  const penInk = () => localStorage.getItem('dd.pdfInk') || INK.Blue, penWidth = () => +(localStorage.getItem('dd.pdfPen') || 2);
  const layerItem = id => wrap.querySelector(`.pa[data-id="${id}"]`);

  // ---- tools and pointer handling
  function setTool(t) {
    tool = t;
    tab.el.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    wrap.dataset.tool = t;
    renderProps();
  }
  const pointIn = (pageDiv, e) => { const r = pageDiv.getBoundingClientRect(); return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom]; };
  let lastInk = null; // { id, time } – strokes drawn quickly one after another join into one drawing

  wrap.addEventListener('pointerdown', e => {
    const pageDiv = e.target.closest('.pdf-page');
    if (!pageDiv || e.button !== 0 || e.target.closest('.pdf-field')) return;
    const pi = +pageDiv.dataset.i, [W, H] = sizeOf(pages[pi]);
    curPage = pi; updatePageNo();
    const itEl = e.target.closest('.pa');
    if (itEl && edit && (tool === 'select' || tool === 'text')) {
      if (itEl.classList.contains('editing')) return;
      const [it] = findItem(itEl.dataset.id);
      if (e.target.closest('.px')) { e.preventDefault(); deleteItem(it.id); return; }
      e.preventDefault();
      select(it.id);
      const el = layerItem(it.id), resize = !!e.target.closest('.ph');
      const [sx, sy] = pointIn(pageDiv, e), start = { ...it }, before = snapshot();
      let moved = false;
      const move = ev => {
        const [x, y] = pointIn(pageDiv, ev), dx = x - sx, dy = y - sy;
        if (!moved && Math.hypot(dx, dy) * zoom < 3) return;
        moved = true;
        if (resize) {
          let w = Math.max(8, start.w + dx), h = Math.max(8, start.h + dy);
          if (it.type !== 'white' && it.type !== 'mark') { const k = Math.max(w / start.w, h / start.h); w = start.w * k; h = start.h * k; }
          w = Math.min(w, W - it.x); h = Math.min(h, H - it.y);
          if (it.type === 'text') { it.size = clamp(start.size * Math.min(w / start.w, h / start.h), 4, 200); renderItems(pi); fitText(layerItem(it.id), it); return; }
          it.w = w; it.h = h;
          if (it.type === 'ink') renderItems(pi); else place(el, it);
        } else {
          it.x = clamp(start.x + dx, 0, W - it.w); it.y = clamp(start.y + dy, 0, H - it.h);
          place(el, it);
        }
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        if (moved) { undoStack.push(before); redoStack = []; changed(); renderItems(pi); renderProps(); }
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
      return;
    }
    if (!edit) return;
    const [x0, y0] = pointIn(pageDiv, e);
    if (tool === 'select') { select(null); return; }
    e.preventDefault();
    if (tool === 'text') {
      const before = snapshot();
      const it = addItem(pi, { type: 'text', text: '', font: 'Helvetica', size: 14, color: '#111111', x: x0, y: clamp(y0 - 10, 0, H), w: 20, h: 20 });
      undoStack.pop(); // the edit itself records the undo step
      const el = layerItem(it.id);
      fitText(el, it);
      setTool('select');
      setTimeout(() => editText(el, it, true, before), 0);
      return;
    }
    const layer = pageDiv.querySelector('.pdf-layer');
    if (tool === 'draw') {
      const pts = [x0, y0], width = penWidth(), color = penInk();
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'pdf-live');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      Object.entries({ fill: 'none', stroke: color, 'stroke-width': width * zoom, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }).forEach(([k, v]) => path.setAttribute(k, v));
      svg.append(path);
      layer.append(svg);
      const draw = () => path.setAttribute('d', pts.reduce((d, v, k) => k % 2 ? d + ` ${v * zoom}` : d + `${k ? 'L' : 'M'}${v * zoom}`, '') + (pts.length === 2 ? 'l0.01 0' : ''));
      draw();
      const move = ev => { const [x, y] = pointIn(pageDiv, ev); pts.push(clamp(x, 0, W), clamp(y, 0, H)); draw(); };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        svg.remove();
        // join with the previous stroke when drawn right after it on the same page (letters of a signature)
        const [prev, ppi] = lastInk && Date.now() - lastInk.time < 2500 ? findItem(lastInk.id) : [null, -1];
        const strokes = [pts];
        if (prev && ppi === pi && !prev.turn) {
          for (const s of prev.strokes) strokes.unshift(s.map((v, k) => k % 2 ? prev.y + v * prev.h : prev.x + v * prev.w));
        }
        const all = strokes.flat(), xs = all.filter((_, k) => !(k % 2)), ys = all.filter((_, k) => k % 2);
        const pad = width;
        let bx = Math.min(...xs) - pad, by = Math.min(...ys) - pad, bw = Math.max(...xs) - bx + pad, bh = Math.max(...ys) - by + pad;
        const it = { type: 'ink', color, width, x: bx, y: by, w: bw, h: bh, strokes: strokes.map(s => s.map((v, k) => k % 2 ? (v - by) / bh : (v - bx) / bw)) };
        if (prev && ppi === pi && !prev.turn) {
          remember();
          Object.assign(prev, it);
          renderItems(pi);
          changed();
          lastInk.time = Date.now();
        } else {
          const made = addItem(pi, it, { select: false });
          lastInk = { id: made.id, time: Date.now() };
        }
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
      return;
    }
    if (tool === 'white' || tool === 'mark') {
      const box = document.createElement('div');
      box.className = `pdf-live pa-${tool}`;
      layer.append(box);
      let r = null;
      const move = ev => {
        const [x, y] = pointIn(pageDiv, ev);
        r = { x: clamp(Math.min(x, x0), 0, W), y: clamp(Math.min(y, y0), 0, H) };
        r.w = clamp(Math.max(x, x0), 0, W) - r.x; r.h = clamp(Math.max(y, y0), 0, H) - r.y;
        Object.assign(box.style, { left: r.x * zoom + 'px', top: r.y * zoom + 'px', width: r.w * zoom + 'px', height: r.h * zoom + 'px' });
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        box.remove();
        if (!r || r.w < 3 || r.h < 3) return;
        addItem(pi, { type: tool, color: tool === 'mark' ? '#ffe14d66' : '#ffffff', ...r }, { select: false });
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    }
  });
  wrap.addEventListener('dblclick', e => {
    const itEl = e.target.closest('.pa-text');
    if (!itEl || !edit) return;
    const [it] = findItem(itEl.dataset.id);
    if (it) editText(itEl, it, false);
  });

  // ---- pages
  function updatePageNo() {
    const n = q('[data-a=pageno]');
    if (n) n.textContent = pages.length ? `Page ${curPage + 1} of ${pages.length}` : 'No pages';
    tab.el.querySelectorAll('[data-a=rotL],[data-a=rotR],[data-a=delPage]').forEach(b => b.disabled = !pages.length);
  }
  body.addEventListener('scroll', debounce(() => {
    const mid = body.scrollTop + body.clientHeight / 3;
    const i = [...wrap.children].findIndex(el => el.offsetTop + el.offsetHeight > mid);
    if (i >= 0 && i !== curPage) { curPage = i; updatePageNo(); }
  }, 60));
  function rotatePage(i, quarter) {
    const p = pages[i];
    if (!p) return;
    remember();
    const [W, H] = sizeOf(p);
    // items turn with the page so they keep their place on the paper
    for (const it of p.items) {
      const { x, y, w, h } = it;
      if (quarter > 0) Object.assign(it, { x: H - y - h, y: x, w: h, h: w });
      else Object.assign(it, { x: y, y: W - x - w, w: h, h: w });
      it.turn = (it.turn + quarter + 4) % 4;
    }
    p.rot = (p.rot + quarter * 90 + 360) % 360;
    renderAll();
    changed();
  }
  function removePage(i) {
    if (!pages[i]) return;
    if (pages.length === 1) return toast('A PDF needs at least one page');
    remember();
    pages.splice(i, 1);
    curPage = Math.min(curPage, pages.length - 1);
    if (findItem(sel)[1] < 0) sel = null;
    renderAll();
    changed();
    toast(`Removed page ${i + 1}. ${isMac ? '⌘' : 'Ctrl+'}Z brings it back.`);
  }

  // ---- zoom
  function fitZoom() {
    const widest = Math.max(...pages.map(p => sizeOf(p)[0]), 100);
    return clamp((body.clientWidth - 48) / widest, 0.25, 2);
  }
  function setZoom(z, keep = true) {
    const ratio = body.scrollHeight ? (body.scrollTop + body.clientHeight / 2) / body.scrollHeight : 0;
    zoom = clamp(z, 0.25, 4);
    renderAll();
    if (keep) body.scrollTop = ratio * body.scrollHeight - body.clientHeight / 2;
  }
  const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
  q('[data-a=zoomIn]').onclick = () => { fitted = false; setZoom(STEPS.find(s => s > zoom + 0.01) || 4); };
  q('[data-a=zoomOut]').onclick = () => { fitted = false; setZoom([...STEPS].reverse().find(s => s < zoom - 0.01) || 0.25); };
  q('[data-a=zoom]').onclick = () => { fitted = true; setZoom(fitZoom()); };
  body.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    fitted = false;
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  const ro = new ResizeObserver(debounce(() => { if (fitted && body.clientWidth && Math.abs(fitZoom() - zoom) > 0.01) setZoom(fitZoom()); }, 120));
  ro.observe(body);

  // ---- toolbar
  if (edit) {
    tab.el.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { setTool(b.dataset.tool); if (b.dataset.tool !== 'select') select(null); });
    q('[data-a=sig]').onclick = e => signatureMenu(e.currentTarget);
    q('[data-a=pic]').onclick = addPictureFromDevice;
    q('[data-a=rotL]').onclick = () => rotatePage(curPage, -1);
    q('[data-a=rotR]').onclick = () => rotatePage(curPage, 1);
    q('[data-a=delPage]').onclick = () => removePage(curPage);
    q('[data-a=organize]').onclick = () => organize();
  }
  const onKey = e => {
    if (org || active !== tab || isTyping(e.target) || document.querySelector('dialog[open]')) return;
    const [it, pi] = findItem(sel);
    const mod = isMac ? e.metaKey : e.ctrlKey;
    // (the Mac app's Edit menu calls redo itself)
    if (mod && e.key.toLowerCase() === 'z' && e.shiftKey && edit && Host.kind !== 'mac') { e.preventDefault(); redo(); return; }
    if (!it || !edit) { if (e.key === 'Escape') setTool('select'); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteItem(); }
    else if (e.key === 'Escape') select(null);
    else if (e.key === 'Enter' && it.type === 'text') { e.preventDefault(); editText(layerItem(it.id), it, false); }
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const [W, H] = sizeOf(pages[pi]), d = e.shiftKey ? 10 : 1;
      remember();
      if (e.key === 'ArrowLeft') it.x = clamp(it.x - d, 0, W - it.w);
      if (e.key === 'ArrowRight') it.x = clamp(it.x + d, 0, W - it.w);
      if (e.key === 'ArrowUp') it.y = clamp(it.y - d, 0, H - it.h);
      if (e.key === 'ArrowDown') it.y = clamp(it.y + d, 0, H - it.h);
      place(layerItem(it.id), it);
      changed();
    }
  };
  document.addEventListener('keydown', onKey);

  function restore(s) {
    const o = JSON.parse(s);
    pages = o.pages; sel = o.sel;
    curPage = Math.min(curPage, pages.length - 1);
    renderAll();
    changed();
  }
  function undo() {
    if (!undoStack.length) return toast('Nothing to undo');
    redoStack.push(snapshot());
    restore(undoStack.pop());
  }
  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    restore(redoStack.pop());
  }

  // ---- writing the PDF
  async function textAsPicture(it) {
    // for characters the built-in PDF fonts can't show (non-Latin scripts, emoji)
    const k = 4, lines = it.text.split('\n'), c = newCanvas(10, 10), ctx = c.getContext('2d');
    const font = `${it.size * k}px ${PDF_FONTS[it.font]}`;
    ctx.font = font;
    const [lw, lh] = local(it);
    c.width = Math.ceil(lw * k); c.height = Math.ceil(lh * k);
    ctx.font = font; ctx.fillStyle = it.color; ctx.textBaseline = 'alphabetic';
    lines.forEach((l, n) => ctx.fillText(l, TEXT_PAD * k, (TEXT_PAD + n * it.size * 1.2 + PDF_ASCENT[it.font] * it.size) * k));
    return c.toDataURL('image/png');
  }
  async function build() {
    const PL = await PdfLibs.write();
    const loaded = [];
    const loadDoc = di => loaded[di] ||= PL.PDFDocument.load(docs[di].bytes, { updateMetadata: di !== 0 }).catch(e => {
      if (/encrypt/i.test(e.message)) throw new Error(di ? 'An added PDF is locked against changes (it’s encrypted).' : 'This PDF is locked against changes (it’s encrypted), so it can’t be saved here.');
      throw e;
    });
    await applyForms(PL, loadDoc);
    // the file's own pages in their own order: edit it in place (keeps bookmarks, forms, metadata)
    const inPlace = pages.every((p, i) => srcDoc[p.src] === 0 && (!i || p.src > pages[i - 1].src));
    let out;
    if (inPlace) {
      out = await loadDoc(0);
      const keep = new Set(pages.map(p => p.src));
      for (let i = src.length - 1; i >= 0; i--) if (srcDoc[i] === 0 && !keep.has(i)) out.removePage(srcNo[i]);
    } else {
      out = await PL.PDFDocument.create();
      // fields can't move between files, so their filled-in values are printed onto the pages
      let flattened = false;
      for (const d of new Set(pages.map(p => srcDoc[p.src]))) {
        try { const form = (await loadDoc(d)).getForm(); if (form.getFields().length) { form.flatten(); flattened = true; } } catch (e) { console.warn('flatten', e); }
      }
      if (flattened && !build.warned) { build.warned = true; toast('Pages were rearranged, so form fields were filled in permanently (they can’t be edited in the saved PDF).', 6000); }
      for (const p of pages) {
        const [cp] = await out.copyPages(await loadDoc(srcDoc[p.src]), [srcNo[p.src]]);
        out.addPage(cp);
      }
    }
    const outPages = out.getPages(), fonts = {}, pics = new Map();
    const fontFor = async name => fonts[name] ||= await out.embedFont(PL.StandardFonts[{ Helvetica: 'Helvetica', Times: 'TimesRoman', Courier: 'Courier' }[name]]);
    const embedPic = async url => {
      if (pics.has(url)) return pics.get(url);
      const b = base64ToBytes(url.slice(url.indexOf(',') + 1));
      const img = url.startsWith('data:image/jpeg') ? await out.embedJpg(b) : await out.embedPng(b);
      pics.set(url, img);
      return img;
    };
    for (const [i, p] of pages.entries()) {
      const page = outPages[i], R = rotOf(p), vp = viewport(p);
      page.setRotation(PL.degrees(R));
      for (const it of p.items) {
        const [lw, lh] = local(it);
        // a point in the item's own (unturned) box → a point on the page as shown → PDF coordinates
        const toPdf = (lx, ly) => {
          const { x, y, w, h } = it;
          const v = [[x + lx, y + ly], [x + w - ly, y + lx], [x + w - lx, y + h - ly], [x + ly, y + h - lx]][it.turn];
          return vp.convertToPdfPoint(v[0], v[1]);
        };
        const rotate = PL.degrees(((R - it.turn * 90) % 360 + 360) % 360);
        const [ax, ay] = toPdf(0, lh); // bottom-left of the item
        if (it.type === 'image') {
          const img = await embedPic(await tintPicture(images.get(it.img), it.tint));
          page.drawImage(img, { x: ax, y: ay, width: lw, height: lh, rotate });
        } else if (it.type === 'white' || it.type === 'mark') {
          const [r, g, b] = hexRGB(it.color);
          page.drawRectangle({ x: ax, y: ay, width: lw, height: lh, rotate, color: PL.rgb(r, g, b), ...(it.type === 'mark' ? { opacity: parseInt(it.color.slice(7, 9) || 'ff', 16) / 255, blendMode: PL.BlendMode.Multiply } : {}) });
        } else if (it.type === 'ink') {
          const [r, g, b] = hexRGB(it.color);
          const d = it.strokes.map(s => {
            let path = '';
            for (let k = 0; k < s.length; k += 2) { const [px, py] = toPdf(s[k] * lw, s[k + 1] * lh); path += `${k ? 'L' : 'M'}${px.toFixed(2)} ${(-py).toFixed(2)}`; }
            return s.length === 2 ? path + 'l0.01 0' : path;
          }).join('');
          page.drawSvgPath(d, { x: 0, y: 0, borderColor: PL.rgb(r, g, b), borderWidth: it.width, borderLineCap: PL.LineCapStyle.Round });
        } else if (it.type === 'text') {
          const font = await fontFor(it.font), [r, g, b] = hexRGB(it.color);
          let ok = true;
          try { font.encodeText(it.text.replace(/\n/g, '')); } catch { ok = false; }
          if (!ok) {
            const img = await embedPic(await textAsPicture(it));
            page.drawImage(img, { x: ax, y: ay, width: lw, height: lh, rotate });
            continue;
          }
          it.text.split('\n').forEach((line, n) => {
            if (!line) return;
            const [tx, ty] = toPdf(TEXT_PAD, TEXT_PAD + n * it.size * 1.2 + PDF_ASCENT[it.font] * it.size);
            page.drawText(line, { x: tx, y: ty, size: it.size, font, color: PL.rgb(r, g, b), rotate });
          });
        }
      }
    }
    try { return await out.save(); }
    catch (e) { if (/encode/i.test(e.message)) return out.save({ updateFieldAppearances: false }); throw e; }
  }

  // ---- page organiser (pdftools.js)
  let org = null;
  async function thumb(i, maxW, maxH) {
    const p = pages[i], [w, h] = sizeOf(p), k = Math.min(maxW / w, maxH / h) * Math.min(2, devicePixelRatio || 1);
    const vp = viewport(p, k), c = newCanvas(vp.width, vp.height);
    await src[p.src].render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    return c;
  }
  function freshIds(list) { // duplicated pages get their own copies of items
    const seen = new Set();
    for (const p of list) for (const it of p.items) { if (seen.has(it.id)) it.id = 'a' + ++seq; seen.add(it.id); }
    return list;
  }
  async function pagesAsPdf(groups, label) {
    try {
      toast('Preparing…', 1500);
      const PL = await PdfLibs.write(), full = await PL.PDFDocument.load(await build());
      for (const [k, g] of groups.entries()) {
        const out = await PL.PDFDocument.create();
        for (const cp of await out.copyPages(full, g)) out.addPage(cp);
        const name = `${baseName(tab.name)} ${label(g, k)}.pdf`;
        await openPdfBytes(name, await out.save(), { background: groups.length > 1 });
      }
      if (groups.length > 1) toast(`Opened ${groups.length} PDFs in new tabs. Save each one to keep it.`, 4000);
    } catch (e) { toast(`Couldn't make the PDF: ${e.message}`, 5000); }
  }
  const pagesLabel = g => g.length === 1 ? `page ${g[0] + 1}` : g.every((x, k) => !k || x === g[k - 1] + 1) ? `pages ${g[0] + 1}-${g.at(-1) + 1}` : `${g.length} pages`;
  async function addPdfAt(at) {
    const refs = (await pickRefs({ accept: '.pdf,application/pdf' })).filter(r => isPdfName(r.name));
    let n = 0;
    for (const r of refs) n += await insertPdf(await readBytes(r), at + n, r.name);
    if (n) { toast(`Added ${n} page${n === 1 ? '' : 's'}`); org?.selectRange(at, at + n); }
    return n;
  }
  async function addPicturesAt(at) {
    const refs = (await pickRefs({ accept: 'image/*' })).filter(r => isPictureName(r.name));
    if (!refs.length) return 0;
    try {
      const n = await insertPdf(await combineToPdf(refs), at, 'the pictures');
      if (n) { toast(`Added ${n} picture page${n === 1 ? '' : 's'}`); org?.selectRange(at, at + n); }
      return n;
    } catch (e) { toast(`Couldn't add the pictures: ${e.message}`, 5000); return 0; }
  }
  function organize() {
    if (org) return;
    org = PdfOrganizer(tab.el, {
      pages: () => pages,
      thumb,
      apply(list, note) { remember(); pages = freshIds(list); curPage = Math.min(curPage, pages.length - 1); if (findItem(sel)[1] < 0) sel = null; renderAll(); changed(); if (note) toast(note, 1200); },
      rotate(ids, quarter) { for (const i of ids) rotatePage(i, quarter); org.refresh(); },
      addPdf: addPdfAt,
      addPictures: addPicturesAt,
      extract: ids => pagesAsPdf([ids], g => pagesLabel(g)),
      split: groups => pagesAsPdf(groups, g => pagesLabel(g)),
      close(goTo) {
        org?.dispose(); org = null;
        if (goTo != null) { curPage = goTo; pageEl(goTo)?.scrollIntoView({ block: 'start' }); updatePageNo(); }
      },
    });
  }

  async function print() {
    try {
      toast('Preparing pages…', 1500);
      const data = await build();
      const pd = await lib.getDocument({ data, isEvalSupported: false }).promise;
      const sheets = [];
      let first = null;
      for (let n = 1; n <= pd.numPages; n++) {
        const pg = await pd.getPage(n), vp = pg.getViewport({ scale: 2 });
        const c = newCanvas(vp.width, vp.height);
        await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        first ||= pg.getViewport({ scale: 1 });
        const sh = document.createElement('div');
        sh.className = 'pp-sheet pdf-sheet';
        sh.append(Object.assign(document.createElement('img'), { src: c.toDataURL('image/jpeg', 0.92) }));
        sheets.push(sh);
      }
      pd.destroy();
      const w = first.width / 0.75, h = first.height / 0.75;
      sheets.forEach(s => s.style.width = w + 'px');
      printSheets(sheets, { w, h, css: `${first.width}pt ${first.height}pt` });
    } catch (e) { toast(`Couldn't print: ${e.message}`, 5000); }
  }

  tab.view = {
    onShow: () => { if (fitted && body.clientWidth && Math.abs(fitZoom() - zoom) > 0.01) setZoom(fitZoom(), false); },
    undo: edit ? undo : null,
    redo: edit ? redo : null,
    print,
    serialize: async () => {
      document.activeElement?.blur?.();
      return { name: extOf(tab.name) === 'pdf' ? tab.name : baseName(tab.name) + '.pdf', data: await build(), mime: 'application/pdf' };
    },
    exports: () => [
      { label: 'Save a copy as PDF…', action: async () => { try { await exportOut({ name: `${baseName(tab.name)} (signed).pdf`, data: new Blob([await build()], { type: 'application/pdf' }) }); } catch (e) { toast(`Couldn't save: ${e.message}`, 5000); } } },
      { label: `Print (${MOD}P)…`, action: print },
      ...(edit ? ['-',
        { label: 'Organise pages (reorder, extract, split)…', action: organize },
        { label: 'Add pages from another PDF…', action: () => addPdfAt(curPage + 1) },
        { label: 'Add pictures as pages…', action: () => addPicturesAt(curPage + 1) },
        { label: 'Extract pages as a new PDF…', action: () => {
          const ans = prompt(`Which pages? (1-${pages.length}, e.g. 1-3, 5)`, `${curPage + 1}`);
          const g = ans && parseRanges(ans, pages.length);
          if (!g?.length) return ans && toast('Use page numbers like 1-3, 5');
          pagesAsPdf([g.flat()], x => pagesLabel(x));
        } },
        ...(formVals.size ? [{ label: 'Clear all form fields', action: () => {
          if (!confirm('Empty every form field in this PDF?')) return;
          for (const [k, v] of formVals) { formVals.set(k, typeof v === 'boolean' ? false : ''); formChanged.add(k); }
          renderAll(); changed();
        } }] : []),
      ] : []),
      '-',
      { label: 'Save this page as a picture (PNG)', action: async () => {
        const p = pages[curPage];
        const vp = viewport(p, 2), c = newCanvas(vp.width, vp.height);
        await src[p.src].render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        c.toBlob(b => exportOut({ data: b, name: `${baseName(tab.name)} page ${curPage + 1}.png` }), 'image/png');
      } },
    ],
    dispose: () => { org?.dispose(); io.disconnect(); ro.disconnect(); document.removeEventListener('keydown', onKey); document.querySelector('.sigmenu')?.remove(); docs.forEach(d => d.pdf.destroy()); },
    insertPdf, organize,
  };
  wireToolbar(tab);
  zoom = body.clientWidth ? fitZoom() : 1;
  renderAll();
  setTool('select');
}
