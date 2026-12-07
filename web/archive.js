'use strict';
// Archives (.zip, .tar, .tar.gz/.tgz, .gz): read the listing, browse it like a folder, preview and open
// files without extracting. Uses Zip (zip.js) and the browser's DecompressionStream for gzip.
const Archive = (() => {
  const dec = new TextDecoder();
  const gunzip = async u8 => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const isZip = u8 => u8[0] === 0x50 && u8[1] === 0x4b;
  const isGzip = u8 => u8[0] === 0x1f && u8[1] === 0x8b;
  function tarChecksumOK(h) {
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    const want = parseInt(dec.decode(h.subarray(148, 156)).replace(/\0.*$/s, '').trim(), 8);
    return want === sum;
  }
  const isTar = u8 => u8.length >= 512 && (dec.decode(u8.subarray(257, 262)) === 'ustar' || tarChecksumOK(u8.subarray(0, 512)));

  // Clean an entry path; null for paths that would escape the archive (../, absolute) or are junk
  function cleanPath(p) {
    const parts = p.replace(/\\/g, '/').split('/').filter(s => s && s !== '.');
    if (!parts.length || parts.includes('..')) return null;
    if (parts[0] === '__MACOSX' || parts[parts.length - 1].startsWith('._') || parts[parts.length - 1] === '.DS_Store') return null;
    return parts.join('/');
  }

  function parseTar(u8) {
    const out = [];
    let off = 0, longName = null, pax = {};
    while (off + 512 <= u8.length) {
      const h = u8.subarray(off, off + 512);
      if (h[0] === 0 && h.every(b => b === 0)) break;
      const str = (a, n) => { let e = a; while (e < a + n && h[e]) e++; return dec.decode(h.subarray(a, e)); };
      const num = (a, n) => {
        if (h[a] & 0x80) { let v = 0; for (let i = a + 1; i < a + n; i++) v = v * 256 + h[i]; return v; } // base-256 (large files)
        return parseInt(str(a, n).trim() || '0', 8) || 0;
      };
      const type = String.fromCharCode(h[156] || 48);
      const size = pax.size != null ? +pax.size : num(124, 12);
      const start = off + 512;
      off = start + Math.ceil(size / 512) * 512;
      const data = u8.subarray(start, Math.min(start + size, u8.length));
      if (type === 'L') { longName = dec.decode(data).replace(/\0+$/, ''); continue; }
      if (type === 'x') { pax = parsePax(data); continue; }
      if (type === 'g') continue;
      const prefix = dec.decode(h.subarray(257, 262)) === 'ustar' ? str(345, 155) : '';
      const name = pax.path || longName || (prefix ? `${prefix}/${str(0, 100)}` : str(0, 100));
      const mtime = (pax.mtime != null ? +pax.mtime : num(136, 12)) * 1000;
      longName = null; pax = {};
      if (type === '5') out.push({ name, dir: true, size: 0, mtime });
      else if (type === '0' || type === '7') out.push({ name, size, mtime, data });
      // links, devices and FIFOs are left out
    }
    return out;
  }
  function parsePax(data) {
    const o = {}, s = dec.decode(data);
    let i = 0;
    while (i < s.length) {
      const sp = s.indexOf(' ', i);
      const len = parseInt(s.slice(i, sp), 10);
      if (!(len > 0) || sp < 0) break;
      const rec = s.slice(sp + 1, i + len - 1), eq = rec.indexOf('=');
      if (eq > 0) o[rec.slice(0, eq)] = rec.slice(eq + 1);
      i += len;
    }
    return o;
  }
  // Original name stored in a gzip header (FNAME), if any
  function gzipName(u8) {
    const flags = u8[3];
    if (!(flags & 8)) return null;
    let p = 10;
    if (flags & 4) p += 2 + (u8[10] | u8[11] << 8);
    const end = u8.indexOf(0, p);
    return end > p ? dec.decode(u8.subarray(p, end)).split('/').pop() : null;
  }

  // → { type, entries: [{ path, name, dir, size, mtime, encrypted }], bytes(path) → Promise<Uint8Array> }
  async function read(bytes, fileName = '') {
    let u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let type, raw;
    if (isZip(u8)) {
      const z = await Zip.read(u8);
      type = 'ZIP';
      raw = z.entries.map(e => ({ name: e.name, dir: e.name.endsWith('/'), size: e.size, mtime: e.mtime, encrypted: e.encrypted, get: () => z.bytes(e.name) }));
    } else {
      let gz = false;
      if (isGzip(u8)) {
        const inner = gzipName(u8);
        u8 = await gunzip(u8);
        gz = true;
        if (!isTar(u8)) {
          const name = inner || fileName.replace(/\.gz$/i, '').split('/').pop() || 'file';
          const data = u8;
          raw = [{ name, size: data.length, mtime: null, get: async () => data }];
          type = 'GZ';
        }
      }
      if (!raw) {
        if (!isTar(u8)) throw new Error('This isn’t a .zip, .tar or .tar.gz archive, or it is damaged.');
        type = gz ? 'TAR.GZ' : 'TAR';
        raw = parseTar(u8).map(e => ({ ...e, get: async () => e.data }));
      }
    }
    // normalise paths, add folders that are only implied by file paths
    const byPath = new Map();
    const addDir = path => {
      for (let i = path.indexOf('/'); ; i = path.indexOf('/', i + 1)) {
        const d = i < 0 ? path : path.slice(0, i);
        if (!byPath.has(d)) byPath.set(d, { path: d, name: d.split('/').pop(), dir: true, size: 0, mtime: null });
        if (i < 0) break;
      }
    };
    for (const e of raw) {
      const path = cleanPath(e.name);
      if (!path) continue;
      if (e.dir) { addDir(path); const d = byPath.get(path); if (e.mtime) d.mtime = e.mtime; continue; }
      const slash = path.lastIndexOf('/');
      if (slash > 0) addDir(path.slice(0, slash));
      byPath.set(path, { path, name: path.slice(slash + 1), dir: false, size: e.size, mtime: e.mtime, encrypted: !!e.encrypted, get: e.get });
    }
    const entries = [...byPath.values()];
    return {
      type, entries,
      bytes: async path => {
        const e = byPath.get(path);
        if (!e || e.dir) throw new Error(`${path} isn’t in the archive`);
        return e.get();
      },
    };
  }
  return { read };
})();

