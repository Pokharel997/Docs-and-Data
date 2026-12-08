'use strict';
// Settings & theme, session restore, file-change detection, command palette, startup.

// ================================================================ settings & theme
const settings = Object.assign({ theme: 'system', backups: true }, (() => { try { return JSON.parse(localStorage.getItem('dd.settings') || '{}'); } catch { return {}; } })());
const saveSettings = () => localStorage.setItem('dd.settings', JSON.stringify(settings));
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : settings.theme;
}
darkQuery.addEventListener?.('change', applyTheme);
function cycleTheme() {
  settings.theme = { system: 'light', light: 'dark', dark: 'system' }[settings.theme] || 'system';
  saveSettings(); applyTheme();
  toast(`Theme: ${{ system: 'match the system', light: 'light', dark: 'dark' }[settings.theme]}`);
}
function openSettings() {
  $('#setTheme').value = settings.theme;
  $('#setBackups').checked = settings.backups;
  $('#gClientId').value = gOwnClientId();
  $('#gAdvanced').open = !G_BUILTIN[Host.kind] && !gOwnClientId();
  renderGoogleSettings();
  $('#settings').showModal();
}
// ---------------------------------------------------------------- Google sign-in setup (Settings)
const G_BUNDLE_ID = 'com.pokharel.datadocs'; // app/Info.plist
function renderGoogleSettings() {
  const copy = v => `<span class="g-copy"><code>${esc(v)}</code><button type="button" data-copy="${esc(v)}">Copy</button></span>`;
  const link = (href, text) => `<a href="${href}" data-ext>${text}</a>`;
  const client = {
    mac: `${link('https://console.cloud.google.com/auth/clients/create', 'Create a client ID')}: Application type <b>iOS</b> (Google uses this type for Mac apps too), Bundle ID ${copy(G_BUNDLE_ID)}`,
    extension: `${link('https://console.cloud.google.com/auth/clients/create', 'Create a client ID')}: Application type <b>Web application</b>. Under <b>Authorized redirect URIs</b> add ${copy(window.chrome?.identity?.getRedirectURL?.() || '')}`,
    browser: `${link('https://console.cloud.google.com/auth/clients/create', 'Create a client ID')}: Application type <b>Web application</b>. Under <b>Authorized JavaScript origins</b> add ${copy(location.origin)}`,
  }[Host.kind];
  let warn = '';
  if (Host.kind === 'linux') warn = 'Google sign-in isn\'t available in the Linux/Windows app yet. Shared links still work; for private files use the browser version.';
  else if (!gSignInHost()) warn = 'This page was opened from a file, and Google only allows sign-in on a web address. Run <code>cd web &amp;&amp; python3 -m http.server 8000</code> and open <code>http://localhost:8000</code>.';
  $('#gSetup').innerHTML = warn ? `<p class="g-warn">${warn}</p>` : `<ol>
    <li>${link('https://console.cloud.google.com/projectcreate', 'Create a Google Cloud project')} (free; any name, e.g. “Docs &amp; Data”).</li>
    <li>${link('https://console.cloud.google.com/apis/library/drive.googleapis.com', 'Turn on the Google Drive API')}: click <b>Enable</b>.</li>
    <li>${link('https://console.cloud.google.com/auth/overview', 'Set up the sign-in screen')}: <b>Get started</b>, app name “Docs &amp; Data”, your email, audience <b>External</b>. Then on the ${link('https://console.cloud.google.com/auth/audience', 'Audience page')} add <b>every Google account</b> you'll use under <b>Test users</b> (otherwise Google shows “access blocked”).</li>
    <li>${client}</li>
    <li>Copy the <b>Client ID</b> Google shows, paste it below, then click <b>Sign in with Google</b>.</li>
  </ol>`;
  $('#gClientId').closest('label').classList.toggle('hide', !!warn);
  $('#gAddAccount').classList.toggle('hide', !!warn);
  $('#gAddAccount').textContent = gAccounts().length ? 'Sign in with another Google account' : 'Sign in with Google';
  const list = gAccounts();
  $('#gAccountList').innerHTML = list.length
    ? list.map(a => `<li><span>${esc(a)}</span><button type="button" data-signout="${esc(a)}">Remove</button></li>`).join('')
    : '<li class="empty">No accounts yet</li>';
}
$('#settings').addEventListener('click', async e => {
  const a = e.target.closest('a[data-ext]');
  if (a) { e.preventDefault(); openExternal(a.href); return; }
  const c = e.target.closest('[data-copy]');
  if (c) {
    try { await navigator.clipboard.writeText(c.dataset.copy); } catch { copyRich(esc(c.dataset.copy), c.dataset.copy); }
    c.textContent = 'Copied'; setTimeout(() => { c.textContent = 'Copy'; }, 1500);
    return;
  }
  const out = e.target.closest('[data-signout]');
  if (out) { await gSignOut(out.dataset.signout); renderGoogleSettings(); }
});
function storeClientId(v) {
  if (v === gClientId()) return false;
  v ? localStorage.setItem(gClientKey, v) : localStorage.removeItem(gClientKey);
  for (const k in gTokens) delete gTokens[k]; // tokens belong to the old client ID
  return true;
}
$('#gAddAccount').onclick = async () => {
  const v = $('#gClientId').value.trim();
  if (v && !/\.apps\.googleusercontent\.com$/.test(v)) { $('#gAdvanced').open = true; return toast('That doesn\'t look like a client ID. It ends in .apps.googleusercontent.com', 5000); }
  storeClientId(v);
  if (!gClientId()) { $('#gAdvanced').open = true; $('#gClientId').focus(); return toast('Google sign-in isn\'t built into this copy yet. Follow the steps under Advanced once, then sign in.', 6000); }
  try {
    const { email } = await gSignIn(null);
    toast(`Signed in as ${email}`, 3500);
  } catch (e) {
    const m = e.message || '';
    toast(/access_denied|blocked/i.test(m) ? 'Google blocked the sign-in. This account must be added as a Test user in the Google Cloud project (Advanced, step 3).'
      : /redirect_uri|origin|invalid_client|invalid_request/i.test(m) ? `Google rejected the client ID setup (${m}). Check step 4.`
      : `Sign-in failed: ${m}`, 8000);
  }
  renderGoogleSettings();
};
$('#btnSettings').onclick = openSettings;
$('#setBackups').closest('label').classList.toggle('hide', !native && !Host.ext); // extension: backups of local files saved in place
$('#settings').addEventListener('close', () => {
  if ($('#settings').returnValue !== 'save') return;
  settings.theme = $('#setTheme').value;
  settings.backups = $('#setBackups').checked;
  saveSettings(); applyTheme();
  const v = $('#gClientId').value.trim();
  if (storeClientId(v)) toast(!gClientId() ? 'Google sign-in is off' : gAccounts().length ? 'Settings saved' : 'Saved. Now click Sign in with Google in Settings.', 5000);
  else toast('Settings saved');
});

