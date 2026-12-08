'use strict';
// Browser-extension side of the editor (only loaded in the extension build, see extension/build.sh).
// The extension creates, opens, edits and saves files right in the browser:
//   • files picked with Open files / Open folder → saved straight back (File System Access API)
//   • a local file (file://…)                    → saved in place through the desktop app's helper
//                                                   (com.datadocs.host); without it, the save dialog asks where
//   • new files, web files                       → the save dialog asks where
// "Open in app" still hands a file to the desktop app:
//   • a local file (file://…)       → the app opens that same file and saves into it
//   • anything else (web, picked)   → a copy is saved to ~/Documents/Docs & Data/ and opened in the app
// Without the helper it falls back to a datadocs:// link.

const HOST_NAME = 'com.datadocs.host';
let appLink = null; // null = unknown, true = desktop app reachable, false = not installed

function hostSend(msg) {
  return new Promise((resolve, reject) => {
    if (!chrome.runtime.sendNativeMessage) return reject(new Error('Native messaging is unavailable'));
    chrome.runtime.sendNativeMessage(HOST_NAME, msg, reply => {
      const err = chrome.runtime.lastError;
      if (err) return reject(new Error(err.message));
      if (!reply?.ok) return reject(new Error(reply?.error || 'The app did not answer'));
      resolve(reply);
    });
  });
}
async function checkApp() {
  try { await hostSend({ cmd: 'ping' }); appLink = true; } catch { appLink = false; }
  document.querySelectorAll('.app-status').forEach(renderAppStatus);
  return appLink;
}

// in-place save of a local file (the helper only overwrites files that already exist)
async function extWrite(path, blob) {
  if (appLink === false) throw new Error('the desktop app isn\u2019t installed');
  try {
    const res = await hostSend({ cmd: 'write', path, data: await blobToBase64(blob), backup: !!settings.backups });
    appLink = true;
    return res;
  } catch (e) {
    if (/native messaging host not found|specified native messaging host|forbidden/i.test(e.message)) appLink = false;
    if (/Unknown command/i.test(e.message)) throw new Error('update the desktop app to save local files in place');
    throw appLink === false ? new Error('the desktop app isn\u2019t installed') : e;
  }
}

const pathOfURL = url => url?.startsWith('file://') ? decodeURIComponent(new URL(url).pathname) : null;
const fileURLOf = path => 'file://' + path.split('/').map(encodeURIComponent).join('/');
const datadocsLink = paths => 'datadocs://open' + (paths.length ? '?' + paths.map(p => 'path=' + encodeURIComponent(p)).join('&') : '');
// a datadocs:// link starts the app through the operating system (the browser asks once)
function openLink(url) {
  const a = document.createElement('a');
  a.href = url;
  a.click();
}

function openAppHome() {
  if (appLink === false) { openLink(datadocsLink([])); return; }
  hostSend({ cmd: 'open', paths: [] })
    .then(() => toast('Opening Docs & Data…'))
    .catch(() => { appLink = false; openLink(datadocsLink([])); });
}

