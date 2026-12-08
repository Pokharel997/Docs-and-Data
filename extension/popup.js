'use strict';
// Toolbar popup: open the current tab's file, folder, Google Doc/Sheet or video in Docs & Data.
const $ = id => document.getElementById(id);

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || tab?.pendingUrl || '';
  const page = ddClassify(url);

  $('page').innerHTML = '';
  if (page.open) {
    const b = document.createElement('b');
    b.textContent = page.name;
    $('page').append('This tab: ', b, ` (${page.what})`);
    $('page').title = url;
    $('open').textContent = page.folder ? 'Open folder in Docs & Data' : 'Open and edit in Docs & Data';
    $('open').classList.remove('hide');
    $('open').onclick = async () => {
      // opens in the existing Docs & Data tab if there is one (see openInDD in background.js)
      await chrome.runtime.sendMessage({ cmd: 'dd-open-in', urls: [url], near: { id: tab.id, index: tab.index } });
      window.close();
    };
    if (page.local && !page.folder) $('edit').classList.remove('hide');
    if (page.local && DD_FIREFOX) { // Firefox can't read local files here: the desktop app opens them
      $('open').classList.add('hide');
      $('edit').textContent = page.folder ? 'Open folder in the desktop app' : 'Open in the desktop app';
      $('edit').classList.remove('hide');
      $('edit').classList.add('primary');
    }
  } else {
    $('why').textContent = page.what;
    $('why').classList.remove('hide');
  }

  // needed for local pages and for opening finished downloads
  if (chrome.extension.isAllowedFileSchemeAccess && !DD_FIREFOX) {
    chrome.extension.isAllowedFileSchemeAccess(ok => $('access').classList.toggle('hide', ok));
  }
  $('perm').onclick = e => { e.preventDefault(); chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }); window.close(); };

  // local file → hand it to the desktop app through the native helper (or a datadocs:// link)
  $('edit').onclick = () => {
    const path = decodeURIComponent(new URL(url).pathname);
    chrome.runtime.sendNativeMessage('com.datadocs.host', { cmd: 'open', paths: [path] }, reply => {
      if (!chrome.runtime.lastError && reply?.ok) return window.close();
      chrome.tabs.update(tab.id, { url: 'datadocs://open?path=' + encodeURIComponent(path) });
      window.close();
    });
  };

  $('home').onclick = async () => {
    await chrome.tabs.create({ url: ddVIEWER, index: tab ? tab.index + 1 : undefined });
    window.close();
  };

  const prefs = await chrome.storage.local.get({ folders: true, downloads: true, autoOpen: true, suggest: true, always: [] });
  // file types switched to auto-open by the pill's "Always" button
  if (prefs.always.length) {
    $('alwaysList').textContent = prefs.always.map(e => '.' + e).join(', ');
    $('always').classList.remove('hide');
  }
  $('alwaysReset').onclick = e => { e.preventDefault(); chrome.storage.local.set({ always: [] }); $('always').classList.add('hide'); };
  for (const key of ['folders', 'downloads', 'autoOpen', 'suggest']) {
    $(key).checked = prefs[key];
    $(key).onchange = e => { chrome.storage.local.set({ [key]: e.target.checked }); $('autoOpen').disabled = !$('downloads').checked; };
  }
  $('autoOpen').disabled = !prefs.downloads;
})();
