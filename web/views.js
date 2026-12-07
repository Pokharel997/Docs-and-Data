'use strict';
// Tab views: spreadsheet (CSV/TSV/XLSX/JSONL), JSON, text (Markdown/HTML/XML/YAML), documents, media, charts, compare.

// ================================================================ shared helpers
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function indicesOf(text, { q, caseSensitive }, limit = 5000) {
  const out = [];
  if (!q) return out;
  const hay = caseSensitive ? text : text.toLowerCase(), needle = caseSensitive ? q : q.toLowerCase();
  for (let i = hay.indexOf(needle); i >= 0 && out.length < limit; i = hay.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}
const replaceIn = (s, { q, caseSensitive }, r) => s.replace(new RegExp(escapeRe(q), caseSensitive ? 'g' : 'gi'), () => r);
function htmlToText(html) {
  const d = document.createElement('div');
  d.innerHTML = html.replace(/<\/(p|h[1-6]|li|blockquote|tr|div|pre)>/gi, '$&\n').replace(/<br\s*\/?>/gi, '\n').replace(/<\/t[dh]>/gi, '\t$&');
  return d.textContent.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
const fmtNum = (n, compact) => new Intl.NumberFormat(undefined, compact ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 2 }).format(n);
const toNum = v => { const s = String(v ?? '').replace(/[$€£₹,%\s]/g, ''); return s === '' ? NaN : Number(s); };

// ================================================================ find & replace bar (shared by every editor)
// adapter: { find(opts) → matches[], show(match), replace(match, text, opts), replaceAll(opts, text) → count }
function openFind(tab, query, line) {
  if (!tab?.findAdapter) return toast('Find isn’t available in this tab');
  tab.findBar ||= createFindBar(tab);
  tab.findBar.show(query, line);
}
function createFindBar(tab) {
  const A = tab.findAdapter;
  if (VIEWER) A.readOnly = true;
  const el = document.createElement('div');
  el.className = 'findbar hide';
  el.innerHTML = `
    <input type="search" data-f="q" placeholder="Find" aria-label="Find">
    <input type="text" data-f="r" placeholder="Replace with" aria-label="Replace with" ${A.readOnly ? 'hidden' : ''}>
    <label class="info"><input type="checkbox" data-f="case"> Match case</label>
    <span class="info" data-f="count"></span>
    <button data-f="prev" title="Previous (Shift+Enter)">↑</button>
    <button data-f="next" title="Next (Enter, ${MOD}G)">↓</button>
    ${A.readOnly ? '' : '<button data-f="one">Replace</button><button data-f="all">Replace all</button>'}
    <button class="icon" data-f="close" aria-label="Close find">✕</button>`;
  (tab.el.querySelector('.findbar-slot') || tab.el.querySelector('.toolbar')).after(el);
  const f = n => el.querySelector(`[data-f=${n}]`);
  let matches = [], idx = -1;
  const opts = () => ({ q: f('q').value, caseSensitive: f('case').checked });
  const count = () => { f('count').textContent = !f('q').value ? '' : matches.length ? `${idx >= 0 ? idx + 1 : 0} of ${matches.length}${matches.length >= 5000 ? '+' : ''}` : 'No matches'; };
  const refresh = () => { matches = f('q').value ? A.find(opts()) : []; idx = -1; count(); };
  function next(d = 1) {
    if (!matches.length) refresh();
    if (!matches.length) return;
    idx = (idx + d + matches.length) % matches.length;
    A.show(matches[idx]);
    tab.findArmed = true;
    count();
  }
  f('q').addEventListener('input', debounce(refresh, 150));
  f('case').onchange = refresh;
  f('q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); next(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') hide(); });
  f('r').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.querySelector('[data-f=one]')?.click(); } if (e.key === 'Escape') hide(); });
  el.addEventListener('click', e => {
    const a = e.target.closest('[data-f]')?.dataset.f;
    if (a === 'prev') next(-1);
    else if (a === 'next') next(1);
    else if (a === 'close') hide();
    else if (a === 'one') {
      if (idx < 0) return next(1);
      A.replace(matches[idx], f('r').value, opts());
      const keep = idx;
      matches = A.find(opts());
      idx = Math.min(keep, matches.length) - 1;
      next(1);
      count();
    } else if (a === 'all') {
      if (!f('q').value) return;
      const n = A.replaceAll(opts(), f('r').value);
      toast(n ? `Replaced ${n} match${n === 1 ? '' : 'es'}` : 'No matches');
      refresh();
    }
  });
  // After jumping to a match, Enter keeps going to the next match instead of typing.
  tab.el.addEventListener('keydown', e => {
    if (!tab.findArmed || el.contains(e.target)) return;
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); next(e.shiftKey ? -1 : 1); }
    else if (!['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) tab.findArmed = false;
  }, true);
  tab.el.addEventListener('mousedown', e => { if (!el.contains(e.target)) tab.findArmed = false; }, true);
  function hide() { el.classList.add('hide'); tab.findArmed = false; }
  return {
    show(query, line) {
      el.classList.remove('hide');
      if (query != null) f('q').value = query;
      else { const s = String(getSelection() || '').trim(); if (s && !s.includes('\n') && s.length < 200) f('q').value = s; }
      f('q').focus(); f('q').select();
      refresh();
      if (query != null && matches.length) {
        if (line && A.lineOf) idx = Math.max(-1, matches.findIndex(m => A.lineOf(m) >= line) - 1);
        next(1);
      }
    },
    next, hide, refresh,
  };
}
function textareaAdapter(ta, onEdit) {
  const lineOf = m => ta.value.slice(0, m.i).split('\n').length;
  return {
    lineOf,
    find: o => indicesOf(ta.value, o).map(i => ({ i, len: o.q.length })),
    show(m) {
      ta.focus();
      ta.setSelectionRange(m.i, m.i + m.len);
      const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
      ta.scrollTop = Math.max(0, (lineOf(m) - 6) * lh);
    },
    replace(m, r) {
      ta.focus();
      ta.setSelectionRange(m.i, m.i + m.len);
      if (!document.execCommand('insertText', false, r)) ta.setRangeText(r, m.i, m.i + m.len, 'end');
      onEdit();
    },
    replaceAll(o, r) {
      const n = indicesOf(ta.value, o, Infinity).length;
      if (!n) return 0;
      const v = replaceIn(ta.value, o, r);
      ta.focus(); ta.select();
      if (!document.execCommand('insertText', false, v)) ta.value = v;
      onEdit();
      return n;
    },
  };
}

// ================================================================ collapsible value tree (JSON, XML, YAML)
function ValueTree(container, value) {
  const node = (v, key) => {
    const k = key != null ? `<span class="k">${esc(key)}</span>: ` : '';
    if (v === null || typeof v !== 'object') {
      const cls = typeof v === 'string' ? 's' : typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : 'z';
      return `<div class="leaf">${k}<span class="${cls}">${esc(typeof v === 'string' ? JSON.stringify(v) : String(v))}</span></div>`;
    }
    const isArr = Array.isArray(v), n = isArr ? v.length : Object.keys(v).length;
    return `<details><summary>${k}<span class="meta">${isArr ? `[${n} items]` : `{${n} keys}`}</span></summary><div class="kids"></div></details>`;
  };
  // children are rendered only when a branch is opened, so huge files stay fast
  const fill = d => {
    if (d._filled) return;
    d._filled = true;
    const v = d._v, kids = d.querySelector('.kids');
    const entries = Array.isArray(v) ? v.map((x, i) => [i, x]) : Object.entries(v);
    const shown = entries.slice(0, 1000);
    kids.innerHTML = shown.map(([k, x]) => node(x, k)).join('') + (entries.length > 1000 ? `<div class="leaf meta">…and ${entries.length - 1000} more</div>` : '');
    const ds = kids.querySelectorAll(':scope > details');
    let j = 0;
    shown.forEach(([, x]) => { if (x && typeof x === 'object') ds[j++]._v = x; });
  };
  container.innerHTML = node(value, null);
  const root = container.querySelector('details');
  if (root) { root._v = value; fill(root); root.open = true; }
  if (!container._wired) {
    container._wired = true;
    container.addEventListener('toggle', e => { if (e.target.open && e.target._v !== undefined) fill(e.target); }, true);
  }
}

// ================================================================ spreadsheets
function detectDelimiter(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 10);
  let best = ',', bestScore = 0;
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.map(l => l.split(d).length - 1);
    const min = Math.min(...counts);
    const score = min > 0 ? min * 10 + counts.filter(c => c === counts[0]).length : 0;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}
