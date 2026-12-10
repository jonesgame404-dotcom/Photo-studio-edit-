import { chromium, devices } from 'playwright';
const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
await p.evaluate(() => Laptop.open()); await p.waitForTimeout(150);
await p.evaluate(() => { PAS.newDocument(400, 300, {}); Tools.setActive('crop'); const H = Tools.internals.handlers.crop; H.down({ x: 50, y: 50 }, {}); H.move({ x: 250, y: 200 }, {}); H.up({ x: 250, y: 200 }, {}); });
const before = await p.evaluate(() => [PAS.Doc.width, PAS.Doc.height, !!Tools.cropState]);
await p.tap('.lp-key[data-k="Enter"]'); await p.waitForTimeout(200);
const after = await p.evaluate(() => [PAS.Doc.width, PAS.Doc.height, document.activeElement.tagName]);
console.log('crop before', before, 'after tap Enter', after);
// pen: two clicks then Enter
await p.evaluate(() => { Tools.setActive('pen'); const H = Tools.internals.handlers.pen; for (const pt of [{ x: 20, y: 20 }, { x: 120, y: 40 }, { x: 60, y: 120 }]) { H.down(pt, {}); H.up(pt, {}); } });
const n0 = await p.evaluate(() => PAS.Doc.layers.length);
await p.tap('.lp-key[data-k="Enter"]'); await p.waitForTimeout(200);
const n1 = await p.evaluate(() => PAS.Doc.layers.length);
console.log('pen layers before/after Enter', n0, n1);
// polygonal lasso: 3 clicks then Enter closes selection
await p.evaluate(() => { Tools.setActive('polylasso'); const H = Tools.internals.handlers.polylasso; for (const pt of [{ x: 10, y: 10 }, { x: 150, y: 20 }, { x: 80, y: 150 }]) { H.down(pt, {}); H.up(pt, {}); } });
await p.tap('.lp-key[data-k="Enter"]'); await p.waitForTimeout(200);
const selMade = await p.evaluate(() => !!PAS.Sel.mask && !!PAS.Sel.bounds);
await p.tap('.lp-key[data-k="Escape"]'); await p.waitForTimeout(200);
const selCleared = await p.evaluate(() => !PAS.Sel.mask);
console.log('polylasso Enter → selection', selMade, '· Esc → cleared', selCleared);
// Enter while focus is in the rail (button focused) still works for crop
await p.evaluate(() => { Tools.setActive('crop'); const H = Tools.internals.handlers.crop; H.down({ x: 10, y: 10 }, {}); H.move({ x: 110, y: 110 }, {}); H.up({ x: 110, y: 110 }, {}); document.querySelector('#toolrail button').focus(); });
await p.tap('.lp-key[data-k="Enter"]'); await p.waitForTimeout(200);
const crop2 = await p.evaluate(() => [PAS.Doc.width, PAS.Doc.height]);
console.log('crop with rail button focused', crop2);
console.log(after[0] === 200 && n1 === n0 + 1 && selMade && selCleared && crop2[0] === 100 ? 'PASS' : 'FAIL', errs);
await b.close();
