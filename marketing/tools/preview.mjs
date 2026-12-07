import { chromium } from 'playwright-core';
const [,, name, w, h] = process.argv; // page size in px at 96dpi
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
await page.emulateMedia({ media: 'print' });
await page.goto(`http://localhost:8767/src/${name}.html`, { waitUntil: 'networkidle' });
const n = await page.evaluate(() => document.querySelectorAll('.page').length);
for (let i = 0; i < n; i++) {
  const el = (await page.$$('.page'))[i];
  await el.screenshot({ path: `/tmp/ddmk/pv-${name}-${i + 1}.png` });
}
console.log(name, n, 'pages');
await browser.close();
