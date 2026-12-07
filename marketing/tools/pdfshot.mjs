import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await ctx.addInitScript(() => localStorage.setItem('dd.settings', JSON.stringify({ theme: 'light' })));
const page = await ctx.newPage();
page.on('pageerror', e => console.log('ERR', e.message));
await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(800);
await page.evaluate(async () => {
  for (const t of [...tabs]) removeTab(t);
  const PL = await PdfLibs.write();
  const doc = await PL.PDFDocument.create();
  const f = await doc.embedFont(PL.StandardFonts.Helvetica), fb = await doc.embedFont(PL.StandardFonts.HelveticaBold);
  const p = doc.addPage([595, 842]);
  const ink = PL.rgb(0.106, 0.145, 0.188), mute = PL.rgb(0.36, 0.42, 0.47);
  p.drawRectangle({ x: 0, y: 792, width: 595, height: 50, color: PL.rgb(0.169, 0.349, 0.765) });
  p.drawText('NON-DISCLOSURE AGREEMENT', { x: 50, y: 810, size: 16, font: fb, color: PL.rgb(1, 1, 1) });
  p.drawText('Between Northwind Studio Ltd and Ava Patel', { x: 50, y: 750, size: 12, font: fb, color: ink });
  const lines = ['1. Each party will keep the other party\'s confidential information private', '   and use it only to evaluate the project described in Schedule A.', '2. Confidential information does not include information that is public,', '   already known, or independently developed.', '3. This agreement lasts for two years from the date signed below.', '4. On request, each party will return or delete confidential material.', '5. This agreement is governed by the laws of England and Wales.'];
  lines.forEach((l, i) => p.drawText(l, { x: 50, y: 715 - i * 20, size: 11, font: f, color: ink }));
  p.drawText('Signed for Northwind Studio Ltd', { x: 50, y: 520, size: 10, font: f, color: mute });
  p.drawLine({ start: { x: 50, y: 470 }, end: { x: 260, y: 470 }, thickness: 1, color: mute });
  p.drawText('Signed by Ava Patel', { x: 320, y: 520, size: 10, font: f, color: mute });
  p.drawLine({ start: { x: 320, y: 470 }, end: { x: 545, y: 470 }, thickness: 1, color: mute });
  p.drawText('Date: 7 December 2026', { x: 50, y: 440, size: 10, font: f, color: mute });
  doc.addPage([595, 842]);
  const bytes = await doc.save();
  addFolder({ name: 'Q1 Planning', quiet: true, files: [{ rel: 'contracts/Signed NDA.pdf', file: new File([bytes], 'Signed NDA.pdf') }, { rel: 'Budget 2026.csv', file: new File(['a'], 'Budget 2026.csv') }] });
  folders[0].open.add('contracts'); renderTree();
  await openRef({ name: 'Signed NDA.pdf', file: new File([bytes], 'Signed NDA.pdf') });
});
await page.waitForTimeout(2500);
await page.screenshot({ path: '/tmp/ddmk/shots/pdf-light.png' });
// try the signature menu
const sig = page.locator('button', { hasText: 'Signature' }).first();
if (await sig.count()) { await sig.click(); await page.waitForTimeout(400); await page.screenshot({ path: '/tmp/ddmk/shots/pdf-sigmenu.png' }); }
await browser.close(); console.log('ok');
