import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const W = 1440, H = 900;
const budget = `Category,Q1,Q2,Q3,Q4,Total
Salaries,42000,42000,44500,44500,=SUM(B2:E2)
Marketing,8500,12000,9800,15400,=SUM(B3:E3)
Cloud hosting,3100,3250,3400,3900,=SUM(B4:E4)
Office & equipment,2400,1800,2100,2600,=SUM(B5:E5)
Travel,1900,3600,2800,4100,=SUM(B6:E6)
Software licences,1250,1250,1400,1400,=SUM(B7:E7)
Training,900,1500,1100,2200,=SUM(B8:E8)
Contractors,6000,7500,5200,8800,=SUM(B9:E9)
Total,=SUM(B2:B9),=SUM(C2:C9),=SUM(D2:D9),=SUM(E2:E9),=SUM(F2:F9)`;
const docHTML = `<h1>Product launch plan</h1><p><b>Owner:</b> Marketing · <b>Launch:</b> 3 March 2027</p><h2>Goals</h2><ul><li>Reach 5,000 active users in the first quarter</li><li>Ship the desktop app on macOS, Linux and Windows</li><li>Publish the browser extension in the Chrome Web Store</li></ul><h2>Timeline</h2><table><tr><th>Milestone</th><th>Date</th><th>Owner</th></tr><tr><td>Beta testers onboarded</td><td>12 Jan</td><td>Product</td></tr><tr><td>Store listing approved</td><td>9 Feb</td><td>Engineering</td></tr><tr><td>Launch day</td><td>3 Mar</td><td>Marketing</td></tr></table><h2>Notes</h2><p>Every document, spreadsheet and PDF opens in its own tab, so the whole team works from one window. Files save straight back to disk with automatic backups.</p>`;
const v1 = `SERVICE AGREEMENT\n\n1. Term: 12 months from the start date.\n2. Fee: $4,500 per month, invoiced monthly.\n3. Payment due within 30 days.\n4. Either party may end the agreement with 60 days notice.\n5. Support hours: 9:00-17:00, Monday to Friday.\n6. Data is stored in the EU.\n7. Governing law: Ireland.`;
const v2 = `SERVICE AGREEMENT\n\n1. Term: 24 months from the start date.\n2. Fee: $4,200 per month, invoiced monthly.\n3. Payment due within 30 days.\n4. Either party may end the agreement with 90 days notice.\n5. Support hours: 8:00-20:00, Monday to Saturday.\n6. Data is stored in the EU.\n7. Governing law: Ireland.\n8. Annual price review each January.`;
const json = JSON.stringify({ store: 'Docs & Data', orders: [{ id: 1042, customer: 'Ava Patel', items: 3, total: 128.5, paid: true }, { id: 1043, customer: 'Liam Chen', items: 1, total: 42, paid: false }, { id: 1044, customer: 'Sofia Rossi', items: 5, total: 310.25, paid: true }] }, null, 2);

async function shot(name, theme, setup, { side = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await ctx.addInitScript(t => { localStorage.setItem('dd.settings', JSON.stringify({ theme: t, backups: true })); }, theme);
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(name, 'ERR', e.message));
  await page.goto('http://localhost:8765/index.html');
  await page.waitForTimeout(800);
  await page.evaluate(async ({ setup, data, side }) => {
    const f = (n, t) => ({ name: n, file: new File([t], n) });
    window.__d = data; window.__f = f;
    for (const t of [...tabs]) removeTab(t);
    addFolder({ name: 'Q1 Planning', quiet: true, files: [
      { rel: 'Budget 2026.csv', file: new File([data.budget], 'Budget 2026.csv') },
      { rel: 'Launch plan.docx', file: new File(['x'], 'Launch plan.docx') },
      { rel: 'orders.json', file: new File([data.json], 'orders.json') },
      { rel: 'contracts/Agreement v1.txt', file: new File([data.v1], 'Agreement v1.txt') },
      { rel: 'contracts/Agreement v2.txt', file: new File([data.v2], 'Agreement v2.txt') },
      { rel: 'contracts/Signed NDA.pdf', file: new File(['x'], 'Signed NDA.pdf') },
      { rel: 'Meeting notes.md', file: new File(['# Notes'], 'Meeting notes.md') },
      { rel: 'Team photo.jpg', file: new File(['x'], 'Team photo.jpg') },
    ] });
    folders[0].open.add('contracts'); renderTree();
    if (!side) $('#app').classList.add('noside');
    await (new Function('return (async () => {' + setup + '})()'))();
  }, { setup, data: { budget, docHTML, v1, v2, json }, side });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `/tmp/ddmk/shots/${name}.png` });
  await ctx.close();
  console.log('ok', name);
}
const sheetSetup = `
  const t = addTab('csv', 'Budget 2026.csv'); CsvView(t, { text: __d.budget, format: 'csv' });
  const d = addTab('doc', 'Launch plan.docx', { background: true }); DocView(d, __d.docHTML);
  const j = addTab('json', 'orders.json', { background: true }); JsonView(j, __d.json);
  const p = addTab('pdf', 'Signed NDA.pdf', { background: true });
  activate(t);`;
await shot('sheet-light', 'light', sheetSetup);
await shot('sheet-dark', 'dark', sheetSetup);
await shot('doc-light', 'light', sheetSetup + `activate(tabs.find(x => x.kind === 'doc'));`);
await shot('json-dark', 'dark', sheetSetup + `activate(tabs.find(x => x.kind === 'json')); document.querySelector('.view.active [data-mode=tree], .view:not(.hide) button')?.click;`);
await shot('compare-light', 'light', sheetSetup + `compareSides({ name: 'Agreement v1.txt', text: __d.v1 }, { name: 'Agreement v2.txt', text: __d.v2 });`);
await shot('chart-light', 'light', sheetSetup + `const rows = __d.budget.split('\\n').slice(1, 9).map(l => l.split(',')).map(r => [r[0], r[1], r[2], r[3], r[4], String([1,2,3,4].reduce((s, i) => s + +r[i], 0))]); const c = addTab('chart', 'Chart - Budget 2026'); ChartView(c, { headers: ['Category','Q1','Q2','Q3','Q4','Total'], rows, x: 0, y: 5, type: 'bar', agg: 'sum', source: 'Budget 2026.csv' });`);
await shot('home-light', 'light', `newHomeTab();`, { side: false });
await shot('home-dark', 'dark', `newHomeTab();`, { side: false });
await browser.close();
