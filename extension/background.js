'use strict';
if (typeof importScripts === 'function' && typeof DD_FIREFOX === 'undefined') importScripts('pages.js');
// Docs & Data extension service worker:
//  • file:// links to supported files and folders open in the viewer instead of Chrome's plain view
//  • toolbar button → popup that opens the current tab (file, folder, Google Doc/Sheet, video) in Docs & Data
//  • right-click a link or a page → "Open in Docs & Data"; Alt+Shift+D opens the current tab
//  • finished downloads of supported files open automatically (videos and audio: offered in a notification)
//  • other local pages get a short "Open in Docs & Data" pill (suggest.js)
const VIEWER = chrome.runtime.getURL('index.html');
// shown by the viewer when opened from a file:// address (Chrome shows PDFs, images, video and HTML well itself)
const TAKE = new Set(['csv', 'tsv', 'tab', 'xlsx', 'jsonl', 'ndjson', 'docx', 'json', 'geojson', 'md', 'markdown', 'yaml', 'yml', 'xml', 'srt', 'vtt', 'log']);
// opened after a download (automatically, or offered when "open automatically" is off)
const MEDIA = new Set(['mp4', 'webm', 'mov', 'mkv', 'mp3', 'm4a']);
const OFFER = new Set([...TAKE, 'tsv', 'pdf', 'txt', 'pptx', 'sqlite', 'db', 'zip', ...MEDIA]);

const extOf = url => (/\.([^./?#]+)(?:[?#]|$)/.exec(url)?.[1] || '').toLowerCase();
const viewerURL = (param, url) => `${VIEWER}?${param}=${encodeURIComponent(url)}`;
const fileURLOf = path => 'file://' + (path.startsWith('/') ? '' : '/') + path.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/');
const nameOf = p => decodeURIComponent(p.split(/[\\/]/).filter(Boolean).pop() || p);

async function prefs() {
  return chrome.storage.local.get({ folders: true, downloads: true, autoOpen: true, suggest: true, always: [] });
}

// ---------------------------------------------------------------- menus, toolbar, shortcut
async function makeMenus() {
  const p = await prefs();
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'link', title: 'Open link in Docs & Data', contexts: ['link'] });
  chrome.contextMenus.create({ id: 'page', title: 'Open this page in Docs & Data', contexts: ['page', 'frame', 'video', 'audio', 'image'] });
  chrome.contextMenus.create({ id: 'folders', title: 'Open file:// folders in Docs & Data', type: 'checkbox', checked: p.folders, contexts: ['action'] });
  chrome.contextMenus.create({ id: 'downloads', title: 'Open finished downloads in Docs & Data', type: 'checkbox', checked: p.downloads, contexts: ['action'] });
  chrome.contextMenus.create({ id: 'autoOpen', title: 'Open downloads automatically (don’t ask)', type: 'checkbox', checked: p.autoOpen, contexts: ['action'] });
  chrome.contextMenus.create({ id: 'suggest', title: 'Suggest Docs & Data on local files', type: 'checkbox', checked: p.suggest, contexts: ['action'] });
}
chrome.runtime.onInstalled.addListener(makeMenus);
chrome.runtime.onStartup.addListener(makeMenus);
// the popup changes the same settings
chrome.storage.onChanged.addListener(changes => {
  for (const key of ['folders', 'downloads', 'autoOpen', 'suggest']) if (key in changes) chrome.contextMenus.update(key, { checked: changes[key].newValue }, () => void chrome.runtime.lastError);
});

// ---------------------------------------------------------------- one Docs & Data tab for opened files
// Files, folders, links and downloads all open as tabs inside a single Docs & Data browser tab (the "main" one)
// instead of a new browser tab each. Its id lives in session storage so it survives the worker sleeping.
let queue = Promise.resolve(); // one open at a time, so two quick opens don't both make a new tab
const serial = fn => (queue = queue.then(fn, fn));

async function mainTab() {
  const { main } = await chrome.storage.session.get('main');
  if (main == null) return null;
  if (!chrome.runtime.getContexts) { // Firefox
    const t = await chrome.tabs.get(main).catch(() => null);
    return t && (!t.url || t.url.startsWith(VIEWER)) ? { tabId: t.id, windowId: t.windowId } : null;
  }
  const [ctx] = await chrome.runtime.getContexts({ contextTypes: ['TAB'], tabIds: [main] }).catch(() => []);
  return ctx?.documentUrl?.startsWith(VIEWER) ? ctx : null;
}

// hand addresses to the main tab and bring it forward → false if there's no main tab to take them
async function sendToMain(urls, except) {
  const ctx = await mainTab();
  if (!ctx || ctx.tabId === except) return false;
  const ok = await chrome.runtime.sendMessage({ cmd: 'dd-open', tab: ctx.tabId, urls }).catch(() => false);
  if (!ok) return false;
  chrome.tabs.update(ctx.tabId, { active: true }, () => void chrome.runtime.lastError);
  chrome.windows.update(ctx.windowId, { focused: true }, () => void chrome.runtime.lastError);
  return true;
}

// open addresses (file://…, https://…) in Docs & Data: in the main tab, or a new one that becomes main
const openInDD = (urls, near) => serial(async () => {
  if (await sendToMain(urls)) return;
  const q = urls.map(u => `${u.startsWith('file:') ? 'open' : 'url'}=${encodeURIComponent(u)}`).join('&');
  const tab = await chrome.tabs.create({ url: `${VIEWER}?${q}`, index: near ? near.index + 1 : undefined, openerTabId: near?.id });
  await chrome.storage.session.set({ main: tab.id });
});

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  // the popup's Open button
  if (m?.cmd === 'dd-open-in') { openInDD(m.urls, m.near || sender.tab).then(() => reply(true), () => reply(false)); return true; }
  // a Docs & Data page that was opened with ?open=/?url= (e.g. a file:// link): pass its files to the main
  // tab if there is one (→ handed: the page goes away), otherwise it becomes the main tab itself
  if (m?.cmd === 'dd-claim' && sender.tab) {
    serial(async () => {
      if (await sendToMain(m.urls, sender.tab.id)) return reply({ handed: true });
      await chrome.storage.session.set({ main: sender.tab.id });
      reply({ handed: false });
    });
    return true;
  }
});