// ================================================================ session: reopen tabs, folders and unsaved work
let saveTimer = null, sessionReady = false, pendingSave = false;
function scheduleSave() {
  if (!sessionReady || VIEWER || Host.ext) return; // each extension tab is independent; only desktop/browser editors restore sessions
  pendingSave = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSession, 1200);
}
const storableRef = ref => ref && {
  name: ref.name, path: ref.path || null, url: ref.url || null, handle: ref.handle || null, google: ref.google || null,
  // plain File objects (no path or handle) can be kept in IndexedDB if they're not huge
  file: !ref.path && !ref.handle && ref.file && ref.file.size < 25e6 && kindOf(ref.name) !== 'media' ? ref.file : null,
};
const reopenable = r => r && (r.path || r.url || r.handle || r.file);
async function saveSession() {
  clearTimeout(saveTimer);
  if (!sessionReady) return;
  const kept = [];
  for (const t of tabs) {
    if (t.kind === 'chart' || t.kind === 'diff') continue;
    const e = { kind: t.kind, name: t.name, dirty: t.dirty, ref: storableRef(t.ref), finfo: t.finfo || null };
    if (t.kind !== 'home' && (t.dirty || !reopenable(e.ref)) && t.view?.draft) {
      try { e.draft = t.view.draft(); } catch { /* skip */ }
    }
    if (t.kind !== 'home' && !e.draft && !reopenable(e.ref)) continue;
    kept.push([t, e]);
  }
  const idx = t => kept.findIndex(([k]) => k === t);
  const out = {
    v: 1,
    tabs: kept.map(([, e]) => e),
    active: idx(active),
    split: split ? [idx(split.left), idx(split.right)] : null,
    sidebar: !$('#app').classList.contains('noside'),
    folders: folders.filter(f => (native && f.path) || f.handle).map(f => ({ name: f.name, path: f.path, handle: f.handle || null, open: [...f.open] })),
  };
  await Store.set('session', out);
  pendingSave = false;
}
function restoreDraft(tab, d) {
  if (d.type === 'csv') CsvView(tab, d);
  else if (d.type === 'doc') DocView(tab, d.html);
  else if (tab.kind === 'json') JsonView(tab, d.text);
  else TextView(tab, d.text);
}
function permissionPlaceholder(tab, ref) {
  tab.el.innerHTML = `<div class="err"><b>${esc(ref.name)}</b>The browser needs your OK to open this file again. <button class="primary">Reopen file</button></div>`;
  tab.el.querySelector('button').onclick = async () => {
    try {
      if ((await ref.handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
      await loadInto(tab, ref);
      scheduleSave();
    } catch (e) { toast(`Couldn't reopen: ${e.message}`, 5000); }
  };
}
async function restoreSession() {
  const s = await Store.get('session');
  if (!s?.tabs?.length && !s?.folders?.length) return false;
  if (s.sidebar === false) $('#app').classList.add('noside');
  for (const f of s.folders || []) {
    try {
      if (f.path && native) {
        const res = await nativeCall('listFolder', { path: f.path });
        if (res) addFolder({ ...res, quiet: true, open: new Set(f.open) });
      } else if (f.handle) {
        const perm = await f.handle.queryPermission?.({ mode: 'readwrite' });
        if (perm === 'granted') addFolder({ name: f.name, handle: f.handle, files: await walkHandle(f.handle), quiet: true, open: new Set(f.open) });
        else { const folder = addFolder({ name: f.name, handle: f.handle, files: [], quiet: true, open: new Set(f.open) }); folder.needsPermission = true; renderTree(); }
      }
    } catch { /* folder gone */ }
  }
  const created = [];
  let drafts = 0;
  // files are read only when their tab is shown, so a session with many tabs (or one big file) doesn't stall startup
  const lazy = () => ({ defer: true, after: tabs[tabs.length - 1] || null });
  for (const e of s.tabs || []) {
    let tab = null;
    try {
      const ref = reopenable(e.ref) ? Object.fromEntries(Object.entries(e.ref).filter(([, v]) => v != null)) : null;
      if (e.kind === 'home') tab = newHomeTab();
      else if (e.draft) {
        tab = addTab(e.kind, e.name, { ref, key: ref && refKey(ref) });
        restoreDraft(tab, e.draft);
        if (e.dirty) { tab.dirty = true; drafts++; }
        if (ref) await trackFile(tab);
      } else if (ref?.google) tab = ref.file ? await openRef(ref, lazy()) : (await openGoogleLink(googleExportURL(ref.google)), active);
      else if (ref?.url && kindOf(ref.name) === 'pdf') tab = await openRef(ref, lazy());
      else if (ref?.url) { openVideoURL(ref.url); tab = active; }
      else if (ref?.path && native) tab = await openRef(ref, lazy());
      else if (ref?.file) tab = await openRef(ref, lazy());
      else if (ref?.handle) {
        const perm = await ref.handle.queryPermission?.({ mode: 'read' });
        if (perm === 'granted') tab = await openRef(ref, lazy());
        else { tab = addTab(e.kind, e.name, { ref, key: refKey(ref) }); permissionPlaceholder(tab, ref); }
      }
    } catch (err) { console.warn('restore failed', e.name, err); }
    if (tab && e.finfo && !tab.finfo) tab.finfo = e.finfo;
    created.push(tab);
  }
  if (!tabs.length) return false;
  const act = created[s.active] || tabs[0];
  activate(act);
  if (s.split && created[s.split[0]] && created[s.split[1]] && created[s.split[0]] !== created[s.split[1]]) {
    activate(created[s.split[0]]); startSplit(created[s.split[1]]); activate(act);
  }
  renderTabs();
  if (drafts) toast(`Restored ${drafts} tab${drafts === 1 ? '' : 's'} with unsaved changes`, 4000);
  return true;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && pendingSave) saveSession(); });
