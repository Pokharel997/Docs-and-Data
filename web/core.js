'use strict';
// Docs & Data core: helpers, tabs, reading/saving files, Google, folders and the sidebar, commands.
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl+';

// ---------------------------------------------------------------- desktop bridge (see host.js)
// `native` is set inside the Mac and Linux apps, which read and write files on disk by path.
const native = Host.desktop ? { post: Host.post } : null;
const nativeCall = (cmd, args = {}) => Host.call(cmd, args);

// ---------------------------------------------------------------- file kinds
const EXT = {};
const addExt = (kind, list) => list.split(' ').forEach(e => EXT[e] = kind);
addExt('csv', 'csv tsv tab xlsx jsonl ndjson');
addExt('doc', 'docx doc rtf odt');
addExt('json', 'json geojson webmanifest');
addExt('media', 'mp4 m4v webm mov ogv mkv mp3 wav m4a aac oga ogg flac opus png jpg jpeg gif webp svg bmp avif');
addExt('pdf', 'pdf');
addExt('slides', 'pptx');
addExt('archive', 'zip tar gz tgz');
addExt('csv', 'sqlite sqlite3 db db3');
const SQLITE = new Set(['sqlite', 'sqlite3', 'db', 'db3']);
addExt('text', 'txt md markdown log xml yaml yml ini toml cfg conf html htm css js mjs ts py sh sql rst tex srt vtt');
const VIDEO = new Set('mp4 m4v webm mov ogv mkv'.split(' ')), AUDIO = new Set('mp3 wav m4a aac oga ogg flac opus'.split(' '));
const extOf = name => (/\.([^./]+)$/.exec(name || '')?.[1] || '').toLowerCase();
const kindOf = name => EXT[extOf(name)] || null;
const baseName = name => (name || 'untitled').replace(/\.[^./]+$/, '') || 'untitled';
const mediaType = name => { const e = extOf(name); return VIDEO.has(e) ? 'video' : AUDIO.has(e) ? 'audio' : e === 'pdf' ? 'pdf' : 'image'; };
function labelOf(tab) {
  const e = extOf(tab.name);
  switch (tab.kind) {
    case 'csv': return SQLITE.has(e) ? 'DB' : { xlsx: 'XLSX', tsv: 'TSV', jsonl: 'JSONL', ndjson: 'JSONL' }[e] || 'CSV';
    case 'media': return { video: 'VIDEO', audio: 'AUDIO', pdf: 'PDF', image: 'IMAGE' }[mediaType(tab.name)];
    case 'text': return { md: 'MD', markdown: 'MD', html: 'HTML', htm: 'HTML', xml: 'XML', yaml: 'YAML', yml: 'YAML', srt: 'SUBS', vtt: 'SUBS' }[e] || 'TXT';
    case 'archive': return /\.(tar\.gz|tgz)$/i.test(tab.name) ? 'TGZ' : e.toUpperCase();
    case 'home': return '';
    default: return tab.kind.toUpperCase();
  }
}

