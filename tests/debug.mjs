import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message + '\n' + e.stack));
page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
await page.evaluate(() => window.PAS.newDocument(800, 600, { name: 'T' }));

// Try marquee
const res = await page.evaluate(() => {
  const P = window.PAS, T = window.Tools;
  T.setActive('marquee');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const pt = (x, y) => ({ clientX: r.left + x, clientY: r.top + y, pointerId: 11, button: 0, bubbles: true, pointerType: 'mouse', isPrimary: true });
  const out = {};
  try {
    c.dispatchEvent(new PointerEvent('pointerdown', pt(250, 200)));
    out.down = { drag: !!T.drag.marq };
    c.dispatchEvent(new PointerEvent('pointermove', pt(420, 340)));
    c.dispatchEvent(new PointerEvent('pointerup', pt(420, 340)));
    out.up = { mask: !!P.Sel.mask, bounds: P.Sel.bounds };
  } catch (e) { out.err = e.message; }
  return out;
});
console.log('marquee:', JSON.stringify(res, null, 1));
console.log('errors:', errs.slice(0, 5));

// setPointerCapture behavior check
const cap = await page.evaluate(() => {
  const c = document.querySelector('#view');
  try { c.setPointerCapture(99); return 'no-throw'; } catch (e) { return 'throws: ' + e.message; }
});
console.log('setPointerCapture(99):', cap);

// text tool
const t = await page.evaluate(() => {
  const P = window.PAS, T = window.Tools;
  T.setActive('text');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const before = P.Doc.layers.length;
  try {
    c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + 400, clientY: r.top + 300, pointerId: 12, button: 0, bubbles: true, pointerType: 'mouse' }));
  } catch (e) { return { err: e.message }; }
  return { before, after: P.Doc.layers.length, activeType: P.activeLayer().type };
});
console.log('text:', JSON.stringify(t));
console.log('all errors:', errs);
await browser.close();