function parseCSV(text, delim) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"' && field === '') q = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => !(r.length === 1 && r[0] === ''));
}
function toCSV(headers, rows, delim = ',', eol = '\r\n', finalEol = true) {
  const cell = v => {
    v = v == null ? '' : String(v);
    return /["\r\n]/.test(v) || v.includes(delim) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  return [headers, ...rows].map(r => r.map(cell).join(delim)).join(eol) + (finalEol ? eol : '');
}
function cellType(v) {
  v = (v ?? '').trim();
  if (!v) return 'empty';
  if (/^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?%?$/.test(v.replace(/^[$€£₹]/, '')) && /\d/.test(v)) return 'num';
  if (/^(true|false|yes|no)$/i.test(v)) return 'bool';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'email';
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?)?/.test(v) || /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(v) || /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(v)) return 'date';
  return 'text';
}
const TYPE_LABEL = { num: 'number', date: 'date', bool: 'yes/no', email: 'email', text: 'text', empty: '' };
const PALETTE = ['#2b59c3', '#0f7b5f', '#a96500', '#8a3fa0', '#c2410c', '#0e7490', '#4d7c0f', '#be185d', '#4338ca', '#57534e'];
const pad = (r, n) => { r = r.slice(0, n); while (r.length < n) r.push(''); return r; };
function typed(v) {
  if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/.test(v) && v.length < 16) return Number(v);
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  return v;
}
const rowsToObjects = (headers, rows) => rows.map(r => Object.fromEntries(headers.map((h, i) => [h, typed(r[i] ?? '')])));
function tableHTML(headers, rows) {
  return '<table>' + (headers ? '<thead><tr>' + headers.map(h => `<th>${esc(h)}</th>`).join('') + '</tr></thead>' : '') + '<tbody>' +
    rows.map(r => '<tr>' + r.map(v => `<td>${esc(v)}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
}
// Rows × columns from the tables in pasted HTML (Google Docs / Sheets, Word, Excel, web pages), or null.
// Merged cells (colspan / rowspan) keep their place: the value goes in the first cell, the rest stay empty.
function htmlTableRows(html) {
  if (!html || !/<table/i.test(html)) return null;
  const d = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  for (const table of d.querySelectorAll('table')) {
    if (table.parentElement?.closest('table')) continue; // nested tables become text of their cell
    const taken = []; // taken[row][col] for rowspans
    const trs = [...table.rows];
    trs.forEach((tr, ri) => {
      const row = taken[ri] || (taken[ri] = []);
      let c = 0;
      for (const cell of tr.cells) {
        while (row[c] !== undefined) c++;
        cell.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
        cell.querySelectorAll('p, div, li').forEach(b => { if (b.nextSibling) b.append('\n'); });
        const text = cell.textContent.replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
        const cs = Math.max(1, Math.min(+cell.colSpan || 1, 100)), rs = Math.max(1, Math.min(+cell.rowSpan || 1, 1000));
        for (let y = 0; y < rs; y++) {
          const r = taken[ri + y] || (taken[ri + y] = []);
          for (let x = 0; x < cs; x++) r[c + x] = y === 0 && x === 0 ? text : '';
        }
        c += cs;
      }
    });
    for (const r of taken.slice(0, trs.length)) out.push(Array.from(r, v => v ?? ''));
  }
  if (!out.length) return null;
  const width = Math.max(...out.map(r => r.length));
  return out.map(r => pad(r, width));
}
// Pasted HTML → clean document HTML: keeps headings, lists, links, images, bold/italic/underline/strike,
// alignment and tables (with merged cells); drops the styling, classes and wrappers other apps add.
function cleanPastedHTML(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, style, meta, link, title, colgroup, col, iframe, object, embed, form, input, button, select, textarea, svg').forEach(n => n.remove());
  const KEEP = new Set(['p', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'a', 'img',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'blockquote', 'pre', 'code', 'sub', 'sup', 'hr']);
  const BLOCKISH = new Set(['div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'figure', 'figcaption', 'caption']);
  const ATTRS = { a: ['href'], img: ['src', 'alt', 'width', 'height'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], ol: ['start'] };
  const safeURL = v => /^(https?:|mailto:|data:image\/|#)/i.test(v.trim());
  function clean(node) {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 8) { child.remove(); continue; }
      if (child.nodeType !== 1) continue;
      clean(child);
      const tag = child.localName;
      const st = child.getAttribute('style') || '';
      const weight = /font-weight:\s*(\w+)/i.exec(st)?.[1];
      const align = /text-align:\s*(center|right|justify)/i.exec(st)?.[1];
      // what inline styles meant, as real tags
      let wrap = [];
      if (weight && (weight === 'bold' || +weight >= 600) && !/^(b|strong|h\d|th)$/.test(tag)) wrap.push('b');
      if (/font-style:\s*italic/i.test(st) && !/^(i|em)$/.test(tag)) wrap.push('i');
      if (/text-decoration[^;]*underline/i.test(st) && tag !== 'u' && tag !== 'a') wrap.push('u');
      if (/text-decoration[^;]*line-through/i.test(st) && !/^(s|strike|del)$/.test(tag)) wrap.push('s');
      if (/vertical-align:\s*super/i.test(st)) wrap.push('sup');
      else if (/vertical-align:\s*sub/i.test(st)) wrap.push('sub');
      // Google Docs wraps everything in <b style="font-weight:normal">
      const plainB = (tag === 'b' || tag === 'strong') && weight && (weight === 'normal' || +weight < 600);
      let el = child;
      if (plainB || (!KEEP.has(tag) && !BLOCKISH.has(tag))) {
        const frag = d.createDocumentFragment();
        let inner = frag;
        for (const w of wrap) { const e = d.createElement(w); inner.append(e); inner = e; }
        inner.append(...child.childNodes);
        child.replaceWith(frag);
        continue;
      }
      if (BLOCKISH.has(tag)) {
        // a div holding only inline content becomes a paragraph, otherwise just its contents
        const hasBlock = [...child.children].some(k => KEEP.has(k.localName) && !/^(b|strong|i|em|u|s|strike|del|a|img|br|code|sub|sup)$/.test(k.localName));
        if (hasBlock || !child.textContent.trim()) { child.replaceWith(...child.childNodes); continue; }
        el = d.createElement('p');
        el.append(...child.childNodes);
        child.replaceWith(el);
      }
      for (const a of [...el.attributes]) {
        const ok = (ATTRS[el.localName] || []).includes(a.name) && (!/^(href|src)$/.test(a.name) || safeURL(a.value));
        if (!ok) el.removeAttribute(a.name);
      }
      if (align && /^(p|h\d|td|th|li)$/.test(el.localName)) el.setAttribute('style', `text-align:${align}`);
      if (wrap.length && el.localName !== 'img') {
        let inner = el;
        const kids = [...el.childNodes];
        for (const w of wrap) { const e = d.createElement(w); inner.append(e); inner = e; }
        inner.append(...kids);
      }
    }
  }
  clean(d.body);
  // empty cells need something to put the cursor in
  d.querySelectorAll('td:empty, th:empty').forEach(c => c.append(d.createElement('br')));
  return d.body.innerHTML.trim();
}
// Tab-separated lines (copied from a spreadsheet as plain text) → a table, or null
function tsvToTableHTML(text) {
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
  if (lines.length < 1 || !lines.every(l => l.includes('\t'))) return null;
  const rows = parseCSV(lines.join('\n'), '\t');
  const width = Math.max(...rows.map(r => r.length));
  return '<table><tbody>' + rows.map(r => '<tr>' + pad(r, width).map(v => `<td>${esc(v) || '<br>'}</td>`).join('') + '</tr>').join('') + '</tbody></table><p><br></p>';
}
function sheetFromRows(name, all) {
  if (!all.length) all = [['Column 1']];
  const width = Math.max(1, ...all.map(r => r.length));
  return { name, headers: pad(all[0].map(String), width).map((h, i) => h.trim() || `Column ${i + 1}`), rows: all.slice(1).map(r => pad(r.map(v => v == null ? '' : String(v)), width)) };
}
function tabular(value) {
  if (value && !Array.isArray(value) && typeof value === 'object') {
    const arr = Object.values(value).find(v => Array.isArray(v) && v.length && v.every(x => x && typeof x === 'object'));
    if (arr) value = arr;
  }
  if (!Array.isArray(value) || !value.length) return null;
  const cell = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (value.every(Array.isArray)) {
    const width = Math.max(...value.map(r => r.length));
    return { headers: pad(value[0].map(cell), width).map((h, i) => h || `Column ${i + 1}`), rows: value.slice(1).map(r => pad(r.map(cell), width)) };
  }
  if (value.every(x => x === null || typeof x !== 'object')) return { headers: ['value'], rows: value.map(v => [cell(v)]) };
  if (!value.every(x => x && typeof x === 'object' && !Array.isArray(x))) return null;
  const headers = [...new Set(value.flatMap(Object.keys))];
  return { headers, rows: value.map(o => headers.map(h => cell(o[h]))) };
}
function parseJSONL(text) {
  const items = [];
  text.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    try { items.push(JSON.parse(l)); } catch (e) { throw new Error(`Line ${i + 1} is not valid JSON: ${e.message}`); }
  });
  return tabular(items.map(x => x && typeof x === 'object' && !Array.isArray(x) ? x : { value: x })) || { headers: ['value'], rows: [] };
}
// column filters: "text" (contains), "=x", "!=x", ">10", "<=5", "empty", "!empty"
function parseFilter(text) {
  text = text.trim();
  if (/^!?empty$/i.test(text)) return { op: text.startsWith('!') ? 'notempty' : 'empty', val: '', label: text.startsWith('!') ? 'not empty' : 'empty' };
  const m = /^(>=|<=|!=|=|>|<)\s*(.*)$/.exec(text);
  return m ? { op: m[1], val: m[2], label: `${m[1]} ${m[2]}` } : { op: 'contains', val: text, label: `contains “${text}”` };
}
function matchFilter(f, v) {
  v = String(v ?? '');
  const a = toNum(v), b = toNum(f.val), numeric = !isNaN(a) && !isNaN(b);
  const cmp = numeric ? a - b : v.localeCompare(f.val, undefined, { numeric: true, sensitivity: 'base' });
  switch (f.op) {
    case 'contains': return v.toLowerCase().includes(f.val.toLowerCase());
    case '=': return numeric ? a === b : v.toLowerCase() === f.val.toLowerCase();
    case '!=': return numeric ? a !== b : v.toLowerCase() !== f.val.toLowerCase();
    case '>': return cmp > 0; case '<': return cmp < 0; case '>=': return cmp >= 0; case '<=': return cmp <= 0;
    case 'empty': return !v.trim();
    case 'notempty': return !!v.trim();
  }
  return true;
}
function columnStats(values) {
  const nonEmpty = values.filter(v => String(v).trim() !== '');
  const nums = nonEmpty.map(toNum).filter(n => !isNaN(n));
  const counts = new Map();
  for (const v of nonEmpty) counts.set(v, (counts.get(v) || 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const s = { count: values.length, filled: nonEmpty.length, empty: values.length - nonEmpty.length, unique: counts.size, top };
  if (nums.length) {
    const sorted = [...nums].sort((a, b) => a - b);
    Object.assign(s, { numbers: nums.length, sum: nums.reduce((x, y) => x + y, 0), min: sorted[0], max: sorted.at(-1),
      median: sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2 });
    s.avg = s.sum / nums.length;
  }
  return s;
}

// ---------------------------------------------------------------- formula editing help (spreadsheet cells and formula bar)
const FX_COLORS = ['#2f7de1', '#d9480f', '#2b8a3e', '#ae3ec9', '#e8590c', '#0c8599'];
const FX_GROUPS = { math: 'Maths & statistics', conditional: 'Conditional sums & counts', logic: 'Logic', lookup: 'Lookup', text: 'Text', date: 'Dates' };
// Autocomplete for function names, a hint with the arguments of the function being typed, and the cells a formula uses.
// el is the contenteditable cell or the formula bar <input>.
function FormulaAssist({ root, paint, active }) {
  const pop = document.createElement('div');
  pop.className = 'fx-pop hide';
  pop.setAttribute('role', 'listbox');
  root.append(pop);
  let items = [], pick = 0, target = null, token = null;
  const textOf = el => el.tagName === 'INPUT' ? el.value : el.innerText.replace(/\n$/, '');
  function caretOf(el) {
    if (el.tagName === 'INPUT') return el.selectionStart ?? el.value.length;
    const s = getSelection();
    if (!s.rangeCount || !el.contains(s.focusNode)) return textOf(el).length;
    const r = document.createRange(); r.selectNodeContents(el); r.setEnd(s.focusNode, s.focusOffset);
    return r.toString().length;
  }
  function setText(el, text, pos) {
    if (el.tagName === 'INPUT') { el.value = text; el.setSelectionRange(pos, pos); }
    else {
      el.textContent = text;
      const r = document.createRange(); r.setStart(el.firstChild || el, Math.min(pos, text.length)); r.collapse(true);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // cell ranges in a formula: [{ sheet, r0, c0, r1, c1 }] (r null = whole column), in the order they appear
  function refsOf(text) {
    if (!Formula.isFormula(text)) return [];
    const out = [];
    let open = null;
    try {
      Formula.mapRefs(text, ref => {
        if (ref.end === 'start') open = ref;
        else if (ref.end === 'end' && open) {
          out.push({ sheet: open.sheet, r0: open.r == null ? null : Math.min(open.r, ref.r), r1: ref.r == null ? null : Math.max(open.r, ref.r), c0: Math.min(open.c, ref.c), c1: Math.max(open.c, ref.c) });
          open = null;
        } else out.push({ sheet: ref.sheet, r0: ref.r, r1: ref.r, c0: ref.c, c1: ref.c });
        return { r: ref.r, c: ref.c };
      });
    } catch { /* half-typed */ }
    return out;
  }
  // innermost function call the caret is in: { name, arg }
  function callAt(pre) {
    let depth = 0, commas = 0, inStr = false;
    for (let i = pre.length - 1; i >= 0; i--) {
      const ch = pre[i];
      if (ch === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === ')') depth++;
      else if (ch === '(') {
        if (depth) { depth--; continue; }
        const m = /([A-Za-z][A-Za-z0-9.]*)$/.exec(pre.slice(0, i));
        return m ? { name: m[1].toUpperCase(), arg: commas } : null;
      } else if (ch === ',' && !depth) commas++;
    }
    return null;
  }
  const hide = () => { pop.classList.add('hide'); items = []; token = null; };
  function place(el) {
    const r = el.getBoundingClientRect();
    pop.style.left = Math.min(r.left, innerWidth - 380) + 'px';
    pop.style.top = (r.bottom + 4 + 260 > innerHeight ? Math.max(8, r.top - 4 - pop.offsetHeight) : r.bottom + 4) + 'px';
  }
  const sig = (name, arg) => {
    const d = Formula.DOCS[name];
    if (!d) return '';
    const parts = d.args ? d.args.split(', ') : [];
    const more = parts[parts.length - 1] === '…', last = parts.length - 1 - (more ? 1 : 0);
    const at = arg <= last ? arg : more ? last : -1; // past the end of a list like "number1, [number2], …" stays on the last one
    const shown = parts.map((p, i) => i === at ? `<b>${esc(p)}</b>` : esc(p));
    return `<code>${name}(${shown.join(', ')})</code>`;
  };
  function update(el) {
    target = el;
    const text = textOf(el);
    paint(refsOf(text));
    if (!Formula.isFormula(text) && text !== '=') return hide();
    const pre = text.slice(0, caretOf(el));
    const inString = (pre.match(/"/g) || []).length % 2 === 1;
    const m = !inString && /(^|[^A-Za-z0-9_.$:!])([A-Za-z][A-Za-z0-9.]*)$/.exec(pre);
    const word = m ? m[2].toUpperCase() : '';
    items = word ? Object.keys(Formula.DOCS).filter(n => n.startsWith(word) && n !== word).sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, 8) : [];
    if (word && Formula.DOCS[word] && !items.length) items = [];
    if (items.length) {
      token = word; pick = Math.min(pick, items.length - 1);
      pop.innerHTML = items.map((n, i) => `<div class="fx-opt${i === pick ? ' on' : ''}" data-i="${i}" role="option"><code>${n}</code><span>${esc(Formula.DOCS[n].desc)}</span></div>`).join('')
        + `<div class="fx-foot"><kbd>Tab</kbd> insert · <kbd>↑</kbd><kbd>↓</kbd> choose · <kbd>Esc</kbd> close</div>`;
    } else {
      token = null; pick = 0;
      const call = !inString && callAt(pre);
      const d = call && Formula.DOCS[call.name];
      if (!d) return pop.classList.add('hide');
      pop.innerHTML = `<div class="fx-sig">${sig(call.name, call.arg)}<span>${esc(d.desc)}</span></div>`;
    }
    pop.classList.remove('hide');
    place(el);
  }
  function accept(el, i = pick) {
    const name = items[i];
    if (!name || !token) return;
    const text = textOf(el), at = caretOf(el);
    const start = at - token.length;
    const next = text.slice(0, start) + name + '(' + (text[at] === '(' ? text.slice(at + 1) : text.slice(at));
    hide();
    setText(el, next, start + name.length + 1);
    el.focus();
  }
  // keyboard while the list is open; true when the key was used
  function key(e, el) {
    if (pop.classList.contains('hide') || !items.length) { if (e.key === 'Escape' && !pop.classList.contains('hide')) { hide(); e.preventDefault(); e.stopImmediatePropagation(); return true; } return false; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') pick = (pick + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
    else if (e.key === 'Tab' || e.key === 'Enter') accept(el);
    else if (e.key === 'Escape') hide();
    else return false;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!pop.classList.contains('hide')) pop.querySelectorAll('.fx-opt').forEach((o, i) => o.classList.toggle('on', i === pick));
    return true;
  }
  pop.addEventListener('mousedown', e => {
    e.preventDefault(); // keep the caret in the cell
    const o = e.target.closest('.fx-opt');
    if (o && target) accept(target, +o.dataset.i);
  });
  return {
    update, key,
    refs: text => paint(refsOf(text)),
    blurred: () => setTimeout(() => { if (!active()) { hide(); paint([]); } }, 0),
  };
}
function showFormulaHelp() {
  const groups = Object.entries(FX_GROUPS).map(([g, title]) => {
    const fns = Object.entries(Formula.DOCS).filter(([, d]) => d.group === g);
    return `<section data-g="${g}"><h3>${title}</h3><dl class="fx-doc">${fns.map(([n, d]) => `<div data-n="${n}"><dt><code>${n}(${esc(d.args)})</code></dt><dd>${esc(d.desc)}</dd></div>`).join('')}</dl></section>`;
  }).join('');
  showInfo('Formulas', `<div class="fx-help">
    <p>Type <code>=</code> in a cell or in the formula bar, for example <code>=B2*C2</code> or <code>=SUM(D2:D20)</code>. Start typing a function name and press <kbd>Tab</kbd> to insert it. The cells a formula uses are outlined in colour.</p>
    <ul>
      <li>Columns are lettered A, B, C…; row 1 is the header row, so data starts at row 2, like in Excel and Google Sheets</li>
      <li>Ranges <code>A2:C9</code> · whole columns <code>B:B</code> · other sheets <code>Sheet2!A2</code> · fixed references <code>$F$1</code></li>
      <li>Operators <code>+ - * / ^ &amp; % = &lt;&gt; &lt; &gt; &lt;= &gt;=</code></li>
      <li>Fill down: select a formula and the cells under it, press <kbd>${MOD}D</kbd></li>
      <li>CSV keeps the formulas; Excel files keep formulas and results; JSON, documents and Google Sheets get the results</li>
    </ul>
    <input type="search" class="fx-q" placeholder="Search ${Object.keys(Formula.DOCS).length} functions" aria-label="Search functions">
    <div class="fx-groups">${groups}</div>
  </div>`);
  const box = $('#infoBody'), input = box.querySelector('.fx-q');
  input.addEventListener('input', () => {
    const t = input.value.trim().toLowerCase();
    box.querySelectorAll('.fx-doc > div').forEach(d => d.hidden = !!t && !d.textContent.toLowerCase().includes(t));
    box.querySelectorAll('.fx-groups section').forEach(s => s.hidden = !s.querySelector('.fx-doc > div:not([hidden])'));
  });
}

function CsvView(tab, init) {
  // ---- state
  let format = init.format || 'csv', delim = ',', bom = false, eol = '\r\n', finalEol = true;
  let sheets;
  if (init.text != null) {
    const t = init.text;
    let data;
    if (format === 'jsonl') data = parseJSONL(t);
    else {
      bom = t.charCodeAt(0) === 0xFEFF;
      delim = format === 'tsv' ? '\t' : detectDelimiter(t);
      data = sheetFromRows('', parseCSV(t, delim));
      eol = t.includes('\r\n') ? '\r\n' : '\n';
      finalEol = /\r?\n$/.test(t);
    }
    sheets = [{ name: baseName(tab.name), headers: data.headers, rows: data.rows }];
  } else {
    sheets = init.sheets.map(s => ({ name: s.name, headers: s.headers.slice(), rows: s.rows.map(r => r.slice()), cached: s.cached }));
    ({ delim = delim, bom = bom, eol = eol, finalEol = finalEol } = init);
  }
  for (const s of sheets) Object.assign(s, { undo: [], edited: new Set(), sort: { col: -1, dir: 1 }, filters: [], query: '', limit: 500, scroll: [0, 0] });
  let cur = Math.min(init.cur || 0, sheets.length - 1);
  let S = sheets[cur];
  let shown = []; // real row indices currently rendered, in display order
  let allIdx = []; // every row index that passes the filters, in display order (shown is its first S.limit)
  let sel = null; // { a: [vi, c], b: [vi, c] } in visible positions
  // ---- formulas (formula.js). Formula rows: 1 = headers, ri + 2 = S.rows[ri].
  const book = Formula.book(() => sheets);
  const isFx = Formula.isFormula;
  const valAt = (ri, c) => { const v = S.rows[ri]?.[c]; return isFx(v) ? book.display(cur, ri + 1, c) : v ?? ''; };
  const computedRows = (s = S, si = cur) => s.rows.map((row, ri) => row.map((v, c) => isFx(v) ? book.display(si, ri + 1, c) : v));
  const FX_ERR = /^#(DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|CYCLE!)$/;
  function cellClass(ri, ci) {
    const v = S.rows[ri][ci], f = isFx(v);
    let d = f ? book.display(cur, ri + 1, ci) : v;
    if (f && /^-?\d+\.\d{7,}$/.test(d)) d = String(+(+d).toPrecision(10)); // long decimals: show 10 digits, keep the full value
    return { cls: `cell t-${f && FX_ERR.test(d) ? 'err' : cellType(d)}${f ? ' fx' : ''}${S.edited.has(ri + ':' + ci) ? ' edited' : ''}`, d, f };
  }
  // keeps formulas pointing at the same cells when rows / columns are inserted or removed (formula coordinates)
  function adjustFormulas(axis, at, count) {
    for (const sh of sheets) for (const row of sh.rows) for (let c = 0; c < row.length; c++) {
      if (isFx(row[c])) row[c] = Formula.adjust(row[c], { axis, at, count, sheetName: S.name, home: sh.name });
    }
  }
  function adjustRemovedRows(realIdx) { // real row indices removed from S.rows
    if (!sheets.some(sh => sh.rows.some(r => r.some(isFx)))) return;
    [...realIdx].sort((a, b) => b - a).forEach(ri => adjustFormulas('row', ri + 1, -1));
  }
  const fxTitle = (f, d) => Formula.ERRORS[d] ? `${d}  ${Formula.ERRORS[d]}\n${f}` : f;
  // refreshes formula results on screen after an edit
  function refreshFx() {
    book.invalidate();
    grid.querySelectorAll('td.cell.fx').forEach(td => {
      if (td === document.activeElement) return;
      const { cls, d } = cellClass(+td.dataset.r, +td.dataset.c);
      if (td.textContent !== d) { td.textContent = d; td.title = fxTitle(S.rows[+td.dataset.r][+td.dataset.c], d); }
      if (td.className.replace(/ sel\b/, '') !== cls) td.className = cls + (td.classList.contains('sel') ? ' sel' : '');
    });
  }

  tab.el.innerHTML = `
    <div class="toolbar">
      <button data-a="row" class="edit-only">＋ Row</button>
      <button data-a="col" class="edit-only">＋ Column</button>
      <button data-a="undo" class="edit-only" disabled title="Undo (${MOD}Z)">Undo</button>
      <span class="sep edit-only"></span>
      <input type="search" data-a="search" placeholder="Filter rows" aria-label="Filter rows">
      <button data-a="find" title="Find & replace (${MOD}F)">Find</button>
      <label class="info"><input type="checkbox" data-a="color" checked> Colour by type</label>
      <span class="sp"></span>
      <button data-a="chart">Chart</button>
      <button data-a="google">Google Sheets</button>
      <button data-a="more">Tools ▾</button>
      <button data-a="save" class="primary">Save</button>
    </div>
    <div class="fxbar">
      <span class="namebox" title="Selected cell">&nbsp;</span>
      <span class="fxi" aria-hidden="true"><i>f</i>x</span>
      <input class="fxin" spellcheck="false" autocomplete="off" ${VIEWER ? 'readonly' : ''} placeholder="Select a cell to see what's in it. Type = to start a formula, like =SUM(B2:B9)" aria-label="Cell contents">
      <button class="fxhelp" data-a="fxhelp" title="Formula functions and help">Functions</button>
    </div>
    <div class="chips hide findbar-slot"></div>
    <div class="body"><table class="grid color"><thead></thead><tbody></tbody></table><div class="more hide"></div></div>
    <div class="statusbar"><span data-a="stats"></span><span class="sp"></span><span data-a="selstats"></span></div>
    <div class="sheetbar hide"></div>`;
  const q = s => tab.el.querySelector(s);
  const grid = q('.grid'), body = q('.body');

  // ---- rendering
  const visible = () => {
    const needle = S.query.toLowerCase();
    const idx = [];
    for (let i = 0; i < S.rows.length; i++) {
      const r = S.rows[i];
      if (needle && !r.some((v, c) => String(isFx(v) ? valAt(i, c) : v).toLowerCase().includes(needle))) continue;
      if (S.filters.length && !S.filters.every(f => matchFilter(f, valAt(i, f.c)))) continue;
      idx.push(i);
    }
    return idx;
  };
  const columnType = c => {
    const counts = {};
    for (let i = 0; i < Math.min(S.rows.length, 2000); i++) { const t = cellType(valAt(i, c)); if (t !== 'empty') counts[t] = (counts[t] || 0) + 1; }
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'empty';
  };
  function render() {
    const filtered = new Set(S.filters.map(f => f.c));
    book.invalidate();
    q('thead').innerHTML = `<tr><th class="rn" data-selall title="Row 1: the headers · click to select all (${MOD}A)">1</th>` + S.headers.map((h, i) => {
      const arrow = S.sort.col === i ? (S.sort.dir > 0 ? '▲' : '▼') : '⇅';
      return `<th style="--col:${PALETTE[i % PALETTE.length]}" data-selcol="${i}" title="Column ${Formula.colName(i)} · click to select the column"${filtered.has(i) ? ' class="filtered"' : ''}><div class="hcell">
        <span class="hcol">${Formula.colName(i)}</span><span class="hname"${VIEWER ? '' : ' contenteditable'} spellcheck="false" data-c="${i}">${esc(h)}</span>
        <span class="htype">${TYPE_LABEL[columnType(i)]}</span>
        <button class="hbtn" data-sort="${i}" title="Sort by ${esc(h)}">${arrow}</button>
        <button class="hbtn" data-colmenu="${i}" title="Column options: filter, stats, chart…" aria-label="Options for ${esc(h)}">▾</button></div></th>`;
    }).join('') + '</tr>';
    const idx = visible();
    allIdx = idx;
    shown = idx.slice(0, S.limit);
    q('tbody').innerHTML = shown.map((ri, vi) => `<tr><td class="rn" data-selrow="${vi}" title="Row ${ri + 2} · click to select · right-click for row options">${ri + 2}<button data-delrow="${ri}" title="Delete row" tabindex="-1">✕</button></td>` +
      S.rows[ri].map((v, ci) => { const { cls, d, f } = cellClass(ri, ci); return `<td class="${cls}" ${VIEWER ? 'tabindex="-1"' : 'contenteditable'} spellcheck="false" data-r="${ri}" data-v="${vi}" data-c="${ci}"${f ? ` title="${esc(fxTitle(v, d))}"` : ''}>${esc(d)}</td>`; }).join('') + '</tr>').join('');
    const more = q('.more');
    more.classList.toggle('hide', idx.length <= S.limit);
    more.innerHTML = `Showing ${shown.length.toLocaleString()} of ${idx.length.toLocaleString()} rows. <button data-a="showmore">Show more</button> <button data-a="showall">Show all</button>`;
    q('[data-a=undo]').disabled = !S.undo.length;
    const chips = q('.chips');
    chips.classList.toggle('hide', !S.filters.length);
    chips.innerHTML = S.filters.length ? `<span class="info">Filters:</span>` + S.filters.map((f, i) => `<span class="chip">${esc(S.headers[f.c])} ${esc(f.label)}<button data-unfilter="${i}" aria-label="Remove filter">✕</button></span>`).join('') + `<button class="link" data-unfilter="all">Clear all</button>` : '';
    renderSheets();
    paintSel();
    stats(idx.length);
  }
  function stats(visibleCount = visible().length) {
    const filteredNote = visibleCount !== S.rows.length ? ` · ${visibleCount.toLocaleString()} shown` : '';
    q('[data-a=stats]').textContent = `${S.rows.length.toLocaleString()} rows × ${S.headers.length} columns${filteredNote}${S.edited.size ? ` · ${S.edited.size} edited` : ''}`;
  }
  function renderSheets() {
    const bar = q('.sheetbar');
    const showBar = format === 'xlsx' || sheets.length > 1;
    bar.classList.toggle('hide', !showBar);
    if (!showBar) return;
    bar.innerHTML = sheets.map((s, i) => `<button class="sheet${i === cur ? ' on' : ''}" data-sheet="${i}" title="Double-click to rename">${esc(s.name)}</button>`).join('') +
      (VIEWER ? '' : `<button class="icon" data-a="addsheet" title="Add sheet" aria-label="Add sheet">＋</button>`);
  }
  function switchSheet(i) {
    if (i === cur) return;
    commit();
    S.scroll = [body.scrollLeft, body.scrollTop];
    cur = i; S = sheets[i]; sel = null; clearFx();
    q('[data-a=search]').value = S.query;
    render();
    [body.scrollLeft, body.scrollTop] = S.scroll;
  }

  // ---- undo
  function push(entry) {
    S.undo.push(entry);
    if (S.undo.length > 200) S.undo.shift();
    q('[data-a=undo]').disabled = false;
    setDirty(tab);
  }
  const full = () => ({ type: 'full', headers: S.headers.slice(), rows: S.rows.map(r => r.slice()), edited: new Set(S.edited) });
  function undo() {
    const u = S.undo.pop();
    if (!u) return;
    if (u.type === 'cell') { S.rows[u.r][u.c] = u.old; if (!u.wasEdited) S.edited.delete(u.r + ':' + u.c); }
    else if (u.type === 'head') S.headers[u.c] = u.old;
    else if (u.type === 'addrow') S.rows.pop();
    else if (u.type === 'delrow') { S.rows.splice(u.r, 0, u.row); S.edited = u.edited; }
    else { S.headers = u.headers; S.rows = u.rows; S.edited = u.edited; }
    render();
    toast('Undone', 1200);
  }

  // ---- editing
  let before = null;
  grid.addEventListener('focusin', e => {
    const el = e.target;
    if (el.matches?.('td.cell, .hname')) showFxFor(el);
    if (!el.isContentEditable) return;
    if (el.classList.contains('fx')) { // show the formula while editing
      const raw = S.rows[+el.dataset.r]?.[+el.dataset.c];
      if (raw != null && el.innerText !== raw) {
        el.innerText = raw;
        const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
        getSelection().removeAllRanges(); getSelection().addRange(r);
      }
    }
    before = el.innerText;
  });
  grid.addEventListener('focusout', e => {
    const el = e.target;
    fxEditor.blurred();
    if (!el.isContentEditable) return;
    const val = el.innerText.replace(/\n$/, '');
    if (val === before) { if (el.classList.contains('fx')) el.textContent = valAt(+el.dataset.r, +el.dataset.c); return; }
    const c = +el.dataset.c;
    if (el.classList.contains('hname')) {
      push({ type: 'head', c, old: S.headers[c] });
      S.headers[c] = val.trim() || `Column ${c + 1}`;
    } else setCell(+el.dataset.r, c, val, el);
    stats();
  });
  // ---- formula bar: name box + contents of the selected cell, autocomplete and coloured references
  const fxin = q('.fxin'), namebox = q('.namebox');
  let fxAt = null, fxBefore = '';
  function showFxFor(el) {
    const c = +el.dataset.c;
    if (el.classList.contains('hname')) { fxAt = { head: c }; namebox.textContent = Formula.colName(c) + '1'; fxin.value = S.headers[c] ?? ''; }
    else { const r = +el.dataset.r; fxAt = { r, c }; namebox.textContent = Formula.colName(c) + (r + 2); fxin.value = S.rows[r]?.[c] ?? ''; }
    fxEditor.refs(fxin.value);
  }
  function clearFx() { fxAt = null; namebox.innerHTML = '&nbsp;'; fxin.value = ''; fxEditor.refs(''); }
  const fxCell = () => fxAt && grid.querySelector(fxAt.head != null ? `thead .hname[data-c="${fxAt.head}"]` : `td.cell[data-r="${fxAt.r}"][data-c="${fxAt.c}"]`);
  function commitFx() {
    if (!fxAt || VIEWER) return;
    const val = fxin.value;
    if (fxAt.head != null) {
      if (val === S.headers[fxAt.head]) return;
      push({ type: 'head', c: fxAt.head, old: S.headers[fxAt.head] });
      S.headers[fxAt.head] = val.trim() || `Column ${fxAt.head + 1}`;
      render();
    } else {
      if (val === (S.rows[fxAt.r]?.[fxAt.c] ?? '')) return;
      setCell(fxAt.r, fxAt.c, val);
    }
    stats();
  }
  fxin.addEventListener('focus', () => { fxBefore = fxin.value; if (!fxAt) fxin.blur(); else fxEditor.refs(fxin.value); });
  fxin.addEventListener('input', () => { fxEditor.update(fxin); const el = fxCell(); if (el && fxAt.head == null) el.textContent = fxin.value; });
  fxin.addEventListener('keydown', e => {
    if (fxEditor.key(e, fxin)) return;
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const at = fxAt; commitFx();
      const el = fxCell();
      if (at?.head == null && el) { const v = +el.dataset.v; focusCell(e.key === 'Tab' ? v : v + 1, e.key === 'Tab' ? at.c + 1 : at.c); }
    } else if (e.key === 'Escape') {
      fxin.value = fxBefore;
      const el = fxCell();
      if (el && fxAt.head == null) el.textContent = valAt(fxAt.r, fxAt.c);
      el?.focus();
    }
  });
  fxin.addEventListener('blur', () => { fxEditor.blurred(); commitFx(); });
  grid.addEventListener('input', e => {
    const el = e.target;
    if (!el.matches?.('td.cell, .hname')) return;
    fxin.value = el.innerText.replace(/\n$/, '');
    fxEditor.update(el);
  });
  grid.addEventListener('keydown', e => { if (e.target.matches?.('td.cell')) fxEditor.key(e, e.target); }, true);
  const fxEditor = FormulaAssist({
    root: tab.el,
    paint: refs => paintRefs(refs),
    active: () => document.activeElement === fxin || (grid.contains(document.activeElement) && document.activeElement.matches('td.cell')),
  });
  let painted = [];
  function paintRefs(refs) {
    for (const el of painted) { el.style.removeProperty('box-shadow'); el.style.removeProperty('background'); el.classList.remove('rf'); }
    painted = [];
    if (!refs.length) return;
    const rowOf = new Map(shown.map((ri, vi) => [ri + 1, q('tbody').rows[vi]]));
    const head = q('thead').rows[0];
    refs.forEach((g, i) => {
      if (g.sheet && g.sheet.toLowerCase() !== S.name.toLowerCase()) return;
      const col = FX_COLORS[i % FX_COLORS.length];
      const r0 = g.r0 ?? 0, r1 = g.r1 ?? S.rows.length;
      for (let r = r0; r <= Math.min(r1, S.rows.length); r++) {
        const tr = r === 0 ? head : rowOf.get(r);
        if (!tr) continue;
        for (let c = g.c0; c <= Math.min(g.c1, S.headers.length - 1); c++) {
          const el = tr.cells[c + 1];
          if (!el) continue;
          const sh = [];
          if (r === r0) sh.push(`inset 0 2px 0 ${col}`);
          if (r === r1 || (g.r1 == null && r === S.rows.length)) sh.push(`inset 0 -2px 0 ${col}`);
          if (c === g.c0) sh.push(`inset 2px 0 0 ${col}`);
          if (c === g.c1) sh.push(`inset -2px 0 0 ${col}`);
          if (sh.length) el.style.boxShadow = sh.join(',');
          el.style.background = `color-mix(in srgb, ${col} 13%, transparent)`;
          el.classList.add('rf');
          painted.push(el);
        }
      }
    });
  }

  function setCell(r, c, val, el) {
    const k = r + ':' + c;
    push({ type: 'cell', r, c, old: S.rows[r][c], wasEdited: S.edited.has(k) });
    S.rows[r][c] = val;
    S.edited.add(k);
    book.invalidate();
    el ||= grid.querySelector(`td.cell[data-r="${r}"][data-c="${c}"]`);
    if (el) {
      const { cls, d, f } = cellClass(r, c);
      el.className = cls;
      if (f) el.title = fxTitle(val, d); else el.removeAttribute('title');
      if (el !== document.activeElement) el.textContent = d;
    }
    refreshFx();
    const lbl = grid.querySelectorAll('thead .htype')[c];
    if (lbl) lbl.textContent = TYPE_LABEL[columnType(c)];
  }
  grid.addEventListener('keydown', e => {
    const el = e.target;
    if (!el.isContentEditable) return;
    if (el.classList.contains('hname') && e.key === 'Enter') { e.preventDefault(); el.blur(); return; }
    if (!el.classList.contains('cell')) return;
    const v = +el.dataset.v, c = +el.dataset.c;
    let to = null;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); to = [v + 1, c]; }
    else if (e.key === 'Tab') { e.preventDefault(); to = e.shiftKey ? [v, c - 1] : [v, c + 1]; }
    else if (e.key === 'Escape') { el.innerText = before; el.blur(); }
    else if (e.altKey && e.key === 'ArrowDown') to = [v + 1, c];
    else if (e.altKey && e.key === 'ArrowUp') to = [v - 1, c];
    else if (e.shiftKey && e.key.startsWith('Arrow') && sel) { // extend selection with Shift+arrows
      const getSelText = getSelection();
      const atEdge = !getSelText.toString() || getSelText.toString() === el.innerText;
      if (atEdge) {
        e.preventDefault();
        const [bv, bc] = sel.b;
        const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
        sel.b = [Math.max(0, Math.min(shown.length - 1, bv + d[0])), Math.max(0, Math.min(S.headers.length - 1, bc + d[1]))];
        el.blur(); getSelection().removeAllRanges();
        paintSel();
      }
    }
    if (to) focusCell(...to);
  });
  function focusCell(v, c) {
    const el = grid.querySelector(`td.cell[data-v="${v}"][data-c="${c}"]`);
    if (!el) return;
    el.focus();
    const range = document.createRange(); range.selectNodeContents(el);
    const s = getSelection(); s.removeAllRanges(); s.addRange(range);
    sel = { a: [v, c], b: [v, c] };
    paintSel();
  }
  const shiftEdited = fn => {
    const s = new Set();
    S.edited.forEach(k => { const [r, c] = k.split(':').map(Number); const n = fn(r, c); if (n) s.add(n.join(':')); });
    return s;
  };

  // ---- cell range selection (drag, Shift+click, Shift+arrows) with copy / cut / paste / delete
  const selRect = () => sel && {
    v0: Math.min(sel.a[0], sel.b[0]), v1: Math.max(sel.a[0], sel.b[0]),
    c0: Math.min(sel.a[1], sel.b[1]), c1: Math.max(sel.a[1], sel.b[1]),
  };
  const multi = () => { const r = selRect(); return r && (r.v1 > r.v0 || r.c1 > r.c0); };
  function paintSel() {
    grid.querySelectorAll('.sel, .hl').forEach(el => el.classList.remove('sel', 'hl'));
    const r = selRect();
    const statEl = q('[data-a=selstats]');
    if (!r || !multi()) { statEl.textContent = ''; return; }
    const body = q('tbody'), heads = q('thead').rows[0].cells;
    for (let c = r.c0; c <= r.c1; c++) heads[c + 1]?.classList.add('hl');
    for (let v = r.v0; v <= Math.min(r.v1, shown.length - 1); v++) {
      const tr = body.rows[v];
      tr?.cells[0]?.classList.add('hl');
      for (let c = r.c0; c <= r.c1; c++) tr?.cells[c + 1]?.classList.add('sel');
    }
    let sum = 0, count = 0;
    for (let v = r.v0; v <= r.v1; v++) {
      const ri = allIdx[v];
      if (ri == null) continue;
      for (let c = r.c0; c <= r.c1; c++) { const n = toNum(valAt(ri, c)); if (!isNaN(n)) { sum += n; count++; } }
    }
    const cells = (r.v1 - r.v0 + 1) * (r.c1 - r.c0 + 1);
    const rowsNote = r.c0 === 0 && r.c1 === S.headers.length - 1 ? `${(r.v1 - r.v0 + 1).toLocaleString()} rows · ` : '';
    statEl.textContent = `${rowsNote}${cells.toLocaleString()} cells` + (count ? ` · Sum ${fmtNum(sum)} · Average ${fmtNum(sum / count)} · Count ${count.toLocaleString()}` : '');
  }
  // whole rows / columns / everything (all filtered rows, also the ones not rendered yet)
  function selectRange(a, b) {
    if (grid.contains(document.activeElement)) document.activeElement.blur();
    getSelection().removeAllRanges();
    sel = { a, b };
    paintSel();
  }
  const lastRow = () => Math.max(0, allIdx.length - 1), lastCol = () => Math.max(0, S.headers.length - 1);
  const selectAll = () => allIdx.length && S.headers.length && selectRange([0, 0], [lastRow(), lastCol()]);
  const selectRows = (v0, v1) => selectRange([v0, 0], [v1, lastCol()]);
  const selectCols = (c0, c1) => allIdx.length && selectRange([0, c0], [lastRow(), c1]);
  const wholeRows = () => { const r = selRect(); return r && r.c0 === 0 && r.c1 === lastCol() ? r : null; };
  function deleteRows(v0, v1) {
    const gone = new Set(allIdx.slice(v0, v1 + 1));
    if (!gone.size) return;
    push(full());
    const map = []; let k = 0;
    S.rows.forEach((_, i) => { map[i] = gone.has(i) ? null : k++; });
    S.rows = S.rows.filter((_, i) => !gone.has(i));
    adjustRemovedRows(gone);
    S.edited = shiftEdited((r, c) => map[r] == null ? null : [map[r], c]);
    sel = null;
    render();
    toast(`Deleted ${gone.size.toLocaleString()} row${gone.size === 1 ? '' : 's'}`, 1500);
  }
  function insertRow(at) { // at: real row index the new row goes before
    push(full());
    S.rows.splice(at, 0, S.headers.map(() => ''));
    adjustFormulas('row', at + 1, 1);
    S.edited = shiftEdited((r, c) => [r >= at ? r + 1 : r, c]);
    sel = null;
    render();
  }
  function rowMenu(e, v) {
    const r = wholeRows();
    const [v0, v1] = r && v >= r.v0 && v <= r.v1 ? [r.v0, r.v1] : [v, v];
    if (!r || v < r.v0 || v > r.v1) selectRows(v, v);
    const n = v1 - v0 + 1, ri = allIdx[v0];
    showMenu(null, [
      { label: `Copy ${n === 1 ? 'row' : n.toLocaleString() + ' rows'}`, action: () => { document.activeElement?.blur(); document.execCommand('copy'); } },
      ...(VIEWER ? [] : [
        { label: 'Insert row above', action: () => insertRow(ri) },
        { label: 'Insert row below', action: () => insertRow(allIdx[v1] + 1) },
        '-',
        { label: `Delete ${n === 1 ? 'row' : n.toLocaleString() + ' rows'}`, action: () => deleteRows(v0, v1) },
      ]),
    ], { x: e.clientX, y: e.clientY });
  }
  const cellAt = e => e.target.closest?.('td.cell');
  let dragging = false, dragRows = null, dragCols = null;
  grid.addEventListener('mousedown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    if (e.target.closest('[data-selall]')) { e.preventDefault(); selectAll(); return; }
    const rn = e.target.closest('[data-selrow]'), hc = !e.target.closest('.hname[contenteditable]') && e.target.closest('[data-selcol]');
    if (rn) {
      e.preventDefault();
      const v = +rn.dataset.selrow, r = wholeRows();
      const from = e.shiftKey && r ? sel.a[0] : v;
      selectRows(from, v); sel.a = [from, 0]; sel.b = [v, lastCol()];
      dragRows = from;
      return;
    }
    if (hc) {
      e.preventDefault();
      const c = +hc.dataset.selcol, r = selRect();
      const from = e.shiftKey && r && r.v0 === 0 && r.v1 === lastRow() ? sel.a[1] : c;
      selectCols(Math.min(from, c), Math.max(from, c)); sel.a = [0, from]; sel.b = [lastRow(), c];
      dragCols = from;
      return;
    }
    const td = cellAt(e);
    if (!td) return;
    const pos = [+td.dataset.v, +td.dataset.c];
    if (e.shiftKey && sel) {
      e.preventDefault();
      if (grid.contains(document.activeElement)) document.activeElement.blur();
      sel.b = pos;
      getSelection().removeAllRanges();
      paintSel();
      return;
    }
    sel = { a: pos, b: pos };
    dragging = true;
    paintSel();
  });
  grid.addEventListener('mouseover', e => {
    if (dragRows != null) {
      const rn = e.target.closest('[data-selrow]') || e.target.closest('tr')?.cells[0];
      if (rn?.dataset.selrow != null) { sel = { a: [dragRows, 0], b: [+rn.dataset.selrow, lastCol()] }; paintSel(); }
      return;
    }
    if (dragCols != null) {
      const c = e.target.closest('[data-selcol]')?.dataset.selcol;
      if (c != null) { sel = { a: [0, dragCols], b: [lastRow(), +c] }; paintSel(); }
      return;
    }
    if (!dragging) return;
    const td = cellAt(e);
    if (!td) return;
    const pos = [+td.dataset.v, +td.dataset.c];
    if (pos[0] === sel.b[0] && pos[1] === sel.b[1]) return;
    sel.b = pos;
    if (multi()) {
      if (grid.contains(document.activeElement)) document.activeElement.blur();
      getSelection().removeAllRanges();
      grid.classList.add('selecting');
    }
    paintSel();
  });
  document.addEventListener('mouseup', () => { dragging = false; dragRows = dragCols = null; grid.classList.remove('selecting'); });
  grid.addEventListener('contextmenu', e => {
    const rn = e.target.closest('[data-selrow]');
    if (!rn) return;
    e.preventDefault();
    rowMenu(e, +rn.dataset.selrow);
  });
  function selectionValues() {
    const r = selRect();
    const out = [];
    for (let v = r.v0; v <= r.v1; v++) { const ri = allIdx[v]; const row = []; for (let c = r.c0; c <= r.c1; c++) row.push(valAt(ri, c)); out.push(row); }
    return out;
  }
  function clearSelection() {
    const r = selRect();
    push(full());
    for (let v = r.v0; v <= r.v1; v++) for (let c = r.c0; c <= r.c1; c++) { S.rows[allIdx[v]][c] = ''; S.edited.add(allIdx[v] + ':' + c); }
    render();
  }
  function pasteGrid(text, at, rows = null) {
    const data = rows || parseCSV(text.replace(/\r?\n$/, ''), '\t');
    if (!data.length) return;
    const r = selRect();
    const [v0, c0] = at || (r ? [r.v0, r.c0] : [0, 0]);
    push(full());
    // a single value pasted onto a selected range fills the whole range
    if (data.length === 1 && data[0].length === 1 && r && multi()) {
      for (let v = r.v0; v <= r.v1; v++) for (let c = r.c0; c <= r.c1; c++) { S.rows[allIdx[v]][c] = data[0][0]; S.edited.add(allIdx[v] + ':' + c); }
      return render();
    }
    const width = Math.max(...data.map(x => x.length));
    while (S.headers.length < c0 + width) { S.headers.push(`Column ${S.headers.length + 1}`); S.rows.forEach(row => row.push('')); }
    data.forEach((vals, k) => {
      let ri = shown[v0 + k];
      if (ri == null) { S.rows.push(S.headers.map(() => '')); ri = S.rows.length - 1; shown.push(ri); }
      vals.forEach((val, j) => { S.rows[ri][c0 + j] = val; S.edited.add(ri + ':' + (c0 + j)); });
    });
    S.limit = Math.max(S.limit, v0 + data.length);
    sel = { a: [v0, c0], b: [v0 + data.length - 1, c0 + width - 1] };
    render();
    toast(`Pasted ${data.length} × ${width} cells`, 1500);
  }
  const ownsEvent = e => active === tab && (grid.contains(e.target) || e.target === document.body || tab.el.contains(e.target)) && !q('.findbar')?.contains(e.target) && !q('.toolbar').contains(e.target);
  document.addEventListener('copy', e => {
    if (!ownsEvent(e) || !multi()) return;
    const vals = selectionValues();
    e.clipboardData.setData('text/plain', vals.map(r => r.map(v => /[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join('\t')).join('\n'));
    e.clipboardData.setData('text/html', tableHTML(null, vals));
    e.preventDefault();
    toast(`Copied ${vals.length * vals[0].length} cells`, 1200);
  });
  document.addEventListener('cut', e => {
    if (VIEWER || !ownsEvent(e) || !multi()) return;
    document.dispatchEvent(new ClipboardEvent('copy', { clipboardData: e.clipboardData }));
    const vals = selectionValues();
    e.clipboardData.setData('text/plain', vals.map(r => r.join('\t')).join('\n'));
    e.preventDefault();
    clearSelection();
  });
  document.addEventListener('paste', e => {
    if (VIEWER || !ownsEvent(e)) return;
    const text = e.clipboardData.getData('text/plain');
    // tables copied from Google Docs / Sheets, Word, Excel or a web page keep their rows and columns
    const rows = htmlTableRows(e.clipboardData.getData('text/html'));
    const td = e.target.closest?.('td.cell');
    const isGrid = !!rows || /[\t\n]/.test(text.replace(/\r?\n$/, ''));
    if (td && !isGrid && !multi()) { e.preventDefault(); document.execCommand('insertText', false, text.replace(/\r?\n$/, '')); return; }
    if (!td && !sel) return;
    e.preventDefault();
    if (td) td.blur();
    pasteGrid(text, td && !multi() ? [+td.dataset.v, +td.dataset.c] : null, rows);
  });
  document.addEventListener('keydown', e => {
    if (active !== tab || !(isMac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'a') return;
    const el = e.target;
    if (isTyping(el) && !el.classList?.contains('cell')) return; // search box, header name…
    // in a cell: the first ⌘A selects its text, the next one (or one in an empty cell) selects the whole sheet
    if (el.classList?.contains('cell') && el.innerText.trim() && getSelection().toString() !== el.innerText) return;
    e.preventDefault();
    selectAll();
  });
  document.addEventListener('keydown', e => {
    if (VIEWER || active !== tab || !multi() || isTyping(e.target)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clearSelection(); }
    else if (e.key === 'Escape') { sel = null; paintSel(); }
  });

  // ---- fill down (⌘D): copies the top cell of the selection into the cells below; formulas move with the row
  function fillDown() {
    if (VIEWER) return;
    let r = selRect();
    const focused = grid.contains(document.activeElement) && document.activeElement.classList.contains('cell') ? document.activeElement : null;
    if (focused) {
      focused.blur();
      if (!multi()) { // one cell: copy the cell above into it
        const v = +focused.dataset.v, c = +focused.dataset.c;
        if (v < 1) return;
        r = { v0: v - 1, v1: v, c0: c, c1: c };
      }
    }
    if (!r || r.v1 <= r.v0) return toast('Select a cell with a value or formula and the cells below it, then fill down');
    push(full());
    for (let c = r.c0; c <= r.c1; c++) {
      const top = allIdx[r.v0], src = S.rows[top][c];
      for (let v = r.v0 + 1; v <= r.v1; v++) {
        const ri = allIdx[v];
        S.rows[ri][c] = isFx(src) ? Formula.shift(src, ri - top, 0) ?? '=#REF!' : src;
        S.edited.add(ri + ':' + c);
      }
    }
    render();
  }
  document.addEventListener('keydown', e => {
    if (VIEWER || active !== tab || !(isMac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'd') return;
    if (!sel && !grid.contains(document.activeElement)) return;
    if (isTyping(e.target) && !e.target.classList?.contains('cell')) return;
    e.preventDefault();
    fillDown();
  });
  function formulaHelp() { showFormulaHelp(); }

  // ---- header & row buttons
  grid.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.sort != null) sortBy(+b.dataset.sort);
    else if (b.dataset.colmenu != null) showMenu(b, columnMenu(+b.dataset.colmenu));
    else if (b.dataset.delrow != null) {
      const ri = +b.dataset.delrow;
      if (S.rows.some(r => r.some(isFx)) || sheets.length > 1) push(full()); else push({ type: 'delrow', r: ri, row: S.rows[ri], edited: new Set(S.edited) });
      S.rows.splice(ri, 1);
      adjustRemovedRows([ri]);
      S.edited = shiftEdited((r, c) => r === ri ? null : [r > ri ? r - 1 : r, c]);
      render();
    }
  });
  function sortBy(c, dir) {
    push(full());
    dir ??= S.sort.col === c ? -S.sort.dir : 1;
    S.sort = { col: c, dir };
    const idx = S.rows.map((_, i) => i).sort((a, b) => {
      const x = valAt(a, c), y = valAt(b, c);
      if (!x && y) return 1;
      if (x && !y) return -1;
      const nx = toNum(x), ny = toNum(y);
      const res = !isNaN(nx) && !isNaN(ny) && cellType(x) === 'num' && cellType(y) === 'num' ? nx - ny
        : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' });
      return res * dir;
    });
    const pos = new Map(idx.map((old, nw) => [old, nw]));
    S.rows = idx.map((i, nw) => nw === i || !S.rows[i].some(isFx) ? S.rows[i] : S.rows[i].map(v => isFx(v) ? Formula.shift(v, nw - i, 0) ?? v : v));
    S.edited = shiftEdited((r, cc) => [pos.get(r), cc]);
    render();
  }
  function insertColumn(at) {
    const name = prompt('Column name:', `Column ${S.headers.length + 1}`);
    if (name == null) return;
    push(full());
    S.headers.splice(at, 0, name.trim() || `Column ${S.headers.length + 1}`);
    S.rows.forEach(r => r.splice(at, 0, ''));
    adjustFormulas('col', at, 1);
    S.edited = shiftEdited((r, c) => [r, c >= at ? c + 1 : c]);
    S.filters.forEach(f => { if (f.c >= at) f.c++; });
    render();
  }
  function deleteColumn(c) {
    if (!confirm(`Delete column “${S.headers[c]}”?`)) return;
    push(full());
    S.headers.splice(c, 1);
    S.rows.forEach(r => r.splice(c, 1));
    adjustFormulas('col', c, -1);
    S.edited = shiftEdited((r, cc) => cc === c ? null : [r, cc > c ? cc - 1 : cc]);
    S.filters = S.filters.filter(f => f.c !== c).map(f => ({ ...f, c: f.c > c ? f.c - 1 : f.c }));
    render();
  }
  function addFilter(c) {
    const text = prompt(`Show rows where “${S.headers[c]}”…\n\ncontains:  text\nequals:  =text\nnumbers:  >10   <=5   !=0\nblank cells:  empty  or  !empty`, '');
    if (!text?.trim()) return;
    S.filters.push({ c, ...parseFilter(text) });
    S.limit = 500;
    render();
  }
  function showStats(c) {
    const s = columnStats(visible().map(i => valAt(i, c)));
    const row = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;
    showInfo(`Column “${S.headers[c]}”`, `<table class="stats">
      ${row('Rows', s.count.toLocaleString())}${row('Filled', s.filled.toLocaleString())}${row('Empty', s.empty.toLocaleString())}${row('Unique values', s.unique.toLocaleString())}
      ${s.numbers ? row('Numbers', s.numbers.toLocaleString()) + row('Sum', fmtNum(s.sum)) + row('Average', fmtNum(s.avg)) + row('Median', fmtNum(s.median)) + row('Min', fmtNum(s.min)) + row('Max', fmtNum(s.max)) : ''}
      </table>${s.top.length ? `<h3>Most common</h3><table class="stats">${s.top.map(([v, n]) => row(esc(v), n.toLocaleString())).join('')}</table>` : ''}
      ${visible().length !== S.rows.length ? '<p>Only rows that match the current filters are counted.</p>' : ''}`);
  }
  function dedupe(c) {
    const seen = new Set(), keep = [];
    for (const r of S.rows) {
      const k = c == null ? JSON.stringify(r) : String(r[c]).trim().toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k); keep.push(r);
    }
    const removed = S.rows.length - keep.length;
    if (!removed) return toast('No duplicate rows found');
    push(full());
    S.rows = keep; S.edited = new Set();
    render();
    toast(`Removed ${removed} duplicate row${removed === 1 ? '' : 's'}`);
  }
  function splitBy(c) {
    const groups = new Map();
    for (const r of S.rows) { const k = String(r[c]).trim() || '(empty)'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r.slice()); }
    if (groups.size > 50 && !confirm(`This creates ${groups.size} tabs. Continue?`)) return;
    if (format === 'xlsx' && confirm(`Put the ${groups.size} groups into sheets of this workbook instead of new tabs?`)) {
      for (const [k, rows] of groups) sheets.push(Object.assign({ name: k.slice(0, 31), headers: S.headers.slice(), rows }, { undo: [], edited: new Set(), sort: { col: -1, dir: 1 }, filters: [], query: '', limit: 500, scroll: [0, 0] }));
      setDirty(tab); renderSheets(); return;
    }
    for (const [k, rows] of groups) {
      const t = addTab('csv', `${baseName(tab.name)} - ${k.replace(/[/\\:]/g, '-')}.csv`, { background: true });
      CsvView(t, { sheets: [{ name: k, headers: S.headers.slice(), rows }], format: 'csv' });
      setDirty(t);
    }
    toast(`Opened ${groups.size} new tabs`);
  }
  async function appendFrom() {
    const pickOne = () => new Promise(res => {
      if (native) return nativeCall('pickFiles', { kind: '' }).then(f => res(f?.[0] || null));
      const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.csv,.tsv,.xlsx,.jsonl,.json' });
      inp.onchange = () => res(inp.files[0] ? { name: inp.files[0].name, file: inp.files[0] } : null);
      inp.click();
    });
    const ref = await pickOne();
    if (!ref) return;
    try {
      const e = extOf(ref.name);
      let other;
      if (e === 'xlsx') other = sheetFromRows('', (await Xlsx.read(await readBytes(ref)))[0].rows);
      else if (e === 'jsonl' || e === 'ndjson') other = parseJSONL(await readText(ref));
      else if (e === 'json') other = tabular(JSON.parse(await readText(ref)));
      else { const t = await readText(ref); other = sheetFromRows('', parseCSV(t, e === 'tsv' ? '\t' : detectDelimiter(t))); }
      if (!other) throw new Error('No table found in that file');
      push(full());
      const map = other.headers.map(h => {
        let i = S.headers.findIndex(x => x.trim().toLowerCase() === h.trim().toLowerCase());
        if (i < 0) { S.headers.push(h); S.rows.forEach(r => r.push('')); i = S.headers.length - 1; }
        return i;
      });
      for (const r of other.rows) { const nr = S.headers.map(() => ''); map.forEach((i, j) => nr[i] = r[j] ?? ''); S.rows.push(nr); }
      render();
      toast(`Added ${other.rows.length} rows from ${ref.name}`);
    } catch (err) { toast(`Couldn't add rows: ${err.message}`, 5000); }
  }
  function columnMenu(c) {
    const hasFilter = S.filters.some(f => f.c === c);
    if (VIEWER) return [
      { label: 'Sort A → Z (smallest first)', action: () => sortBy(c, 1) },
      { label: 'Sort Z → A (largest first)', action: () => sortBy(c, -1) },
      { label: 'Filter…', action: () => addFilter(c) },
      { label: 'Clear filter', disabled: !hasFilter, action: () => { S.filters = S.filters.filter(f => f.c !== c); render(); } },
      '-',
      { label: 'Statistics', action: () => showStats(c) },
      { label: 'Chart this column', action: () => openChart(c) },
    ];
    return [
      { label: 'Sort A → Z (smallest first)', action: () => sortBy(c, 1) },
      { label: 'Sort Z → A (largest first)', action: () => sortBy(c, -1) },
      { label: 'Filter…', action: () => addFilter(c) },
      { label: 'Clear filter', disabled: !hasFilter, action: () => { S.filters = S.filters.filter(f => f.c !== c); render(); } },
      '-',
      { label: 'Statistics', action: () => showStats(c) },
      { label: 'Chart this column', action: () => openChart(c) },
      { label: 'Remove rows with a repeated value here', action: () => dedupe(c) },
      { label: 'Split into tabs by this column', action: () => splitBy(c) },
      '-',
      { label: 'Insert column left', action: () => insertColumn(c) },
      { label: 'Insert column right', action: () => insertColumn(c + 1) },
      { label: 'Delete column', action: () => deleteColumn(c) },
    ];
  }
  q('.chips').addEventListener('click', e => {
    const b = e.target.closest('[data-unfilter]');
    if (!b) return;
    if (b.dataset.unfilter === 'all') S.filters = []; else S.filters.splice(+b.dataset.unfilter, 1);
    render();
  });

  // ---- toolbar & bars
  q('.toolbar').addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'row') {
      push({ type: 'addrow' });
      S.rows.push(S.headers.map(() => ''));
      S.query = ''; S.filters = []; q('[data-a=search]').value = '';
      S.limit = Math.max(S.limit, S.rows.length);
      render();
      focusCell(shown.length - 1, 0);
      body.scrollTop = body.scrollHeight;
    } else if (a === 'col') insertColumn(S.headers.length);
    else if (a === 'undo') undo();
    else if (a === 'find') openFind(tab);
    else if (a === 'chart') openChart();
  });
  q('[data-a=fxhelp]').onclick = () => formulaHelp();
  q('.more').addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'showmore') S.limit += 1000;
    else if (a === 'showall') S.limit = Infinity;
    else return;
    render();
  });
  q('.sheetbar').addEventListener('click', e => {
    const b = e.target.closest('[data-sheet]');
    if (b) return switchSheet(+b.dataset.sheet);
    if (e.target.closest('[data-a=addsheet]')) {
      commit();
      sheets.push({ name: `Sheet${sheets.length + 1}`, headers: ['Column 1', 'Column 2', 'Column 3'], rows: Array.from({ length: 5 }, () => ['', '', '']), undo: [], edited: new Set(), sort: { col: -1, dir: 1 }, filters: [], query: '', limit: 500, scroll: [0, 0] });
      setDirty(tab);
      switchSheet(sheets.length - 1);
    }
  });
  q('.sheetbar').addEventListener('dblclick', e => {
    const b = e.target.closest('[data-sheet]');
    if (!b || VIEWER) return;
    const s = sheets[+b.dataset.sheet];
    const name = prompt('Sheet name:', s.name);
    if (name?.trim()) { s.name = name.trim().slice(0, 31); setDirty(tab); renderSheets(); }
  });
  q('.sheetbar').addEventListener('contextmenu', e => {
    const b = e.target.closest('[data-sheet]');
    if (!b || VIEWER) return;
    e.preventDefault();
    const i = +b.dataset.sheet;
    showMenu(null, [
      { label: 'Rename…', action: () => b.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) },
      { label: 'Delete sheet', disabled: sheets.length < 2, action: () => {
        if (!confirm(`Delete sheet “${sheets[i].name}”?`)) return;
        sheets.splice(i, 1);
        cur = Math.min(cur, sheets.length - 1); S = sheets[cur];
        setDirty(tab); render();
      } },
    ], { x: e.clientX, y: e.clientY });
  });
  q('[data-a=search]').addEventListener('input', debounce(e => { S.query = e.target.value; S.limit = 500; sel = null; render(); }, 150));
  q('[data-a=color]').onchange = e => grid.classList.toggle('color', e.target.checked);

  // ---- find & replace adapter
  tab.findAdapter = {
    find(o) {
      const out = [];
      for (const ri of visible()) {
        S.rows[ri].forEach((v, c) => { if (indicesOf(String(v), o, 1).length) out.push({ r: ri, c }); });
        if (out.length >= 5000) break;
      }
      return out;
    },
    show(m) {
      let v = shown.indexOf(m.r);
      if (v < 0) { S.limit = Math.max(S.limit, visible().indexOf(m.r) + 50); render(); v = shown.indexOf(m.r); }
      focusCell(v, m.c);
      grid.querySelector(`td.cell[data-v="${v}"][data-c="${m.c}"]`)?.scrollIntoView({ block: 'center', inline: 'nearest' });
    },
    replace(m, r, o) { setCell(m.r, m.c, replaceIn(String(S.rows[m.r][m.c]), o, r)); },
    replaceAll(o, r) {
      let n = 0;
      push(full());
      for (const ri of visible()) S.rows[ri].forEach((v, c) => {
        const k = indicesOf(String(v), o, Infinity).length;
        if (k) { n += k; S.rows[ri][c] = replaceIn(String(v), o, r); S.edited.add(ri + ':' + c); }
      });
      if (!n) S.undo.pop();
      render();
      return n;
    },
  };

  // ---- charts
  function openChart(col) {
    commit();
    const types = S.headers.map((_, i) => columnType(i));
    const numCol = col != null && types[col] === 'num' ? col : types.findIndex(t => t === 'num');
    const labelCol = col != null && types[col] !== 'num' ? col : types.findIndex((t, i) => t !== 'num' && t !== 'empty' && i !== numCol);
    const t = addTab('chart', `Chart - ${baseName(tab.name)}`);
    ChartView(t, { headers: S.headers.slice(), rows: visible().map(i => S.rows[i].map((_, c) => valAt(i, c))), x: labelCol >= 0 ? labelCol : 0, y: numCol, source: tab.name });
  }

  // ---- outputs
  const commit = () => { if (grid.contains(document.activeElement)) document.activeElement.blur(); };
  const nameWith = ext => baseName(tab.name) + ext;
  const allSheets = () => sheets.map(s => ({ name: s.name, headers: s.headers, rows: s.rows }));
  const xlsxOut = () => Xlsx.write(allSheets(), (si, r, c) => book.value(si, r, c));
  const valueRows = () => computedRows(); // formulas replaced by their results (JSON, documents, Google)
  // blank cells are left out so records keep only the fields they had
  const jsonl = () => rowsToObjects(S.headers, valueRows()).map(o => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '')))).join('\n') + '\n';
  tab.view = {
    serialize() {
      commit();
      if (format === 'xlsx') return { data: xlsxOut(), name: nameWith('.xlsx') };
      if (format === 'jsonl') return { data: jsonl(), name: /\.(jsonl|ndjson)$/i.test(tab.name) ? tab.name : nameWith('.jsonl'), mime: 'application/jsonl' };
      if (sheets.length > 1 && !confirm('This file has several sheets. CSV can hold only the current one. Save only this sheet? (Use Tools → Save a copy as Excel to keep them all.)')) return Promise.reject(new Error('cancelled'));
      return { data: (bom ? '\uFEFF' : '') + toCSV(S.headers, S.rows, delim, eol, finalEol), name: nameWith(delim === '\t' ? '.tsv' : '.csv'), mime: 'text/csv' };
    },
    exports: () => [
      { label: 'Save a copy as Excel (.xlsx)…', action: () => { commit(); exportOut({ data: xlsxOut(), name: nameWith('.xlsx') }); } },
      { label: 'Save a copy as CSV…', action: () => { commit(); exportOut({ data: '\uFEFF' + toCSV(S.headers, S.rows, ','), name: nameWith('.csv'), mime: 'text/csv' }); } },
      { label: 'Save a copy as TSV…', action: () => { commit(); exportOut({ data: toCSV(S.headers, S.rows, '\t'), name: nameWith('.tsv'), mime: 'text/tab-separated-values' }); } },
      { label: 'Save a copy as JSON…', action: () => { commit(); exportOut({ data: JSON.stringify(rowsToObjects(S.headers, valueRows()), null, 2), name: nameWith('.json'), mime: 'application/json' }); } },
      { label: 'Save a copy as JSON Lines…', action: () => { commit(); exportOut({ data: jsonl(), name: nameWith('.jsonl'), mime: 'application/jsonl' }); } },
      '-',
      { label: `Fill down (${MOD}D)`, action: () => { commit(); fillDown(); } },
      { label: 'Formulas: how they work…', action: formulaHelp },
      '-',
      { label: 'Remove duplicate rows', action: () => { commit(); dedupe(null); } },
      { label: 'Add rows from another file…', action: () => { commit(); appendFrom(); } },
      { label: 'Find & replace…', action: () => openFind(tab) },
      '-',
      { label: 'Open as JSON in a new tab', action: () => { commit(); const t = addTab('json', nameWith('.json')); JsonView(t, JSON.stringify(rowsToObjects(S.headers, valueRows()), null, 2)); setDirty(t); } },
      { label: 'Open as a document table', action: () => { commit(); const t = addTab('doc', nameWith('.docx')); DocView(t, `<h1>${esc(baseName(tab.name))}</h1>` + tableHTML(S.headers, valueRows())); setDirty(t); } },
      { label: 'Open in Google Sheets', action: () => tab.view.google() },
      ...(format === 'csv' || format === 'tsv' ? [{ label: `Delimiter when saving: ${{ ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' }[delim]} (change…)`, action: () => {
        const map = { comma: ',', ',': ',', semicolon: ';', ';': ';', tab: '\t', pipe: '|', '|': '|' };
        const d = prompt('Delimiter used when saving (comma, semicolon, tab or pipe):', { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' }[delim]);
        if (d && map[d.trim().toLowerCase()]) { delim = map[d.trim().toLowerCase()]; setDirty(tab); toast('Delimiter changed'); }
      } }] : []),
    ],
    google: () => {
      commit();
      sendToGoogle('sheet', { name: baseName(tab.name), html: tableHTML(S.headers, valueRows()), text: toCSV(S.headers, valueRows(), '\t'),
        file: new Blob([toCSV(S.headers, S.rows, ',')], { type: 'text/csv' }) });
    },
    text: () => { commit(); return toCSV(S.headers, S.rows, ',', '\n', true); },
    draft: () => { commit(); return { type: 'csv', format, delim, bom, eol, finalEol, cur, sheets: allSheets() }; },
    fillDown,
    findText: (query, line) => openFind(tab, query, line),
    undo,
    find: () => openFind(tab),
    onShow: () => {},
  };
  wireToolbar(tab);
  render();
}

// ================================================================ big-text viewer
// A <textarea> holding many MB (or one huge minified line) can freeze or crash the browser tab,
// so big files are shown by drawing only the lines in view. Long lines are cut for display only.
const BIG_TEXT = 2e6;
function LineViewer() {
  const el = document.createElement('div');
  el.className = 'code lines';
  el.tabIndex = 0;
  el.innerHTML = '<div class="lv-pad"></div><pre class="lv-win"></pre>';
  const pad = el.firstChild, win = el.lastChild;
  const LH = 20, MAXCOL = 3000, MAXPX = 15e6;
  let text = '', starts = new Uint32Array(1), n = 1, scale = 1, hl = null, raf = 0;
  const maxFirst = () => Math.max(0, n - Math.floor(el.clientHeight / LH) + 1);
  const lineEnd = i => i + 1 < n ? starts[i + 1] - 1 : text.length;
  function lineAt(pos) { // binary search: line index containing character pos
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; }
    return lo;
  }
  function render() {
    raf = 0;
    const top = el.scrollTop, maxTop = Math.max(1, el.scrollHeight - el.clientHeight);
    const first = scale === 1 ? Math.floor(top / LH) : Math.round(top / maxTop * maxFirst());
    const last = Math.min(n, first + Math.ceil(el.clientHeight / LH) + 2);
    const out = [];
    for (let i = first; i < last; i++) {
      const s = starts[i], e = lineEnd(i), cut = e - s > MAXCOL;
      let line = esc(text.slice(s, cut ? s + MAXCOL : e));
      if (hl && hl.i >= s && hl.i < (cut ? s + MAXCOL : e)) {
        const a = hl.i - s, b = Math.min(a + hl.len, cut ? MAXCOL : e - s);
        line = esc(text.slice(s, s + a)) + '<mark>' + esc(text.slice(s + a, s + b)) + '</mark>' + esc(text.slice(s + b, cut ? s + MAXCOL : e));
      }
      out.push(cut ? line + `<span class="lv-more">  … ${(e - s - MAXCOL).toLocaleString()} more characters on this line (Format to see it all)</span>` : line);
    }
    win.innerHTML = out.join('\n');
    // unscaled: move the window by whole lines so scrolling is smooth; scaled (millions of lines): pin it to the viewport
    win.style.transform = `translateY(${scale === 1 ? first * LH : top}px)`;
  }
  const schedule = () => { raf ||= requestAnimationFrame(render); };
  el.addEventListener('scroll', schedule);
  new ResizeObserver(() => render()).observe(el); // before paint, so a tab that just became visible never shows a stale window
  return {
    el, lineAt,
    get value() { return text; },
    set value(t) {
      text = t; hl = null;
      let c = 0;
      for (let i = t.indexOf('\n'); i !== -1; i = t.indexOf('\n', i + 1)) c++;
      starts = new Uint32Array(c + 1); n = c + 1;
      for (let i = t.indexOf('\n'), k = 1; i !== -1; i = t.indexOf('\n', i + 1)) starts[k++] = i + 1;
      scale = Math.min(1, MAXPX / (n * LH));
      pad.style.height = (scale === 1 ? n * LH + LH : MAXPX) + 'px';
      schedule();
    },
    reveal(i, len) {
      hl = { i, len };
      const line = Math.max(0, lineAt(i) - 6);
      el.scrollTop = scale === 1 ? line * LH : line / Math.max(1, maxFirst()) * (el.scrollHeight - el.clientHeight);
      render();
    },
  };
}