// ---------------------------------------------------------------- small helpers
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function download(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const blobToBase64 = blob => new Promise(res => {
  const fr = new FileReader();
  fr.onload = () => res(fr.result.slice(fr.result.indexOf(',') + 1));
  fr.readAsDataURL(blob);
});
const blobToDataURL = blob => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
// plain loop: Uint8Array.from(string, fn) calls a function per byte and stalls for seconds on large files
function base64ToBytes(b64) {
  const s = atob(b64), n = s.length, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = s.charCodeAt(i);
  return out;
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const isTyping = el => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const sleep = ms => new Promise(r => setTimeout(r, ms));
function openExternal(url) {
  if (native) native.post({ cmd: 'openURL', url });
  else window.open(url, '_blank', 'noopener');
}
// Info dialog with HTML body
function showInfo(title, html) {
  const d = $('#info');
  $('#infoTitle').textContent = title;
  $('#infoBody').innerHTML = html;
  d.showModal();
}

// popup menu; items: { label, action, disabled } | '-'
function showMenu(anchor, items, at = null) {
  const m = $('#menu');
  m.innerHTML = '';
  for (const it of items) {
    if (it === '-') { m.append(document.createElement('hr')); continue; }
    const b = document.createElement('button');
    b.textContent = it.label;
    b.disabled = !!it.disabled;
    b.onclick = () => { hideMenu(); it.action(); };
    m.append(b);
  }
  m.classList.remove('hide');
  let x, y;
  if (at) { x = at.x; y = at.y; }
  else { const r = anchor.getBoundingClientRect(); x = r.right - m.offsetWidth; y = r.bottom + 4; }
  m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
  m.querySelector('button:not(:disabled)')?.focus();
}
function hideMenu() { $('#menu').classList.add('hide'); }
document.addEventListener('mousedown', e => { if (!e.target.closest('#menu')) hideMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideMenu(); });
$('#menu').addEventListener('keydown', e => {
  const items = [...$('#menu').querySelectorAll('button:not(:disabled)')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
});

// ---------------------------------------------------------------- tabs (with optional split view)
const tabs = [];
let active = null, tabSeq = 0, split = null; // split = { left, right }
let restoring = false; // true while the last session is being reopened

// pending: the file is read only when the tab is first shown (opening many files at once stays responsive)
// after: insert after this tab instead of after the active one
function addTab(kind, name, { ref = null, key = null, background = false, pending = false, after = null } = {}) {
  const home = active?.kind === 'home' && !background && !restoring ? active : null;
  const tab = { id: ++tabSeq, kind, name, ref, key, dirty: false, view: null, pending };
  tab.el = document.createElement('div');
  tab.el.className = `view k-${kind} hide`;
  if (pending) tab.el.innerHTML = '<div class="loading">Opening…</div>';
  tab.el.addEventListener('mousedown', () => { if (split && active !== tab) setActive(tab); }, true);
  tab.el.addEventListener('focusin', () => { if (split && active !== tab) setActive(tab); });
  $('#views').append(tab.el);
  const at = after && tabs.includes(after) ? after : active;
  tabs.splice(at ? tabs.indexOf(at) + 1 : tabs.length, 0, tab);
  if (home && kind !== 'home' && !(split && (split.left === home || split.right === home))) removeTab(home);
  if (!background) activate(tab); else renderTabs();
  return tab;
}
function setActive(tab) {
  active = tab;
  document.body.dataset.kind = tab.kind;
  for (const t of tabs) t.el.classList.toggle('active', t === tab);
  renderTabs();
  renderTree();
}
function layout() {
  const shown = split ? [split.left, split.right] : [active];
  for (const t of tabs) {
    const vis = shown.includes(t);
    if (!vis && !t.el.classList.contains('hide')) t.pauseOnHide?.();
    t.el.classList.toggle('hide', !vis);
    t.el.classList.toggle('active', t === active);
    t.el.classList.toggle('pane-left', !!split && t === split.left);
    t.el.classList.toggle('pane-right', !!split && t === split.right);
    if (vis && t.pending) ensureLoaded(t);
  }
  $('#views').classList.toggle('split', !!split);
}
function activate(tab) {
  if (!tab) return;
  if (split && tab !== split.left && tab !== split.right) {
    if (active === split.right) split.right = tab; else split.left = tab;
  }
  active = tab;
  document.body.dataset.kind = tab.kind;
  layout();
  renderTabs();
  renderTree();
  tab.view?.onShow?.();
  scheduleSave();
}
function startSplit(right) {
  if (!right || right === active) return;
  split = { left: active, right };
  layout(); renderTabs(); scheduleSave();
}
function closeSplit() {
  if (!split) return;
  split = null;
  layout(); renderTabs(); scheduleSave();
}
function removeTab(tab) {
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  if (split && (split.left === tab || split.right === tab)) {
    const other = split.left === tab ? split.right : split.left;
    split = null;
    if (active === tab) active = other;
  }
  tab.view?.dispose?.();
  tab.el.remove();
  tab.closed = true;
  tabs.splice(i, 1);
  if (active === tab) active = null;
  return i;
}
function closeTab(tab = active) {
  if (!tab) return;
  if (tab.dirty && !confirm(`“${tab.name}” has unsaved changes. Close it anyway?`)) return;
  const i = removeTab(tab);
  if (!tabs.length) newHomeTab();
  else if (!active) activate(tabs[Math.min(i, tabs.length - 1)]);
  else { layout(); renderTabs(); scheduleSave(); }
}
function closeOtherTabs(keep) {
  for (const t of [...tabs]) if (t !== keep && (!t.dirty || confirm(`“${t.name}” has unsaved changes. Close it anyway?`))) removeTab(t);
  activate(keep);
}
function renderTabs() {
  $('#tabs').innerHTML = tabs.map(t => `
    <div class="tab k-${t.kind}${t === active ? ' active' : ''}${split && (t === split.left || t === split.right) ? ' in-split' : ''}" role="tab" draggable="true"
         aria-selected="${t === active}" data-id="${t.id}" title="${esc(t.ref?.path || t.ref?.rel || t.name)}">
      ${t.kind !== 'home' ? `<span class="kind">${labelOf(t)}</span>` : ''}
      <span class="tn">${esc(t.name)}</span>
      ${t.dirty ? '<span class="dirty" title="Unsaved changes"></span>' : ''}
      <button class="tclose" data-close="${t.id}" aria-label="Close ${esc(t.name)}">✕</button>
    </div>`).join('');
  $('#tabs .tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('#btnSplit').classList.toggle('on', !!split);
  document.title = active && active.kind !== 'home' ? `${active.name}${active.dirty ? ' (edited)' : ''} – Docs & Data` : 'Docs & Data';
}
function setDirty(tab, dirty = true) {
  if (VIEWER) return; // a read-only build never changes files
  if (dirty) scheduleSave();
  if (tab.dirty === dirty) return;
  tab.dirty = dirty;
  renderTabs();
}
const tabById = id => tabs.find(t => t.id === +id);
// Files on disk (desktop apps, or files/folders opened in Chrome/Edge) are renamed for real; anything else
// (new files, downloads, web files) only gets a new tab name, which is also the name it's saved under.
const canRenameOnDisk = ref => !VIEWER && !!ref && !ref.archive && !ref.google && ((native && !!ref.path) || !!ref.handle?.move);
async function renameTab(tab) {
  const onDisk = canRenameOnDisk(tab.ref);
  let name = prompt(onDisk ? 'Rename file to:' : 'Name:', onDisk ? tab.ref.name : tab.name)?.trim();
  if (!name || name === (onDisk ? tab.ref.name : tab.name)) return;
  if (!onDisk) { tab.name = name; renderTabs(); scheduleSave(); return; }
  if (/[/\\:]/.test(name)) return toast('File names can’t contain / \\ or :');
  const ext = extOf(tab.ref.name);
  if (ext && extOf(name) !== ext) name += '.' + ext; // keep the type; Save as… changes it
  try {
    await applyRename(tab, await renameOnDisk(tab.ref, name), { label: true });
    toast(`Renamed to ${name}`);
  } catch (e) { toast(`Couldn't rename: ${e.message}`, 5000); }
}
// Renames ref's file → the new ref
async function renameOnDisk(ref, name) {
  if (native && ref.path) {
    const res = await nativeCall('rename', { path: ref.path, name });
    return { name, path: res.path };
  }
  const folder = ref.folderId && folders.find(f => f.id === ref.folderId);
  const dirRel = ref.rel ? parentRel(ref.rel) : '';
  if (folder?.handle) {
    const dir = await dirHandleFor(folder, dirRel);
    if (await dir.getFileHandle(name).then(() => true, () => false)) throw new Error(`${name} already exists`);
  }
  await ref.handle.move(name);
  return { ...ref, name, file: null, ...(ref.rel ? { rel: (dirRel ? dirRel + '/' : '') + name } : {}) };
}
// Points an open tab at its file's new name/place (renamed here or by another app)
async function applyRename(tab, next, { label = false } = {}) {
  const prev = tab.ref;
  if (label || tab.name === prev.name) tab.name = next.name;
  tab.ref = next;
  tab.key = refKey(next);
  tab.missing = false;
  tab.el.querySelector('.banner.missing')?.remove();
  await trackFile(tab);
  renameRecent(prev, next);
  renderTabs(); renderTree(); scheduleSave();
  if (next.path) refreshFoldersContaining(next.path);
  else if (next.folderId) { const f = folders.find(x => x.id === next.folderId); if (f) refreshFolder(f); }
}
function tabMenuItems(tab) {
  const others = tabs.filter(t => t !== tab && t.kind !== 'home');
  return [
    { label: 'Rename…', disabled: tab.kind === 'home', action: () => renameTab(tab) },
    { label: 'Show side by side with…', disabled: !others.length, action: () => pickTab('Show side by side with', others, t => { activate(tab); startSplit(t); }) },
    { label: 'Compare with…', disabled: !canCompareTab(tab) || !others.some(canCompareTab), action: () => pickTab('Compare with', others.filter(canCompareTab), t => compareTabs(tab, t)) },
    { label: tab.ref?.google ? 'Reload from Google' : 'Reload from disk', disabled: !(tab.ref?.path || tab.ref?.handle || tab.ref?.google), action: () => reloadTab(tab) },
    { label: 'Version history…', disabled: !hasHistory(tab), action: () => versionHistory(tab) },
    { label: 'Pin to New tab page', disabled: !recordable(tab.ref), action: () => togglePin(tab.ref) },
    { label: `Show in ${Host.fileManager}`, disabled: !(native && tab.ref?.path), action: () => native.post({ cmd: 'reveal', path: tab.ref.path }) },
    '-',
    { label: 'Close other tabs', disabled: tabs.length < 2, action: () => closeOtherTabs(tab) },
    { label: 'Close tab', action: () => closeTab(tab) },
  ];
}
function pickTab(title, list, fn) {
  if (!list.length) return toast('No other tabs to choose from');
  if (list.length === 1) return fn(list[0]);
  showMenu(null, list.map(t => ({ label: `${labelOf(t)}  ${t.name}`, action: () => fn(t) })), { x: innerWidth / 2 - 120, y: 90 });
  toast(title + '…', 1500);
}
$('#tabs').addEventListener('click', e => {
  const c = e.target.closest('[data-close]');
  if (c) return closeTab(tabById(c.dataset.close));
  const t = e.target.closest('[data-id]');
  if (t) activate(tabById(t.dataset.id));
});
$('#tabs').addEventListener('auxclick', e => { const t = e.target.closest('[data-id]'); if (t && e.button === 1) closeTab(tabById(t.dataset.id)); });
$('#tabs').addEventListener('dblclick', e => {
  const el = e.target.closest('[data-id]');
  const tab = el && tabById(el.dataset.id);
  if (tab && tab.kind !== 'home' && !e.target.closest('button')) renameTab(tab);
});
$('#tabs').addEventListener('contextmenu', e => {
  const el = e.target.closest('[data-id]');
  if (!el) return;
  e.preventDefault();
  showMenu(null, tabMenuItems(tabById(el.dataset.id)), { x: e.clientX, y: e.clientY });
});
// drag to reorder
let dragTab = null;
$('#tabs').addEventListener('dragstart', e => {
  const el = e.target.closest('[data-id]');
  if (!el) return;
  dragTab = tabById(el.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/x-dd-tab', String(dragTab.id));
});
$('#tabs').addEventListener('dragover', e => {
  if (!dragTab) return;
  e.preventDefault();
  const el = e.target.closest('[data-id]');
  document.querySelectorAll('.tab.drop-before, .tab.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
  if (el && +el.dataset.id !== dragTab.id) {
    const r = el.getBoundingClientRect();
    el.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
  }
});
$('#tabs').addEventListener('drop', e => {
  if (!dragTab) return;
  e.preventDefault();
  e.stopPropagation();
  const el = e.target.closest('[data-id]');
  if (el && +el.dataset.id !== dragTab.id) {
    const target = tabById(el.dataset.id);
    const r = el.getBoundingClientRect();
    tabs.splice(tabs.indexOf(dragTab), 1);
    tabs.splice(tabs.indexOf(target) + (e.clientX < r.left + r.width / 2 ? 0 : 1), 0, dragTab);
  }
  dragTab = null;
  renderTabs(); scheduleSave();
});
$('#tabs').addEventListener('dragend', () => { dragTab = null; renderTabs(); });
$('#tabAdd').onclick = () => newHomeTab();
$('#btnSplit').onclick = e => {
  if (split) return closeSplit();
  const others = tabs.filter(t => t !== active);
  if (!others.length) return toast('Open another tab first, then show the two side by side');
  showMenu(e.currentTarget, [{ label: 'Show side by side with:', disabled: true, action() {} }, ...others.map(t => ({ label: `${labelOf(t) || 'New'}  ${t.name}`, action: () => startSplit(t) }))]);
};

// common toolbar buttons: Save, Convert/Export menu, Google
function wireToolbar(tab) {
  tab.el.querySelector('[data-a=save]')?.addEventListener('click', () => saveTab(tab));
  if (Host.ext) addAppButton(tab); // extension: optional hand-off to the desktop app (ext.js)
  const more = tab.el.querySelector('[data-a=more]');
  more?.addEventListener('click', () => showMenu(more, tab.view.exports()));
  tab.el.querySelector('[data-a=google]')?.addEventListener('click', () => tab.view.google());
}

// ---------------------------------------------------------------- reading files
// A "ref" points at a file: { name, path } (macOS app), { name, handle } (Chrome/Edge), { name, file } (any browser),
// optionally with { folderId, rel } when it came from an opened folder, or { url } for web videos.
const refKey = ref => ref.path || ref.url || (ref.folderId ? `${ref.folderId}:${ref.rel}` : null);
async function getFile(ref) {
  if (ref.file) return ref.file;
  if (ref.handle) return ref.handle.getFile();
  if (ref.google) return (await fetchGoogle(ref.google)).blob;
  if (ref.url) return readURL(ref.url);
  throw new Error('This file is no longer available. Open it again.');
}
// Reads a file:// or web address into a Blob. file:// needs XMLHttpRequest (fetch refuses it).
function readURL(url) {
  if (!url.startsWith('file:')) {
    return fetch(url).then(r => { if (!r.ok) throw new Error(`The server answered ${r.status} ${r.statusText}`); return r.blob(); })
      .catch(e => { throw Object.assign(new Error(`Couldn't download the file: ${e.message}`), { url }); });
  }
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = 'blob';
    x.onload = () => (x.status === 0 || x.status === 200) && x.response ? resolve(x.response) : reject(new Error('Could not read the file'));
    x.onerror = () => reject(new Error(Host.ext ? 'Could not read the file. Turn on “Allow access to file URLs” for the extension (Extensions → Docs & Data → Details).' : 'Could not read the file'));
    x.send();
  });
}
async function readText(ref) {
  if (ref.path && native) return nativeCall('read', { path: ref.path, as: 'text' });
  return (await getFile(ref)).text();
}
async function readBytes(ref, as = 'bytes') {
  if (ref.path && native) return base64ToBytes(await nativeCall('read', { path: ref.path, as }));
  return new Uint8Array(await (await getFile(ref)).arrayBuffer());
}
async function mediaSrc(ref) {
  if (ref.url && !ref.url.startsWith('file:')) return ref.url;
  if (ref.path && native) return Host.mediaURL(ref.path);
  let file = await getFile(ref);
  // without a type the browser can't tell a PDF or video from plain text
  const type = MEDIA_MIME[extOf(ref.name)];
  if (type && file.type !== type) file = new Blob([file], { type });
  return URL.createObjectURL(file);
}
const MEDIA_MIME = { pdf: 'application/pdf', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', oga: 'audio/ogg', ogg: 'audio/ogg', flac: 'audio/flac', opus: 'audio/opus',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif' };
// { mtime, size, ino? } of a file on disk; { missing: true } when it's no longer there; null when unknown
async function statInfo(ref) {
  try {
    if (ref?.path && native) return await nativeCall('stat', { path: ref.path });
    if (ref?.handle) { const f = await ref.handle.getFile(); return { mtime: f.lastModified, size: f.size }; }
  } catch (e) {
    if (e.name === 'NotFoundError' || /not found|no such file/i.test(e.message)) return { missing: true };
  }
  return null;
}
// Last-modified time in ms, or null when unknown
const statRef = async ref => { const i = await statInfo(ref); return i && !i.missing ? i.mtime ?? null : null; };
// Remembers what the tab's file looks like (time, size, inode) so changes and renames by other apps can be noticed
async function trackFile(tab) {
  const i = tab.ref ? await statInfo(tab.ref) : null;
  tab.mtime = i && !i.missing ? i.mtime ?? null : null;
  if (i && !i.missing) tab.finfo = { mtime: i.mtime, size: i.size, ino: i.ino || 0 };
}
// Finds a file that was renamed by another app: same inode (desktop), or the only file in its old folder
// with the same size and modified time. → new ref, or null
async function locateRef(ref, info) {
  if (!ref || !info) return null;
  if (ref.path && native) {
    const r = await nativeCall('locate', { path: ref.path, ino: info.ino || 0, size: info.size ?? -1, mtime: info.mtime ?? -1 }).catch(() => null);
    return r?.path && kindOf(r.name) ? { name: r.name, path: r.path } : null;
  }
  const folder = ref.handle && ref.folderId && folders.find(f => f.id === ref.folderId);
  if (!folder?.handle || ref.rel == null) return null;
  const dirRel = parentRel(ref.rel);
  const dir = await dirHandleFor(folder, dirRel).catch(() => null);
  if (!dir) return null;
  const hits = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file' || !kindOf(name)) continue;
    const f = await h.getFile().catch(() => null);
    if (f && f.size === info.size && f.lastModified === info.mtime) hits.push([name, h]);
  }
  if (hits.length !== 1) return null;
  const [name, handle] = hits[0];
  return { ...ref, name, handle, file: null, rel: (dirRel ? dirRel + '/' : '') + name };
}
// Subtitle file next to a video (same name, .vtt or .srt)
async function findSubtitles(ref) {
  const base = baseName(ref.name);
  if (ref.folderId) {
    const folder = folders.find(f => f.id === ref.folderId);
    const dir = ref.rel.includes('/') ? ref.rel.slice(0, ref.rel.lastIndexOf('/') + 1) : '';
    const hit = folder?.files.find(f => f.rel === dir + base + '.vtt') || folder?.files.find(f => f.rel === dir + base + '.srt');
    if (hit) return hit.path ? { name: hit.name, path: hit.path } : hit;
  }
  if (ref.path && native) {
    for (const e of ['vtt', 'srt']) {
      const path = ref.path.replace(/\.[^./]+$/, '.' + e);
      if (await nativeCall('stat', { path }).catch(() => null)) return { name: path.split('/').pop(), path };
    }
  }
  return null;
}

async function loadInto(tab, ref) {
  const kind = kindOf(ref.name), e = extOf(ref.name);
  tab.el.innerHTML = '<div class="loading">Opening…</div>';
  tab.view?.dispose?.();
  tab.view = null;
  tab.findBar = null;
  tab.findAdapter = null;
  if (kind === 'csv' && SQLITE.has(e)) {
    const db = Sqlite.read(await readBytes(ref));
    if (!db.tables.length) throw new Error('This database has no tables.');
    CsvView(tab, { sheets: [...db.tables.map(t => ({ name: t.name, headers: t.headers, rows: t.rows })),
      { name: 'Schema', headers: ['Type', 'Name', 'Table', 'SQL'], rows: db.schema }], format: 'xlsx' });
    tab.converted = true; // read-only: saving makes an .xlsx copy
    const cut = db.tables.filter(t => t.truncated);
    toast(cut.length ? `Showing the first ${cut[0].rows.length.toLocaleString()} rows of ${cut.map(t => t.name).join(', ')}` : 'SQLite databases open read-only. Saving makes an Excel copy.', 4500);
  } else if (kind === 'csv') {
    if (e === 'xlsx') CsvView(tab, { sheets: (await Xlsx.read(await readBytes(ref), { formulas: true })).map(s => ({ ...sheetFromRows(s.name, s.rows), cached: s.cached })), format: 'xlsx' });
    else CsvView(tab, { text: await readText(ref), format: e === 'jsonl' || e === 'ndjson' ? 'jsonl' : e === 'tsv' ? 'tsv' : 'csv' });
  } else if (kind === 'json') JsonView(tab, await readText(ref));
  else if (kind === 'text') TextView(tab, await readText(ref));
  else if (kind === 'pdf') await PdfView(tab, await readBytes(ref));
  else if (kind === 'slides') SlidesView(tab, await Slides.read(await readBytes(ref)));
  else if (kind === 'archive') ArchiveView(tab, await Archive.read(await readBytes(ref), ref.name));
  else if (kind === 'media') {
    const type = mediaType(ref.name);
    const subs = type === 'video' ? await findSubtitles(ref) : null;
    MediaView(tab, { src: await mediaSrc(ref), type, revoke: !native && !ref.url, subs, posKey: refKey(ref) || `${ref.name}` });
  } else if (kind === 'doc') {
    let bytes;
    if (e === 'docx') bytes = await readBytes(ref);
    else if (native) { bytes = await readBytes(ref, 'docx'); tab.converted = true; }
    else throw new Error(`.${e} files open in the desktop app. In a browser, save the file as .docx first.`);
    DocView(tab, await Docx.toHTML(bytes));
    if (tab.converted) toast(`Converted ${ref.name} for editing. Saving will create a .docx copy.`, 4000);
  }
  await trackFile(tab);
}
// Reads a tab's file the first time it's needed. Returns a promise that settles once the tab is loaded.
function ensureLoaded(tab) {
  if (tab?.pending) {
    tab.pending = false;
    tab.loading = (async () => {
      await sleep(16); // let the tab bar and "Opening…" paint before the heavy work
      try {
        try { await loadInto(tab, tab.ref); }
        catch (err) { // renamed while the app was closed? (the last session remembers size, time and inode)
          const moved = tab.finfo && (await statInfo(tab.ref))?.missing && await locateRef(tab.ref, tab.finfo);
          if (!moved) throw err;
          const old = tab.ref.name;
          await applyRename(tab, moved);
          await loadInto(tab, tab.ref);
          toast(`${old} was renamed to ${moved.name}`, 4000);
        }
        addRecent(tab.ref);
      } catch (err) {
        console.error(err);
        tab.view = null;
        tab.el.innerHTML = `<div class="err"><b>Couldn't open ${esc(tab.ref.name)}</b>${esc(err.message || err)}</div>`;
      }
      if (tab.closed) tab.view?.dispose?.();
      else if (tab === active) tab.view?.onShow?.();
      tab.loading = null;
    })();
  }
  return tab?.loading || Promise.resolve();
}
// defer: add the tab in the background and read the file only when it's first shown
async function openRef(ref, { background = false, defer = false, after = null } = {}) {
  const key = refKey(ref);
  const existing = key && tabs.find(t => t.key === key);
  if (existing) { if (!background && !defer) activate(existing); if (!defer) await ensureLoaded(existing); return existing; }
  if (!kindOf(ref.name)) { toast(`Can't open ${ref.name}: this file type isn't supported.`); return null; }
  const tab = addTab(kindOf(ref.name), ref.name, { ref, key, background: background || defer, pending: true, after });
  if (!defer) await ensureLoaded(tab);
  scheduleSave();
  return tab;
}
// Several files: the first opens right away, the others wait in their tabs until clicked
async function openRefs(refs) {
  let first = null, last = null;
  for (const r of refs) {
    const t = await openRef(r, { defer: !!first, after: last });
    if (t) { first ||= t; last = t; }
  }
  return first;
}
async function reloadTab(tab) {
  if (!tab.ref) return;
  if (tab.pending || tab.loading) return ensureLoaded(tab);
  if (tab.dirty && !confirm(`Reload “${tab.name}” from ${tab.ref.google ? 'Google' : 'disk'}? Your unsaved changes will be lost.`)) return;
  if (tab.ref.google) tab.ref = { ...tab.ref, file: null }; // download the latest version
  try { await loadInto(tab, tab.ref); setDirty(tab, false); toast(`Reloaded ${tab.name}`); }
  catch (e) { toast(`Couldn't reload: ${e.message}`, 5000); }
}

// ---------------------------------------------------------------- saving
async function writeHandle(h, blob) {
  if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted'
      && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    throw Object.assign(new Error('Permission to save was denied'), { name: 'NotAllowedError' });
  }
  const w = await h.createWritable();
  await w.write(blob);
  await w.close();
}
// Returns { name, path?, handle?, downloaded? } or null when cancelled.
async function writeOut(out, { tab = null, saveAs = true } = {}) {
  const blob = out.data instanceof Blob ? out.data : new Blob([out.data], { type: out.mime });
  if (native) {
    const isText = typeof out.data === 'string';
    return nativeCall('save', {
      path: !saveAs && tab?.ref?.path ? tab.ref.path : null, name: out.name,
      content: isText ? out.data : await blobToBase64(blob), encoding: isText ? 'text' : 'base64',
      backup: settings.backups,
    });
  }
  // extension: a local file (file://…) is saved in place through the desktop app's helper
  const localPath = Host.ext && !saveAs && !tab?.ref?.handle && pathOfURL(tab?.ref?.url);
  if (localPath) {
    const res = await extWrite(localPath, blob).catch(e => { toast(`Couldn't save in place (${e.message}). Choose where to save it.`, 5000); return null; });
    if (res) return { name: out.name, url: tab.ref.url, inPlace: true };
  }
  const handle = !saveAs && tab?.ref?.handle;
  if (handle?.createWritable) {
    try { await writeHandle(handle, blob); return { name: handle.name, handle }; }
    catch (e) { if (e.name === 'AbortError') return null; }
  }
  if (window.showSaveFilePicker) {
    try {
      const h = await showSaveFilePicker({ suggestedName: out.name });
      await writeHandle(h, blob);
      return { name: h.name, handle: h };
    } catch (e) { if (e.name === 'AbortError') return null; }
  }
  download(blob, out.name);
  return { name: out.name, downloaded: true };
}
async function saveTab(tab = active, saveAs = false) {
  if (VIEWER) return;
  if (!tab?.view?.serialize) return;
  if (tab.el.contains(document.activeElement)) document.activeElement.blur?.();
  try {
    const out = await tab.view.serialize();
    // a converted file (.doc → .docx, .csv → .xlsx…) can't overwrite the original
    const sameType = !tab.ref || extOf(tab.ref.name) === extOf(out.name);
    const res = await writeOut(out, { tab, saveAs: saveAs || tab.converted || !tab.ref || !sameType });
    if (!res) return;
    tab.converted = false;
    tab.name = res.name;
    if (res.path) { tab.ref = { name: res.name, path: res.path }; tab.key = res.path; addRecent(tab.ref); }
    else if (res.handle) tab.ref = { ...(tab.ref || {}), name: res.name, handle: res.handle, file: null };
    await trackFile(tab);
    setDirty(tab, false);
    renderTabs();
    toast(res.downloaded ? `Downloaded ${res.name}` : `Saved ${res.name}`);
    if (res.path || res.handle) refreshFoldersContaining(res.path);
  } catch (e) { toast(`Couldn't save: ${e.message}`, 5000); }
}
async function exportOut(out) {
  try {
    const res = await writeOut(out);
    if (res) toast(res.downloaded ? `Downloaded ${res.name}` : `Exported ${res.name}`);
  } catch (e) { toast(`Couldn't export: ${e.message}`, 5000); }
}

// ---------------------------------------------------------------- Google accounts
// Public files ("Anyone with the link") need nothing. Private files and Drive upload need an OAuth
// client ID (Settings) and a signed-in Google account. Each host signs in its own way:
//   browser   – Google Identity Services popup (the page must be served over http(s))
//   extension – chrome.identity web auth flow (redirect URI shown in Settings)
//   mac       – the system sign-in sheet, run by the app (iOS-type client ID, remembered in the Keychain)
// Several accounts can be signed in; a private file is tried with each until one can see it.
const G_SCOPE = 'openid email https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';
// Built-in client IDs (made once by the app's developer in the Google Cloud console). With these set,
// users just click "Sign in with Google"; Settings → Advanced can still override them with their own.
const G_BUILTIN = {
  mac: '551962966901-starngv59darf2fvqt6g6u4vv4m6lheb.apps.googleusercontent.com',       // iOS-type client, bundle ID com.pokharel.datadocs
  extension: '551962966901-fb5j8k5h9863pgmgl4n9cng2c5l9qek9.apps.googleusercontent.com', // Web client, redirect URI https://cigokpbknkfmhhhinjnejdabdfefbgeb.chromiumapp.org/
  browser: '551962966901-emmmj1qtbmnd5iv3nt2itr9faug1vb27.apps.googleusercontent.com',   // Web client, JavaScript origin http://localhost:8000 (and any address you host it at)
};
const gClientKey = Host.kind === 'mac' ? 'dd.gClientIdMac' : 'dd.gClientId';
const gOwnClientId = () => localStorage.getItem(gClientKey) || '';
const gClientId = () => gOwnClientId() || G_BUILTIN[Host.kind] || '';
const gSignInHost = () => Host.kind === 'mac' || (Host.kind === 'extension' && !!window.chrome?.identity)
  || (Host.kind === 'browser' && /^https?:$/.test(location.protocol));
const canUploadToGoogle = () => !!gClientId() && gSignInHost();
const gAccounts = () => { try { return JSON.parse(localStorage.getItem('dd.gAccounts') || '[]'); } catch { return []; } };
const gSaveAccounts = list => localStorage.setItem('dd.gAccounts', JSON.stringify([...new Set(list)]));
const gTokens = {}; // email → { token, expiry }
let gScript = null;
function loadGoogleScript() {
  gScript ||= new Promise((res, rej) => {
    const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', onload: res, onerror: () => { gScript = null; rej(new Error('Could not load Google sign-in (offline?)')); } });
    document.head.append(s);
  });
  return gScript;
}
// fetch that also works in the Mac app, whose file:// page can't call Google's APIs itself
async function gFetch(url, token, { method = 'GET', body = null, headers = {} } = {}) {
  headers = { ...headers, Authorization: 'Bearer ' + token };
  if (Host.kind !== 'mac') return fetch(url, { method, headers, body });
  let data = null;
  if (body) {
    const req = new Request('https://x.invalid/', { method: 'POST', body });
    if (req.headers.get('content-type')) headers['Content-Type'] = req.headers.get('content-type');
    data = await blobToBase64(new Blob([await req.arrayBuffer()]));
  }
  const r = await nativeCall('googleRequest', { url, method, headers, body: data });
  return new Response(base64ToBytes(r.data), { status: r.status, headers: { 'Content-Type': r.type || '' } });
}
const gError = (r, fallback) => r.json().catch(() => ({})).then(j => new Error(j.error?.message || j.error_description || fallback || `Google answered ${r.status}`));
// → { token, email }. email = null signs in a new account (account chooser).
async function gSignIn(email = null) {
  const clientId = gClientId();
  if (!clientId) throw new Error('Set up Google sign-in first: Settings → Google Docs & Sheets.');
  if (!gSignInHost()) throw new Error(Host.kind === 'browser'
    ? 'Google sign-in needs the page served over http(s): cd web && python3 -m http.server 8000, then open http://localhost:8000.'
    : `Google sign-in isn't available in this version of the app.`);
  const cached = email && gTokens[email];
  if (cached && Date.now() < cached.expiry) return { token: cached.token, email };
  let token, expiresIn, who = email;
  if (Host.kind === 'mac') {
    const r = await nativeCall('googleToken', { clientId, scope: G_SCOPE, email: email || '' });
    ({ token, expiresIn } = r); who = r.email;
  } else if (Host.kind === 'extension') {
    const auth = async (interactive, prompt) => {
      const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      Object.entries({ client_id: clientId, response_type: 'token', redirect_uri: chrome.identity.getRedirectURL(), scope: G_SCOPE, prompt,
        ...(email ? { login_hint: email } : {}) }).forEach(([k, v]) => v && u.searchParams.set(k, v));
      const back = new URLSearchParams(new URL(await chrome.identity.launchWebAuthFlow({ url: u.href, interactive })).hash.slice(1));
      if (back.get('error')) throw new Error(back.get('error'));
      return back;
    };
    // a known account usually signs in without showing anything
    const back = email ? await auth(false, 'none').catch(() => auth(true, '')) : await auth(true, 'select_account');
    token = back.get('access_token'); expiresIn = +back.get('expires_in') || 3600;
  } else {
    await loadGoogleScript();
    const r = await new Promise((resolve, reject) => {
      google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: G_SCOPE, hint: email || undefined, prompt: email ? '' : 'select_account',
        callback: r => r.error ? reject(new Error(r.error_description || r.error)) : resolve(r),
        error_callback: e => reject(new Error(e.type === 'popup_failed_to_open' ? 'The sign-in window was blocked. Allow pop-ups for this page and try again.' : e.message || e.type || 'Sign-in cancelled')),
      }).requestAccessToken();
    });
    token = r.access_token; expiresIn = +r.expires_in || 3600;
  }
  if (!who) {
    const r = await gFetch('https://www.googleapis.com/oauth2/v3/userinfo', token);
    who = r.ok ? (await r.json()).email : null;
  }
  who ||= 'Google account';
  gTokens[who] = { token, expiry: Date.now() + (expiresIn - 60) * 1000 };
  gSaveAccounts([...gAccounts(), who]);
  return { token, email: who };
}
async function gSignOut(email) {
  delete gTokens[email];
  gSaveAccounts(gAccounts().filter(a => a !== email));
  if (Host.kind === 'mac') await nativeCall('googleSignOut', { email }).catch(() => {});
}
// token for uploads: the first signed-in account, or sign one in
const googleToken = async () => (await gSignIn(gAccounts()[0] || null)).token;
// font: the font the pasted text should carry. Without one the copy inherits the app's UI font and theme
// colours, which Google Docs doesn't have and swaps for something else.
function copyRich(html, text, font = null) {
  const holder = document.createElement('div');
  holder.contentEditable = 'true';
  holder.innerHTML = html;
  Object.assign(holder.style, { position: 'fixed', left: '-10000px', top: '0', opacity: '0' });
  if (font) Object.assign(holder.style, { fontFamily: font, fontSize: '12pt', lineHeight: '1.5', color: '#1b2530', background: '#fff' });
  document.body.append(holder);
  const sel = getSelection(), saved = sel.rangeCount ? sel.getRangeAt(0) : null;
  const range = document.createRange();
  range.selectNodeContents(holder);
  sel.removeAllRanges(); sel.addRange(range);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* fall through */ }
  holder.remove();
  sel.removeAllRanges();
  if (saved) sel.addRange(saved);
  if (!ok && navigator.clipboard?.write && window.ClipboardItem) {
    navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }),
    })]).catch(() => {});
    ok = true;
  }
  return ok;
}
// kind: 'sheet' | 'doc'. Must be called directly from a click so the copy and the new window are allowed.
function sendToGoogle(kind, { name, html, text, file }) {
  const what = kind === 'sheet' ? 'Google Sheet' : 'Google Doc';
  if (canUploadToGoogle()) {
    (async () => {
      try {
        toast('Uploading to Google Drive…', 10000);
        const token = await googleToken();
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify({
          name, mimeType: kind === 'sheet' ? 'application/vnd.google-apps.spreadsheet' : 'application/vnd.google-apps.document',
        })], { type: 'application/json' }));
        form.append('file', file);
        const r = await gFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', token, { method: 'POST', body: form });
        if (!r.ok) throw await gError(r);
        openExternal((await r.json()).webViewLink);
        toast(`Created ${what} “${name}”`, 4000);
      } catch (e) { toast(`Google upload failed: ${e.message}`, 6000); }
    })();
    return;
  }
  if (!copyRich(html, text, kind === 'sheet' ? 'Arial, sans-serif' : 'Georgia, serif')) return toast(`Couldn't copy to the clipboard. Export the file and upload it to Google Drive instead.`, 6000);
  openExternal(kind === 'sheet' ? 'https://docs.google.com/spreadsheets/create' : 'https://docs.google.com/document/create');
  toast(`Copied. Press ${MOD}V in the new ${what} to paste it in.`, 7000);
}