async function editInApp(tab) {
  if (!tab || tab.kind === 'home') return openAppHome();
  const ref = tab.ref;
  const path = !ref?.handle && pathOfURL(ref?.url);
  if (tab.dirty && path) {
    // the app opens the file on disk, so save the browser's changes first
    if (!confirm(`Save your changes to “${tab.name}” before opening it in the desktop app?`)) return;
    await saveTab(tab);
    if (tab.dirty) return;
  }
  try {
    if (path) {
      // the app edits the file itself
      if (appLink !== false) {
        try { await hostSend({ cmd: 'open', paths: [path] }); return toast(`Opening ${ref.name} in Docs & Data…`); }
        catch { appLink = false; }
      }
      openLink(datadocsLink([path]));
      return toast(`Opening ${ref.name} in Docs & Data… If nothing happens, install the desktop app.`, 6000);
    }
    // no local file to edit: keep a copy on disk first (with the changes made here)
    let name = ref?.name || tab.name, blob;
    if (tab.dirty || !ref) {
      const out = await tab.view.serialize();
      name = out.name;
      blob = out.data instanceof Blob ? out.data : new Blob([out.data], { type: out.mime });
    } else blob = await getFile(ref);
    if (appLink !== false) {
      try {
        const res = await hostSend({ cmd: 'save', name, data: await blobToBase64(blob) });
        return toast(`Saved a copy to ${res.path} and opened it in Docs & Data`, 6000);
      } catch (e) {
        if (/too large|exceeds/i.test(e.message)) throw e;
        appLink = false;
      }
    }
    // without the helper: download into Downloads/Docs & Data, then hand the file to the app
    const saved = await downloadCopy(blob, name);
    openLink(datadocsLink([saved]));
    toast(`Saved a copy to ${saved}. Opening it in Docs & Data…`, 6000);
  } catch (e) {
    toast(`Couldn't hand the file to the app: ${e.message}`, 6000);
  }
}

function downloadCopy(blob, name) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    chrome.downloads.download({ url, filename: 'Docs & Data/' + name.replace(/[\\/:*?"<>|]/g, '_'), conflictAction: 'uniquify', saveAs: false }, id => {
      if (chrome.runtime.lastError) { URL.revokeObjectURL(url); return reject(new Error(chrome.runtime.lastError.message)); }
      const done = delta => {
        if (delta.id !== id || !delta.state) return;
        if (delta.state.current === 'interrupted') { finish(); reject(new Error('The download was interrupted')); }
        if (delta.state.current === 'complete') chrome.downloads.search({ id }, ([item]) => { finish(); resolve(item.filename); });
      };
      const finish = () => { chrome.downloads.onChanged.removeListener(done); URL.revokeObjectURL(url); };
      chrome.downloads.onChanged.addListener(done);
    });
  });
}

// ---------------------------------------------------------------- recent files (extension only)
function getExtRecent() { try { return JSON.parse(localStorage.getItem('dd.extRecent') || '[]'); } catch { return []; } }
function addExtRecent(item) {
  const list = getExtRecent().filter(r => r.url !== item.url);
  list.unshift(item);
  localStorage.setItem('dd.extRecent', JSON.stringify(list.slice(0, 12)));
}

function fileAccessAllowed() {
  if (Host.firefox) return Promise.resolve(true); // nothing to switch on: local files go to the desktop app
  return new Promise(res => chrome.extension?.isAllowedFileSchemeAccess ? chrome.extension.isAllowedFileSchemeAccess(res) : res(true));
}

function renderAppStatus(el) {
  el.classList.toggle('ok', appLink === true);
  el.innerHTML = appLink === true
    ? '<i class="led"></i><span><b>Desktop app connected.</b> Local files (file://…) save in place. “Open in app” moves a file to the desktop app.</span><button data-a="app">Open app</button>'
    : appLink === false
      ? '<i class="led"></i><span><b>Desktop app not found.</b> Editing works here; local files (file://…) are saved through the save dialog. Install Docs & Data and open it once to save them in place.</span><button data-a="app">Try to open</button>'
      : '<i class="led"></i><span>Looking for the desktop app…</span>';
}