// ================================================================ JSON
function JsonView(tab, text) {
  tab.el.innerHTML = `
    <div class="toolbar">
      <button data-a="code" class="on">Code</button>
      <button data-a="tree">Tree</button>
      <span class="sep"></span>
      <button data-a="format" class="edit-only">Format</button>
      <button data-a="minify" class="edit-only">Minify</button>
      <form data-a="qform" class="qform"><input type="search" data-a="query" placeholder="Key or query, e.g. bbox, users[*].email" aria-label="JSON query" spellcheck="false"></form>
      <span class="sp"></span>
      <button data-a="table">Open as table</button>
      <button data-a="google">Google Sheets</button>
      <button data-a="more">Convert ▾</button>
      <button data-a="save" class="primary">Save</button>
    </div>
    <div class="jerr hide findbar-slot"></div>
    <div class="qresult hide"></div>
    <div class="bignote hide"><span></span><span class="sp"></span><button data-a="edittext" class="edit-only">Edit as text anyway</button></div>
    <div class="body"><textarea class="code" spellcheck="false" aria-label="JSON text"></textarea><div class="jtree hide"></div></div>`;
  const q = s => tab.el.querySelector(s);
  const ta = q('textarea'), tree = q('.jtree'), errBox = q('.jerr'), qres = q('.qresult'), note = q('.bignote');
  const viewer = LineViewer();
  ta.after(viewer.el);
  ta.readOnly = VIEWER;
  let parsed, ok = false, queryResult, big = false, forceText = false, inTree = false;
  const getText = () => big ? viewer.value : ta.value;
  const codeEl = () => big ? viewer.el : ta;
  // big text goes to the line viewer unless the user asked to edit it as text
  function setText(t) {
    big = !forceText && t.length > BIG_TEXT;
    if (big) { ta.value = ''; viewer.value = t; } else { viewer.value = ''; ta.value = t; }
    ta.classList.toggle('hide', big || inTree); viewer.el.classList.toggle('hide', !big || inTree);
    note.classList.toggle('hide', !big);
    if (big) note.firstChild.textContent = `Large file (${(t.length / 1e6).toFixed(1)} MB): shown read-only so the page stays responsive. Format, Minify, Find & replace, Query, Tree and Save still work.`;
  }
  setText(text);

  function validate() {
    try { parsed = JSON.parse(getText()); ok = true; errBox.classList.add('hide'); }
    catch (e) {
      ok = false;
      const pos = +(/position (\d+)/.exec(e.message)?.[1] ?? NaN);
      let where = '';
      const lc = /line (\d+) column (\d+)/.exec(e.message);
      if (lc) where = ` (line ${lc[1]}, column ${lc[2]})`;
      else if (!isNaN(pos)) {
        // count lines without splitting: a single huge line would otherwise be copied into an array
        const pre = getText().slice(0, pos), nl = pre.lastIndexOf('\n');
        let lines = 1;
        for (let i = pre.indexOf('\n'); i !== -1; i = pre.indexOf('\n', i + 1)) lines++;
        where = ` (line ${lines}, column ${pos - nl})`;
      }
      errBox.textContent = getText().trim() ? `Invalid JSON${where}: ${e.message.replace(/^JSON\.parse: /, '')}` : 'Empty file';
      errBox.className = 'jerr findbar-slot';
    }
    // tabular() walks the whole file, so it runs on click (openTable/google toast when not tabular), not on every edit
    q('[data-a=table]').disabled = !ok;
    q('[data-a=google]').disabled = !ok;
    return ok;
  }
  const onEdit = () => { setDirty(tab); debouncedValidate(); };
  ta.addEventListener('input', onEdit);
  // big files: parse less often so typing in a multi-MB file doesn't re-parse on every pause
  const debouncedValidate = debounce(validate, text.length > BIG_TEXT / 2 ? 1000 : 300);
  ta.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); } });

  function showTree(value = parsed) {
    ValueTree(tree, value);
    inTree = true;
    ta.classList.add('hide'); viewer.el.classList.add('hide'); tree.classList.remove('hide');
    q('[data-a=tree]').classList.add('on'); q('[data-a=code]').classList.remove('on');
  }
  function showCode() {
    inTree = false;
    tree.classList.add('hide'); codeEl().classList.remove('hide'); qres.classList.add('hide');
    q('[data-a=code]').classList.add('on'); q('[data-a=tree]').classList.remove('on');
  }
  function replaceText(t) {
    // execCommand keeps undo, but on multi-MB text it freezes the page; big text is set directly (no undo)
    if (big || t.length > BIG_TEXT / 2) setText(t);
    else { ta.focus(); ta.select(); if (!document.execCommand('insertText', false, t)) ta.value = t; }
    setDirty(tab);
  }
  function openTable(value = parsed) {
    const tbl = tabular(value);
    if (!tbl) return toast('Only lists of objects, lists of rows or lists of values can become a table');
    const t = addTab('csv', baseName(tab.name) + '.csv');
    CsvView(t, { sheets: [{ name: 'Sheet1', ...tbl }], format: 'csv' });
    setDirty(t);
  }
  function runQuery(expr) {
    if (!expr.trim()) { qres.classList.add('hide'); queryResult = undefined; return showTree(); }
    if (!validate()) return toast('Fix the JSON error first');
    let shown = expr, err = null;
    try { queryResult = Formats.query(parsed, expr); }
    catch (e) { err = e; queryResult = undefined; }
    // a plain word that isn't a top-level key: look for it as a key anywhere in the file
    const empty = queryResult === undefined || (Array.isArray(queryResult) && !queryResult.length);
    const word = expr.trim().replace(/^\$?\.*/, '');
    if (empty && word && !/[[\]?*()]/.test(word)) {
      const found = Formats.findKey(parsed, word);
      if (found.exact) { queryResult = found.values; shown = '..' + word + ' (key found anywhere)'; err = null; }
      else if (found.count) { queryResult = found.byPath; shown = `keys containing “${word}”`; err = null; }
    }
    if (err) { qres.className = 'qresult jerr'; qres.textContent = err.message; return; }
    const n = Array.isArray(queryResult) ? `${queryResult.length} result${queryResult.length === 1 ? '' : 's'}`
      : queryResult === undefined ? 'No result' : shown !== expr && !Array.isArray(queryResult) ? `${Object.keys(queryResult).length} result${Object.keys(queryResult).length === 1 ? '' : 's'}` : '1 result';
    qres.className = 'qresult';
    qres.innerHTML = `<span>${esc(n)} for <code>${esc(shown)}</code></span><span class="sp"></span>
      <button data-q="table"${tabular(queryResult) ? '' : ' disabled'}>Open as table</button>
      <button data-q="tab">Open result in new tab</button><button class="icon" data-q="clear" aria-label="Clear query">✕</button>`;
    showTree(queryResult === undefined ? null : queryResult);
  }
  qres.addEventListener('click', e => {
    const a = e.target.closest('[data-q]')?.dataset.q;
    if (a === 'table') openTable(queryResult);
    else if (a === 'tab') { const t = addTab('json', baseName(tab.name) + '-query.json'); JsonView(t, JSON.stringify(queryResult ?? null, null, 2) + '\n'); setDirty(t); }
    else if (a === 'clear') { q('[data-a=query]').value = ''; runQuery(''); }
  });
  q('[data-a=qform]').addEventListener('submit', e => { e.preventDefault(); runQuery(q('[data-a=query]').value); });
  q('.toolbar').addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'code') showCode();
    else if (a === 'tree') { if (validate()) showTree(); else toast('Fix the JSON error before switching to the tree view'); }
    else if (a === 'format' && validate()) { replaceText(JSON.stringify(parsed, null, 2)); showCode(); }
    else if (a === 'minify' && validate()) { replaceText(JSON.stringify(parsed)); showCode(); }
    else if (a === 'table' && validate()) openTable();
  });
  note.querySelector('[data-a=edittext]').addEventListener('click', () => {
    if (!confirm('Editing this much text in a text box can freeze or crash the page. Continue?')) return;
    forceText = true; setText(getText()); showCode();
  });

  const taFind = textareaAdapter(ta, onEdit);
  const bigFind = {
    lineOf: m => viewer.lineAt(m.i) + 1,
    find: o => indicesOf(viewer.value, o).map(i => ({ i, len: o.q.length })),
    show: m => viewer.reveal(m.i, m.len),
    replace(m, r) { const t = viewer.value; setText(t.slice(0, m.i) + r + t.slice(m.i + m.len)); onEdit(); },
    replaceAll(o, r) {
      const n = indicesOf(viewer.value, o, Infinity).length;
      if (n) { setText(replaceIn(viewer.value, o, r)); onEdit(); }
      return n;
    },
  };
  const finder = () => big ? bigFind : taFind;
  tab.findAdapter = {
    lineOf: m => finder().lineOf(m), find: o => finder().find(o),
    show: m => { showCode(); finder().show(m); },
    replace: (m, r) => finder().replace(m, r), replaceAll: (o, r) => finder().replaceAll(o, r),
  };
  tab.view = {
    serialize: () => ({ data: getText(), name: /\.(json|geojson|webmanifest)$/i.test(tab.name) ? tab.name : baseName(tab.name) + '.json', mime: 'application/json' }),
    exports: () => {
      const tbl = validate() && tabular(parsed);
      return [
        { label: 'Save a copy as Excel (.xlsx)…', disabled: !tbl, action: () => exportOut({ data: Xlsx.write([{ name: 'Sheet1', ...tbl }]), name: baseName(tab.name) + '.xlsx' }) },
        { label: 'Save a copy as CSV…', disabled: !tbl, action: () => exportOut({ data: '\uFEFF' + toCSV(tbl.headers, tbl.rows), name: baseName(tab.name) + '.csv', mime: 'text/csv' }) },
        { label: 'Save a copy as YAML…', disabled: !ok, action: () => exportOut({ data: Formats.toYAML(parsed), name: baseName(tab.name) + '.yaml', mime: 'text/yaml' }) },
        { label: 'Save a copy as formatted JSON…', disabled: !ok, action: () => exportOut({ data: JSON.stringify(parsed, null, 2), name: baseName(tab.name) + '.json', mime: 'application/json' }) },
        '-',
        { label: 'Open as table in a new tab', disabled: !tbl, action: () => openTable() },
        { label: 'Open as YAML in a new tab', disabled: !ok, action: () => { const t = addTab('text', baseName(tab.name) + '.yaml'); TextView(t, Formats.toYAML(parsed)); setDirty(t); } },
        { label: 'Open in Google Sheets', disabled: !tbl, action: () => tab.view.google() },
        { label: 'Find & replace…', action: () => openFind(tab) },
      ];
    },
    google: () => {
      const tbl = validate() && tabular(parsed);
      if (!tbl) return toast('Only JSON lists of objects or rows can become a sheet');
      sendToGoogle('sheet', { name: baseName(tab.name), html: tableHTML(tbl.headers, tbl.rows), text: toCSV(tbl.headers, tbl.rows, '\t'),
        file: new Blob([toCSV(tbl.headers, tbl.rows)], { type: 'text/csv' }) });
    },
    text: () => validate() ? JSON.stringify(parsed, null, 2) + '\n' : getText(),
    draft: () => ({ type: 'text', text: getText() }),
    findText: (query, line) => { showCode(); openFind(tab, query, line); },
    find: () => openFind(tab),
  };
  wireToolbar(tab);
  validate();
}