addEventListener('pagehide', () => { if (pendingSave) saveSession(); });
// the extension keeps no session, so closing a tab with unsaved edits always asks first
addEventListener('beforeunload', e => { if (!native && (pendingSave || Host.ext) && tabs.some(t => t.dirty)) { if (pendingSave) saveSession(); e.preventDefault(); } });

// ================================================================ notice files changed, renamed or removed by other apps
async function checkExternal() {
  for (const t of tabs) {
    if (!t.ref || t.checking || t.kind === 'media' || t.pending || t.loading) continue;
    if (!(t.ref.path && native) && !t.ref.handle) continue;
    if (t.mtime == null && !t.missing) continue;
    t.checking = true;
    try { await checkTab(t); } catch { /* try again next time */ }
    t.checking = false;
  }
}
async function checkTab(t) {
  const info = await statInfo(t.ref);
  if (info?.missing) {
    if (t.missing === 'searched') return; // looked already; again when the window comes back to the front
    const moved = await locateRef(t.ref, t.finfo);
    if (moved) {
      const old = t.ref.name;
      await applyRename(t, moved);
      toast(`${old} was renamed to ${moved.name} outside Docs & Data`, 4000);
      return;
    }
    t.missing = 'searched';
    if (!t.el.querySelector('.banner.missing')) {
      const b = document.createElement('div');
      b.className = 'banner missing';
      b.innerHTML = `<span>“${esc(t.ref.name)}” was moved, renamed or deleted outside Docs & Data.</span><button data-b="saveas">Save as…</button><button data-b="close">Close tab</button>`;
      b.onclick = e => {
        const a = e.target.closest('[data-b]')?.dataset.b;
        if (a === 'saveas') saveTab(t, true).then(() => { if (!t.dirty) { t.missing = false; b.remove(); } });
        if (a === 'close') closeTab(t);
      };
      (t.el.querySelector('.toolbar') || t.el.firstElementChild)?.after(b);
    }
    return;
  }
  if (t.missing) { t.missing = false; t.el.querySelector('.banner.missing')?.remove(); } // it came back
  if (!info) return;
  t.finfo = { mtime: info.mtime, size: info.size, ino: info.ino || 0 };
  const m = info.mtime;
  if (m == null || m === t.mtime) return;
  t.mtime = m;
  if (!t.dirty) {
    try { await loadInto(t, t.ref); toast(`${t.name} was changed by another app and has been reloaded`, 3500); } catch { /* ignore */ }
  } else if (!t.el.querySelector('.banner:not(.missing)')) {
    const b = document.createElement('div');
    b.className = 'banner';
    b.innerHTML = `<span>“${esc(t.name)}” was changed by another app.</span><button data-b="reload">Load their version</button><button data-b="keep">Keep mine</button>`;
    b.onclick = async e => {
      const a = e.target.closest('[data-b]')?.dataset.b;
      if (!a) return;
      b.remove();
      if (a === 'reload') { await loadInto(t, t.ref); setDirty(t, false); }
    };
    (t.el.querySelector('.toolbar') || t.el.firstElementChild)?.after(b);
  }
}
// Sidebar folders: pick up files added, renamed or deleted by other apps when the window comes back to the front
let lastFolderRefresh = 0;
function refreshFoldersQuietly() {
  if (Date.now() - lastFolderRefresh < 5000) return;
  lastFolderRefresh = Date.now();
  for (const f of folders) if (!f.needsPermission && ((native && f.path) || (f.handle && f.files.length < 5000))) refreshFolder(f).catch(() => {});
}
setInterval(() => { if (document.visibilityState === 'visible') checkExternal(); }, 4000);
addEventListener('focus', () => {
  for (const t of tabs) if (t.missing === 'searched') t.missing = true; // look for renamed files once more
  checkExternal();
  refreshFoldersQuietly();
});