// ---------------------------------------------------------------- importing Google Docs & Sheets from a link
// A Sheet comes in as .xlsx (every tab), a Doc as .docx (headings, lists, tables, images).
// Files shared as "Anyone with the link" download directly (in the extension, also private ones the Chrome
// profile's Google account can see); others go through the Drive API when an OAuth client ID is set in Settings.
function googleLink(text) {
  const m = /^https?:\/\/docs\.google\.com\/(spreadsheets|document)\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(String(text || '').trim());
  return m && { kind: m[1] === 'spreadsheets' ? 'sheet' : 'doc', id: m[2] };
}
const GOOGLE_EXPORT = {
  sheet: { ext: 'xlsx', what: 'Google Sheet', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  doc: { ext: 'docx', what: 'Google Doc', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
};
// sites a Google export goes through; the extension needs them to send Chrome's Google sign-in along
const GOOGLE_ORIGINS = ['https://docs.google.com/*', 'https://*.googleusercontent.com/*'];
const googleAccessGranted = () => Host.ext ? chrome.permissions.contains({ origins: GOOGLE_ORIGINS }).catch(() => false) : Promise.resolve(false);
const googleExportURL = g => `https://docs.google.com/${g.kind === 'sheet' ? 'spreadsheets' : 'document'}/d/${g.id}/export?format=${GOOGLE_EXPORT[g.kind].ext}`;
function dispositionName(h) {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(h || '');
  if (star) { try { return decodeURIComponent(star[1].trim()); } catch { /* fall through */ } }
  return /filename="([^"]+)"/i.exec(h || '')?.[1] || null;
}
// → { blob, name }
async function fetchGoogle(g) {
  const { ext, what, mime } = GOOGLE_EXPORT[g.kind];
  const url = googleExportURL(g);
  const isFile = (type, size) => size > 0 && !/text\/html/i.test(type || '');
  let res = null, failure = null;
  try {
    if (Host.kind === 'mac') {
      // the Mac app's page is file://, which Google's download doesn't allow, so the app downloads it
      const r = await nativeCall('download', { url });
      const bytes = base64ToBytes(r.data);
      if (isFile(r.type, bytes.length)) res = { blob: new Blob([bytes], { type: mime }), name: dispositionName(r.disposition) || r.name };
    } else {
      // with its Google site access granted, the extension downloads as the Google account signed in to
      // Chrome (private files work without OAuth); otherwise only publicly shared files come through
      const r = await fetch(url, { credentials: await googleAccessGranted() ? 'include' : 'omit' });
      if (r.ok) {
        const blob = await r.blob();
        if (isFile(r.headers.get('content-type'), blob.size)) res = { blob: new Blob([blob], { type: mime }), name: dispositionName(r.headers.get('content-disposition')) };
      } else failure = `Google answered ${r.status}`;
    }
  } catch (e) { failure = e.message; }
  if (!res && canUploadToGoogle()) res = await fetchGooglePrivate(g);
  if (!res) {
    if (location.protocol === 'file:' && Host.kind !== 'mac') throw new Error(`Google doesn't allow downloads into a page opened from a file. Serve the app instead: cd web && python3 -m http.server 8000.`);
    throw new Error(`This ${what} is private${failure ? ` (${failure})` : ''}. Either share it as “Anyone with the link” (Google: Share → General access), or `
      + (gClientId() ? 'sign in with an account that can see it (Settings → Google).' : 'set up Google sign-in once in Settings → Google Docs & Sheets.'));
  }
  let name = (res.name || what).replace(/[\\/:*?"<>|]/g, '-');
  if (!name.toLowerCase().endsWith('.' + ext)) name += '.' + ext;
  return { blob: res.blob, name, account: res.account || null };
}
// Private file through the Drive API: the account that opened it last, then every other signed-in
// account, then (if none can see it) an offer to sign in with another one. → { blob, name, account }
async function fetchGooglePrivate(g) {
  const { what, mime } = GOOGLE_EXPORT[g.kind];
  const known = gAccounts();
  const order = [...new Set([g.account, ...known].filter(a => a && known.includes(a)))];
  const tryAccount = async email => {
    const { token, email: who } = await gSignIn(email);
    const meta = await gFetch(`https://www.googleapis.com/drive/v3/files/${g.id}?fields=name&supportsAllDrives=true`, token);
    if (meta.status === 404 || meta.status === 403) return null;
    if (!meta.ok) throw await gError(meta);
    const r = await gFetch(`https://www.googleapis.com/drive/v3/files/${g.id}/export?mimeType=${encodeURIComponent(mime)}`, token);
    if (!r.ok) throw await gError(r);
    return { blob: new Blob([await r.blob()], { type: mime }), name: (await meta.json()).name, account: who };
  };
  for (const email of order) {
    const res = await tryAccount(email).catch(e => { if (order.length === 1) throw e; return null; });
    if (res) return res;
  }
  // Chrome suppresses confirm() in a background tab
  if (order.length && document.visibilityState !== 'visible') throw new Error(`None of your signed-in Google accounts can see it.`);
  if (order.length && !confirm(`None of your signed-in Google accounts (${order.join(', ')}) can see this ${what}.\n\nSign in with another Google account?`)) {
    throw new Error(`Your Google accounts can't see it. Ask the owner to share it with you.`);
  }
  const res = await tryAccount(null);
  if (!res) throw new Error(`That Google account can't see this ${what} either. Ask the owner to share it with you.`);
  return res;
}
async function openGoogleLink(text) {
  const g = googleLink(text);
  if (!g) return false;
  const existing = tabs.find(t => t.key === googleExportURL(g));
  if (existing) { activate(existing); return true; }
  toast(`Downloading the ${GOOGLE_EXPORT[g.kind].what}…`, 15000);
  try {
    const { blob, name, account } = await fetchGoogle(g);
    toast(`Opened ${name}${account ? ` (${account})` : ''}`, 2500);
    await openRef({ name, url: googleExportURL(g), google: { ...g, account }, file: new File([blob], name, { type: blob.type }) });
  } catch (e) {
    // the extension can retry with Chrome's Google sign-in once its Google site access is allowed
    if (Host.ext && typeof askGoogleAccess === 'function' && !await googleAccessGranted()) askGoogleAccess(text, g);
    else toast(`Couldn't open the ${GOOGLE_EXPORT[g.kind].what}: ${e.message}`, 9000);
  }
  return true;
}
// Pasting a Google Docs / Sheets link anywhere outside a text field opens it
document.addEventListener('paste', e => {
  if ((active && active.kind !== 'home') || isTyping(e.target) || isTyping(document.activeElement)) return;
  const text = e.clipboardData?.getData('text/plain') || '';
  if (!googleLink(text)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  openGoogleLink(text);
}, true);

// ---------------------------------------------------------------- new blank files
function newFile(kind) {
  if (VIEWER) return;
  const n = tabs.filter(t => t.kind === kind).length + 1;
  if (kind === 'csv') { const t = addTab('csv', `Untitled ${n}.csv`); CsvView(t, { sheets: [sheetFromRows('Sheet1', [['Column 1', 'Column 2', 'Column 3'], ...Array.from({ length: 5 }, () => ['', '', ''])])], format: 'csv' }); }
  else if (kind === 'xlsx') { const t = addTab('csv', `Untitled ${n}.xlsx`); CsvView(t, { sheets: [sheetFromRows('Sheet1', [['Column 1', 'Column 2', 'Column 3'], ...Array.from({ length: 5 }, () => ['', '', ''])])], format: 'xlsx' }); }
  else if (kind === 'doc') { const t = addTab('doc', `Untitled ${n}.docx`); DocView(t, '<h1>Untitled document</h1><p><br></p>'); setTimeout(() => { const p = t.el.querySelector('.page'); p.focus(); const r = document.createRange(); r.selectNodeContents(p.firstChild); getSelection().removeAllRanges(); getSelection().addRange(r); }); }
  else if (kind === 'json') { const t = addTab('json', `Untitled ${n}.json`); JsonView(t, '[\n  { "name": "", "value": 0 }\n]\n'); }
  else if (kind === 'md') { const t = addTab('text', `Untitled ${n}.md`); TextView(t, '# Title\n\nWrite here.\n'); }
  else if (kind === 'text') { const t = addTab('text', `Untitled ${n}.txt`); TextView(t, ''); t.el.querySelector('textarea').focus(); }
}
// starter content for "New file" in a folder
async function templateFor(name) {
  switch (extOf(name)) {
    case 'csv': return 'Column 1,Column 2,Column 3\n';
    case 'tsv': return 'Column 1\tColumn 2\tColumn 3\n';
    case 'json': return '{}\n';
    case 'md': return `# ${baseName(name)}\n`;
    case 'docx': { const d = document.createElement('div'); d.innerHTML = `<h1>${esc(baseName(name))}</h1>`; return Docx.fromHTML(d); }
    case 'xlsx': return Xlsx.write([{ name: 'Sheet1', headers: ['Column 1', 'Column 2', 'Column 3'], rows: [] }]);
    default: return '';
  }
}

// ---------------------------------------------------------------- home / new tab page
// Recent and pinned files: [{ name, path | handle | file | url, time, pinned }]. Kept in IndexedDB so
// browser file handles survive a restart; the desktop apps reopen by path.
let recentItems = null;
const RECENT_MAX = 60, RECENT_FILE_MAX = 15e6;
async function loadRecent() {
  if (recentItems) return recentItems;
  let list = await Store.get('recent').catch(() => null);
  if (!Array.isArray(list)) { // older versions kept desktop paths in localStorage
    try { list = JSON.parse(localStorage.getItem('dd.recent') || '[]').map(r => ({ ...r, time: 0 })); } catch { list = []; }
  }
  return recentItems ||= list.filter(r => r && r.name);
}
const saveRecent = () => Store.set('recent', recentItems);
function recordable(ref) {
  if (!ref || ref.google) return null;
  if (ref.path && native) return { name: ref.name, path: ref.path };
  if (ref.handle) return { name: ref.name, handle: ref.handle };
  if (ref.url && /^https?:/.test(ref.url) && !Host.ext) return { name: ref.name, url: ref.url };
  if (ref.file && !ref.folderId && !ref.archive && ref.file.size < RECENT_FILE_MAX) return { name: ref.name, file: ref.file };
  return null;
}
async function sameEntry(a, b) {
  if (a.path || b.path) return a.path === b.path;
  if (a.url || b.url) return a.url === b.url;
  if (a.handle && b.handle) { try { return await a.handle.isSameEntry(b.handle); } catch { return false; } }
  if (a.file && b.file) return a.name === b.name && a.file.size === b.file.size;
  return false;
}
async function findRecent(ref) {
  for (const r of await loadRecent()) if (r.name === ref.name && await sameEntry(r, ref)) return r;
  return null;
}
async function addRecent(ref) {
  const item = recordable(ref);
  if (!item) return;
  const list = await loadRecent();
  const old = await findRecent(item);
  if (old) list.splice(list.indexOf(old), 1);
  list.unshift({ ...item, time: Date.now(), pinned: old?.pinned || false });
  // keep every pin; trim the unpinned tail
  let unpinned = 0;
  recentItems = list.filter(r => r.pinned || ++unpinned <= RECENT_MAX);
  await saveRecent();
  refreshHome();
}
async function renameRecent(prev, next) {
  const list = await loadRecent();
  let hit = false;
  for (const r of list) {
    if (r.name !== prev.name || !(await sameEntry(r, prev))) continue;
    r.name = next.name;
    if (next.path) r.path = next.path;
    if (next.handle) r.handle = next.handle;
    hit = true;
  }
  if (hit) { await saveRecent(); refreshHome(); }
}
async function togglePin(ref, on) {
  const item = recordable(ref);
  if (!item) return toast('Only files saved on this computer can be pinned');
  const list = await loadRecent();
  const old = await findRecent(item);
  if (old) old.pinned = on ?? !old.pinned;
  else list.unshift({ ...item, time: Date.now(), pinned: on ?? true });
  await saveRecent();
  refreshHome();
  toast((old ? old.pinned : true) ? `Pinned ${ref.name} to the New tab page` : `Unpinned ${ref.name}`);
}
async function openRecent(r) {
  const ref = Object.fromEntries(Object.entries(r).filter(([k, v]) => v != null && !['time', 'pinned'].includes(k)));
  if (ref.handle?.queryPermission && (await ref.handle.queryPermission({ mode: 'readwrite' })) !== 'granted'
      && (await ref.handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
  if (ref.path && native && !(await nativeCall('stat', { path: ref.path }).catch(() => null))) {
    return toast(`${ref.name} isn't at ${ref.path} any more. It may have been moved or deleted.`, 5000);
  }
  return openRef(ref);
}
function timeAgo(t) {
  if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = new Date(t), days = Math.floor(s / 86400);
  if (days < 2) return 'yesterday';
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(days > 300 ? { year: 'numeric' } : {}) });
}
const whereOf = r => r.path ? r.path.replace(/\/[^/]*$/, '').replace(/^\/Users\/[^/]+/, '~')
  : r.url ? r.url.replace(/^https?:\/\//, '').replace(/\/[^/]*$/, '') : r.handle ? 'This browser' : 'Saved copy';
const RECENT_KINDS = [['all', 'All'], ['doc', 'Documents'], ['csv', 'Sheets'], ['pdf', 'PDFs'], ['slides', 'Slides'], ['archive', 'Archives'], ['media', 'Media'], ['text', 'Text & data']];
const recentKindOf = name => { const k = kindOf(name); return k === 'json' ? 'text' : k === 'media' && extOf(name) === 'pdf' ? 'pdf' : k || 'text'; };
const homeFilter = { kind: 'all', q: '' };
function refreshHome() {
  for (const t of tabs) if (t.kind === 'home') t.renderRecent?.();
}
async function renderRecentInto(box) {
  const list = await loadRecent();
  const q = homeFilter.q.toLowerCase();
  const match = r => (homeFilter.kind === 'all' || recentKindOf(r.name) === homeFilter.kind)
    && (!q || r.name.toLowerCase().includes(q) || (r.path || r.url || '').toLowerCase().includes(q));
  const row = r => {
    const i = list.indexOf(r), ext = (extOf(r.name) || 'txt').slice(0, 4);
    return `<li class="k-${kindOf(r.name) || 'text'}"><button class="open" data-ri="${i}" title="${esc(r.path || r.url || r.name)}"><i class="mini">${esc(ext)}</i><span class="nm">${esc(r.name)}</span><span class="pth">${esc(whereOf(r))}</span><span class="when">${esc(timeAgo(r.time))}</span></button>`
      + `<button class="pin${r.pinned ? ' on' : ''}" data-pin="${i}" title="${r.pinned ? 'Unpin' : 'Pin to this page'}" aria-label="${r.pinned ? 'Unpin' : 'Pin'}">★</button>`
      + `<button class="rm" data-forget="${i}" title="Remove from this list" aria-label="Remove">×</button></li>`;
  };
  const pins = list.filter(r => r.pinned);
  const rest = list.filter(r => !r.pinned && match(r));
  const kinds = new Set(list.map(r => recentKindOf(r.name)));
  box.innerHTML = !list.length ? '' : `
    ${pins.length ? `<h2>Pinned</h2><div class="pins">${pins.map(r => `<button class="pin-card k-${kindOf(r.name) || 'text'}" data-ri="${list.indexOf(r)}" title="${esc(r.path || r.url || r.name)}"><i class="mini">${esc((extOf(r.name) || 'txt').slice(0, 4))}</i><b>${esc(r.name)}</b><span>${esc(whereOf(r))}</span><i class="x" data-pin="${list.indexOf(r)}" title="Unpin">×</i></button>`).join('')}</div>` : ''}
    ${list.length > pins.length ? `<div class="recent-head"><h2>Recent</h2>
      <div class="kind-chips">${RECENT_KINDS.filter(([k]) => k === 'all' || kinds.has(k)).map(([k, l]) => `<button data-kind="${k}" class="${homeFilter.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <input type="search" class="recent-q" placeholder="Filter recent files" value="${esc(homeFilter.q)}" aria-label="Filter recent files">
    </div>
    ${rest.length ? `<ul class="recent">${rest.slice(0, 30).map(row).join('')}</ul>` : '<p class="muted none">No recent files match.</p>'}
    <div class="recent-foot"><button class="link" data-a="clearrecent">Clear recent files</button></div>` : ''}`;
}
// shared by the app's and the extension's New tab pages
function homeHero(text, actions) {
  return `<header class="hero">
    <img class="hero-icon" src="icon.svg" alt="">
    <div class="hero-text">
      <h1 class="wordmark">Docs <span class="amp">&amp;</span> Data</h1>
      <div class="tagline">Docs · Sheets · JSON · Media</div>
      <p>${text}</p>
      <div class="hero-actions">${actions}<span class="kbd-hint"><kbd>${MOD}K</kbd> finds any command</span></div>
    </div>
  </header>`;
}
function recentList(items, pathOf) {
  if (!items.length) return '';
  return `<h2>Recent links</h2><ul class="recent">${items.map((r, i) => {
    const ext = (extOf(r.name) || 'txt').slice(0, 4);
    return `<li><button data-recent="${i}" class="k-${kindOf(r.name) || 'text'}"><i class="mini">${esc(ext)}</i><span class="nm">${esc(r.name)}</span><span class="pth">${esc(pathOf(r) || '')}</span></button></li>`;
  }).join('')}</ul>`;
}
function newHomeTab() {
  const existing = tabs.find(t => t.kind === 'home');
  if (existing) { activate(existing); return existing; }
  const tab = addTab('home', 'New tab');
  const GRID = '<svg viewBox="0 0 24 24" aria-hidden="true">' + [3, 10, 17].flatMap(x => [3, 10, 17].map(y => `<rect x="${x}" y="${y}" width="5.5" height="5.5" rx="1.3"/>`)).join('') + '</svg>';
  const LINES = '<svg viewBox="0 0 24 24" aria-hidden="true">' + [[5, 16], [10, 13], [15, 16], [20, 10]].map(([y, w]) => `<rect x="4" y="${y - 1.6}" width="${w}" height="3.2" rx="1.6"/>`).join('') + '</svg>';
  const tile = (kind, type, glyph, title, sub, style = '') =>
    `<button class="k-${kind}" data-new="${type}"${style ? ` style="${style}"` : ''}><i class="ico">${glyph}</i><b>${title}</b><span class="sub">${sub}</span></button>`;
  tab.el.innerHTML = `<div class="body"><div class="home">
    ${homeHero('Create a file, open files and whole folders, or drop them anywhere in this window.', `
      <button class="primary" data-a="files">Open files…</button>
      <button data-a="folder">Open folder…</button>`)}
    <h2>Create</h2>
    <div class="create">
      ${tile('doc', 'doc', LINES, 'Document', 'Rich text, saves as Word')}
      ${tile('csv', 'csv', GRID, 'Spreadsheet', 'CSV table')}
      ${tile('csv', 'xlsx', 'X', 'Excel workbook', 'Several sheets in one file', '--tile:#0b5c47')}
      ${tile('json', 'json', '{ }', 'JSON', 'Edit, check and query data')}
      ${tile('text', 'md', '#', 'Markdown', 'Notes with live preview', '--tile:#3d4b5a')}
      ${tile('text', 'text', 'Aa', 'Plain text', 'Notes, logs, anything')}
    </div>
    <h2>Import from Google</h2>
    <form class="url-row k-google" data-a="glink">
      <i class="ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></i>
      <input type="url" placeholder="Paste a Google Docs or Google Sheets link" aria-label="Google Docs or Sheets link" required>
      <button class="primary">Import</button>
    </form>
    <h2>Play a video</h2>
    <form class="url-row k-media" data-a="url">
      <i class="ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg></i>
      <input type="url" placeholder="Paste a YouTube, Vimeo or .mp4 / .webm link" aria-label="Video link" required>
      <button type="button" data-a="video">Choose file…</button>
      <button class="primary">Play</button>
    </form>
    <div class="recent-box"></div>
    <h2>Tools</h2>
    <div class="tools">
      <button data-tool="merge"><b>Combine PDFs</b><span>Join PDFs and pictures into one file</span></button>
      <button data-tool="pics"><b>Pictures to PDF</b><span>Scans, photos, screenshots</span></button>
      <button data-tool="compare"><b>Compare two files</b><span>Side-by-side differences</span></button>
      <button data-tool="search"><b>Search inside files</b><span>Every file in your open folders</span></button>
    </div>
    <div class="drop-note">Opens spreadsheets (.csv .tsv .xlsx .jsonl), documents (.docx${native ? ' .doc .rtf .odt' : ''}), .json, Markdown, HTML, XML, YAML, text, PDF, video, audio, images and archives (.zip .tar.gz)</div>
  </div></div>`;
  tab.el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.new) newFile(b.dataset.new);
    else if (b.dataset.a === 'files') pickFiles();
    else if (b.dataset.a === 'folder') pickFolder();
    else if (b.dataset.a === 'video') pickFiles('media');
    else if (b.dataset.tool) homeTool(b.dataset.tool);
  });
  const box = tab.el.querySelector('.recent-box');
  tab.renderRecent = () => renderRecentInto(box);
  box.addEventListener('click', async e => {
    const pin = e.target.closest('[data-pin]'), rm = e.target.closest('[data-forget]'), open = e.target.closest('[data-ri]');
    const chip = e.target.closest('[data-kind]');
    const list = await loadRecent();
    if (pin) { e.stopPropagation(); list[+pin.dataset.pin].pinned = !list[+pin.dataset.pin].pinned; await saveRecent(); refreshHome(); }
    else if (rm) { list.splice(+rm.dataset.forget, 1); await saveRecent(); refreshHome(); }
    else if (chip) { homeFilter.kind = chip.dataset.kind; refreshHome(); }
    else if (e.target.closest('[data-a=clearrecent]')) {
      if (!confirm('Clear the list of recent files? Pinned files stay.')) return;
      recentItems = list.filter(r => r.pinned); await saveRecent(); refreshHome();
    } else if (open) openRecent(list[+open.dataset.ri]).catch(err => toast(`Couldn't open: ${err.message}`, 5000));
  });
  box.addEventListener('input', debounce(e => {
    if (!e.target.matches('.recent-q')) return;
    homeFilter.q = e.target.value;
    renderRecentInto(box).then(() => { const i = box.querySelector('.recent-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); });
  }, 150));
  tab.renderRecent();
  tab.el.querySelector('[data-a=url]').addEventListener('submit', e => {
    e.preventDefault();
    const v = e.target.querySelector('input').value;
    if (googleLink(v)) openGoogleLink(v); else openVideoURL(v);
  });
  tab.el.querySelector('[data-a=glink]').addEventListener('submit', e => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    if (!googleLink(input.value)) return toast('Paste a link to a Google Doc (docs.google.com/document/…) or Sheet (docs.google.com/spreadsheets/…)', 5000);
    openGoogleLink(input.value).then(() => { input.value = ''; });
  });
  tab.view = { onShow: () => tab.renderRecent() };
  if (Host.ext) extHomeExtras(tab); // link box, desktop-app status, file access (ext.js)
  return tab;
}

function homeTool(t) {
  if (t === 'merge') return mergeFilesToPdf();
  if (t === 'pics') return mergeFilesToPdf({ pictures: true });
  if (t === 'search') {
    if (!folders.length) { toast('Open a folder first, then search every file in it'); return pickFolder(); }
    if (!searchMode) $('#treeMode').click();
    $('#app').classList.remove('noside'); $('#treeFilter').focus();
  }
  if (t === 'compare') compareFiles();
}
// Pick two files from disk and show their differences
async function compareFiles() {
  const refs = await pickRefs({ multiple: true });
  if (!refs?.length) return;
  if (refs.length !== 2) return toast('Choose exactly two files to compare');
  // one tab holds the comparison; the files themselves don't get tabs (◫ Separate opens them)
  try {
    const [a, b] = await Promise.all(refs.map(sideFromRef));
    compareSides(a, b);
  } catch (e) { toast(e.message, 5000); }
}

// ---------------------------------------------------------------- opening files & folders
async function pickFiles(kind) {
  if (native) return openRefs(await nativeCall('pickFiles', { kind: kind || '' }) || []);
  if (window.showOpenFilePicker && kind !== 'media') {
    try { return openRefs((await showOpenFilePicker({ multiple: true })).map(h => ({ name: h.name, handle: h }))); }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  (kind === 'media' ? $('#videoInput') : $('#fileInput')).click();
}
for (const id of ['#fileInput', '#videoInput']) {
  $(id).onchange = e => { openRefs([...e.target.files].map(f => ({ name: f.name, file: f }))); e.target.value = ''; };
}

const folders = [];
let folderSeq = 0;
const SKIP_DIR = /^(\.|node_modules$|__pycache__$|\.git$)/;
function addFolder({ name, path = null, handle = null, files, quiet = false, open = null }) {
  const same = folders.findIndex(f => (path && f.path === path) || (handle && f.handle === handle));
  const id = same >= 0 ? folders[same].id : 'f' + (++folderSeq); // keep the id so open tabs stay linked
  const supported = files.filter(f => kindOf(f.rel));
  const folder = {
    id, name, path, handle,
    files: supported.map(f => ({ ...f, name: f.rel.split('/').pop(), folderId: id })),
    hidden: files.length - supported.length, open: open || new Set(['']),
  };
  if (same >= 0) folders.splice(same, 1, folder); else folders.push(folder);
  if (!quiet) {
    $('#app').classList.remove('noside');
    toast(`${name}: ${folder.files.length} file${folder.files.length === 1 ? '' : 's'} you can open${folder.hidden ? `, ${folder.hidden} other${folder.hidden === 1 ? '' : 's'} hidden` : ''}`);
  }
  renderTree();
  scheduleSave();
  return folder;
}
async function walkHandle(dir, prefix = '', out = []) {
  for await (const [name, h] of dir.entries()) {
    if (out.length > 20000) break;
    if (h.kind === 'directory') { if (!SKIP_DIR.test(name)) await walkHandle(h, prefix + name + '/', out); }
    else if (!name.startsWith('.')) out.push({ rel: prefix + name, handle: h });
  }
  return out;
}
async function pickFolder() {
  if (native) { const f = await nativeCall('pickFolder'); if (f) addFolder(f); return; }
  if (window.showDirectoryPicker) {
    try {
      const dir = await showDirectoryPicker({ mode: 'readwrite' });
      toast(`Reading ${dir.name}…`);
      addFolder({ name: dir.name, handle: dir, files: await walkHandle(dir) });
      return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  $('#folderInput').click();
}
$('#folderInput').onchange = e => {
  const byRoot = new Map();
  for (const f of e.target.files) {
    const [root, ...rest] = f.webkitRelativePath.split('/');
    if (rest.some(p => SKIP_DIR.test(p))) continue;
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push({ rel: rest.join('/'), file: f });
  }
  byRoot.forEach((files, name) => addFolder({ name, files }));
  e.target.value = '';
};
async function refreshFolder(folder, quiet = true) {
  let files;
  if (folder.needsPermission) return reconnectFolder(folder);
  if (native && folder.path) files = (await nativeCall('listFolder', { path: folder.path }))?.files;
  else if (folder.handle) files = await walkHandle(folder.handle);
  else return toast('Open the folder again to see new files');
  if (files) addFolder({ name: folder.name, path: folder.path, handle: folder.handle, files, quiet, open: folder.open });
}
function refreshFoldersContaining(path) {
  for (const f of folders) if ((path && f.path && path.startsWith(f.path + '/')) || (!path && f.handle)) refreshFolder(f);
}
async function reconnectFolder(folder) {
  try {
    if ((await folder.handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
    folder.needsPermission = false;
    addFolder({ name: folder.name, handle: folder.handle, files: await walkHandle(folder.handle), quiet: true, open: folder.open });
  } catch (e) { toast(`Couldn't reconnect: ${e.message}`); }
}

// ---------------------------------------------------------------- folder actions (new / rename / delete)
async function dirHandleFor(folder, dirRel) {
  let d = folder.handle;
  for (const part of dirRel.split('/').filter(Boolean)) d = await d.getDirectoryHandle(part);
  return d;
}
const parentRel = rel => rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
const canEditFolder = folder => !VIEWER && ((native && folder.path) || (folder.handle && !folder.needsPermission));
async function fsNewFile(folder, dirRel) {
  if (!canEditFolder(folder)) return toast('This folder is read-only here. Open it with “Open folder” in Chrome or Edge, or in the desktop app.', 5000);
  const name = prompt('New file name (for example notes.md, data.csv, report.docx, budget.xlsx):', 'untitled.csv')?.trim();
  if (!name) return;
  if (/[/\\:]/.test(name)) return toast('File names can’t contain / \\ or :');
  const content = await templateFor(name);
  const blob = content instanceof Blob ? content : new Blob([content]);
  try {
    let ref;
    if (native && folder.path) {
      const path = [folder.path, dirRel, name].filter(Boolean).join('/');
      await nativeCall('create', { path, content: await blobToBase64(blob) });
      ref = { name, path };
    } else {
      const dir = await dirHandleFor(folder, dirRel);
      if (await dir.getFileHandle(name).then(() => true, () => false)) throw new Error(`${name} already exists`);
      const h = await dir.getFileHandle(name, { create: true });
      await writeHandle(h, blob);
      ref = { name, handle: h };
    }
    if (dirRel) folder.open.add(dirRel);
    await refreshFolder(folder);
    const f = folders.find(x => x.id === folder.id)?.files.find(x => x.rel === (dirRel ? dirRel + '/' : '') + name);
    openRef(f ? (f.path ? { name: f.name, path: f.path } : f) : ref);
  } catch (e) { toast(`Couldn't create the file: ${e.message}`, 5000); }
}
async function fsRename(folder, file) {
  if (!canEditFolder(folder)) return toast('This folder is read-only here.', 4000);
  let name = prompt('Rename to:', file.name)?.trim();
  if (!name || name === file.name) return;
  if (/[/\\:]/.test(name)) return toast('File names can’t contain / \\ or :');
  const open = tabs.find(t => t.key === (file.path || `${folder.id}:${file.rel}`));
  try {
    const ref = open?.ref || (file.path ? { name: file.name, path: file.path } : file);
    const next = await renameOnDisk(ref, name);
    if (open) await applyRename(open, next);
    else { renameRecent(ref, next); await refreshFolder(folder); }
    toast(`Renamed to ${name}`);
  } catch (e) { toast(`Couldn't rename: ${e.message}`, 5000); }
}
async function fsDelete(folder, file) {
  if (!canEditFolder(folder)) return toast('This folder is read-only here.', 4000);
  const where = native ? 'It will be moved to the Trash.' : 'This can’t be undone.';
  if (!confirm(`Delete “${file.rel}”? ${where}`)) return;
  try {
    if (native && file.path) await nativeCall('trash', { path: file.path });
    else await (await dirHandleFor(folder, parentRel(file.rel))).removeEntry(file.name);
    const open = tabs.find(t => t.key === (file.path || `${folder.id}:${file.rel}`));
    if (open) { open.ref = null; open.key = null; setDirty(open, true); toast(`Deleted. “${open.name}” is still open; save it to keep a copy.`, 5000); }
    else toast(`Deleted ${file.name}`);
    await refreshFolder(folder);
  } catch (e) { toast(`Couldn't delete: ${e.message}`, 5000); }
}

// ---------------------------------------------------------------- sidebar tree & folder search
let treeQuery = '', searchMode = false, search = null; // search = { query, results: [{ file, hits }], running, done }
function buildTree(files) {
  const root = { dirs: new Map(), files: [] };
  files.forEach((f, i) => {
    const parts = f.rel.split('/');
    let n = root, path = '';
    for (const p of parts.slice(0, -1)) {
      path += (path ? '/' : '') + p;
      if (!n.dirs.has(p)) n.dirs.set(p, { path, dirs: new Map(), files: [] });
      n = n.dirs.get(p);
    }
    n.files.push(i);
  });
  return root;
}
function renderTree() {
  const el = $('#tree');
  $('.filter-row').classList.toggle('hide', !folders.length);
  if (!folders.length) {
    el.innerHTML = `<div class="tree-empty">Open a folder to browse its spreadsheets, documents, JSON and videos here.</div>`;
    return;
  }
  if (searchMode && search) return renderSearch();
  const cur = active?.key;
  const fileRow = (folder, i, label) => {
    const f = folder.files[i];
    const isCur = cur && (cur === `${folder.id}:${f.rel}` || (f.path && cur === f.path));
    return `<button class="rowline k-${kindOf(f.name)}${isCur ? ' current' : ''}" data-file="${folder.id}|${i}" title="${esc(f.rel)}"><span class="caret"></span><span class="dot"></span><span class="nm">${esc(label)}</span></button>`;
  };
  const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  const dirHTML = (folder, node) => {
    let h = '';
    for (const [dname, d] of [...node.dirs].sort((a, b) => byName(a[0], b[0]))) {
      const open = folder.open.has(d.path);
      h += `<button class="rowline${open ? ' open' : ''}" data-dir="${folder.id}|${esc(d.path)}"><span class="caret">▶</span><span class="nm">${esc(dname)}</span></button>`;
      if (open) h += `<div class="children">${dirHTML(folder, d)}</div>`;
    }
    for (const i of node.files.sort((a, b) => byName(folder.files[a].name, folder.files[b].name))) h += fileRow(folder, i, folder.files[i].name);
    return h;
  };
  const ql = searchMode ? '' : treeQuery.toLowerCase();
  el.innerHTML = folders.map(folder => {
    const open = folder.open.has('');
    let inner = '';
    if (folder.needsPermission) inner = `<div class="tree-empty">Access to this folder needs to be granted again. <button data-reconnect="${folder.id}">Reconnect</button></div>`;
    else if (ql) {
      const hits = folder.files.map((f, i) => [f, i]).filter(([f]) => f.rel.toLowerCase().includes(ql)).slice(0, 300);
      inner = hits.map(([f, i]) => fileRow(folder, i, f.rel)).join('') || '<div class="tree-empty">No matching files</div>';
    } else if (open) {
      folder.tree ||= buildTree(folder.files);
      inner = dirHTML(folder, folder.tree) || '<div class="tree-empty">No supported files in this folder</div>';
    }
    return `<div class="root">
      <div class="rowline${open || ql ? ' open' : ''}" data-dir="${folder.id}|" title="${esc(folder.path || folder.name)}" role="button" tabindex="0">
        <span class="caret">▶</span><span class="nm">${esc(folder.name)}</span>
        ${canEditFolder(folder) ? `<span class="x" data-newin="${folder.id}|" title="New file" role="button">＋</span>` : ''}
        ${folder.path || folder.handle ? `<span class="x" data-refresh="${folder.id}" title="Reload folder" role="button">↻</span>` : ''}
        <span class="x" data-rm="${folder.id}" title="Remove from sidebar" role="button">✕</span>
      </div>
      ${open || ql ? `<div class="children">${inner}</div>` : ''}</div>`;
  }).join('');
}
function renderSearch() {
  const { query, results, running } = search;
  const q = query.toLowerCase();
  const mark = s => { const i = s.toLowerCase().indexOf(q); return i < 0 ? esc(s) : esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + query.length)) + '</mark>' + esc(s.slice(i + query.length)); };
  const total = results.reduce((n, r) => n + r.count, 0);
  $('#tree').innerHTML = `<div class="search-head">${running ? `Searching… ${search.scanned} files` : `${total} match${total === 1 ? '' : 'es'} in ${results.length} file${results.length === 1 ? '' : 's'}`}</div>` +
    results.map((r, ri) => `<div class="hitfile">
      <button class="rowline k-${kindOf(r.file.name)}" data-hit="${ri}|-1" title="${esc(r.file.rel)}"><span class="dot"></span><span class="nm">${esc(r.file.rel)}</span><span class="cnt">${r.count}</span></button>
      ${r.hits.map((h, hi) => `<button class="hit" data-hit="${ri}|${hi}">${h.line ? `<span class="ln">${h.line}</span>` : ''}${mark(h.text)}</button>`).join('')}
    </div>`).join('');
}
async function textOfRef(ref) {
  const k = kindOf(ref.name), e = extOf(ref.name);
  if (k === 'csv' && SQLITE.has(e)) return Sqlite.read(await readBytes(ref), { maxRows: 20000 }).tables.map(t => [t.name, ...t.rows.map(r => r.join('\t'))].join('\n')).join('\n');
  if (k === 'csv' && e === 'xlsx') return (await Xlsx.read(await readBytes(ref))).map(s => s.rows.map(r => r.join('\t')).join('\n')).join('\n');
  if (k === 'csv' || k === 'json' || k === 'text') return readText(ref);
  if (k === 'doc' && e === 'docx') return htmlToText(await Docx.toHTML(await readBytes(ref)));
  if (k === 'pdf') return pdfText(await readBytes(ref));
  if (k === 'slides') return (await Slides.read(await readBytes(ref), { media: false })).slides.map(sl => sl.text).join('\n');
  return null;
}
// Text of a PDF, one line per text line, pages separated by blank lines (for search)
async function pdfText(bytes, maxPages = 300) {
  const lib = await PdfLibs.render();
  const doc = await lib.getDocument({ data: bytes, isEvalSupported: false }).promise;
  try {
    const out = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      out.push(tc.items.map(it => it.str + (it.hasEOL ? '\n' : '')).join(''));
    }
    return out.join('\n\n');
  } finally { doc.destroy(); }
}
async function runSearch(query) {
  query = query.trim();
  if (!query) { search = null; renderTree(); return; }
  const token = {};
  search = { query, results: [], running: true, scanned: 0, token };
  renderTree();
  const q = query.toLowerCase();
  for (const folder of folders) {
    for (const f of folder.files) {
      if (search?.token !== token) return;
      if ((f.size || f.file?.size || 0) > 20e6) continue;
      const ref = f.path ? { name: f.name, path: f.path } : f;
      let text = null;
      try { text = await textOfRef(ref); } catch { /* unreadable */ }
      search.scanned++;
      if (text) {
        const hits = [];
        let count = 0;
        text.split('\n').forEach((line, i) => {
          if (!line.toLowerCase().includes(q)) return;
          count++;
          if (hits.length < 5) {
            const at = line.toLowerCase().indexOf(q);
            const start = Math.max(0, at - 30);
            hits.push({ line: i + 1, text: (start ? '…' : '') + line.slice(start, at + q.length + 60).trim() });
          }
        });
        if (count) search.results.push({ file: f, ref, hits, count });
      }
      if (search.scanned % 10 === 0) renderTree();
    }
  }
  if (search?.token === token) { search.running = false; renderTree(); }
}
$('#tree').addEventListener('click', async e => {
  const rc = e.target.closest('[data-reconnect]');
  if (rc) return reconnectFolder(folders.find(f => f.id === rc.dataset.reconnect));
  const rm = e.target.closest('[data-rm]');
  if (rm) { folders.splice(folders.findIndex(f => f.id === rm.dataset.rm), 1); renderTree(); scheduleSave(); return; }
  const rf = e.target.closest('[data-refresh]');
  if (rf) return refreshFolder(folders.find(f => f.id === rf.dataset.refresh), false);
  const nw = e.target.closest('[data-newin]');
  if (nw) { const [fid, rel] = nw.dataset.newin.split(/\|(.*)/s); return fsNewFile(folders.find(f => f.id === fid), rel); }
  const hit = e.target.closest('[data-hit]');
  if (hit) {
    const [ri, hi] = hit.dataset.hit.split('|').map(Number);
    const r = search.results[ri];
    const tab = await openRef(r.ref);
    if (tab?.view?.findText) tab.view.findText(search.query, hi >= 0 ? r.hits[hi].line : null);
    return;
  }
  const fileEl = e.target.closest('[data-file]');
  if (fileEl) {
    const [fid, i] = fileEl.dataset.file.split('|');
    const f = folders.find(x => x.id === fid)?.files[+i];
    if (f) openRef(f.path ? { name: f.name, path: f.path } : f);
    return;
  }
  const dirEl = e.target.closest('[data-dir]');
  if (dirEl) {
    const [fid, path] = dirEl.dataset.dir.split(/\|(.*)/s);
    const folder = folders.find(x => x.id === fid);
    folder.open.has(path) ? folder.open.delete(path) : folder.open.add(path);
    renderTree(); scheduleSave();
  }
});
$('#tree').addEventListener('contextmenu', e => {
  const fileEl = e.target.closest('[data-file]'), dirEl = e.target.closest('[data-dir]');
  if (!fileEl && !dirEl) return;
  e.preventDefault();
  const at = { x: e.clientX, y: e.clientY };
  if (fileEl) {
    const [fid, i] = fileEl.dataset.file.split('|');
    const folder = folders.find(x => x.id === fid), f = folder.files[+i];
    const ref = f.path ? { name: f.name, path: f.path } : f;
    showMenu(null, [
      { label: 'Open', action: () => openRef(ref) },
      { label: 'Open side by side', action: async () => { const prev = active; const t = await openRef(ref, { background: true }); if (t) { activate(prev); startSplit(t); } } },
      '-',
      { label: 'New file here…', disabled: !canEditFolder(folder), action: () => fsNewFile(folder, parentRel(f.rel)) },
      { label: 'Rename…', disabled: !canEditFolder(folder), action: () => fsRename(folder, f) },
      { label: native ? 'Move to Trash' : 'Delete…', disabled: !canEditFolder(folder), action: () => fsDelete(folder, f) },
      '-',
      { label: `Show in ${Host.fileManager}`, disabled: !(native && f.path), action: () => native.post({ cmd: 'reveal', path: f.path }) },
      { label: 'Copy path', disabled: !f.path, action: () => { copyRich(esc(f.path), f.path); toast('Path copied'); } },
    ], at);
  } else {
    const [fid, rel] = dirEl.dataset.dir.split(/\|(.*)/s);
    const folder = folders.find(x => x.id === fid);
    const path = folder.path && [folder.path, rel].filter(Boolean).join('/');
    showMenu(null, [
      { label: 'New file here…', disabled: !canEditFolder(folder), action: () => fsNewFile(folder, rel) },
      { label: 'Reload folder', action: () => refreshFolder(folder, false) },
      { label: `Show in ${Host.fileManager}`, disabled: !(native && path), action: () => native.post({ cmd: 'reveal', path }) },
      ...(rel ? [] : ['-', { label: 'Remove from sidebar', action: () => { folders.splice(folders.indexOf(folder), 1); renderTree(); scheduleSave(); } }]),
    ], at);
  }
});
$('#tree').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[role=button]')) e.target.click(); });
$('#treeFilter').addEventListener('input', debounce(e => {
  treeQuery = e.target.value.trim();
  if (!searchMode) renderTree();
  else if (!treeQuery) { search = null; renderTree(); }
}, 120));
$('#treeFilter').addEventListener('keydown', e => { if (e.key === 'Enter' && searchMode) runSearch(e.target.value); });
$('#treeMode').onclick = () => {
  searchMode = !searchMode;
  $('#treeMode').classList.toggle('on', searchMode);
  $('#treeFilter').placeholder = searchMode ? 'Search inside files, press Enter' : 'Filter file names';
  search = null;
  if (searchMode && treeQuery) runSearch(treeQuery); else renderTree();
  $('#treeFilter').focus();
};

// sidebar
const toggleSide = () => { $('#app').classList.toggle('noside'); scheduleSave(); };
$('#btnHideSide').onclick = toggleSide;
$('#btnShowSide').onclick = toggleSide;
$('#sideOpen').onclick = () => pickFiles();
$('#sideFolder').onclick = () => pickFolder();
if (innerWidth < 720) $('#app').classList.add('noside');

// ---------------------------------------------------------------- drag & drop (browser; the Mac app handles drops natively)
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
// Native hosts (Mac/Linux) swallow the drop and inner drop zones stop propagation, so the JS drop may never
// reach us: hide on capture, and also once dragover stops firing (it repeats every ~50ms while dragging).
let dropHintTimer = 0;
const hideDropHint = () => { dragDepth = 0; clearTimeout(dropHintTimer); $('#dropHint').classList.add('hide'); };
const armDropHint = () => { clearTimeout(dropHintTimer); dropHintTimer = setTimeout(hideDropHint, 400); };
addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; $('#dropHint').classList.remove('hide'); armDropHint(); } }, true);
addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) hideDropHint(); }, true);
addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); armDropHint(); } }, true);
addEventListener('drop', hideDropHint, true);
addEventListener('dragend', hideDropHint, true);
addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  const looseFiles = [];
  if (!entries.length) return openRefs([...e.dataTransfer.files].map(f => ({ name: f.name, file: f })));
  const fileOf = entry => new Promise((res, rej) => entry.file(res, rej));
  const readAll = reader => new Promise((res, rej) => {
    const all = [];
    const next = () => reader.readEntries(batch => batch.length ? (all.push(...batch), next()) : res(all), rej);
    next();
  });
  async function walk(dir, prefix, out) {
    for (const en of await readAll(dir.createReader())) {
      if (out.length > 20000) break;
      if (en.isDirectory) { if (!SKIP_DIR.test(en.name)) await walk(en, prefix + en.name + '/', out); }
      else if (!en.name.startsWith('.')) out.push({ rel: prefix + en.name, file: await fileOf(en) });
    }
    return out;
  }
  for (const en of entries) {
    if (en.isDirectory) addFolder({ name: en.name, files: await walk(en, '', []) });
    else looseFiles.push({ name: en.name, file: await fileOf(en) });
  }
  openRefs(looseFiles);
});

