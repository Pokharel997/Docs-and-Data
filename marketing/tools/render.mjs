import { chromium } from 'playwright-core';
const [,, kind, ...names] = process.argv;
const base = 'http://localhost:8767/src/';
const out = '/Users/pokharel997/Documents/Projects/Data&Docs/marketing/';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
for (const n of names) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(n, 'ERR', e.message));
  page.on('requestfailed', r => console.log(n, 'MISSING', r.url()));
  await page.goto(base + n + '.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  if (kind === 'png') { await page.screenshot({ path: out + n.replace('image-', 'images/') + '.png' }); }
  else { await page.pdf({ path: out + n + '.pdf', printBackground: true, preferCSSPageSize: true }); await page.setViewportSize({ width: 1240, height: 1754 }); }
  console.log('ok', n);
  await ctx.close();
}
await browser.close();
