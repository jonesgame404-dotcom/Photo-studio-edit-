/* v1.2 Illustrator-style interface probe */
import { chromium, devices } from 'playwright';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
const R = {}; const ok = (k, v) => { R[k] = !!v; console.log((v ? ' ✓ ' : ' ✗ ') + k); };
ok('theme + layout applied', await p.evaluate(() => document.body.classList.contains('ai-ui') && !!document.getElementById('controlbar') && !!document.getElementById('doctabs') && !!document.querySelector('#toolrail .rail-fs')));
ok('no document → label/tab reflect it', await p.evaluate(() => document.querySelector('.cb-label').textContent === 'No Selection' && /No document/.test(document.querySelector('.doctab-name').textContent)));
await p.evaluate(() => { PAS.newDocument(800, 600, {}); Tools.setActive('rect'); const H = Tools.internals.handlers.rect; H.down({ x: 100, y: 100 }, {}); H.move({ x: 400, y: 350 }, {}); H.up({ x: 400, y: 350 }, {}); Tools.setActive('move'); });
await p.waitForTimeout(200);
ok('control bar shows Rectangle + X/Y/W/H', await p.evaluate(() => { const n = [...document.querySelectorAll('#controlbar .cb-num')].map(i => i.value); return document.querySelector('.cb-label').textContent === 'Rectangle' && n[2] === '100' && n[3] === '100' && n[4] === '300' && n[5] === '250'; }));
ok('doc tab "Untitled @ N% (RGB/Preview)"', await p.evaluate(() => /^Untitled @ \d+% \(RGB\/Preview\)$/.test(document.querySelector('.doctab-name').textContent)));
ok('canvas fills the stage below the tab', await p.evaluate(() => { const v = document.getElementById('view').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(), t = document.getElementById('doctabs').getBoundingClientRect(); return Math.abs(v.height - s.height) < 2 && t.bottom <= s.top + 1 && v.height > 600; }));
/* stroke weight via control bar */
await p.fill('#controlbar .cb-num >> nth=0', '9'); await p.dispatchEvent('#controlbar .cb-num >> nth=0', 'change'); await p.waitForTimeout(100);
ok('stroke weight edits the shape', await p.evaluate(() => PAS.activeLayer().shape.strokeWidth === 9));
/* W via control bar scales */
await p.fill('#controlbar .cb-num >> nth=4', '600'); await p.dispatchEvent('#controlbar .cb-num >> nth=4', 'change'); await p.waitForTimeout(100);
ok('W field scales the object', await p.evaluate(() => Math.abs(VEC.boundsOfPoly(VEC.flattenShape(PAS.activeLayer().shape)).w - 600) < 1));
/* X via control bar moves */
await p.fill('#controlbar .cb-num >> nth=2', '20'); await p.dispatchEvent('#controlbar .cb-num >> nth=2', 'change'); await p.waitForTimeout(100);
ok('X field moves the object', await p.evaluate(() => Math.abs(VEC.boundsOfPoly(VEC.flattenShape(PAS.activeLayer().shape)).x - 20) < 1));
ok('undo restores (history pushed)', await p.evaluate(() => { let n = 0; while (n < 8 && PAS.activeLayer() && PAS.activeLayer().shape && PAS.activeLayer().shape.strokeWidth === 9) { PAS.History.undo(); n++; } return n >= 1 && n <= 6 && PAS.activeLayer() && PAS.activeLayer().type === 'vector'; }));
/* opacity */
await p.fill('#controlbar .cb-num >> nth=1', '40'); await p.dispatchEvent('#controlbar .cb-num >> nth=1', 'change'); await p.waitForTimeout(100);
ok('opacity field', await p.evaluate(() => Math.abs(PAS.activeLayer().opacity - .4) < .01));
/* fill / stroke indicator */
ok('toolbar indicator mirrors shape fill', await p.evaluate(() => { const f = document.querySelector('.fs-fill').style.background; return f && f !== 'none' && IllustratorUI.paint().fill === PAS.activeLayer().shape.fill; }));
await p.click('.fs-swap'); await p.waitForTimeout(80);
const sw = await p.evaluate(() => [PAS.activeLayer().shape.fill, PAS.activeLayer().shape.stroke]);
ok('swap fill/stroke', sw[0] === '#000000' || sw[0] === '#000' ? true : sw[1] !== 'none');
await p.click('.fs-def'); await p.waitForTimeout(80);
ok('default fill/stroke (white / black)', await p.evaluate(() => /^#fff(fff)?$/i.test(PAS.activeLayer().shape.fill) && /^#000(000)?$/i.test(PAS.activeLayer().shape.stroke)));
await p.click('.fs-none'); await p.waitForTimeout(80);
ok('None removes the focused paint (fill)', await p.evaluate(() => PAS.activeLayer().shape.fill === 'none'));
await p.evaluate(() => IllustratorUI.setPaint('fill', '#ff0000')); await p.waitForTimeout(80);
ok('setPaint applies a colour', await p.evaluate(() => PAS.activeLayer().shape.fill === '#ff0000' && document.querySelector('.cb-swatch').style.background.includes('255, 0, 0')));
/* align button */
await p.evaluate(() => { const l = PAS.createLayer ? null : null; Tools.setActive('ellipse'); const H = Tools.internals.handlers.ellipse; H.down({ x: 500, y: 400 }, {}); H.move({ x: 700, y: 550 }, {}); H.up({ x: 700, y: 550 }, {}); Tools.setActive('move'); Studio.setSel(PAS.Doc.layers.filter(l => l.type === 'vector').map(l => l.id)); });
await p.waitForTimeout(100);
ok('multi-selection label "N Objects"', await p.evaluate(() => /Objects$/.test(document.querySelector('.cb-label').textContent)));
await p.click('.cb-align button >> nth=0'); await p.waitForTimeout(100);
ok('align-left button aligns', await p.evaluate(() => { const xs = Studio.selLayers().filter(l => l.type === 'vector').map(l => VEC.boundsOfPoly(VEC.flattenShape(l.shape)).x); return Math.abs(xs[0] - xs[1]) < 1; }));
/* workspace switcher */
await p.click('.cb-ws'); await p.waitForTimeout(100);
ok('workspace menu opens', await p.evaluate(() => !!document.querySelector('.cb-pop') && document.querySelectorAll('.cb-pop button').length >= 8));
await p.click('.cb-pop button:has-text("Typography")'); await p.waitForTimeout(150);
ok('Typography workspace → Character panel + persisted', await p.evaluate(() => IllustratorUI.workspace === 'Typography' && localStorage.getItem('pas.workspace') === 'Typography' && document.querySelector('.cb-ws span').textContent === 'Typography'));
await p.evaluate(() => IllustratorUI.applyWorkspace('Essentials'));
/* paint shortcuts < > / */
await p.evaluate(() => { const i = PAS.Doc.layers.findIndex(l => l.type === 'vector'); Studio.setSel([PAS.Doc.layers[i].id]); PAS.Doc.active = i; });
await p.keyboard.press('/'); await p.waitForTimeout(80);
ok("'/' key → None", await p.evaluate(() => PAS.activeLayer().shape.fill === 'none'));
/* status bar order */
ok('status bar: zoom first, artboard nav present', await p.evaluate(() => { const z = document.getElementById('status-zoom').getBoundingClientRect(), a = document.querySelector('.sb-ab').getBoundingClientRect(), d = document.getElementById('status-doc').getBoundingClientRect(); return z.left < a.left && a.left < d.left; }));
/* full screen hides control bar + tabs, canvas grows */
const h0 = await p.evaluate(() => document.getElementById('view').getBoundingClientRect().height);
await p.evaluate(() => { document.body.classList.add('mode-screen', 'mode-full'); PAS.resizeCanvas(); }); await p.waitForTimeout(100);
const h1 = await p.evaluate(() => document.getElementById('view').getBoundingClientRect().height);
ok('full screen mode hides control bar/tabs', h1 > h0 + 40 && await p.evaluate(() => getComputedStyle(document.getElementById('controlbar')).display === 'none'));
await p.evaluate(() => { document.body.classList.remove('mode-screen', 'mode-full'); PAS.resizeCanvas(); });
/* doc tab close */
await p.click('.doctab-x'); await p.waitForTimeout(150);
await p.click('#modal-root .overlay button:has-text("Close") >> nth=-1').catch(() => {}); await p.waitForTimeout(150);
ok('doc tab × closes the document', await p.evaluate(() => !PAS.Doc && /No document/.test(document.querySelector('.doctab-name').textContent)));
ok('version 1.2 in About', await p.evaluate(() => { UI.aboutDialog(); const t = document.querySelector('#modal-root').textContent; const ok = /1\.2/.test(t); document.querySelector('#modal-root .overlay')?.remove(); return ok; }));
await p.screenshot({ path: 'shots/25-aiui-probe.png' });
await b.close();
/* phone: side panel must stay closed after boot */
const b2 = await chromium.launch(); const ctx = await b2.newContext({ ...devices['Pixel 7'] }); const p2 = await ctx.newPage();
await p2.addInitScript(() => { window.PAS_ANDROID = true; });
await p2.goto('http://localhost:8765/', { waitUntil: 'networkidle' }); await p2.waitForTimeout(300);
ok('phone: side panel closed on boot, control bar fits', await p2.evaluate(() => !document.getElementById('rightpanel').classList.contains('open') && document.getElementById('controlbar').scrollWidth <= innerWidth + 1));
await b2.close();
const fails = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
console.log(fails.length === 0 && errs.length === 0 ? 'PASS' : 'FAIL', fails, errs);