// ================================================================ command palette (⌘K / Ctrl+K)
function paletteCommands() {
  const cmds = [
    ['New tab', () => newHomeTab()],
    ['New spreadsheet (CSV)', () => newFile('csv')],
    ['New Excel workbook', () => newFile('xlsx')],
    ['New document', () => newFile('doc')],
    ['New JSON file', () => newFile('json')],
    ['New Markdown note', () => newFile('md')],
    ['New text file', () => newFile('text')],
    ['Open files…', () => pickFiles()],
    ['Open folder…', () => pickFolder()],
    ['Open video…', () => pickFiles('media')],
    ['Combine PDFs and pictures into one PDF…', () => mergeFilesToPdf()],
    ['Make a PDF from pictures…', () => mergeFilesToPdf({ pictures: true })],
    ['Save', () => saveTab(active)],
    ['Save as…', () => saveTab(active, true)],
    ['Close tab', () => closeTab(active)],
    ['Find & replace', () => openFind(active)],
    ['Search inside folder files', () => { if (!searchMode) $('#treeMode').click(); $('#app').classList.remove('noside'); $('#treeFilter').focus(); }],
    ['Show or hide sidebar', toggleSide],
    [split ? 'Close side by side' : 'Show two tabs side by side…', () => split ? closeSplit() : $('#btnSplit').click()],
    ['Compare this tab with…', () => { const o = tabs.filter(t => t !== active && canCompareTab(t)); if (!canCompareTab(active) || !o.length) return toast('Open two files (text, CSV, JSON or documents) to compare'); pickTab('Compare with', o, t => compareTabs(active, t)); }],
    ['Reload from disk', () => active && reloadTab(active)],
    ['Open a Google Doc or Sheet link…', () => { const u = prompt('Paste a Google Docs or Google Sheets link:'); if (u && !googleLink(u)) toast('That isn\'t a Google Docs or Sheets link'); else if (u) openGoogleLink(u); }],
    ['Theme: light', () => { settings.theme = 'light'; saveSettings(); applyTheme(); }],
    ['Theme: dark', () => { settings.theme = 'dark'; saveSettings(); applyTheme(); }],
    ['Theme: match the system', () => { settings.theme = 'system'; saveSettings(); applyTheme(); }],
    ['Settings…', openSettings],
  ].map(([label, run]) => ({ label, run, hint: 'Command' }));
  if (Host.ext) cmds.push({ label: 'Open in the Docs & Data desktop app', run: () => active && active.kind !== 'home' ? editInApp(active) : openAppHome(), hint: 'Command' });
  for (const it of active?.view?.exports?.() || []) if (it !== '-' && !it.disabled) cmds.push({ label: it.label, run: it.action, hint: active.name });
  if (native) cmds.push({ label: 'Check for updates', run: () => checkForUpdates(true), hint: 'Command' });
  if (hasHistory(active)) cmds.push({ label: 'Version history of this file…', run: () => versionHistory(active), hint: 'Command' });
  if (active && recordable(active.ref)) cmds.push({ label: 'Pin or unpin this file on the New tab page', run: () => togglePin(active.ref), hint: 'Command' });
  for (const r of recentItems || []) cmds.push({ label: r.name, run: () => openRecent(r), hint: r.pinned ? 'Pinned' : 'Recent · ' + timeAgo(r.time) });
  for (const t of tabs) if (t !== active) cmds.push({ label: `Go to ${t.name}`, run: () => activate(t), hint: 'Tab' });
  for (const f of folders) for (const file of f.files.slice(0, 3000)) cmds.push({ label: file.rel, run: () => openRef(file.path ? { name: file.name, path: file.path } : file), hint: f.name });
  return cmds;
}
function fuzzy(label, q) {
  if (!q) return 1;
  const l = label.toLowerCase();
  const i = l.indexOf(q);
  if (i >= 0) return 1000 - i * 2 - l.length / 100 + (i === 0 || /[\s/\-_.(]/.test(l[i - 1]) ? 200 : 0);
  let j = 0, gaps = 0;
  for (let k = 0; k < l.length && j < q.length; k++) { if (l[k] === q[j]) j++; else if (j) gaps++; }
  return j === q.length ? 100 - gaps : null;
}
function openPalette() {
  const d = $('#palette'), input = $('#palInput'), list = $('#palList');
  const cmds = paletteCommands();
  let shownCmds = [], sel = 0;
  const render = () => {
    const q = input.value.trim().toLowerCase();
    shownCmds = cmds.map(c => [c, fuzzy(c.label, q)]).filter(([, s]) => s != null).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([c]) => c);
    sel = Math.min(sel, Math.max(0, shownCmds.length - 1));
    list.innerHTML = shownCmds.map((c, i) => `<li role="option" data-i="${i}" aria-selected="${i === sel}" class="${i === sel ? 'on' : ''}"><span>${esc(c.label)}</span><span class="hint">${esc(c.hint)}</span></li>`).join('') || '<li class="none">Nothing found</li>';
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const run = i => { const c = shownCmds[i]; if (!c) return; d.close(); setTimeout(() => c.run(), 0); };
  input.value = '';
  input.oninput = () => { sel = 0; render(); };
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, shownCmds.length - 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
  };
  list.onclick = e => { const li = e.target.closest('[data-i]'); if (li) run(+li.dataset.i); };
  d.onclick = e => { if (e.target === d) d.close(); };
  render();
  d.showModal();
  input.focus();
}
$('#btnPalette').onclick = openPalette;

