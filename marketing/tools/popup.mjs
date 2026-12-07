import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const ctx = await browser.newContext({ viewport: { width: 300, height: 320 }, deviceScaleFactor: 2 });
await ctx.addInitScript(() => {
  const ev = { addListener() {} };
  window.chrome = {
    runtime: { id: 'x', getURL: p => 'chrome-extension://x/' + p, sendMessage: async () => true, sendNativeMessage() {}, onMessage: ev, lastError: null },
    tabs: { query: async () => [{ id: 1, index: 0, url: 'https://example.com/downloads/sales-report-2026.csv' }], create() {}, update() {} },
    storage: { local: { get: async d => d, set() {} }, onChanged: ev },
    extension: { isAllowedFileSchemeAccess: cb => cb(true) },
  };
});
const page = await ctx.newPage();
page.on('pageerror', e => console.log('ERR', e.message));
await page.goto('http://localhost:8766/popup.html');
await page.waitForTimeout(500);
const h = await page.evaluate(() => document.body.scrollHeight);
await page.setViewportSize({ width: 300, height: h });
await page.screenshot({ path: '/tmp/ddmk/shots/popup.png' });
console.log('ok', h);
await browser.close();