// ---------------------------------------------------------------- extension parts of the New tab page
// The page itself (Create tiles, Open files/folder, Google import) comes from newHomeTab in core.js.
function extHomeExtras(tab) {
  const home = tab.el.querySelector('.home');
  const hero = home.querySelector('.hero');
  hero.insertAdjacentHTML('afterend', `
    <div class="app-status"></div>
    <div class="file-access hide app-status"><i class="led"></i><span><b>Local files and folders are blocked.</b> Turn on “Allow access to file URLs” for this extension.</span><button data-x="perm">Show setting</button></div>
    <h2>Open a link</h2>
    <form class="url-row" data-x="url">
      <i class="ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></i>
      <input type="url" placeholder="Paste a link to a file (.csv .xlsx .docx .json…), file:///… path, or video" aria-label="File or video link" required>
      <button class="primary">Open</button>
    </form>`);
  const recent = getExtRecent();
  const note = home.querySelector('.drop-note');
  if (recent.length) note.insertAdjacentHTML('beforebegin', recentList(recent, r => pathOfURL(r.url) || r.url).replace(/data-recent=/g, 'data-xrecent='));
  note.insertAdjacentHTML('beforeend', '<br>Edits save back into files opened here. Local files from file:// links save in place when the desktop app is installed.');
  renderAppStatus(home.querySelector('.app-status'));
  fileAccessAllowed().then(ok => home.querySelector('.file-access').classList.toggle('hide', ok));
  tab.el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.a === 'app') openAppHome();
    else if (b.dataset.x === 'perm') chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
    else if (b.dataset.xrecent != null) openAddress(recent[+b.dataset.xrecent].url);
  });
  home.querySelector('[data-x=url]').addEventListener('submit', e => { e.preventDefault(); openAddress(e.target.querySelector('input').value.trim()); });
}

// "Open in app" next to Save in every editor toolbar
function addAppButton(tab) {
  const save = tab.el.querySelector('[data-a=save]');
  if (!save || tab.el.querySelector('[data-a=inapp]')) return;
  const b = document.createElement('button');
  b.dataset.a = 'inapp';
  b.textContent = 'Open in app';
  b.title = 'Continue with this file in the Docs & Data desktop app';
  b.addEventListener('click', () => editInApp(tab));
  save.before(b);
}

// ---------------------------------------------------------------- opening addresses
const nameOfURL = url => { try { return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '') || 'file'; } catch { return 'file'; } };