function openInViewer(url, tab) {
  if (url.startsWith(VIEWER)) return; // already Docs & Data
  // a link or page Docs & Data doesn't recognise still goes to the viewer, which explains why it can't open it
  openInDD([url], tab);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (['folders', 'downloads', 'autoOpen', 'suggest'].includes(info.menuItemId)) {
    chrome.storage.local.set({ [info.menuItemId]: info.checked });
    return;
  }
  const url = info.menuItemId === 'link' ? info.linkUrl
    : info.srcUrl && info.mediaType ? info.srcUrl // right-clicked a video, audio or image
    : info.frameUrl || info.pageUrl;
  if (url) openInViewer(url, tab);
});

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== 'open-page') return;
  tab ||= (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (tab?.url) openInViewer(tab.url, tab);
});

// ---------------------------------------------------------------- file:// links
const recent = new Map(); // url → time redirected (so the matching download isn't opened twice)
chrome.webNavigation.onBeforeNavigate.addListener(async d => {
  if (d.frameId !== 0 || DD_FIREFOX) return;
  const isFolder = d.url.split(/[?#]/)[0].endsWith('/');
  const p = await prefs();
  // files Chrome shows itself (PDF, text, media) are taken only after "Always" on the suggestion pill
  if (isFolder ? !p.folders : !(TAKE.has(extOf(d.url)) || p.always.includes(extOf(d.url)))) return;
  recent.set(d.url, Date.now());
  chrome.tabs.update(d.tabId, { url: viewerURL('open', d.url) });
}, { url: [{ schemes: ['file'] }] });

// .xlsx / .docx from file:// start a download in Chrome instead of a page: cancel it, the viewer shows the file
chrome.downloads.onCreated.addListener(item => {
  const url = item.finalUrl || item.url;
  if (DD_FIREFOX || !url.startsWith('file:') || !TAKE.has(extOf(url))) return;
  chrome.downloads.cancel(item.id, () => chrome.downloads.erase({ id: item.id }));
  if (Date.now() - (recent.get(url) || 0) > 5000) openInDD([url]);
});

// ---------------------------------------------------------------- finished downloads
// Supported files open in Docs & Data as soon as they finish (reading them needs "Allow access to file URLs").
// Videos/audio, and everything when "Open downloads automatically" is off, get a notification instead.
const fileAccess = () => new Promise(res => chrome.extension.isAllowedFileSchemeAccess(res));
// Firefox: the page can't read the downloaded file, so it fetches the file's web address again
const downloadURL = item => DD_FIREFOX ? (/^https?:/i.test(item.finalUrl || item.url || '') ? item.finalUrl || item.url : null) : fileURLOf(item.filename);
chrome.downloads.onChanged.addListener(async delta => {
  if (delta.state?.current !== 'complete') return;
  const p = await prefs();
  if (!p.downloads) return;
  const [item] = await chrome.downloads.search({ id: delta.id });
  if (!item?.filename || !OFFER.has(extOf(item.filename))) return;
  // files Docs & Data saved itself (save dialog fallback, "Open in app") aren't reopened
  if (item.byExtensionId === chrome.runtime.id || (item.url || '').startsWith(`blob:${chrome.runtime.getURL('')}`)) return;
  if (DD_FIREFOX && !downloadURL(item)) return; // a blob: or data: download: nothing to fetch again
  if (p.autoOpen && !MEDIA.has(extOf(item.filename))) {
    if (DD_FIREFOX || await fileAccess()) return openInDD([downloadURL(item)]);
    // without file access the page couldn't read it: say how to fix that instead
    return chrome.notifications.create('access:' + item.id, {
      type: 'basic', iconUrl: 'icons/icon128.png', priority: 1,
      title: 'Docs & Data can’t open downloads yet',
      message: 'Turn on “Allow access to file URLs” for Docs & Data (click to open the setting).',
    });
  }
  chrome.notifications.create('dl:' + item.id, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'Download finished',
    message: `Open ${nameOf(item.filename)} in Docs & Data?${DD_FIREFOX ? ' (click)' : ''}`,
    ...(DD_FIREFOX ? {} : { buttons: [{ title: 'Open' }] }), // Firefox has no notification buttons
    priority: 0,
  });
});

async function openDownload(id) {
  if (id.startsWith('access:')) {
    chrome.notifications.clear(id);
    return chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
  }
  if (!id.startsWith('dl:')) return;
  chrome.notifications.clear(id);
  const [item] = await chrome.downloads.search({ id: +id.slice(3) });
  const url = item?.filename && downloadURL(item);
  if (url) openInDD([url]);
}
chrome.notifications.onClicked.addListener(openDownload);
chrome.notifications.onButtonClicked?.addListener(openDownload);