// ================================================================ text: plain, Markdown (preview), HTML (preview), XML & YAML (tree)
function sanitizeHTML(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, style, iframe, object, embed, link, meta, form, input, button').forEach(n => n.remove());
  d.querySelectorAll('*').forEach(n => [...n.attributes].forEach(a => {
    if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
  }));
  return d.body.innerHTML;
}
function TextView(tab, text) {
  const e = extOf(tab.name);
  const mode = { md: 'md', markdown: 'md', html: 'html', htm: 'html', xml: 'xml', yaml: 'yaml', yml: 'yaml' }[e] || 'plain';
  const preview = mode === 'md' || mode === 'html', treeable = mode === 'xml' || mode === 'yaml';
  tab.el.innerHTML = `
    <div class="toolbar">
      ${preview ? '<button data-a="preview" class="on">Preview</button>' : ''}
      ${treeable ? '<button data-a="tree">Tree</button>' : ''}
      <label class="info"><input type="checkbox" data-a="wrap" checked> Wrap lines</label>
      <button data-a="find" title="Find & replace (${MOD}F)">Find</button>
      <span class="info" data-a="stats"></span>
      <span class="sp"></span>
      ${preview ? '<button data-a="asdoc" class="edit-only">Open as document</button>' : ''}
      ${treeable ? '<button data-a="tojson" class="edit-only">Convert to JSON</button>' : ''}
      <button data-a="google">Google Docs</button>
      ${preview ? '<button data-a="more">Export ▾</button>' : ''}
      <button data-a="save" class="primary">Save</button>
    </div>
    <div class="jerr hide findbar-slot"></div>
    <div class="body${preview ? ' splitpane' : ''}"><textarea class="code wrap" spellcheck="${mode === 'md' || mode === 'plain'}" aria-label="Text"></textarea>
      ${mode === 'md' ? '<div class="preview page-lite"></div>' : ''}
      ${mode === 'html' ? '<iframe class="preview" sandbox title="HTML preview"></iframe>' : ''}
      ${treeable ? '<div class="jtree hide"></div>' : ''}</div>`;
  const q = s => tab.el.querySelector(s);
  const ta = q('textarea'), pv = q('.preview'), tree = q('.jtree'), errBox = q('.jerr');
  ta.value = text;
  ta.readOnly = VIEWER;
  const asHTML = () => mode === 'md' ? Formats.mdToHtml(ta.value) : sanitizeHTML(ta.value);
  const renderPreview = () => {
    if (!pv || pv.classList.contains('hide')) return;
    if (mode === 'md') pv.innerHTML = asHTML();
    else pv.srcdoc = ta.value;
  };
  const renderLater = debounce(renderPreview, 250);
  const stats = () => q('[data-a=stats]').textContent = `${ta.value.split('\n').length.toLocaleString()} lines · ${ta.value.length.toLocaleString()} characters`;
  const onEdit = () => { setDirty(tab); stats(); renderLater(); };
  ta.addEventListener('input', onEdit);
  const parseValue = () => mode === 'xml' ? Formats.xmlToJSON(ta.value) : Formats.parseYAML(ta.value);
  function toggleTree(on) {
    if (on) {
      let v;
      try { v = parseValue(); } catch (err) { errBox.textContent = `Can't read this ${mode.toUpperCase()}: ${err.message}`; errBox.className = 'jerr findbar-slot'; return; }
      errBox.classList.add('hide');
      ValueTree(tree, v);
    }
    tree.classList.toggle('hide', !on); ta.classList.toggle('hide', on);
    q('[data-a=tree]').classList.toggle('on', on);
  }
  q('.toolbar').addEventListener('click', ev => {
    const a = ev.target.closest('[data-a]')?.dataset.a;
    if (a === 'preview') { const on = pv.classList.toggle('hide'); ev.target.classList.toggle('on', !on); renderPreview(); }
    else if (a === 'tree') toggleTree(tree.classList.contains('hide'));
    else if (a === 'find') openFind(tab);
    else if (a === 'asdoc') { const t = addTab('doc', baseName(tab.name) + '.docx'); DocView(t, asHTML()); setDirty(t); }
    else if (a === 'tojson') {
      try { const t = addTab('json', baseName(tab.name) + '.json'); JsonView(t, JSON.stringify(parseValue(), null, 2) + '\n'); setDirty(t); }
      catch (err) { toast(`Can't convert: ${err.message}`, 5000); }
    }
  });
  q('[data-a=wrap]').onchange = ev => ta.classList.toggle('wrap', ev.target.checked);
  tab.findAdapter = textareaAdapter(ta, onEdit);
  const fullHTML = () => `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${esc(baseName(tab.name))}</title></head><body>\n${asHTML()}\n</body></html>\n`;
  tab.view = {
    serialize: () => ({ data: ta.value, name: extOf(tab.name) ? tab.name : tab.name + '.txt', mime: 'text/plain' }),
    exports: () => [
      { label: 'Save a copy as Word (.docx)…', action: async () => { const d = document.createElement('div'); d.innerHTML = asHTML(); exportOut({ data: await Docx.fromHTML(d), name: baseName(tab.name) + '.docx' }); } },
      { label: 'Save a copy as web page (.html)…', disabled: mode !== 'md', action: () => exportOut({ data: fullHTML(), name: baseName(tab.name) + '.html', mime: 'text/html' }) },
      { label: 'Open as document', action: () => q('[data-a=asdoc]').click() },
    ],
    google: () => sendToGoogle('doc', { name: baseName(tab.name), html: preview ? asHTML() : `<pre>${esc(ta.value)}</pre>`, text: ta.value,
      file: preview ? new Blob([fullHTML()], { type: 'text/html' }) : new Blob([ta.value], { type: 'text/plain' }) }),
    text: () => ta.value,
    draft: () => ({ type: 'text', text: ta.value }),
    findText: (query, line) => { if (tree && !tree.classList.contains('hide')) toggleTree(false); openFind(tab, query, line); },
    find: () => openFind(tab),
  };
  wireToolbar(tab);
  stats();
  renderPreview();
}