const arSize = n => n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  : n < 1073741824 ? `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB` : `${(n / 1073741824).toFixed(1)} GB`;

function ArchiveView(tab, arc) {
  const files = arc.entries.filter(e => !e.dir);
  if (!arc.entries.length) throw new Error('This archive is empty.');
  const total = files.reduce((n, e) => n + (e.size || 0), 0);
  const LIMIT = 3000;
  const urls = [];
  const kids = new Map(); // folder path → entries directly inside it
  for (const e of arc.entries) {
    const parent = e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/')) : '';
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(e);
  }
  const sortEntries = list => list.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  for (const list of kids.values()) sortEntries(list);
  // a single top folder (common for .tar.gz) opens straight away
  const top = kids.get('') || [];
  let cwd = top.length === 1 && top[0].dir ? top[0].path : '';
  let sel = null, filter = '', shown = [];

  tab.el.innerHTML = `
    <div class="toolbar">
      <button data-a="up" class="icon" title="Up one folder (⌫)">‹</button>
      <span class="ar-crumbs"></span>
      <span class="sp"></span>
      <input type="search" placeholder="Find in archive" aria-label="Find files in the archive">
      <span class="info">${files.length.toLocaleString()} file${files.length === 1 ? '' : 's'} · ${arSize(total)} · ${esc(arc.type)}</span>
      <span class="sep"></span>
      <button data-a="more">Extract ▾</button>
      <button data-a="open" class="primary" disabled title="Open the selected file in a tab (Enter)">Open</button>
    </div>
    <div class="body ar-body">
      <div class="ar-list" tabindex="0" role="listbox" aria-label="Files in ${esc(tab.name)}"></div>
      <aside class="ar-preview"></aside>
    </div>`;
  const q = s => tab.el.querySelector(s);
  const list = q('.ar-list'), pane = q('.ar-preview'), search = q('input[type=search]');

  const kindLabel = e => e.dir ? 'Folder' : ({ csv: 'Spreadsheet', doc: 'Document', json: 'JSON', media: { video: 'Video', audio: 'Audio', pdf: 'PDF', image: 'Picture' }[mediaType(e.name)], pdf: 'PDF', slides: 'Slides', text: 'Text', archive: 'Archive' })[kindOf(e.name)] || 'File';
  const when = t => t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const row = (e, i, full) => `<div class="ar-row${e === sel ? ' on' : ''} k-${e.dir ? 'folder' : kindOf(e.name) || 'other'}" role="option" data-i="${i}" title="${esc(e.path)}">
      <i class="mini">${e.dir ? '' : esc((extOf(e.name) || '—').slice(0, 4))}</i>
      <span class="nm">${esc(full ? e.path : e.name)}${e.encrypted ? ' <span class="muted">🔒</span>' : ''}</span>
      <span class="sz">${e.dir ? `${(kids.get(e.path) || []).length} item${(kids.get(e.path) || []).length === 1 ? '' : 's'}` : arSize(e.size)}</span>
      <span class="dt">${esc(when(e.mtime))}</span></div>`;

  function render() {
    const f = filter.trim().toLowerCase();
    shown = f ? files.filter(e => e.path.toLowerCase().includes(f)) : (kids.get(cwd) || []);
    const cut = shown.length > LIMIT;
    list.innerHTML = (shown.length ? shown.slice(0, LIMIT).map((e, i) => row(e, i, !!f)).join('') : `<div class="ar-empty muted">${f ? 'No files match.' : 'This folder is empty.'}</div>`)
      + (cut ? `<div class="ar-empty muted">Showing ${LIMIT.toLocaleString()} of ${shown.length.toLocaleString()}. ${f ? 'Type more to narrow it down.' : 'Use Find to search.'}</div>` : '');
    const parts = cwd ? cwd.split('/') : [];
    q('.ar-crumbs').innerHTML = `<button data-dir="">${esc(tab.name)}</button>` + parts.map((p, i) => `<span>/</span><button data-dir="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</button>`).join('');
    q('[data-a=up]').disabled = !cwd || !!f;
    q('.ar-crumbs').classList.toggle('dim', !!f);
  }
  function go(dir) {
    const from = cwd;
    cwd = dir; filter = ''; search.value = ''; sel = null;
    render();
    // coming back up selects the folder we were in
    const back = shown.findIndex(e => e.dir && (from === e.path || from.startsWith(e.path + '/')));
    select(back >= 0 ? back : 0);
  }
  function select(i, scroll = true) {
    const e = shown[i];
    sel = e || null;
    for (const r of list.querySelectorAll('.ar-row')) r.classList.toggle('on', +r.dataset.i === i);
    if (scroll) list.querySelector(`.ar-row[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' });
    q('[data-a=open]').disabled = !e || (!e.dir && !kindOf(e.name));
    preview(e);
  }

  let previewSeq = 0;
  async function preview(e) {
    const seq = ++previewSeq;
    while (urls.length) URL.revokeObjectURL(urls.pop());
    if (!e) { pane.innerHTML = `<div class="ar-meta muted">Select a file to preview it.</div>`; return; }
    const k = e.dir ? 'folder' : kindOf(e.name);
    const head = `<div class="ar-meta"><b>${esc(e.name)}</b><span>${esc(kindLabel(e))}${e.dir ? '' : ` · ${arSize(e.size)}`}${e.mtime ? ` · ${esc(when(e.mtime))}` : ''}</span><span class="pth">${esc(e.path)}</span>
      <div class="ar-actions">${e.dir ? '<button data-p="open">Open folder</button>' : `${k ? `<button data-p="open" class="primary">Open in tab</button>` : ''}<button data-p="save">Save…</button>`}</div></div>`;
    if (e.dir) {
      const inside = files.filter(f => f.path.startsWith(e.path + '/'));
      pane.innerHTML = head + `<div class="ar-note muted">${inside.length.toLocaleString()} file${inside.length === 1 ? '' : 's'} · ${arSize(inside.reduce((n, f) => n + f.size, 0))}</div>`;
      return;
    }
    pane.innerHTML = head + '<div class="ar-note muted">Loading preview…</div>';
    let body;
    try {
      if (e.encrypted) throw new Error('This file is password-protected and can’t be previewed.');
      const PREVIEW_MAX = 60e6;
      if (e.size > PREVIEW_MAX) throw new Error('Too large to preview here. Open it in a tab or save it.');
      const bytes = await arc.bytes(e.path);
      if (seq !== previewSeq) return;
      const ext = extOf(e.name), mt = mediaType(e.name);
      if (k === 'media' && mt !== 'pdf') {
        const url = URL.createObjectURL(new Blob([bytes], { type: MEDIA_MIME[ext] || '' }));
        urls.push(url);
        body = mt === 'image' ? `<div class="ar-media"><img src="${url}" alt="${esc(e.name)}"></div>`
          : mt === 'video' ? `<div class="ar-media"><video src="${url}" controls playsinline></video></div>`
          : `<div class="ar-media"><audio src="${url}" controls></audio></div>`;
      } else if (k === 'csv' && SQLITE.has(ext) || ['xlsx', 'docx', 'pptx', 'pdf'].includes(ext) || k === 'archive' || k === 'doc') {
        body = `<div class="ar-note muted">Open it in a tab to view it.</div>`;
      } else {
        const head8k = bytes.subarray(0, 8192);
        if (!k && head8k.includes(0)) body = `<div class="ar-note muted">No preview for this kind of file. Save it to open it in another app.</div>`;
        else {
          const MAX = 256 * 1024;
          const text = new TextDecoder().decode(bytes.subarray(0, MAX));
          body = `<pre class="ar-text">${esc(text)}</pre>${bytes.length > MAX ? `<div class="ar-note muted">Showing the first ${arSize(MAX)}. Open it in a tab to see all of it.</div>` : ''}`;
        }
      }
    } catch (err) {
      if (seq !== previewSeq) return;
      body = `<div class="ar-note muted">${esc(err.message || err)}</div>`;
    }
    pane.innerHTML = head + body;
  }

  const fileOf = async e => new File([await arc.bytes(e.path)], e.name, { type: MEDIA_MIME[extOf(e.name)] || '' });
  async function openEntry(e = sel) {
    if (!e) return;
    if (e.dir) return go(e.path);
    if (!kindOf(e.name)) return toast(`Can't open ${e.name}: this file type isn't supported. Use Save… to extract it.`, 4000);
    try { await openRef({ name: e.name, file: await fileOf(e), rel: `${tab.name}/${e.path}`, archive: true }); }
    catch (err) { toast(`Couldn't open ${e.name}: ${err.message}`, 5000); }
  }
  async function saveEntry(e = sel) {
    if (!e || e.dir) return;
    try { await writeOut({ name: e.name, data: await fileOf(e) }, { saveAs: true }); }
    catch (err) { if (err.name !== 'AbortError') toast(`Couldn't save ${e.name}: ${err.message}`, 5000); }
  }
  // Writes every file (or those under `under`) into a folder the user picks; browsers with the File System Access API
  async function extractAll(under = '') {
    let root;
    try { root = await showDirectoryPicker({ mode: 'readwrite' }); } catch { return; }
    const folderName = under ? under.split('/').pop() : tab.name.replace(/\.(tar\.gz|tgz|tar|zip|gz)$/i, '') || 'archive';
    const todo = files.filter(f => !under || f.path.startsWith(under + '/'));
    try {
      const base = await root.getDirectoryHandle(folderName, { create: true });
      let n = 0;
      for (const f of todo) {
        if (f.encrypted) continue;
        const rel = under ? f.path.slice(under.length + 1) : f.path;
        const parts = rel.split('/');
        let dir = base;
        for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
        await writeHandle(await dir.getFileHandle(parts[parts.length - 1], { create: true }), new Blob([await arc.bytes(f.path)]));
        if (++n % 50 === 0) toast(`Extracting… ${n} of ${todo.length}`);
      }
      toast(`Extracted ${n.toLocaleString()} file${n === 1 ? '' : 's'} to ${folderName}`, 4000);
      addFolder({ name: folderName, handle: base, files: await walkHandle(base) });
      renderTree();
    } catch (err) { toast(`Couldn't extract: ${err.message}`, 5000); }
  }
  const canExtract = typeof window.showDirectoryPicker === 'function';
  function exports() {
    return [
      { label: sel && !sel.dir ? `Save ${sel.name}…` : 'Save selected file…', disabled: !sel || sel.dir, action: () => saveEntry() },
      ...(canExtract ? [
        { label: 'Extract all to a folder…', action: () => extractAll() },
        ...(sel?.dir ? [{ label: `Extract “${sel.name}” to a folder…`, action: () => extractAll(sel.path) }] : []),
      ] : []),
      '-',
      { label: 'Copy list of files', action: () => navigator.clipboard.writeText(files.map(f => f.path).join('\n')).then(() => toast('Copied the list of files')) },
    ];
  }

  list.addEventListener('click', ev => { const r = ev.target.closest('.ar-row'); if (r) { select(+r.dataset.i, false); list.focus({ preventScroll: true }); } });
  list.addEventListener('dblclick', ev => { const r = ev.target.closest('.ar-row'); if (r) openEntry(shown[+r.dataset.i]); });
  list.addEventListener('keydown', ev => {
    const i = sel ? shown.indexOf(sel) : -1;
    const n = Math.min(shown.length, LIMIT);
    if (ev.key === 'ArrowDown') select(Math.min(n - 1, i + 1));
    else if (ev.key === 'ArrowUp') select(Math.max(0, i - 1));
    else if (ev.key === 'Home') select(0);
    else if (ev.key === 'End') select(n - 1);
    else if (ev.key === 'Enter') openEntry();
    else if ((ev.key === 'Backspace' || ev.key === 'ArrowLeft') && cwd && !filter) go(cwd.includes('/') ? cwd.slice(0, cwd.lastIndexOf('/')) : '');
    else if (ev.key === 'ArrowRight' && sel?.dir) go(sel.path);
    else return;
    ev.preventDefault();
  });
  pane.addEventListener('click', ev => {
    const a = ev.target.closest('[data-p]')?.dataset.p;
    if (a === 'open') openEntry(); else if (a === 'save') saveEntry();
  });
  q('.ar-crumbs').addEventListener('click', ev => { const b = ev.target.closest('[data-dir]'); if (b) go(b.dataset.dir); });
  q('[data-a=up]').onclick = () => cwd && go(cwd.includes('/') ? cwd.slice(0, cwd.lastIndexOf('/')) : '');
  q('[data-a=open]').onclick = () => openEntry();
  search.addEventListener('input', debounce(() => { filter = search.value; sel = null; render(); select(0, false); }, 120));
  search.addEventListener('keydown', ev => { if (ev.key === 'ArrowDown' || ev.key === 'Enter') { ev.preventDefault(); list.focus(); if (ev.key === 'Enter') openEntry(); } });
  const more = q('[data-a=more]');
  more.onclick = () => showMenu(more, exports());

  render();
  select(0, false);
  tab.pauseOnHide = () => pane.querySelector('video, audio')?.pause();
  tab.view = {
    onShow: () => {},
    exports,
    dispose: () => { while (urls.length) URL.revokeObjectURL(urls.pop()); },
  };
}
