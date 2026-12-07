'use strict';
// Document editor tools: fonts, floating format bar, table tools, paged print preview.

// ================================================================ fonts: system, Google web fonts, and fonts uploaded in Settings
const DocFonts = (() => {
  const SYSTEM = [
    ['Sans serif', ['Arial', 'Helvetica Neue', 'Avenir Next', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Gill Sans', 'Calibri', 'Segoe UI']],
    ['Serif', ['Georgia', 'Times New Roman', 'Palatino', 'Garamond', 'Baskerville', 'Cambria', 'Iowan Old Style']],
    ['Monospace', ['Courier New', 'Menlo', 'Consolas']],
  ];
  const WEB = ['Inter', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Merriweather', 'Playfair Display', 'Lora', 'Source Code Pro'];
  let custom = []; // [{ family, file, data (data URL), weight, style }]
  const webLoaded = new Set();
  const generic = f => /mono|code|courier|menlo|consolas/i.test(f) ? 'monospace'
    : !/sans/i.test(f) && /serif|georgia|times|palatino|garamond|baskerville|cambria|iowan|merriweather|playfair|lora/i.test(f) ? 'serif' : 'sans-serif';
  const stack = f => `"${f}", ${generic(f)}`;
  const first = ff => (ff || '').split(',')[0].trim().replace(/^["']|["']$/g, '');

  function loadWeb(f) {
    if (!WEB.includes(f) || webLoaded.has(f) || !navigator.onLine) return;
    webLoaded.add(f);
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = `https://fonts.googleapis.com/css2?family=${f.replace(/ /g, '+')}:wght@400;700&display=swap`;
    document.head.append(l);
  }
  // web fonts used in a document are fetched when it opens
  const ensure = root => root.querySelectorAll('[style*="font-family"], font[face]').forEach(el => loadWeb(first(el.style.fontFamily || el.getAttribute('face'))));

  const faceOf = name => ({
    weight: /black|heavy/i.test(name) ? '900' : /extra.?bold/i.test(name) ? '800' : /semi.?bold|demi/i.test(name) ? '600' : /bold/i.test(name) ? '700'
      : /medium/i.test(name) ? '500' : /extra.?light|ultra.?light/i.test(name) ? '200' : /light/i.test(name) ? '300' : /thin|hairline/i.test(name) ? '100' : '400',
    style: /italic|oblique/i.test(name) ? 'italic' : 'normal',
  });
  const familyOf = name => name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/\[.*\]/, '')
    .replace(/[-_ ]?(regular|book|roman|normal|bold|italic|oblique|semi.?bold|demi.?bold|extra.?bold|black|heavy|medium|light|extra.?light|ultra.?light|thin|hairline|variable|vf)+$/i, '')
    .replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim() || 'Custom font';
  async function register(f) {
    try {
      const face = new FontFace(f.family, `url(${f.data})`, { weight: f.weight, style: f.style });
      document.fonts.add(await face.load());
    } catch (e) { console.warn('font', f.file, e); }
  }
  const changed = () => window.dispatchEvent(new Event('dd-fonts'));
  async function init() {
    custom = (await Store.get('fonts')) || [];
    await Promise.all(custom.map(register));
    changed();
  }
  async function add(files) {
    let n = 0;
    for (const file of files) {
      if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) continue;
      const f = { family: familyOf(file.name), file: file.name, data: await blobToDataURL(file), ...faceOf(file.name) };
      custom = custom.filter(x => x.file !== f.file);
      custom.push(f);
      await register(f);
      n++;
    }
    if (n) { await Store.set('fonts', custom); changed(); }
    return n;
  }
  async function remove(family) {
    custom = custom.filter(x => x.family !== family);
    for (const face of [...document.fonts]) if (face.family.replace(/"/g, '') === family) document.fonts.delete(face);
    await Store.set('fonts', custom);
    changed();
  }
  const families = () => [...new Set(custom.map(f => f.family))].sort();
  const options = () => `<option value="">Default font</option>`
    + (families().length ? `<optgroup label="Your fonts">${families().map(f => `<option>${esc(f)}</option>`).join('')}</optgroup>` : '')
    + SYSTEM.map(([g, list]) => `<optgroup label="${g}">${list.map(f => `<option>${f}</option>`).join('')}</optgroup>`).join('')
    + `<optgroup label="Web fonts (Google Fonts)">${WEB.map(f => `<option>${f}</option>`).join('')}</optgroup>`;
  const known = f => families().includes(f) || WEB.includes(f) || SYSTEM.some(([, l]) => l.includes(f));
  return { init, add, remove, families, custom: () => custom, options, known, stack, first, loadWeb, ensure };
})();
DocFonts.init();

// font sizes map onto the browser's 1–7 scale, which lands on standard point sizes
const DOC_SIZES = [[1, 8], [2, 10], [3, 12], [4, 14], [5, 18], [6, 24], [7, 36]];
const SIZE_KEYWORD_PT = { 'x-small': 7.5, small: 10, medium: 12, large: 13.5, 'x-large': 18, 'xx-large': 24, 'xxx-large': 36, '-webkit-xxx-large': 36 };
function cssSizeToPt(v) {
  if (!v) return null;
  if (SIZE_KEYWORD_PT[v]) return SIZE_KEYWORD_PT[v];
  const m = /^([\d.]+)(px|pt|em|rem)?$/.exec(v);
  if (!m) return null;
  const n = +m[1];
  return m[2] === 'pt' ? n : m[2] === 'em' || m[2] === 'rem' ? n * 12 : n * 0.75;
}

const TEXT_COLORS = ['#1b2530', '#5d6a77', '#9aa5b1', '#c0392b', '#d35400', '#b7950b', '#1e8449', '#117a8b', '#2b59c3', '#7d3c98'];
const HILITE_COLORS = ['#fff3a3', '#ffd8a8', '#ffc9c9', '#d3f9d8', '#c5f6fa', '#d0ebff', '#e5dbff', '#f1f3f5'];
const TABLE_STYLES = [['grid', 'Grid'], ['striped', 'Striped rows'], ['minimal', 'Lines only'], ['dark', 'Dark header'], ['plain', 'No borders']];

const ICON = {
  code: '<svg viewBox="0 0 20 20"><path d="M7 5 3 10l4 5M13 5l4 5-4 5"/></svg>',
  list: '<svg viewBox="0 0 20 20"><circle cx="4" cy="5.5" r="1.2"/><circle cx="4" cy="10" r="1.2"/><circle cx="4" cy="14.5" r="1.2"/><path d="M8 5.5h9M8 10h9M8 14.5h9"/></svg>',
  align: '<svg viewBox="0 0 20 20"><path d="M3 5h14M3 10h9M3 15h12"/></svg>',
  link: '<svg viewBox="0 0 20 20"><path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5L10 5M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1"/></svg>',
  color: '<svg viewBox="0 0 20 20"><path d="M6 14 10 4l4 10M7.4 10.5h5.2"/><rect class="sw" x="3" y="16" width="14" height="2.5" rx="1"/></svg>',
  hilite: '<svg viewBox="0 0 20 20"><path d="m12 3 5 5-7 7H5v-5z"/><rect class="sw" x="3" y="16" width="14" height="2.5" rx="1"/></svg>',
  caret: '<svg class="cv" viewBox="0 0 10 10"><path d="m2.5 4 2.5 2.5L7.5 4"/></svg>',
};

// popup next to a button that never takes focus, so the text selection in the document stays put
function docPopover(anchor, fill) {
  let p = document.getElementById('docpop');
  if (!p) {
    p = document.createElement('div');
    p.id = 'docpop';
    p.className = 'menu dpop hide';
    document.body.append(p);
    p.addEventListener('mousedown', e => { if (!e.target.closest('input, select, label')) e.preventDefault(); });
    document.addEventListener('mousedown', e => { if (!e.target.closest('#docpop') && !e.target.closest('[data-pop]')) p.classList.add('hide'); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') p.classList.add('hide'); });
  }
  if (!p.classList.contains('hide') && p._anchor === anchor) { p.classList.add('hide'); return null; }
  p._anchor = anchor;
  p.innerHTML = '';
  fill(p, () => p.classList.add('hide'));
  p.classList.remove('hide');
  const r = anchor.getBoundingClientRect();
  p.style.left = Math.max(8, Math.min(r.left, innerWidth - p.offsetWidth - 8)) + 'px';
  const below = r.bottom + 6;
  p.style.top = (below + p.offsetHeight > innerHeight - 8 ? Math.max(8, r.top - p.offsetHeight - 6) : below) + 'px';
  return p;
}
function docMenu(anchor, items) {
  docPopover(anchor, (p, close) => {
    for (const it of items) {
      if (it === '-') { p.append(document.createElement('hr')); continue; }
      const b = document.createElement('button');
      b.innerHTML = it.html || esc(it.label);
      if (it.on) b.classList.add('on');
      b.disabled = !!it.disabled;
      b.onclick = () => { close(); it.action(); };
      p.append(b);
    }
  });
}
function swatchPopover(anchor, colors, label, noneLabel, pick) {
  docPopover(anchor, (p, close) => {
    p.innerHTML = `<div class="dp-title">${esc(label)}</div><div class="swatches">${colors.map(c => `<button class="swatch" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div>
      <button data-c="">${esc(noneLabel)}</button>`;
    p.onclick = e => { const b = e.target.closest('[data-c]'); if (b) { close(); pick(b.dataset.c); } };
  });
}

// ================================================================ tables
const tableHTMLFor = ({ cols, rows, header = false, firstCol = false, style = 'grid', names = null }) => {
  const cell = (tag, txt = '') => `<${tag}>${txt ? esc(txt) : '<br>'}</${tag}>`;
  const head = header ? `<thead><tr>${Array.from({ length: cols }, (_, i) => cell('th', names?.[i])).join('')}</tr></thead>` : '';
  const body = Array.from({ length: header ? Math.max(1, rows - 1) : rows }, () =>
    `<tr>${Array.from({ length: cols }, (_, i) => cell(i === 0 && firstCol ? 'th' : 'td')).join('')}</tr>`).join('');
  return `<table class="dd-t-${style}">${head}<tbody>${body}</tbody></table><p><br></p>`;
};
const TABLE_PRESETS = [
  { label: 'Grid with header row', cols: 3, rows: 4, header: true },
  { label: 'Striped list', cols: 4, rows: 6, header: true, style: 'striped' },
  { label: 'Lines only', cols: 3, rows: 5, header: true, style: 'minimal' },
  { label: 'Dark header', cols: 3, rows: 4, header: true, style: 'dark' },
  { label: 'Key / value (2 columns)', cols: 2, rows: 5, firstCol: true },
  { label: 'Comparison (header row + column)', cols: 4, rows: 5, header: true, firstCol: true },
  { label: 'Task tracker', cols: 4, rows: 6, header: true, style: 'striped', names: ['Task', 'Owner', 'Due', 'Status'] },
  { label: 'Meeting notes', cols: 3, rows: 4, header: true, style: 'minimal', names: ['Topic', 'Notes', 'Action items'] },
  { label: 'Schedule (Mon–Fri)', cols: 6, rows: 5, header: true, firstCol: true, names: ['Time', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] },
];
function tableInsertPopover(anchor, insert) {
  docPopover(anchor, (p, close) => {
    const R = 8, C = 10;
    p.classList.add('tpick');
    p.innerHTML = `<div class="dp-title">Insert table <span class="tp-size">3 × 3</span></div>
      <div class="tp-grid" style="grid-template-columns:repeat(${C},16px)">${Array.from({ length: R * C }, (_, i) => `<span data-r="${Math.floor(i / C) + 1}" data-c="${i % C + 1}"></span>`).join('')}</div>
      <label class="tp-check"><input type="checkbox" data-h checked> Header row</label>
      <hr><div class="dp-title">Ready-made</div>
      ${TABLE_PRESETS.map((t, i) => `<button data-p="${i}">${esc(t.label)}</button>`).join('')}`;
    const grid = p.querySelector('.tp-grid'), size = p.querySelector('.tp-size'), hdr = p.querySelector('[data-h]');
    grid.addEventListener('mouseover', e => {
      const s = e.target.closest('span');
      if (!s) return;
      const r = +s.dataset.r, c = +s.dataset.c;
      size.textContent = `${c} × ${r}`;
      for (const x of grid.children) x.classList.toggle('on', +x.dataset.r <= r && +x.dataset.c <= c);
    });
    grid.addEventListener('click', e => {
      const s = e.target.closest('span');
      if (!s) return;
      close();
      insert(tableHTMLFor({ cols: +s.dataset.c, rows: +s.dataset.r + (hdr.checked ? 1 : 0), header: hdr.checked }));
    });
    p.addEventListener('click', e => {
      const b = e.target.closest('[data-p]');
      if (b) { close(); insert(tableHTMLFor(TABLE_PRESETS[+b.dataset.p])); }
    });
  });
}

// ================================================================ floating format bar + table bar for a document page
function DocTools(tab, page, { exec, onEdit, blockFormat }) {
  const bubble = document.createElement('div');
  bubble.className = 'dbubble hide';
  bubble.innerHTML = `
    <button data-pop="style" title="Text style and size">Aa${ICON.caret}</button>
    <span class="bsep"></span>
    <button data-cmd="bold" title="Bold"><b>B</b></button>
    <button data-cmd="italic" title="Italic"><i>I</i></button>
    <button data-cmd="underline" title="Underline"><u>U</u></button>
    <button data-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>
    <button data-b="code" title="Inline code">${ICON.code}</button>
    <span class="bsep"></span>
    <button data-pop="color" title="Text colour">${ICON.color}${ICON.caret}</button>
    <button data-pop="hilite" title="Highlight">${ICON.hilite}${ICON.caret}</button>
    <span class="bsep"></span>
    <button data-pop="list" title="Lists">${ICON.list}${ICON.caret}</button>
    <button data-pop="align" title="Alignment">${ICON.align}${ICON.caret}</button>
    <span class="bsep"></span>
    <button data-b="link" title="Link">${ICON.link}</button>`;
  const tbar = document.createElement('div');
  tbar.className = 'dbubble dtable hide';
  tbar.innerHTML = `
    <button data-t="rowAbove" title="Insert row above">＋ Row ↑</button>
    <button data-t="rowBelow" title="Insert row below">＋ Row ↓</button>
    <button data-t="colLeft" title="Insert column left">＋ Col ←</button>
    <button data-t="colRight" title="Insert column right">＋ Col →</button>
    <span class="bsep"></span>
    <button data-t="delRow" title="Delete row">− Row</button>
    <button data-t="delCol" title="Delete column">− Col</button>
    <span class="bsep"></span>
    <button data-t="header" title="Use the first row as a header (repeats on every printed page)">Header row</button>
    <button data-t="firstCol" title="Use the first column as a header">Header col</button>
    <button data-pop="tstyle" title="Table style">Style${ICON.caret}</button>
    <span class="bsep"></span>
    <button data-t="delTable" title="Delete table">Delete table</button>`;
  tab.el.append(bubble, tbar);
  const body = page.parentElement;

  // ---------------------------------------------------------------- helpers
  const selInPage = () => { const s = getSelection(); return s.rangeCount && page.contains(s.anchorNode) ? s : null; };
  const nodeEl = n => n && (n.nodeType === 1 ? n : n.parentElement);
  const closestIn = (n, sel) => { const e = nodeEl(n)?.closest(sel); return e && page.contains(e) ? e : null; };
  const withCSS = (cmd, val) => {
    try { document.execCommand('styleWithCSS', false, true); } catch { /* */ }
    exec(cmd, val);
    try { document.execCommand('styleWithCSS', false, false); } catch { /* */ }
  };
  const caretInto = el => {
    const r = document.createRange();
    r.selectNodeContents(el); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  };
  function toggleCode() {
    const s = selInPage();
    if (!s) return;
    const code = closestIn(s.anchorNode, 'code');
    if (code && !closestIn(s.anchorNode, 'pre')) {
      const r = document.createRange(); r.selectNode(code);
      s.removeAllRanges(); s.addRange(r);
      exec('insertText', code.textContent);
    } else if (!s.isCollapsed) exec('insertHTML', `<code>${esc(s.toString())}</code>`);
  }
  function link() {
    const s = selInPage();
    const a = s && closestIn(s.anchorNode, 'a');
    const url = prompt(a ? 'Link address (leave empty to remove the link):' : 'Link address:', a ? a.getAttribute('href') : 'https://');
    if (url === null) return;
    if (a && !url.trim()) {
      const r = document.createRange(); r.selectNodeContents(a); s.removeAllRanges(); s.addRange(r);
      exec('unlink');
    } else if (url && url !== 'https://') exec('createLink', /^[\w+.-]+:|^#|^\//.test(url) ? url : 'https://' + url);
  }
  const API = {
    style: anchor => docMenu(anchor, [
      { html: 'Normal text', action: () => blockFormat('p') },
      { html: '<b style="font-size:20px">Heading 1</b>', action: () => blockFormat('h1') },
      { html: '<b style="font-size:17px">Heading 2</b>', action: () => blockFormat('h2') },
      { html: '<b>Heading 3</b>', action: () => blockFormat('h3') },
      { html: '<i>Quote</i>', action: () => blockFormat('blockquote') },
      { html: '<code>Code block</code>', action: () => blockFormat('pre') },
      '-',
      ...DOC_SIZES.map(([v, pt]) => ({ label: `${pt} pt`, action: () => withCSS('fontSize', String(v)) })),
    ]),
    color: anchor => swatchPopover(anchor, TEXT_COLORS, 'Text colour', 'Default colour', c => withCSS('foreColor', c || '#1b2530')),
    hilite: anchor => swatchPopover(anchor, HILITE_COLORS, 'Highlight', 'No highlight', c => withCSS('hiliteColor', c || 'transparent')),
    list: anchor => docMenu(anchor, [
      { label: '•  Bulleted list', action: () => exec('insertUnorderedList') },
      { label: '1.  Numbered list', action: () => exec('insertOrderedList') },
      '-',
      { label: '→  Indent', action: () => exec('indent') },
      { label: '←  Outdent', action: () => exec('outdent') },
    ]),
    align: anchor => docMenu(anchor, [
      { label: 'Align left', action: () => exec('justifyLeft') },
      { label: 'Centre', action: () => exec('justifyCenter') },
      { label: 'Align right', action: () => exec('justifyRight') },
      { label: 'Justify', action: () => exec('justifyFull') },
    ]),
    tstyle: anchor => {
      const t = currentTable();
      if (!t) return;
      const cur = TABLE_STYLES.find(([k]) => t.table.classList.contains('dd-t-' + k))?.[0] || 'grid';
      docMenu(anchor, TABLE_STYLES.map(([k, label]) => ({ label, on: k === cur, action: () => tableOp(tb => { tb.classList.remove(...TABLE_STYLES.map(([x]) => 'dd-t-' + x)); tb.classList.add('dd-t-' + k); }) })));
    },
  };
  for (const bar of [bubble, tbar]) {
    bar.addEventListener('mousedown', e => e.preventDefault()); // keep the selection
    bar.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.cmd) exec(b.dataset.cmd);
      else if (b.dataset.pop) API[b.dataset.pop](b);
      else if (b.dataset.b === 'code') toggleCode();
      else if (b.dataset.b === 'link') link();
      else if (b.dataset.t) TABLE_ACTIONS[b.dataset.t]();
      sync();
    });
  }

  // ---------------------------------------------------------------- table editing (rebuilt through insertHTML so undo works)
  function currentTable() {
    const s = selInPage();
    const cell = s && closestIn(s.anchorNode, 'td, th');
    const table = cell && cell.closest('table');
    if (!table || !page.contains(table)) return null;
    const rows = [...table.rows];
    const tr = cell.parentElement;
    return { table, cell, ri: rows.indexOf(tr), ci: [...tr.cells].indexOf(cell) };
  }
  const retag = (el, tag) => {
    if (el.localName === tag) return el;
    const n = document.createElement(tag);
    for (const a of el.attributes) n.setAttribute(a.name, a.value);
    n.append(...el.childNodes);
    el.replaceWith(n);
    return n;
  };
  const blankCell = (tag, like) => { const c = document.createElement(tag); if (like?.colSpan > 1) c.colSpan = like.colSpan; c.innerHTML = '<br>'; return c; };
  // fn(tableClone, ri, ci) changes the clone and returns the cell to put the caret in (or 'delete')
  function tableOp(fn) {
    const cur = currentTable();
    if (!cur) return;
    const t = cur.table.cloneNode(true);
    const focus = fn(t, cur.ri, cur.ci);
    const s = getSelection(), r = document.createRange();
    r.selectNode(cur.table);
    s.removeAllRanges(); s.addRange(r);
    if (focus === 'delete' || !t.rows.length || !t.rows[0].cells.length) { exec('delete'); onEdit(); return hideBars(); }
    if (focus instanceof Element) focus.setAttribute('data-dd-caret', '');
    exec('insertHTML', t.outerHTML);
    const c = page.querySelector('[data-dd-caret]');
    if (c) { c.removeAttribute('data-dd-caret'); caretInto(c); }
    onEdit();
  }
  const TABLE_ACTIONS = {
    rowAbove: () => tableOp((t, ri) => addRow(t, ri, false)),
    rowBelow: () => tableOp((t, ri) => addRow(t, ri, true)),
    colLeft: () => tableOp((t, ri, ci) => addCol(t, ri, ci, false)),
    colRight: () => tableOp((t, ri, ci) => addCol(t, ri, ci, true)),
    delRow: () => tableOp((t, ri, ci) => {
      const rows = [...t.rows];
      if (rows.length <= 1) return 'delete';
      const sec = rows[ri].parentElement;
      rows[ri].remove();
      if (!sec.rows.length && sec.localName !== 'table') sec.remove();
      const next = [...t.rows][Math.min(ri, t.rows.length - 1)];
      return next.cells[Math.min(ci, next.cells.length - 1)];
    }),
    delCol: () => tableOp((t, ri, ci) => {
      for (const tr of [...t.rows]) tr.cells[Math.min(ci, tr.cells.length - 1)]?.remove();
      if (![...t.rows].some(tr => tr.cells.length)) return 'delete';
      const tr = t.rows[ri];
      return tr.cells[Math.min(ci, tr.cells.length - 1)];
    }),
    header: () => tableOp((t, ri, ci) => {
      const rows = [...t.rows];
      if (t.tHead) {
        const tb = t.tBodies[0] || t.createTBody();
        for (const tr of [...t.tHead.rows].reverse()) {
          [...tr.cells].forEach((c, i) => { if (!(i === 0 && t.tBodies[0]?.rows[0]?.cells[0]?.localName === 'th')) retag(c, 'td'); });
          tb.prepend(tr);
        }
        t.tHead.remove();
      } else {
        const head = t.createTHead();
        head.append(rows[0]);
        [...rows[0].cells].forEach(c => retag(c, 'th'));
        for (const tb of [...t.tBodies]) if (!tb.rows.length) tb.remove();
        if (!t.tBodies.length) { const tb = t.createTBody(); const tr = tb.insertRow(); [...rows[0].cells].forEach(c => tr.append(blankCell('td', c))); }
      }
      return [...t.rows][ri]?.cells[ci];
    }),
    firstCol: () => tableOp((t, ri, ci) => {
      const body = [...t.tBodies].flatMap(tb => [...tb.rows]);
      const on = body.length && body.every(tr => tr.cells[0]?.localName === 'th');
      for (const tr of body) if (tr.cells[0]) retag(tr.cells[0], on ? 'td' : 'th');
      return [...t.rows][ri]?.cells[ci];
    }),
    delTable: () => tableOp(() => 'delete'),
  };
  function addRow(t, ri, after) {
    const rows = [...t.rows], src = rows[ri], inHead = src.parentElement.localName === 'thead';
    const tr = document.createElement('tr');
    for (const [i, c] of [...src.cells].entries()) tr.append(blankCell(inHead ? (after ? (i === 0 && t.tBodies[0]?.rows[0]?.cells[0]?.localName === 'th' ? 'th' : 'td') : 'th') : (i === 0 && c.localName === 'th' ? 'th' : 'td'), c));
    if (inHead && after) (t.tBodies[0] || t.createTBody()).prepend(tr);
    else after ? src.after(tr) : src.before(tr);
    return tr.cells[0];
  }
  function addCol(t, ri, ci, after) {
    let focus = null;
    for (const [i, tr] of [...t.rows].entries()) {
      const ref = tr.cells[Math.min(ci, tr.cells.length - 1)];
      const n = blankCell(tr.parentElement.localName === 'thead' ? 'th' : 'td');
      if (!ref) tr.append(n); else after || ci >= tr.cells.length ? ref.after(n) : ref.before(n);
      if (i === ri) focus = n;
    }
    return focus;
  }

  // ---------------------------------------------------------------- positioning
  const hideBars = () => { bubble.classList.add('hide'); tbar.classList.add('hide'); };
  let mouseDown = false;
  page.addEventListener('mousedown', () => { mouseDown = true; bubble.classList.add('hide'); });
  document.addEventListener('mouseup', () => { if (mouseDown) { mouseDown = false; setTimeout(position, 0); } });
  function place(bar, rect, prefer = 'above') {
    bar.classList.remove('hide');
    const box = body.getBoundingClientRect();
    const w = bar.offsetWidth, h = bar.offsetHeight;
    let x = Math.max(box.left + 8, Math.min(rect.left + rect.width / 2 - w / 2, box.right - w - 8));
    let y = prefer === 'above' ? rect.top - h - 10 : rect.bottom + 10;
    if (y < box.top + 6) y = prefer === 'above' ? Math.min(rect.bottom + 10, box.bottom - h - 6) : box.top + 6;
    bar.style.left = x + 'px'; bar.style.top = y + 'px';
  }
  function position() {
    if (VIEWER || active !== tab || mouseDown) return hideBars();
    const s = selInPage();
    if (!s) return hideBars();
    const range = s.getRangeAt(0);
    const t = currentTable();
    if (!s.isCollapsed && s.toString().trim()) {
      const rects = range.getClientRects();
      const r = rects.length ? rects[0] : range.getBoundingClientRect();
      place(bubble, { left: r.left, width: (rects.length ? range.getBoundingClientRect().width : r.width), top: r.top, bottom: r.bottom });
      tbar.classList.add('hide');
      return;
    }
    bubble.classList.add('hide');
    if (t) {
      const r = t.table.getBoundingClientRect();
      tbar.querySelector('[data-t=header]').classList.toggle('on', !!t.table.tHead);
      tbar.querySelector('[data-t=firstCol]').classList.toggle('on', [...t.table.tBodies].some(tb => tb.rows[0]?.cells[0]?.localName === 'th'));
      place(tbar, { left: r.left, width: Math.min(r.width, 600), top: r.top, bottom: r.bottom });
    } else tbar.classList.add('hide');
  }
  function sync() {
    for (const b of bubble.querySelectorAll('[data-cmd]')) {
      let on = false;
      try { on = document.queryCommandState(b.dataset.cmd); } catch { /* */ }
      b.classList.toggle('on', on);
    }
    const s = selInPage();
    bubble.querySelector('[data-b=code]').classList.toggle('on', !!(s && closestIn(s.anchorNode, 'code')));
    bubble.querySelector('[data-b=link]').classList.toggle('on', !!(s && closestIn(s.anchorNode, 'a')));
    const col = s && getComputedStyle(nodeEl(s.anchorNode)).color;
    bubble.querySelector('[data-pop=color] .sw').style.fill = col || 'currentColor';
  }
  const onSel = () => { if (active === tab) { position(); sync(); } };
  document.addEventListener('selectionchange', onSel);
  body.addEventListener('scroll', () => { if (!bubble.classList.contains('hide') || !tbar.classList.contains('hide')) position(); }, { passive: true });
  window.addEventListener('resize', onSel);
  return {
    hide: hideBars,
    withCSS,
    dispose: () => { document.removeEventListener('selectionchange', onSel); window.removeEventListener('resize', onSel); },
  };
}

// ================================================================ paged print preview (the editor itself stays pageless)
const PAPER = { letter: { label: 'Letter', w: 816, h: 1056, css: '8.5in 11in' }, a4: { label: 'A4', w: 794, h: 1123, css: '210mm 297mm' }, legal: { label: 'Legal', w: 816, h: 1344, css: '8.5in 14in' } };
const MARGINS = { normal: ['Normal (1 in)', 96], narrow: ['Narrow (0.5 in)', 48], wide: ['Wide (1.5 in)', 144] };
function pageSetup() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('dd.pageSetup') || '{}'); } catch { /* */ }
  const us = /^en-(US|CA)|^es-(MX|US)/.test(navigator.language);
  return { paper: PAPER[s.paper] ? s.paper : us ? 'letter' : 'a4', landscape: !!s.landscape, margin: MARGINS[s.margin] ? s.margin : 'normal', numbers: s.numbers !== false };
}
function pageDims(s) {
  const p = PAPER[s.paper];
  const [w, h] = s.landscape ? [p.h, p.w] : [p.w, p.h];
  return { w, h, m: MARGINS[s.margin][1], css: s.landscape ? p.css.split(' ').reverse().join(' ') : p.css };
}

// Splits the document into pages of the given size. Returns an array of arrays of nodes.
function paginate(src, { w, h, m }) {
  const cw = w - 2 * m, ch = h - 2 * m;
  const meas = document.createElement('div');
  meas.className = 'page pp-content pp-measure';
  meas.style.width = cw + 'px';
  meas.style.setProperty('--pp-h', ch + 'px');
  document.body.append(meas);
  const fits = () => meas.scrollHeight <= ch + 1;
  const pages = [];
  const flush = () => {
    const kids = [...meas.childNodes];
    // keep headings with the text that follows them
    const carry = [];
    while (kids.length > 1 && /^H[1-6]$/.test(kids.at(-1).nodeName)) carry.unshift(kids.pop());
    if (kids.length) pages.push(kids);
    meas.replaceChildren();
    return carry;
  };
  // hides trailing items until the rest fits; returns how many fit
  function keepFirst(items) {
    let lo = 0, hi = items.length;
    const show = k => items.forEach((it, i) => { it.style.display = i < k ? '' : 'none'; });
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      show(mid);
      if (fits()) lo = mid; else hi = mid - 1;
    }
    show(items.length);
    return lo;
  }
  function splitTable(t) {
    const body = [...t.tBodies].flatMap(tb => [...tb.rows]).concat([...t.rows].filter(r => r.parentElement === t));
    const k = keepFirst(body);
    if (k < 1) return null;
    const rest = t.cloneNode(false);
    if (t.tHead) rest.append(t.tHead.cloneNode(true)); // header row repeats on each page
    const tb = document.createElement('tbody');
    tb.append(...body.slice(k));
    rest.append(tb);
    for (const s of [...t.tBodies]) if (!s.rows.length) s.remove();
    return tb.rows.length ? rest : null;
  }
  function splitList(l) {
    const items = [...l.children];
    const k = keepFirst(items);
    if (k < 1 || k >= items.length) return null;
    const rest = l.cloneNode(false);
    rest.append(...items.slice(k));
    if (l.localName === 'ol') rest.setAttribute('start', (+(l.getAttribute('start') || 1)) + k);
    return rest;
  }
  function splitText(el) {
    const orig = el.cloneNode(true);
    const total = orig.textContent.length;
    if (total < 2) return null;
    const pos = k => {
      const tw = document.createTreeWalker(orig, NodeFilter.SHOW_TEXT);
      let n, acc = 0;
      while ((n = tw.nextNode())) { if (acc + n.length >= k) return [n, k - acc]; acc += n.length; }
      return [orig, orig.childNodes.length];
    };
    const part = (a, b) => {
      const r = document.createRange();
      const [sn, so] = pos(a), [en, eo] = pos(b);
      r.setStart(sn, so); r.setEnd(en, eo);
      return r.cloneContents();
    };
    let lo = 0, hi = total;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      el.replaceChildren(part(0, mid));
      if (fits()) lo = mid; else hi = mid - 1;
    }
    // break at a space
    const text = orig.textContent;
    let k = lo;
    if (k < total) { const sp = text.lastIndexOf(' ', k); if (sp > lo * 0.6) k = sp + 1; }
    if (k <= 0) { el.replaceChildren(...orig.childNodes); return null; }
    el.replaceChildren(part(0, k));
    const rest = orig.cloneNode(false);
    rest.append(part(k, total));
    if (!rest.textContent.trim()) return null;
    el.style.marginBottom = '0';
    return rest;
  }
  const split = n => n.localName === 'table' ? splitTable(n)
    : /^(ul|ol)$/.test(n.localName) ? splitList(n)
    : /^(p|pre|blockquote|div|h[1-6]|li)$/.test(n.localName) ? (n.children.length > 1 && [...n.children].every(c => getComputedStyle(c).display === 'block') ? splitList(n) : splitText(n))
    : null;

  const queue = [...src.cloneNode(true).childNodes];
  while (queue.length) {
    let n = queue.shift();
    if (n.nodeType === 3) {
      if (!n.data.trim()) continue;
      const p = document.createElement('p'); p.append(n); n = p;
    }
    if (n.nodeType !== 1) continue;
    if (n.matches('.dd-pagebreak, [style*="page-break-before"], [style*="break-before"]') && meas.childNodes.length) { queue.unshift(...flush()); if (n.matches('.dd-pagebreak')) continue; }
    meas.append(n);
    if (fits()) continue;
    const alone = meas.childNodes.length === 1;
    const rest = split(n);
    if (rest) { queue.unshift(...flush(), rest); continue; }
    if (alone) { queue.unshift(...flush()); continue; } // too big for any page: it gets clipped
    n.remove();
    queue.unshift(...flush(), n);
  }
  queue.push(...flush());
  if (queue.length) pages.push(queue);
  meas.remove();
  return pages.length ? pages : [[]];
}

function sheetsHTML(pages, d, numbers) {
  return pages.map((nodes, i) => {
    const sheet = document.createElement('div');
    sheet.className = 'pp-sheet';
    sheet.style.cssText = `width:${d.w}px;height:${d.h}px;padding:${d.m}px`;
    const c = document.createElement('div');
    c.className = 'page pp-content';
    c.style.setProperty('--pp-h', (d.h - 2 * d.m) + 'px');
    c.append(...nodes.map(n => n.cloneNode(true)));
    sheet.append(c);
    if (numbers) {
      const f = document.createElement('div');
      f.className = 'pp-num';
      f.style.bottom = Math.max(16, d.m / 2 - 8) + 'px';
      f.textContent = `${i + 1} / ${pages.length}`;
      sheet.append(f);
    }
    return sheet;
  });
}

function printPreview(page, title) {
  let dlg = document.getElementById('printPreview');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'printPreview';
    dlg.innerHTML = `
      <div class="pp-bar">
        <b class="pp-title"></b><span class="pp-count"></span>
        <span class="sp"></span>
        <label>Paper <select data-s="paper">${Object.entries(PAPER).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('')}</select></label>
        <label>Orientation <select data-s="landscape"><option value="">Portrait</option><option value="1">Landscape</option></select></label>
        <label>Margins <select data-s="margin">${Object.entries(MARGINS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label class="row"><input type="checkbox" data-s="numbers"> Page numbers</label>
        <label>View <select data-v="zoom"><option value="fit">Fit width</option><option value="1">100%</option><option value="grid">All pages</option></select></label>
        <button data-a="close">Close</button>
        <button data-a="print" class="primary">Print / Save as PDF</button>
      </div>
      <div class="pp-scroll"><div class="pp-pages"></div></div>`;
    document.body.append(dlg);
    dlg.addEventListener('close', () => { dlg.querySelector('.pp-pages').replaceChildren(); });
  }
  const s = pageSetup();
  const $s = k => dlg.querySelector(`[data-s=${k}]`);
  $s('paper').value = s.paper; $s('landscape').value = s.landscape ? '1' : ''; $s('margin').value = s.margin; $s('numbers').checked = s.numbers;
  dlg.querySelector('.pp-title').textContent = title;
  let pages = [], d;
  const read = () => ({ paper: $s('paper').value, landscape: !!$s('landscape').value, margin: $s('margin').value, numbers: $s('numbers').checked });
  function zoom() {
    const z = dlg.querySelector('[data-v=zoom]').value, wrap = dlg.querySelector('.pp-pages'), sc = dlg.querySelector('.pp-scroll');
    wrap.classList.toggle('grid', z === 'grid');
    wrap.style.zoom = z === 'grid' ? Math.min(0.4, (sc.clientWidth - 40) / (d.w * 2 + 40)) : z === 'fit' ? Math.min(1, (sc.clientWidth - 48) / d.w) : 1;
  }
  function render() {
    const cur = read();
    localStorage.setItem('dd.pageSetup', JSON.stringify(cur));
    d = pageDims(cur);
    pages = paginate(page, d);
    dlg.querySelector('.pp-count').textContent = `${pages.length} page${pages.length === 1 ? '' : 's'}`;
    const wrap = dlg.querySelector('.pp-pages');
    wrap.replaceChildren(...sheetsHTML(pages, d, cur.numbers).map((sh, i) => {
      const f = document.createElement('figure');
      f.append(sh);
      const cap = document.createElement('figcaption'); cap.textContent = `Page ${i + 1}`;
      f.append(cap);
      return f;
    }));
    zoom();
  }
  dlg.onchange = e => { if (e.target.dataset.v) zoom(); else render(); };
  dlg.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') dlg.close();
    if (a === 'print') { dlg.close(); printSheets(sheetsHTML(pages, d, read().numbers), d); }
  };
  dlg.showModal();
  DocFonts.ensure(page);
  (document.fonts?.ready || Promise.resolve()).then(render);
}

function clearPrintRoot() {
  document.body.classList.remove('printing-doc');
  document.getElementById('printRoot')?.replaceChildren();
  const st = document.getElementById('printPageStyle');
  if (st) st.textContent = '';
}
// whole-window print for everything that isn't a document
function printActive() {
  if (active?.view?.print) return active.view.print();
  clearPrintRoot();
  native ? native.post({ cmd: 'print' }) : window.print();
}

// prints prepared pages: the rest of the app is hidden while printing
function printSheets(sheets, d) {
  let root = document.getElementById('printRoot');
  if (!root) { root = document.createElement('div'); root.id = 'printRoot'; document.body.append(root); }
  for (const sh of sheets) sh.style.height = (d.h - 2) + 'px'; // a hair under the paper height so rounding never adds blank pages
  root.replaceChildren(...sheets);
  let st = document.getElementById('printPageStyle');
  if (!st) { st = document.createElement('style'); st.id = 'printPageStyle'; document.head.append(st); }
  st.textContent = `@page { size: ${d.css}; margin: 0; }`;
  document.body.classList.add('printing-doc');
  const done = clearPrintRoot;
  if (native) {
    // pt = px * 0.75; the app prints with no margins of its own because each sheet has them.
    // The pages stay in place until the next print, since the print panel may render them later.
    native.post({ cmd: 'print', paged: true, width: d.w * 0.75, height: d.h * 0.75 });
  } else {
    addEventListener('afterprint', done, { once: true });
    setTimeout(() => window.print(), 50);
  }
}

// ================================================================ Settings → Fonts
(() => {
  const list = document.getElementById('fontList'), input = document.getElementById('fontInput');
  if (!list) return;
  const render = () => {
    const fams = DocFonts.families();
    list.innerHTML = fams.length
      ? fams.map(f => `<div class="font-row"><span style="font-family:${esc(DocFonts.stack(f))}">${esc(f)}</span><small>${DocFonts.custom().filter(x => x.family === f).length} file(s)</small><button type="button" class="link" data-rm="${esc(f)}">Remove</button></div>`).join('')
      : '<p class="muted">No fonts added yet.</p>';
  };
  render();
  window.addEventListener('dd-fonts', render);
  document.getElementById('addFonts').onclick = () => input.click();
  input.onchange = async () => {
    const n = await DocFonts.add([...input.files]);
    input.value = '';
    toast(n ? `Added ${n} font file${n === 1 ? '' : 's'}` : 'Pick .ttf, .otf, .woff or .woff2 files');
  };
  list.addEventListener('click', e => { const f = e.target.closest('[data-rm]')?.dataset.rm; if (f) DocFonts.remove(f); });
})();