// ================================================================ documents
function DocView(tab, html) {
  tab.el.innerHTML = `
    <div class="toolbar">
      <select data-a="block" class="edit-only" aria-label="Paragraph style">
        <option value="p">Normal text</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option><option value="blockquote">Quote</option><option value="pre">Code</option>
      </select>
      <select data-a="font" class="edit-only fontsel" aria-label="Font" title="Font"></select>
      <select data-a="size" class="edit-only sizesel" aria-label="Font size" title="Font size">
        <option value="">–</option>${DOC_SIZES.map(([v, pt]) => `<option value="${v}">${pt}</option>`).join('')}
      </select>
      <span class="sep edit-only"></span>
      <button class="edit-only" data-cmd="bold" title="Bold (${MOD}B)"><b>B</b></button>
      <button class="edit-only" data-cmd="italic" title="Italic (${MOD}I)"><i>I</i></button>
      <button class="edit-only" data-cmd="underline" title="Underline (${MOD}U)"><u>U</u></button>
      <button class="edit-only" data-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>
      <button class="edit-only ticon" data-a="color" data-pop="1" title="Text colour">${ICON.color}</button>
      <button class="edit-only ticon" data-a="hilite" data-pop="1" title="Highlight">${ICON.hilite}</button>
      <span class="sep edit-only"></span>
      <button class="edit-only" data-cmd="insertUnorderedList" title="Bulleted list">• List</button>
      <button class="edit-only" data-cmd="insertOrderedList" title="Numbered list">1. List</button>
      <button class="edit-only" data-a="link" title="Add link">Link</button>
      <button class="edit-only" data-a="image" title="Insert image">Image</button>
      <button class="edit-only" data-a="table" data-pop="1" title="Insert table">Table ▾</button>
      <button class="edit-only" data-a="pagebreak" title="Start a new page here when printing">Page break</button>
      <span class="sep edit-only"></span>
      <button class="edit-only" data-cmd="justifyLeft" title="Align left">⇤</button>
      <button class="edit-only" data-cmd="justifyCenter" title="Centre">↔</button>
      <button class="edit-only" data-cmd="justifyRight" title="Align right">⇥</button>
      <button class="edit-only" data-cmd="removeFormat" title="Clear formatting">Clear</button>
      <button data-a="find" title="Find & replace (${MOD}F)">Find</button>
      <span class="info wordcount" data-a="wc"></span>
      <span class="sp"></span>
      <button data-a="print" title="Print preview: see the document split into pages (${MOD}P)">Print preview</button>
      <button data-a="google">Google Docs</button>
      <button data-a="more">Export ▾</button>
      <button data-a="save" class="primary">Save</button>
    </div>
    <div class="body doc-body"><article class="page" ${VIEWER ? '' : 'contenteditable="true" spellcheck="true"'} aria-label="Document"></article></div>
    <input type="file" accept="image/*" hidden data-a="imgfile">`;
  const q = s => tab.el.querySelector(s);
  const page = q('.page');
  page.innerHTML = html || '<p><br></p>';
  DocFonts.ensure(page);
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* old browsers */ }

  // the last selection inside the page, so commands from selects and popups (which take focus) still apply to it
  let savedRange = null;
  const inPage = () => { const s = getSelection(); return s.rangeCount && page.contains(s.anchorNode); };
  const restoreSel = () => {
    if (inPage()) { if (document.activeElement !== page) page.focus({ preventScroll: true }); return; }
    page.focus({ preventScroll: true });
    if (savedRange && page.contains(savedRange.startContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
  };
  const exec = (cmd, val) => { restoreSel(); document.execCommand(cmd, false, val); };
  const blockFormat = tag => { exec('formatBlock', `<${tag}>`); syncState(); };
  const wc = () => {
    const words = (page.innerText.match(/\S+/g) || []).length;
    q('[data-a=wc]').textContent = `${words.toLocaleString()} word${words === 1 ? '' : 's'}`;
  };
  const wcLater = debounce(wc, 400);
  const onEdit = () => { setDirty(tab); wcLater(); };
  page.addEventListener('input', onEdit);
  const tools = DocTools(tab, page, { exec, onEdit, blockFormat });
  const fontSel = q('[data-a=font]'), sizeSel = q('[data-a=size]');
  const fillFonts = () => { const v = fontSel.value; fontSel.innerHTML = DocFonts.options(); fontSel.value = v; };
  fillFonts();
  window.addEventListener('dd-fonts', fillFonts);
  fontSel.onchange = () => {
    const f = fontSel.value;
    DocFonts.loadWeb(f);
    tools.withCSS('fontName', f ? DocFonts.stack(f) : getComputedStyle(page).fontFamily);
    onEdit(); syncState();
  };
  sizeSel.onchange = () => { if (sizeSel.value) { tools.withCSS('fontSize', sizeSel.value); onEdit(); } syncState(); };

  q('.toolbar').addEventListener('mousedown', e => { if (e.target.closest('button.edit-only')) e.preventDefault(); });
  q('.toolbar').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.cmd) exec(b.dataset.cmd);
    const a = b.dataset.a;
    if (a === 'link') {
      const url = prompt('Link address:', 'https://');
      if (url && url !== 'https://') exec('createLink', /^[\w+.-]+:|^#|^\//.test(url) ? url : 'https://' + url);
    } else if (a === 'image') q('[data-a=imgfile]').click();
    else if (a === 'find') openFind(tab);
    else if (a === 'print') printPreview(page, baseName(tab.name));
    else if (a === 'color') swatchPopover(b, TEXT_COLORS, 'Text colour', 'Default colour', c => { tools.withCSS('foreColor', c || '#1b2530'); onEdit(); });
    else if (a === 'hilite') swatchPopover(b, HILITE_COLORS, 'Highlight', 'No highlight', c => { tools.withCSS('hiliteColor', c || 'transparent'); onEdit(); });
    else if (a === 'table') tableInsertPopover(b, h => exec('insertHTML', h));
    else if (a === 'pagebreak') exec('insertHTML', '<hr class="dd-pagebreak"><p><br></p>');
    syncState();
  });
  q('[data-a=imgfile]').onchange = e => {
    const f = e.target.files[0];
    if (!f) return;
    blobToDataURL(f).then(url => exec('insertImage', url));
    e.target.value = '';
  };
  q('[data-a=block]').onchange = e => exec('formatBlock', `<${e.target.value}>`);
  page.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (a && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openExternal(a.href); }
  });
  // paste keeps tables, headings, lists and bold/italic from Google Docs / Sheets, Word and web pages, without their styling
  page.addEventListener('paste', e => {
    if (VIEWER) return;
    const cd = e.clipboardData;
    const html = cd.getData('text/html'), text = cd.getData('text/plain');
    const img = !html && [...cd.files].find(f => f.type.startsWith('image/'));
    if (img) { e.preventDefault(); blobToDataURL(img).then(url => exec('insertImage', url)); return; }
    const clean = html ? cleanPastedHTML(html) : tsvToTableHTML(text);
    if (!clean) return; // plain text: the browser pastes it
    e.preventDefault();
    exec('insertHTML', /<\/table>\s*$/i.test(clean) ? clean + '<p><br></p>' : clean); // room to keep typing after a table
  });
  page.addEventListener('keydown', e => {
    const fmt = (isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()];
    if (fmt) { e.preventDefault(); exec(fmt); syncState(); return; }
    if (e.key === 'Tab' && !e.target.closest('li')) { e.preventDefault(); exec('insertText', '\u2003'); }
  });
  function syncState() {
    const sel = getSelection();
    if (!sel.rangeCount || !page.contains(sel.anchorNode)) return;
    for (const b of tab.el.querySelectorAll('[data-cmd]')) {
      if (/^(bold|italic|underline|strikeThrough|insert\w+List)$/.test(b.dataset.cmd)) {
        let on = false;
        try { on = document.queryCommandState(b.dataset.cmd); } catch { /* ignore */ }
        b.classList.toggle('on', on);
      }
    }
    const el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
    const block = el.closest('h1,h2,h3,h4,h5,h6,blockquote,pre,p,li,td');
    const tag = block && page.contains(block) ? block.localName : 'p';
    q('[data-a=block]').value = ['h1', 'h2', 'h3', 'blockquote', 'pre'].includes(tag) ? tag : /^h[4-6]$/.test(tag) ? 'h3' : 'p';
    savedRange = sel.getRangeAt(0).cloneRange();
    const cs = getComputedStyle(el);
    const fam = DocFonts.first(el.closest('[style*="font-family"], font[face]') && page.contains(el.closest('[style*="font-family"], font[face]')) ? cs.fontFamily : '');
    if (document.activeElement !== fontSel) fontSel.value = fam && DocFonts.known(fam) ? fam : '';
    if (document.activeElement !== sizeSel) {
      const pt = Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2;
      const hit = DOC_SIZES.find(([, p]) => Math.abs(p - pt) < 0.6);
      sizeSel.options[0].textContent = String(pt);
      sizeSel.value = hit ? String(hit[0]) : '';
    }
  }
  const onSel = () => { if (active === tab) syncState(); };
  document.addEventListener('selectionchange', onSel);

  // find & replace inside the page (matches within a run of text)
  const textNodes = () => { const w = document.createTreeWalker(page, NodeFilter.SHOW_TEXT); const a = []; while (w.nextNode()) a.push(w.currentNode); return a; };
  const select = m => {
    const r = document.createRange();
    r.setStart(m.n, m.i); r.setEnd(m.n, m.i + m.len);
    page.focus({ preventScroll: true });
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  };
  tab.findAdapter = {
    find(o) {
      const out = [];
      for (const n of textNodes()) { for (const i of indicesOf(n.data, o)) out.push({ n, i, len: o.q.length }); if (out.length >= 5000) break; }
      return out;
    },
    show(m) { if (!m.n.isConnected) return; select(m); m.n.parentElement.scrollIntoView({ block: 'center' }); },
    replace(m, r) { if (!m.n.isConnected) return; select(m); document.execCommand('insertText', false, r); onEdit(); },
    replaceAll(o, r) {
      const ms = this.find(o).reverse();
      for (const m of ms) {
        if (ms.length <= 1000) { select(m); document.execCommand('insertText', false, r); }
        else m.n.data = m.n.data.slice(0, m.i) + r + m.n.data.slice(m.i + m.len);
      }
      if (ms.length) onEdit();
      return ms.length;
    },
  };

  const fullHTML = () => `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>${esc(baseName(tab.name))}</title>
<style>body{font-family:Georgia,serif;max-width:46em;margin:3em auto;padding:0 1em;line-height:1.6;color:#1b2530}table{border-collapse:collapse}td,th{border:1px solid #a6aeb8;padding:4px 8px;text-align:left;vertical-align:top}th{background:#f1f3f5}hr.dd-pagebreak{border:none;break-after:page}img{max-width:100%}blockquote{border-left:3px solid #a6aeb8;margin-left:0;padding-left:1em;color:#4a5562}</style>
</head><body style="font-family:Georgia,serif;color:#1b2530">\n${page.innerHTML}\n</body></html>\n`;
  tab.view = {
    serialize: async () => ({ data: await Docx.fromHTML(page), name: baseName(tab.name) + '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
    exports: () => [
      { label: 'Save a copy as Word (.docx)…', action: async () => exportOut({ data: await Docx.fromHTML(page), name: baseName(tab.name) + '.docx' }) },
      { label: 'Save a copy as Markdown (.md)…', action: () => exportOut({ data: Formats.htmlToMd(page), name: baseName(tab.name) + '.md', mime: 'text/markdown' }) },
      { label: 'Save a copy as web page (.html)…', action: () => exportOut({ data: fullHTML(), name: baseName(tab.name) + '.html', mime: 'text/html' }) },
      { label: 'Save a copy as plain text (.txt)…', action: () => exportOut({ data: htmlToText(page.innerHTML), name: baseName(tab.name) + '.txt', mime: 'text/plain' }) },
      { label: 'Print or save as PDF (page preview)…', action: () => printPreview(page, baseName(tab.name)) },
      '-',
      { label: 'Open in Google Docs', action: () => tab.view.google() },
      { label: 'Open as Markdown in a new tab', action: () => { const t = addTab('text', baseName(tab.name) + '.md'); TextView(t, Formats.htmlToMd(page)); setDirty(t); } },
      { label: 'Find & replace…', action: () => openFind(tab) },
    ],
    google: () => sendToGoogle('doc', { name: baseName(tab.name), html: page.innerHTML, text: page.innerText, file: new Blob([fullHTML()], { type: 'text/html' }) }),
    text: () => htmlToText(page.innerHTML),
    draft: () => ({ type: 'doc', html: page.innerHTML }),
    findText: (query) => openFind(tab, query),
    find: () => openFind(tab),
    print: () => printPreview(page, baseName(tab.name)),
    dispose: () => { document.removeEventListener('selectionchange', onSel); window.removeEventListener('dd-fonts', fillFonts); tools.dispose(); },
  };
  wireToolbar(tab);
  wc();
}

// ================================================================ video / audio / images / PDF
function embedURL(url) {
  const yt = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(url);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1`;
  const vm = /vimeo\.com\/(?:video\/)?(\d+)/.exec(url);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}?autoplay=1`;
  return null;
}
const fmtTime = s => {
  if (!isFinite(s)) return '';
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = Math.floor(s % 60);
  return `${h ? h + ':' : ''}${h ? String(m).padStart(2, '0') : m}:${String(sec).padStart(2, '0')}`;
};
function getPositions() { try { return JSON.parse(localStorage.getItem('dd.pos') || '{}'); } catch { return {}; } }
function MediaView(tab, { src, type, revoke = false, embed = null, pageURL = null, subs = null, posKey = null }) {
  const isAV = !embed && (type === 'video' || type === 'audio');
  const isVideo = !embed && type === 'video';
  tab.el.innerHTML = `
    <div class="toolbar">
      <span class="info" data-a="meta"></span>
      <span class="sp"></span>
      ${isAV ? `<label class="info">Speed <select data-a="speed">${[0.5, 0.75, 1, 1.25, 1.5, 2].map(s => `<option${s === 1 ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
      <label class="info"><input type="checkbox" data-a="loop"> Loop</label>
      <span class="sep"></span>
      <button data-a="setA" title="Start of a repeating section">A</button><button data-a="setB" title="End of a repeating section">B</button>
      <button data-a="clearAB" class="hide">Clear A–B</button>` : ''}
      ${isVideo ? `<span class="sep"></span><button data-a="subs">Subtitles…</button><button data-a="shot" title="Save the current frame as a picture">Save frame</button>` : ''}
      ${isVideo && document.pictureInPictureEnabled ? '<button data-a="pip">Picture in picture</button>' : ''}
      ${pageURL ? '<button data-a="ext">Open in browser</button>' : ''}
    </div>
    <div class="body media-body${type === 'pdf' ? ' pdf' : ''}">${
      embed ? `<iframe src="${esc(embed)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen title="${esc(tab.name)}"></iframe>`
      : type === 'video' ? `<video src="${esc(src)}" controls autoplay playsinline></video>`
      : type === 'audio' ? `<audio src="${esc(src)}" controls autoplay></audio>`
      : type === 'pdf' ? `<iframe src="${esc(src)}" title="${esc(tab.name)}"></iframe>`
      : `<img src="${esc(src)}" alt="${esc(tab.name)}">`}</div>
    <input type="file" accept=".vtt,.srt" hidden data-a="subsfile">`;
  const q = s => tab.el.querySelector(s);
  const media = q('video, audio'), meta = q('[data-a=meta]');
  let a = null, b = null, resumed = '';
  const trackURLs = [];
  const setMeta = () => {
    if (!media) return;
    meta.textContent = [media.videoWidth ? `${media.videoWidth} × ${media.videoHeight}` : '', fmtTime(media.duration),
      a != null ? `repeating ${fmtTime(a)}–${b != null ? fmtTime(b) : '…'}` : '', resumed].filter(Boolean).join(' · ');
  };
  async function addSubtitles(ref) {
    try {
      let text = await readText(ref);
      if (extOf(ref.name) === 'srt') text = Formats.srtToVtt(text);
      const url = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
      trackURLs.push(url);
      media.querySelectorAll('track').forEach(t => t.remove());
      media.append(Object.assign(document.createElement('track'), { kind: 'subtitles', label: baseName(ref.name), srclang: 'en', src: url, default: true }));
      setTimeout(() => { if (media.textTracks[0]) media.textTracks[0].mode = 'showing'; }, 50);
      toast(`Subtitles: ${ref.name}`, 1800);
    } catch (e) { toast(`Couldn't load subtitles: ${e.message}`, 4000); }
  }
  if (media) {
    const positions = getPositions();
    media.addEventListener('loadedmetadata', () => {
      const at = posKey && positions[posKey];
      if (at > 5 && at < media.duration - 5) { media.currentTime = at; resumed = `resumed at ${fmtTime(at)}`; }
      setMeta();
    });
    media.addEventListener('error', () => { clearTimeout(stallTimer); meta.textContent = `This ${type} can't be played here. MP4 (H.264), WebM and MOV usually work; MKV and AVI often don't.`; });
    // Huge "fragmented" MP4s (no duration in the header) make Chrome/Safari spin forever without an error.
    // If nothing loads after a while, say why and how to fix it instead of showing a dead spinner.
    const stallTimer = setTimeout(() => {
      if (media.readyState >= 1) return;
      meta.textContent = `Still can't read this ${type}. If it's a very large fragmented MP4, remux it: ffmpeg -i in.mp4 -c copy -movflags +faststart out.mp4` +
        (pageURL ? ' — or use “Open in browser”.' : '.');
      toast(`This ${type} isn't loading (large fragmented MP4?). See the note in the toolbar.`, 6000);
    }, 20000);
    media.addEventListener('loadedmetadata', () => clearTimeout(stallTimer));
    media.preload = 'metadata';
    let lastSave = 0;
    const savePos = () => {
      if (!posKey || !isFinite(media.duration)) return;
      const p = getPositions();
      if (media.currentTime > 5 && media.currentTime < media.duration - 5) p[posKey] = Math.round(media.currentTime); else delete p[posKey];
      const keys = Object.keys(p);
      if (keys.length > 200) delete p[keys[0]];
      localStorage.setItem('dd.pos', JSON.stringify(p));
    };
    media.addEventListener('timeupdate', () => {
      if (a != null && b != null && media.currentTime >= b) media.currentTime = a;
      if (Date.now() - lastSave > 3000) { lastSave = Date.now(); savePos(); }
    });
    media.addEventListener('pause', savePos);
    q('[data-a=speed]').onchange = e => media.playbackRate = +e.target.value;
    q('[data-a=loop]').onchange = e => media.loop = e.target.checked;
    q('[data-a=pip]')?.addEventListener('click', () => media.requestPictureInPicture().catch(err => toast(err.message)));
    q('[data-a=setA]').onclick = () => { a = media.currentTime; if (b != null && b <= a) b = null; q('[data-a=clearAB]').classList.remove('hide'); setMeta(); };
    q('[data-a=setB]').onclick = () => {
      if (a == null) return toast('Set the start (A) first');
      if (media.currentTime <= a) return toast('B must be after A');
      b = media.currentTime; media.currentTime = a; media.play(); setMeta();
    };
    q('[data-a=clearAB]').onclick = e => { a = b = null; e.target.classList.add('hide'); setMeta(); };
    q('[data-a=subs]')?.addEventListener('click', () => {
      if (native) nativeCall('pickFiles', { kind: '' }).then(f => f?.[0] && addSubtitles(f[0]));
      else q('[data-a=subsfile]').click();
    });
    q('[data-a=subsfile]').onchange = e => { const f = e.target.files[0]; if (f) addSubtitles({ name: f.name, file: f }); e.target.value = ''; };
    q('[data-a=shot]')?.addEventListener('click', () => {
      try {
        const c = document.createElement('canvas');
        c.width = media.videoWidth; c.height = media.videoHeight;
        c.getContext('2d').drawImage(media, 0, 0);
        c.toBlob(blob => blob ? exportOut({ data: blob, name: `${baseName(tab.name)} ${fmtTime(media.currentTime).replace(/:/g, '-')}.png` }) : toast("Couldn't capture this frame"), 'image/png');
      } catch { toast('This video doesn’t allow saving frames (it comes from another website).', 4000); }
    });
    if (subs) addSubtitles(subs);
    tab.dispose_ = savePos;
  }
  const img = q('.media-body img');
  img?.addEventListener('load', () => meta.textContent = `${img.naturalWidth} × ${img.naturalHeight}`);
  if (type === 'pdf') meta.textContent = 'PDF (view only)';
  q('[data-a=ext]')?.addEventListener('click', () => openExternal(pageURL));
  tab.view = {
    onShow: () => {},
    dispose: () => { tab.dispose_?.(); media?.pause(); if (revoke) URL.revokeObjectURL(src); trackURLs.forEach(u => URL.revokeObjectURL(u)); },
  };
  tab.pauseOnHide = () => media?.pause(); // background tabs don't keep playing
}
function openVideoURL(url) {
  url = url.trim();
  if (!/^https?:\/\//i.test(url)) return toast('Enter a full link starting with https://');
  const embed = embedURL(url);
  let name = 'Video';
  try { name = embed ? new URL(url).hostname.replace(/^www\./, '') + ' video' : decodeURIComponent(new URL(url).pathname.split('/').pop()) || 'Video'; } catch { /* keep default */ }
  const type = embed ? 'video' : AUDIO.has(extOf(url.split('?')[0])) ? 'audio' : 'video';
  const tab = addTab('media', name, { key: url, ref: { name, url } });
  MediaView(tab, { src: url, type, embed, pageURL: url, posKey: url });
  scheduleSave();
}

// ================================================================ charts (single series: bar = categories, line = over time/order)
function niceTicks(min, max, count = 5) {
  if (min === max) { max = min + 1; }
  const span = max - min, step0 = span / count, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= count) || mag * 10;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toPrecision(12));
  return ticks;
}
function ChartView(tab, { headers, rows, x = 0, y = -1, type = null, agg = null, source = '' }) {
  const isNumCol = c => c >= 0 && rows.slice(0, 500).filter(r => String(r[c]).trim()).every(r => !isNaN(toNum(r[c])));
  const isDateCol = c => c >= 0 && rows.slice(0, 200).filter(r => String(r[c]).trim()).every(r => cellType(r[c]) === 'date');
  type ||= isDateCol(x) || isNumCol(x) ? 'line' : 'bar';
  agg ||= y < 0 ? 'count' : 'sum';
  tab.el.innerHTML = `
    <div class="toolbar">
      <label class="info">Chart <select data-c="type"><option value="bar">Bar</option><option value="line">Line</option></select></label>
      <label class="info">Group by <select data-c="x">${headers.map((h, i) => `<option value="${i}">${esc(h)}</option>`).join('')}</select></label>
      <label class="info">Show <select data-c="agg"><option value="count">Number of rows</option><option value="sum">Sum of</option><option value="avg">Average of</option><option value="max">Largest</option><option value="min">Smallest</option></select></label>
      <select data-c="y" aria-label="Value column">${headers.map((h, i) => `<option value="${i}">${esc(h)}</option>`).join('')}</select>
      <span class="sp"></span>
      <button data-c="table">Table</button>
      <button data-a="more">Export ▾</button>
    </div>
    <div class="body chart-body"><div class="chart-wrap"><h2 class="chart-title"></h2><p class="chart-sub info"></p><div class="chart-svg"></div><div class="chart-table hide"></div></div><div class="tooltip hide" role="tooltip"></div></div>`;
  const q = s => tab.el.querySelector(s);
  const st = { type, x, y: y < 0 ? (headers.findIndex((_, i) => isNumCol(i)) ?? 0) : y, agg };
  q('[data-c=type]').value = st.type; q('[data-c=x]').value = st.x; q('[data-c=agg]').value = st.agg; q('[data-c=y]').value = Math.max(0, st.y);
  let data = [];

  function compute() {
    const groups = new Map();
    for (const r of rows) {
      const k = String(r[st.x] ?? '').trim() || '(empty)';
      const v = toNum(r[st.y]);
      const g = groups.get(k) || { n: 0, sum: 0, cnt: 0, min: Infinity, max: -Infinity };
      g.n++;
      if (!isNaN(v)) { g.sum += v; g.cnt++; g.min = Math.min(g.min, v); g.max = Math.max(g.max, v); }
      groups.set(k, g);
    }
    const val = g => ({ count: g.n, sum: g.sum, avg: g.cnt ? g.sum / g.cnt : 0, max: g.cnt ? g.max : 0, min: g.cnt ? g.min : 0 })[st.agg];
    data = [...groups].map(([label, g]) => ({ label, value: val(g) }));
    if (st.type === 'bar') data.sort((a, b) => b.value - a.value);
    else {
      const asDate = isDateCol(st.x), asNum = !asDate && isNumCol(st.x);
      if (asDate) data.sort((a, b) => new Date(a.label) - new Date(b.label));
      else if (asNum) data.sort((a, b) => toNum(a.label) - toNum(b.label));
    }
  }
  const aggLabel = () => st.agg === 'count' ? 'Number of rows' : `${{ sum: 'Sum', avg: 'Average', max: 'Largest', min: 'Smallest' }[st.agg]} of ${headers[st.y]}`;
  const tip = q('.tooltip');
  const showTip = (e, html) => {
    tip.innerHTML = html; tip.classList.remove('hide');
    const r = q('.chart-body').getBoundingClientRect();
    tip.style.left = Math.min(e.clientX - r.left + 14, r.width - tip.offsetWidth - 8) + 'px';
    tip.style.top = (e.clientY - r.top + q('.chart-body').scrollTop + 14) + 'px';
  };
  const hideTip = () => tip.classList.add('hide');

  function render() {
    compute();
    q('[data-c=y]').disabled = st.agg === 'count';
    q('.chart-title').textContent = `${aggLabel()} by ${headers[st.x]}`;
    const W = Math.max(480, Math.min(q('.chart-body').clientWidth - 64, 1100));
    let svg = '';
    let note = `${rows.length.toLocaleString()} rows from ${source}`;
    if (st.type === 'bar') {
      const MAX = 30;
      let bars = data;
      if (data.length > MAX) { note += ` · showing the top ${MAX} of ${data.length} groups`; bars = data.slice(0, MAX); }
      const labelW = Math.min(220, Math.max(60, ...bars.map(d => d.label.length * 7 + 12)));
      const rowH = 28, barH = 18, top = 28, plotW = W - labelW - 70;
      const lo = Math.min(0, ...bars.map(d => d.value)), hi = Math.max(0, ...bars.map(d => d.value));
      const ticks = niceTicks(lo, hi);
      const t0 = ticks[0], t1 = ticks.at(-1);
      const X = v => labelW + (v - t0) / (t1 - t0 || 1) * plotW;
      const H = top + bars.length * rowH + 8;
      svg += ticks.map(t => `<line x1="${X(t)}" x2="${X(t)}" y1="${top - 6}" y2="${H - 8}" class="grid-line"/><text x="${X(t)}" y="${top - 12}" class="axis-label" text-anchor="middle">${esc(fmtNum(t, true))}</text>`).join('');
      bars.forEach((d, i) => {
        const yy = top + i * rowH + (rowH - barH) / 2, x0 = X(0), x1 = X(d.value);
        const w = Math.abs(x1 - x0), left = Math.min(x0, x1), rr = Math.min(4, w / 2);
        const path = d.value >= 0
          ? `M${left},${yy} h${w - rr} a${rr},${rr} 0 0 1 ${rr},${rr} v${barH - 2 * rr} a${rr},${rr} 0 0 1 -${rr},${rr} h-${w - rr} z`
          : `M${left + w},${yy} h-${w - rr} a${rr},${rr} 0 0 0 -${rr},${rr} v${barH - 2 * rr} a${rr},${rr} 0 0 0 ${rr},${rr} h${w - rr} z`;
        svg += `<text x="${labelW - 10}" y="${yy + barH / 2 + 4}" class="cat-label" text-anchor="end">${esc(d.label.length > 30 ? d.label.slice(0, 29) + '…' : d.label)}</text>`;
        svg += `<path d="${w ? path : ''}" class="mark"/>`;
        svg += `<rect x="0" y="${top + i * rowH}" width="${W}" height="${rowH}" class="hit" data-i="${i}"/>`;
      });
      svg += `<line x1="${X(0)}" x2="${X(0)}" y1="${top - 6}" y2="${H - 8}" class="base-line"/>`;
      svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(q('.chart-title').textContent)}">${svg}</svg>`;
    } else {
      const H = 360, padL = 64, padR = 20, padT = 16, padB = 44, plotW = W - padL - padR, plotH = H - padT - padB;
      const vals = data.map(d => d.value);
      const ticks = niceTicks(Math.min(0, ...vals), Math.max(...vals, 0));
      const t0 = ticks[0], t1 = ticks.at(-1);
      const X = i => padL + (data.length < 2 ? plotW / 2 : i / (data.length - 1) * plotW);
      const Y = v => padT + plotH - (v - t0) / (t1 - t0 || 1) * plotH;
      svg += ticks.map(t => `<line x1="${padL}" x2="${W - padR}" y1="${Y(t)}" y2="${Y(t)}" class="grid-line"/><text x="${padL - 8}" y="${Y(t) + 4}" class="axis-label" text-anchor="end">${esc(fmtNum(t, true))}</text>`).join('');
      const every = Math.max(1, Math.ceil(data.length / Math.floor(plotW / 90)));
      data.forEach((d, i) => { if (i % every === 0 || i === data.length - 1) svg += `<text x="${X(i)}" y="${H - padB + 18}" class="axis-label" text-anchor="middle">${esc(d.label.length > 14 ? d.label.slice(0, 13) + '…' : d.label)}</text>`; });
      svg += `<line x1="${padL}" x2="${W - padR}" y1="${Y(Math.max(0, t0))}" y2="${Y(Math.max(0, t0))}" class="base-line"/>`;
      svg += `<path d="${data.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(d.value).toFixed(1)}`).join('')}" class="line"/>`;
      if (data.length === 1) svg += `<circle cx="${X(0)}" cy="${Y(data[0].value)}" r="4" class="dot"/>`;
      svg += `<line class="crosshair hide" y1="${padT}" y2="${padT + plotH}"/><circle class="dot hover hide" r="4"/>`;
      svg += `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" class="hit" data-line="1"/>`;
      svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(q('.chart-title').textContent)}">${svg}</svg>`;
      q('.chart-svg').dataset.geo = JSON.stringify({ padL, plotW, n: data.length, H, padT, plotH, t0, t1 });
    }
    q('.chart-sub').textContent = note;
    q('.chart-svg').innerHTML = data.length ? svg : '<p class="info">No data to chart.</p>';
    q('.chart-table').innerHTML = `<table class="stats"><thead><tr><th>${esc(headers[st.x])}</th><th>${esc(aggLabel())}</th></tr></thead><tbody>${data.map(d => `<tr><td>${esc(d.label)}</td><td>${fmtNum(d.value)}</td></tr>`).join('')}</tbody></table>`;
  }
  q('.chart-svg').addEventListener('mousemove', e => {
    const hit = e.target.closest('.hit');
    if (!hit) return hideTip();
    if (hit.dataset.i != null) {
      const d = data[+hit.dataset.i];
      q('.chart-svg').querySelectorAll('.mark').forEach((m, i) => m.classList.toggle('dim', i !== +hit.dataset.i));
      return showTip(e, `<b>${esc(d.label)}</b><br>${esc(aggLabel())}: ${fmtNum(d.value)}`);
    }
    const g = JSON.parse(q('.chart-svg').dataset.geo);
    const svgR = hit.ownerSVGElement.getBoundingClientRect();
    const px = e.clientX - svgR.left;
    const i = Math.max(0, Math.min(g.n - 1, Math.round((px - g.padL) / (g.plotW / Math.max(1, g.n - 1)))));
    const d = data[i];
    const cx = g.padL + (g.n < 2 ? g.plotW / 2 : i / (g.n - 1) * g.plotW), cy = g.padT + g.plotH - (d.value - g.t0) / (g.t1 - g.t0 || 1) * g.plotH;
    const ch = q('.crosshair'), dot = q('.dot.hover');
    ch.setAttribute('x1', cx); ch.setAttribute('x2', cx); ch.classList.remove('hide');
    dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.classList.remove('hide');
    showTip(e, `<b>${esc(d.label)}</b><br>${esc(aggLabel())}: ${fmtNum(d.value)}`);
  });
  q('.chart-svg').addEventListener('mouseleave', () => {
    hideTip();
    q('.chart-svg').querySelectorAll('.mark.dim').forEach(m => m.classList.remove('dim'));
    q('.crosshair')?.classList.add('hide'); q('.dot.hover')?.classList.add('hide');
  });
  q('.toolbar').addEventListener('change', e => {
    const c = e.target.dataset.c;
    if (!c) return;
    st[c] = c === 'type' || c === 'agg' ? e.target.value : +e.target.value;
    if (c === 'agg' && st.agg !== 'count' && !isNumCol(st.y)) { const n = headers.findIndex((_, i) => isNumCol(i)); if (n >= 0) { st.y = n; q('[data-c=y]').value = n; } }
    render();
  });
  q('[data-c=table]').onclick = e => { const on = q('.chart-table').classList.toggle('hide'); e.target.classList.toggle('on', !on); };
  // export: inline the computed colours so the file looks the same outside the app
  function svgMarkup() {
    const svgEl = q('.chart-svg svg');
    if (!svgEl) return null;
    const clone = svgEl.cloneNode(true);
    const cs = getComputedStyle(q('.chart-wrap'));
    const v = n => cs.getPropertyValue(n).trim();
    clone.querySelectorAll('.hit, .crosshair, .hover').forEach(n => n.remove());
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const title = q('.chart-title').textContent;
    clone.insertAdjacentHTML('afterbegin', `<style>text{font:12px system-ui,-apple-system,sans-serif;fill:${v('--chart-text2')}}.cat-label{fill:${v('--chart-text')}}.grid-line{stroke:${v('--chart-grid')};stroke-width:1}.base-line{stroke:${v('--chart-axis')};stroke-width:1}.mark{fill:${v('--series-1')}}.line{fill:none;stroke:${v('--series-1')};stroke-width:2;stroke-linejoin:round;stroke-linecap:round}.dot{fill:${v('--series-1')};stroke:${v('--chart-surface')};stroke-width:2}</style><rect width="100%" height="100%" fill="${v('--chart-surface')}"/><title>${esc(title)}</title>`);
    return new XMLSerializer().serializeToString(clone);
  }
  async function pngBlob() {
    const markup = svgMarkup();
    if (!markup) return null;
    const svgEl = q('.chart-svg svg');
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = svgEl.width.baseVal.value * 2; c.height = svgEl.height.baseVal.value * 2;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/png'));
  }
  const fileBase = () => `${aggLabel()} by ${headers[st.x]}`.replace(/[/\\:]/g, '-');
  tab.view = {
    exports: () => [
      { label: 'Save as picture (.png)…', action: async () => { const b = await pngBlob(); if (b) exportOut({ data: b, name: fileBase() + '.png' }); } },
      { label: 'Save as vector (.svg)…', action: () => { const m = svgMarkup(); if (m) exportOut({ data: m, name: fileBase() + '.svg', mime: 'image/svg+xml' }); } },
      { label: 'Save chart data as CSV…', action: () => exportOut({ data: toCSV([headers[st.x], aggLabel()], data.map(d => [d.label, String(+d.value.toPrecision(12))])), name: fileBase() + '.csv', mime: 'text/csv' }) },
      '-',
      { label: 'Put in a new document', action: async () => {
        const b = await pngBlob();
        if (!b) return;
        const t = addTab('doc', fileBase() + '.docx');
        DocView(t, `<h1>${esc(q('.chart-title').textContent)}</h1><p><img src="${await blobToDataURL(b)}" width="${q('.chart-svg svg').width.baseVal.value}" alt=""></p>` + tableHTML([headers[st.x], aggLabel()], data.map(d => [d.label, fmtNum(d.value)])));
        setDirty(t);
      } },
    ],
    onShow: () => render(),
  };
  q('[data-a=more]').addEventListener('click', e => showMenu(e.currentTarget, tab.view.exports()));
  const ro = new ResizeObserver(debounce(() => { if (!tab.el.classList.contains('hide')) render(); }, 150));
  ro.observe(q('.chart-body'));
  tab.view.dispose = () => ro.disconnect();
  render();
}

