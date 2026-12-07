'use strict';
// Content script on file:// pages Chrome shows itself (folders, PDFs, text, images, video).
// Shows a small "Open in Docs & Data" pill at the bottom for a few seconds, then fades away.
// Hovering keeps it open. Buttons: Open · Always (auto-open this kind from now on) · ×.
(async () => {
  if (window.top !== window || document.getElementById('dd-suggest-host')) return;
  const url = location.href;
  const page = ddClassify(url);
  if (!page.open) return;

  const { suggest } = await chrome.storage.local.get({ suggest: true });
  if (!suggest) return;
  // dismissed for this address in this tab → don't nag again on reload
  const key = 'dd-suggest-off:' + url;
  try { if (sessionStorage.getItem(key)) return; } catch {}

  const ext = page.folder ? '' : ddExtOf(url.split(/[?#]/)[0]);
  const kind = page.folder ? 'folders' : `.${ext} files`;
  const SHOW_MS = 6000;

  const host = document.createElement('div');
  host.id = 'dd-suggest-host';
  host.style.cssText = 'all:initial;position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
<style>
  .pill { display:flex; align-items:center; gap:2px; padding:4px; border-radius:999px; background:#1b2530; color:#fff;
    font:13px/1 system-ui,-apple-system,"Segoe UI",sans-serif; box-shadow:0 4px 18px rgba(0,0,0,.28);
    opacity:0; transform:translateY(8px); transition:opacity .25s, transform .25s; }
  .pill.on { opacity:1; transform:none; }
  img { width:18px; height:18px; margin:0 4px 0 6px; }
  button { all:unset; cursor:pointer; padding:7px 10px; border-radius:999px; white-space:nowrap; }
  button:hover { background:rgba(255,255,255,.14); }
  .open { font-weight:600; background:#2b59c3; }
  .open:hover { background:#3a68d4; }
  .x { padding:7px 9px; opacity:.7; }
  .bar { position:absolute; left:16px; right:16px; bottom:1px; height:2px; border-radius:2px; background:rgba(255,255,255,.35);
    transform-origin:left; animation:t ${SHOW_MS}ms linear forwards; }
  .pill:hover .bar { animation-play-state:paused; }
  @keyframes t { to { transform:scaleX(0); } }
</style>
<div class="pill" role="dialog" aria-label="Open in Docs & Data">
  <img src="${chrome.runtime.getURL('icons/icon32.png')}" alt="">
  <button class="open">Open in Docs &amp; Data</button>
  <button class="always" title="Always open ${kind} in Docs &amp; Data">Always</button>
  <button class="x" title="Dismiss" aria-label="Dismiss">✕</button>
  <div class="bar"></div>
</div>`;
  const pill = root.querySelector('.pill');
  (document.body || document.documentElement).append(host);
  requestAnimationFrame(() => requestAnimationFrame(() => pill.classList.add('on')));

  let timer;
  const close = () => {
    clearTimeout(timer);
    pill.classList.remove('on');
    setTimeout(() => host.remove(), 300);
  };
  const arm = ms => { clearTimeout(timer); timer = setTimeout(close, ms); };
  arm(SHOW_MS);
  pill.addEventListener('mouseenter', () => clearTimeout(timer));
  pill.addEventListener('mouseleave', () => arm(2000));

  const open = () => chrome.runtime.sendMessage({ cmd: 'dd-open-in', urls: [url] }).catch(() => {});
  root.querySelector('.open').onclick = () => { close(); open(); };
  root.querySelector('.always').onclick = async () => {
    close();
    if (page.folder) await chrome.storage.local.set({ folders: true });
    else {
      const { always } = await chrome.storage.local.get({ always: [] });
      if (!always.includes(ext)) await chrome.storage.local.set({ always: [...always, ext] });
    }
    open();
  };
  root.querySelector('.x').onclick = () => {
    try { sessionStorage.setItem(key, '1'); } catch {}
    close();
  };
})();