// ================================================================ startup
applyTheme();
renderTree();
if (canUploadToGoogle() && Host.kind === 'browser') loadGoogleScript().catch(() => {});
(async () => {
  if (Host.ext) {
    sessionReady = true;
    await extStartup(); // opens whatever the address asks for (?open=file://…, ?url=…), or the home page
    if (!tabs.length) newHomeTab();
    return;
  }
  restoring = true;
  try { await restoreSession(); } catch (e) { console.error('Could not restore the last session', e); }
  restoring = false;
  sessionReady = true;
  if (!tabs.length) newHomeTab();
  scheduleSave();
  if (native) nativeCall('ready').catch(() => {}); // desktop apps send files waiting to be opened
  setTimeout(() => checkForUpdates(false), 8000);
})();

// ================================================================ updates (desktop apps)
// Once a day the app looks for a newer release on GitHub. Windows and Linux install it themselves (signed with
// the release key; .deb/.rpm ask for the admin password); the Mac app links to the download page.
// Flatpak installs are updated by Flatpak itself.
const RELEASES_API = 'https://api.github.com/repos/Pokharel997/Docs-and-Data/releases/latest';
const newerVersion = (a, b) => { // is a newer than b? ("1.2.0" vs "1.10.0")
  const n = v => String(v).replace(/^v/, '').split(/[.-]/).map(x => parseInt(x, 10) || 0);
  const x = n(a), y = n(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
async function checkForUpdates(manual) {
  if (!native) return manual && toast('The extension is updated by your browser');
  const day = new Date().toDateString();
  if (!manual && (localStorage.getItem('dd.updateChecked') === day || localStorage.getItem('dd.updates') === 'off')) return;
  localStorage.setItem('dd.updateChecked', day);
  const info = await nativeCall('appInfo').catch(() => null);
  if (!info) return manual && toast('Update this app once by hand to get automatic updates');
  if (info.updates === 'none') return manual && toast('This copy is updated by your software store (Flatpak)');
  manual && toast('Checking for updates…');
  try {
    let found = null;
    if (info.updates === 'install') {
      const u = await nativeCall('checkUpdate');
      if (u) found = { version: u.version, install: true };
    } else {
      const r = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
      const rel = r.ok ? await r.json() : null;
      if (rel && newerVersion(rel.tag_name, info.version)) found = { version: rel.tag_name.replace(/^v/, ''), url: rel.html_url };
    }
    if (found) return showUpdate(found);
    manual && toast(`Docs & Data ${info.version} is up to date`);
  } catch (e) {
    manual && toast('Could not check for updates: ' + e.message, 6000);
  }
}
function showUpdate(u) {
  document.querySelector('.update-note')?.remove();
  const el = document.createElement('div');
  el.className = 'update-note';
  el.innerHTML = `<span><b>Docs &amp; Data ${esc(u.version)}</b> is available.</span>
    <button class="primary" data-u="go">${u.install ? 'Update and restart' : 'Download'}</button><button data-u="later">Later</button>`;
  el.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.u === 'later') return el.remove();
    if (!u.install) { nativeCall('openURL', { url: u.url }).catch(() => {}); return el.remove(); }
    b.disabled = true;
    b.textContent = 'Downloading…';
    try {
      await saveSession(); // open tabs and unsaved drafts come back after the restart
      await nativeCall('installUpdate');
    } catch (err) {
      b.disabled = false;
      b.textContent = 'Update and restart';
      toast('The update failed: ' + err.message, 7000);
    }
  });
  document.body.append(el);
}