// ---------------------------------------------------------------- commands & shortcuts
function undoCmd() {
  if (active?.view?.undo && !isTyping(document.activeElement)) active.view.undo();
  else document.execCommand('undo');
}
function cycleTab(d) {
  if (!tabs.length) return;
  activate(tabs[(tabs.indexOf(active) + d + tabs.length) % tabs.length]);
}
// Called from the macOS menu bar
window.appCmd = {
  newTab: () => newHomeTab(),
  newFile,
  open: () => pickFiles(),
  openFolder: () => pickFolder(),
  openVideo: () => pickFiles('media'),
  save: () => saveTab(active),
  saveAs: () => saveTab(active, true),
  exportMenu: () => active?.el.querySelector('[data-a=more]')?.click(),
  google: () => active?.view?.google?.(),
  closeTab: () => {
    if (tabs.length === 1 && active?.kind === 'home') return -1;
    closeTab(active);
    return 0;
  },
  nextTab: d => cycleTab(d),
  undo: undoCmd,
  redo: () => active?.view?.redo && !isTyping(document.activeElement) ? active.view.redo() : document.execCommand('redo'),
  find: () => openFind(active),
  findNext: () => active?.findBar?.next(1),
  toggleSidebar: toggleSide,
  palette: () => openPalette(),
  split: () => $('#btnSplit').click(),
  theme: () => cycleTheme(),
  settings: () => openSettings(),
  print: () => printActive(),
  history: () => versionHistory(active),
  dirtyCount: () => tabs.filter(t => t.dirty).length,
  flushSession: () => saveSession(),
};
window.openFromNative = files => openRefs(files);
window.openFolderFromNative = folder => addFolder(folder);

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  if (mod && k === '\\') { e.preventDefault(); toggleSide(); return; }
  if (mod && k === 'k') { e.preventDefault(); openPalette(); return; }
  if ((mod && k === 'g') || e.key === 'F3') { if (active?.findBar) { e.preventDefault(); active.findBar.next(e.shiftKey ? -1 : 1); } return; }
  if (Host.kind === 'mac') return; // the Mac app's menu bar provides the rest
  if (mod && k === 's') { e.preventDefault(); saveTab(active, e.shiftKey); }
  else if (native && mod && !e.shiftKey && k === 't') { e.preventDefault(); newHomeTab(); }
  else if (native && mod && k === 'w') { e.preventDefault(); closeTab(active); }
  else if (native && mod && k === 'n') { e.preventDefault(); newFile(e.shiftKey ? 'doc' : 'csv'); }
  else if (mod && k === 'p') { e.preventDefault(); printActive(); }
  else if (native && e.ctrlKey && e.key === 'Tab') { e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); }
  else if (mod && k === 'o') { e.preventDefault(); e.shiftKey ? pickFolder() : pickFiles(); }
  else if (e.altKey && e.code === 'KeyT') { e.preventDefault(); newHomeTab(); }
  else if (e.altKey && e.code === 'KeyW') { e.preventDefault(); closeTab(active); }
  else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !isTyping(e.target)) { e.preventDefault(); cycleTab(e.key === 'ArrowRight' ? 1 : -1); }
  else if (mod && k === 'f') { e.preventDefault(); openFind(active); }
  else if (mod && k === 'z' && !e.shiftKey && active?.view?.undo && !isTyping(e.target)) { e.preventDefault(); active.view.undo(); }
});