// ================================================================ compare two files (one tab)
// Each side is { name, text, ref?, tab? }: ref = the file on disk, tab = an open tab it came from.
const COMPARE_KINDS = ['csv', 'json', 'text', 'doc'];
const canCompareTab = t => !!t && t.kind !== 'diff' && (!!t.view?.text || (t.pending && COMPARE_KINDS.includes(t.kind)));
async function sideFromTab(t) {
  await ensureLoaded(t);
  if (!t.view?.text) throw new Error(`${t.name} can't be compared (only text, CSV, JSON and documents)`);
  return { name: t.name, text: t.view.text(), ref: t.ref || null, tab: t };
}
// Reads a file's text without leaving a tab behind
async function sideFromRef(ref) {
  const open = refKey(ref) && tabs.find(t => t.key === refKey(ref));
  if (open) return sideFromTab(open);
  if (!COMPARE_KINDS.includes(kindOf(ref.name))) throw new Error(`${ref.name} can't be compared (only text, CSV, JSON and documents)`);
  const tmp = { id: -1, kind: kindOf(ref.name), name: ref.name, ref, dirty: false, view: null, el: document.createElement('div') };
  tmp.el.className = 'view hide';
  document.body.append(tmp.el);
  try {
    await loadInto(tmp, ref);
    if (!tmp.view?.text) throw new Error(`${ref.name} can't be compared`);
    return { name: ref.name, text: tmp.view.text(), ref };
  } finally { tmp.view?.dispose?.(); tmp.el.remove(); }
}
async function compareTabs(a, b) {
  try {
    const [A, B] = await Promise.all([sideFromTab(a), sideFromTab(b)]);
    return compareSides(A, B);
  } catch (e) { toast(e.message, 5000); }
}
function compareSides(A, B) {
  const t = addTab('diff', `${A.name} ↔ ${B.name}`);
  DiffView(t, { a: A, b: B });
  return t;
}
function DiffView(tab, { a, b }) {
  let left = a, right = b, showAll = false;
  tab.el.innerHTML = `
    <div class="toolbar">
      <span class="info" data-a="sum"></span>
      <span class="sp"></span>
      <button data-a="prev" title="Previous change">↑ Change</button>
      <button data-a="next" title="Next change">↓ Change</button>
      <label class="info"><input type="checkbox" data-a="all"> Show unchanged lines</label>
      <button data-a="swap" title="Swap left and right">⇄ Swap</button>
      <button data-a="refresh" title="Compare again with the latest text of open tabs">↻ Refresh</button>
      <button data-a="separate" title="Open the two files in their own tabs, side by side">◫ Separate</button>
    </div>
    <div class="body"><table class="diff"><colgroup><col class="ln"><col><col class="ln"><col></colgroup><thead></thead><tbody></tbody></table></div>`;
  const q = s => tab.el.querySelector(s);
  let changes = [], at = -1;
  function render() {
    const ops = Formats.diff(left.text.split('\n'), right.text.split('\n'));
    // pair removed + added lines into "changed" rows
    const rows = [];
    let la = 0, lb = 0;
    for (let i = 0; i < ops.length;) {
      if (ops[i][0] === '=') { rows.push({ t: '=', a: ops[i][1], b: ops[i][2], la: ++la, lb: ++lb }); i++; continue; }
      const dels = [], adds = [];
      while (i < ops.length && ops[i][0] !== '=') { (ops[i][0] === '-' ? dels : adds).push(ops[i][0] === '-' ? ops[i][1] : ops[i][2]); i++; }
      for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
        const d = dels[k], ad = adds[k];
        rows.push({ t: d != null && ad != null ? '~' : d != null ? '-' : '+', a: d, b: ad, la: d != null ? ++la : '', lb: ad != null ? ++lb : '' });
      }
    }
    const added = rows.filter(r => r.t === '+').length, removed = rows.filter(r => r.t === '-').length, changed = rows.filter(r => r.t === '~').length;
    q('[data-a=sum]').textContent = added + removed + changed ? `${changed} changed · ${added} added · ${removed} removed lines` : 'The two are identical';
    const head = (side, which) => `<th><div class="diff-head"><span class="nm" title="${esc(side.ref?.path || side.name)}">${esc(side.name)}</span><button class="diff-change" data-side="${which}" title="Compare a different file on this side">Change…</button></div></th>`;
    q('thead').innerHTML = `<tr><th></th>${head(left, 'left')}<th></th>${head(right, 'right')}</tr>`;
    tab.name = `${left.name} ↔ ${right.name}`;
    renderTabs();
    const keep = new Set();
    rows.forEach((r, i) => { if (r.t !== '=') for (let k = i - 3; k <= i + 3; k++) keep.add(k); });
    let html = '', skipped = 0;
    const flushSkip = () => { if (skipped) html += `<tr class="skip"><td colspan="4">⋯ ${skipped} unchanged line${skipped === 1 ? '' : 's'}</td></tr>`; skipped = 0; };
    rows.forEach((r, i) => {
      if (!showAll && r.t === '=' && !keep.has(i)) { skipped++; return; }
      flushSkip();
      const cls = { '=': '', '-': 'del', '+': 'add', '~': 'chg' }[r.t];
      html += `<tr class="${cls}"${r.t !== '=' ? ' data-change' : ''}><td class="ln">${r.la}</td><td class="a">${r.a != null ? esc(r.a) || ' ' : ''}</td><td class="ln">${r.lb}</td><td class="b">${r.b != null ? esc(r.b) || ' ' : ''}</td></tr>`;
    });
    flushSkip();
    q('tbody').innerHTML = html;
    changes = [...q('tbody').querySelectorAll('[data-change]')].filter((r, i, all) => !all[i - 1] || r.previousElementSibling !== all[i - 1]);
    at = -1;
  }
  function go(d) {
    if (!changes.length) return;
    changes[at]?.classList.remove('focus');
    at = (at + d + changes.length) % changes.length;
    changes[at].classList.add('focus');
    changes[at].scrollIntoView({ block: 'center' });
  }
  // replace one side with another file: an open tab or one picked from disk
  async function change(which, anchor) {
    const set = side => { if (which === 'left') left = side; else right = side; render(); };
    const pickFile = async () => {
      const refs = await pickRefs({ multiple: false });
      if (!refs?.length) return;
      try { set(await sideFromRef(refs[0])); } catch (e) { toast(e.message, 5000); }
    };
    const other = which === 'left' ? right : left;
    const open = tabs.filter(t => t !== tab && canCompareTab(t) && t !== other.tab);
    if (!open.length) return pickFile();
    showMenu(anchor, [
      { label: 'Choose a file…', action: pickFile },
      '-',
      ...open.map(t => ({ label: `${labelOf(t)}  ${t.name}`, action: async () => { try { set(await sideFromTab(t)); } catch (e) { toast(e.message, 5000); } } })),
    ]);
  }
  // re-read sides that come from open tabs (their text may have been edited)
  async function refresh() {
    for (const k of ['left', 'right']) {
      const side = k === 'left' ? left : right;
      if (side.tab && !side.tab.closed && side.tab.view?.text) {
        const next = { ...side, text: side.tab.view.text() };
        if (k === 'left') left = next; else right = next;
      }
    }
    render();
  }
  // split the comparison into two ordinary tabs, shown side by side, and close this one
  async function separate() {
    const out = [];
    let after = tab;
    for (const side of [left, right]) {
      let t = side.tab && !side.tab.closed ? side.tab : null;
      if (!t && side.ref) t = await openRef(side.ref, { background: true, after });
      if (!t) { // nothing on disk (e.g. an unsaved tab that has since closed): keep the text in a new tab
        t = addTab('text', side.name, { background: true, after });
        TextView(t, side.text);
      }
      out.push(t); after = t;
    }
    if (split?.left === tab || split?.right === tab) closeSplit();
    activate(out[0]);
    closeTab(tab);
    activate(out[0]);
    if (out[1] !== out[0]) startSplit(out[1]);
  }
  q('.toolbar').addEventListener('click', e => {
    const a2 = e.target.closest('[data-a]')?.dataset.a;
    if (a2 === 'prev') go(-1);
    else if (a2 === 'next') go(1);
    else if (a2 === 'swap') { [left, right] = [right, left]; render(); }
    else if (a2 === 'refresh') refresh();
    else if (a2 === 'separate') separate();
  });
  q('thead').addEventListener('click', e => {
    const b2 = e.target.closest('[data-side]');
    if (b2) change(b2.dataset.side, b2);
  });
  q('[data-a=all]').onchange = e => { showAll = e.target.checked; render(); };
  tab.view = { onShow: () => {} };
  render();
}
