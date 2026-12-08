'use strict';
// What Docs & Data can do with a browser address. Shared by background.js and popup.js.
// Keep the extension list in step with EXT in web/core.js.
const DD_KINDS = {
  csv: 'csv tsv tab xlsx jsonl ndjson',
  doc: 'docx doc rtf odt',
  json: 'json geojson webmanifest',
  media: 'mp4 m4v webm mov ogv mkv mp3 wav m4a aac oga ogg flac opus png jpg jpeg gif webp svg bmp avif',
  pdf: 'pdf',
  text: 'txt md markdown log xml yaml yml ini toml cfg conf html htm css js mjs ts py sh sql rst tex srt vtt',
};
const DD_EXT = {};
for (const [kind, list] of Object.entries(DD_KINDS)) list.split(' ').forEach(e => DD_EXT[e] = kind);

const DD_LABEL = { csv: 'spreadsheet', doc: 'document', json: 'JSON file', media: 'file', pdf: 'PDF', text: 'text file' };
const ddVIEWER = chrome.runtime.getURL('index.html');
// Firefox doesn't let extension pages read file:// addresses: local files go to the desktop app instead
const DD_FIREFOX = location.protocol === 'moz-extension:';
const ddExtOf = url => (/\.([^./?#]+)(?:[?#]|$)/.exec(url)?.[1] || '').toLowerCase();
const ddNameOf = url => {
  try { return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '') || url; } catch { return url; }
};

// → { open, what, name, local, folder } — open is the viewer address, or null when the page can't be opened
function ddClassify(url) {
  const no = what => ({ open: null, what, name: '' });
  if (!url) return no('Docs & Data can’t read this tab’s address.');
  if (url.startsWith(ddVIEWER.replace('index.html', ''))) return no('This tab is already Docs & Data.');
  const view = (param, what, extra = {}) => ({ open: `${ddVIEWER}?${param}=${encodeURIComponent(url)}`, what, name: ddNameOf(url), ...extra });
  const path = url.split(/[?#]/)[0];
  if (url.startsWith('file://')) {
    if (path.endsWith('/')) return view('open', 'folder', { local: true, folder: true });
    const kind = DD_EXT[ddExtOf(path)];
    return kind ? view('open', DD_LABEL[kind], { local: true }) : no(`${ddNameOf(url)}: this file type isn’t supported.`);
  }
  if (!/^https?:/i.test(url)) return no('Open a file, folder, Google Doc or Sheet, video, or a link to a file.');
  const g = /^https?:\/\/docs\.google\.com\/(spreadsheets|document)\/(?:u\/\d+\/)?d\/[\w-]{20,}/.exec(url);
  if (g) return view('url', g[1] === 'spreadsheets' ? 'Google Sheet' : 'Google Doc', { name: g[1] === 'spreadsheets' ? 'Google Sheet' : 'Google Doc' });
  if (/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)[\w-]{11}|vimeo\.com\/(?:video\/)?\d+/.test(url)) return view('url', 'video', { name: 'Video' });
  if (DD_EXT[ddExtOf(path)]) return view('url', DD_LABEL[DD_EXT[ddExtOf(path)]]);
  return no('This page isn’t a file. Docs & Data opens files, folders, Google Docs and Sheets, and videos. Right-click a link to a file to open it.');
}