async function openAddress(url) {
  if (!url) return;
  if (url.startsWith('file://') && Host.firefox) return openLocalInApp(url);
  if (url.startsWith('file://')) return url.endsWith('/') ? openFileFolder(url) : openFileURL(url);
  if (!/^https?:\/\//i.test(url)) return toast('Enter a full link starting with https:// or file://');
  if (googleLink(url)) return openGoogleLink(url); // Google allows these downloads without a site permission
  const name = nameOfURL(url.split(/[?#]/)[0]);
  const kind = kindOf(name);
  if (embedURL(url)) return openVideoURL(url);
  if (!kind) return toast(`Can't open ${name}: this file type isn't supported.`);
  if (kind === 'media') return openRef({ name, url }); // played straight from the web
  // reading a web file needs permission for its site (asked once per site)
  const origin = new URL(url).origin + '/*';
  if (!await chrome.permissions.contains({ origins: [origin] })) return askSitePermission(url, name, origin);
  const tab = await openRef({ name, url });
  if (tab) addExtRecent({ name, url });
}

function askSitePermission(url, name, origin) {
  const tab = addTab(kindOf(name), name, { key: 'perm:' + url });
  const host = new URL(url).host;
  tab.el.innerHTML = `<div class="body"><div class="home">
    <h1>${esc(name)}</h1>
    <p>To show this file, Docs &amp; Data needs to read it from <b>${esc(host)}</b>.</p>
    <div class="open-row"><button class="primary" data-a="allow">Allow reading from ${esc(host)}</button></div>
  </div></div>`;
  tab.view = { onShow: () => {} };
  tab.el.querySelector('[data-a=allow]').onclick = async () => {
    if (!await chrome.permissions.request({ origins: [origin] })) return toast('Permission was not given');
    closeTab(tab);
    openAddress(url);
  };
}

// A private Google Doc/Sheet: with access to docs.google.com and googleusercontent.com the extension can download
// it as the Google account signed in to Chrome. Asked from a button, as Chrome only asks after a click.
function askGoogleAccess(text, g) {
  const what = GOOGLE_EXPORT[g.kind].what;
  const tab = addTab(g.kind === 'sheet' ? 'csv' : 'doc', what, { key: 'perm:' + googleExportURL(g) });
  tab.el.innerHTML = `<div class="body"><div class="home">
    <h1>Private ${esc(what)}</h1>
    <p>To open private Google files with the Google account you're signed in to in Chrome, Docs &amp; Data needs access to <b>docs.google.com</b> and <b>googleusercontent.com</b> (where Google sends the download).</p>
    <p>If Chrome's extension settings say “Site access: On click”, change it to “On all sites” or allow these sites.</p>
    <div class="open-row"><button class="primary" data-a="allow">Allow and open</button></div>
  </div></div>`;
  tab.view = { onShow: () => {} };
  tab.el.querySelector('[data-a=allow]').onclick = async () => {
    if (!await chrome.permissions.request({ origins: GOOGLE_ORIGINS }).catch(() => false)) return toast('Permission was not given');
    closeTab(tab);
    openGoogleLink(text);
  };
}

// Firefox doesn't let extensions read local files: the desktop app opens them (or use Open files / drag them in)
async function openLocalInApp(url) {
  try {
    await hostSend({ cmd: 'open', paths: [pathOfURL(url)] });
    toast(`Opening ${nameOfURL(url)} in the Docs & Data app…`);
  } catch {
    toast('Firefox can’t open local files in extensions. Drag the file here, use Open files, or install the desktop app.', 8000);
  }
}

async function openFileURL(url) {
  const name = nameOfURL(url);
  if (!kindOf(name)) return toast(`Can't open ${name}: this file type isn't supported.`);
  const tab = await openRef({ name, url });
  if (tab) addExtRecent({ name, url });
  return tab;
}

// Chrome's own listing of a file:// folder: addRow("name", "url", isDir, size, …)
async function listFileFolder(url, prefix = '', out = [], depth = 0) {
  if (depth > 8 || out.length >= 5000) return out;
  const html = await (await readURL(url)).text();
  for (const m of html.matchAll(/addRow\(("(?:[^"\\]|\\.)*"),\s*("(?:[^"\\]|\\.)*"),\s*(\d)\s*,\s*(-?\d+)/g)) {
    const name = JSON.parse(m[1]), isDir = m[3] === '1';
    if (name === '..' || name.startsWith('.') || SKIP_DIR.test(name)) continue;
    const child = new URL(JSON.parse(m[2]), url).href;
    if (isDir) await listFileFolder(child.endsWith('/') ? child : child + '/', prefix + name + '/', out, depth + 1);
    else out.push({ rel: prefix + name, url: child, size: +m[4] });
    if (out.length >= 5000) break;
  }
  return out;
}
async function openFileFolder(url) {
  const name = nameOfURL(url) || '/';
  toast(`Reading ${name}…`);
  try {
    const files = await listFileFolder(url);
    addFolder({ name, files });
    addExtRecent({ name: name + '/', url });
  } catch (e) {
    toast(e.message, 7000);
  }
}

// Runs once when the page opens: index.html?open=file:///…  (folder if it ends with /), ?url=https://…
// If another Docs & Data tab already holds the opened files, they go there and this tab goes away
// (back to the page it came from, or closed), so files open as tabs in one Docs & Data tab.
async function extStartup() {
  checkApp();
  const q = new URLSearchParams(location.search);
  const urls = [...q.getAll('open'), ...q.getAll('url')];
  if (!urls.length) return;
  const r = await chrome.runtime.sendMessage({ cmd: 'dd-claim', urls }).catch(() => null);
  if (r?.handed) {
    if (history.length > 1) return history.back();
    return chrome.tabs.getCurrent(t => t && chrome.tabs.remove(t.id));
  }
  for (const url of urls) await openAddress(url);
}

// files sent here by the extension (this is the main Docs & Data tab)
let myTabId = null;
chrome.tabs.getCurrent(t => { myTabId = t?.id ?? null; });
chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.cmd !== 'dd-open' || m.tab !== myTabId) return;
  reply(true);
  (async () => { for (const url of m.urls) await openAddress(url); })().catch(e => toast(e.message, 7000));
});