// ================================================================ version history (desktop apps)
// Every save keeps the previous version in the app's Backups folder (Settings → Keep backups).
// This lists those copies for the current file: compare one with the open file, open it, or bring it back.
const hasHistory = tab => !!(native && tab?.ref?.path && kindOf(tab.ref.name));
async function versionHistory(tab = active) {
  if (!hasHistory(tab)) return toast('Version history is kept for files saved by the desktop app');
  let res;
  try { res = await nativeCall('backups', { path: tab.ref.path }); } catch (e) { return toast(`Couldn't read the backups: ${e.message}`, 5000); }
  const list = res?.versions || [];
  const size = n => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
  const stamp = t => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const day = t => { const d = new Date(t), n = new Date(); const y = new Date(n - 864e5); return d.toDateString() === n.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' }); };
  const canCompare = !!tab.view?.text;
  let html = `<div class="vh"><p class="vh-lead">Earlier versions of <b>${esc(tab.name)}</b>, saved just before each change was written.</p>`;
  if (!list.length) html += `<div class="vh-empty"><div class="vh-ico">⟲</div><b>No earlier versions yet</b><span>${settings.backups ? 'A copy is kept each time you save over this file.' : 'Turn on “Keep a backup of the previous version” in Settings to start keeping them.'}</span></div>`;
  else {
    let lastDay = '';
    html += '<ol class="vh-list">';
    list.forEach((v, i) => {
      const d = day(v.time);
      if (d !== lastDay) { html += `<li class="vh-day">${esc(d)}</li>`; lastDay = d; }
      html += `<li class="vh-item" data-i="${i}"><span class="vh-dot"></span><span class="vh-when"><b>${esc(new Date(v.time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}</b><small>${esc(timeAgo(v.time))} · ${size(v.size)}${v.exact ? '' : ' · matched by name'}</small></span>
        <span class="vh-acts">${canCompare ? '<button type="button" data-v="compare">Compare</button>' : ''}<button type="button" data-v="open">Open</button><button type="button" data-v="restore" class="primary">Restore</button></span></li>`;
    });
    html += '</ol>';
  }
  html += `<p class="vh-foot"><button type="button" class="link" data-v="folder">Show backups folder</button></p></div>`;
  showInfo('Version history', html);
  const body = $('#infoBody');
  const label = v => `${baseName(tab.name)} (${stamp(v.time)})`;
  const loadCopy = async v => {
    const t = addTab(kindOf(tab.ref.name), `${label(v)}.${extOf(tab.name)}`, { background: true });
    await loadInto(t, { name: tab.ref.name, path: v.path });
    t.ref = null; // saving a copy asks where, never over the backup
    return t;
  };
  body.onclick = async ev => {
    const b = ev.target.closest('[data-v]');
    if (!b) return;
    const what = b.dataset.v;
    if (what === 'folder') return native.post({ cmd: 'reveal', path: list[0]?.path || res.dir });
    const v = list[+b.closest('[data-i]').dataset.i];
    $('#info').close();
    try {
      if (what === 'compare') {
        const t = await loadCopy(v);
        compareTabs(t, tab);
        removeTab(t); renderTabs();
      } else if (what === 'open') activate(await loadCopy(v));
      else if (what === 'restore') {
        if (tab.dirty && !confirm(`“${tab.name}” has unsaved changes. Replace them with the version from ${stamp(v.time)}?`)) return;
        const ref = tab.ref;
        await loadInto(tab, { name: ref.name, path: v.path });
        tab.ref = ref;
        await trackFile(tab);
        activate(tab);
        setDirty(tab, true);
        toast(`Restored the version from ${stamp(v.time)}. Save to keep it, or Reload from disk to undo.`, 5000);
      }
    } catch (e) { toast(`Couldn't open that version: ${e.message}`, 5000); }
  };
}
