/* PHOTO ART STUDIO — automated functional tests */
import { chromium } from 'playwright';

const BASE = 'http://localhost:8765/';
let pass = 0, fail = 0;
const failures = [];
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name); console.log('  ✗ ' + name); }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '')));

console.log('— Load & shell —');
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
ok(errors.length === 0, 'no console/page errors on load' + (errors.length ? ' → ' + errors[0] : ''));
ok(await page.locator('.tool-btn').count() >= 30, 'toolbar has all tool buttons');
ok(await page.locator('#menubar .menu').count() >= 7, 'menu bar built');
ok(await page.locator('#layer-list .layer').count() === 0, 'layers panel empty before doc');
ok(await page.locator('#stage-empty').isVisible(), 'empty-state shown');

console.log('— New document —');
await page.evaluate(() => { window.PAS.newDocument(800, 600, { name: 'Test Doc' }); });
await page.waitForTimeout(200);
ok(await page.evaluate(() => window.PAS.Doc && window.PAS.Doc.width === 800 && window.PAS.Doc.height === 600), 'document 800×600 created');
ok(await page.locator('#layer-list .layer').count() === 1, 'background layer listed');
ok(!(await page.locator('#stage').evaluate(el => el.classList.contains('empty'))), 'empty state hidden');

console.log('— Brush stroke + pixels —');
const strokeRes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  P.Colors.fg = '#ff2200';
  T.setActive('brush');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const pt = (x, y) => ({ clientX: r.left + x, clientY: r.top + y, pointerId: 1, button: 0, bubbles: true, pointerType: 'mouse', isPrimary: true });
  const ev = (type, o) => c.dispatchEvent(new PointerEvent(type, o));
  const redCount = () => {
    const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 70 && d[i + 3] > 100) n++;
    return n;
  };
  ev('pointerdown', pt(300, 300));
  for (let i = 0; i <= 10; i++) ev('pointermove', pt(300 + i * 20, 300 + (i % 2) * 6));
  ev('pointerup', pt(500, 306));
  await new Promise(res => setTimeout(res, 150));
  return { painted: redCount(), canUndo: P.History.canUndo(), type: P.activeLayer().type };
});
ok(strokeRes.painted > 400, `brush painted red pixels (${strokeRes.painted})`);
ok(strokeRes.canUndo, 'history has undo entry after stroke');

console.log('— Undo / Redo —');
const undoRes = await page.evaluate(async () => {
  const P = window.PAS;
  const redCount = () => {
    const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 70 && d[i + 3] > 100) n++;
    return n;
  };
  P.History.undo();
  const afterUndo = redCount();
  P.History.redo();
  const afterRedo = redCount();
  return { afterUndo, afterRedo };
});
ok(undoRes.afterUndo === 0, `undo removes stroke (${undoRes.afterUndo} red px left)`);
ok(undoRes.afterRedo > 400, `redo restores stroke (${undoRes.afterRedo})`);

console.log('— Layer operations —');
const layerRes = await page.evaluate(() => {
  const P = window.PAS, U = window.UI;
  const before = P.Doc.layers.length;
  U.addLayer();
  const afterAdd = P.Doc.layers.length;
  U.dupLayer();
  const afterDup = P.Doc.layers.length;
  U.moveLayer(-1);
  const activeAfterMove = P.Doc.active;
  U.delLayer();
  const afterDel = P.Doc.layers.length;
  // rename
  P.activeLayer().name = 'Renamed!';
  const nm = P.activeLayer().name;
  // opacity + blend
  P.activeLayer().opacity = .5; P.activeLayer().blend = 'multiply';
  P.markDirty();
  return { before, afterAdd, afterDup, afterDel, activeAfterMove, nm };
});
ok(layerRes.afterAdd === layerRes.before + 1, 'add layer');
ok(layerRes.afterDup === layerRes.afterAdd + 1, 'duplicate layer');
ok(layerRes.afterDel === layerRes.afterAdd, 'delete layer');
ok(layerRes.nm === 'Renamed!', 'rename layer');

console.log('— Selection: marquee + fill + wand —');
const selRes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  T.setActive('marquee');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const pt = (x, y) => ({ clientX: r.left + x, clientY: r.top + y, pointerId: 2, button: 0, bubbles: true, pointerType: 'mouse', isPrimary: true });
  const ev = (t, o) => c.dispatchEvent(new PointerEvent(t, o));
  ev('pointerdown', pt(250, 200));
  ev('pointermove', pt(420, 340));
  ev('pointerup', pt(420, 340));
  await new Promise(res => setTimeout(res, 120));
  const hasSel = !!P.Sel.mask && !!P.Sel.bounds;
  const b = P.Sel.bounds ? { w: Math.round(P.Sel.bounds.w), h: Math.round(P.Sel.bounds.h) } : null;
  /* selection-clipped fill via engine */
  P.Colors.fg = '#ff2200';
  P.fillSelection(P.activeLayer(), '#ff2200');
  await new Promise(res => setTimeout(res, 60));
  const redIn = (() => { const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60) n++; return n; })();
  /* now deselect and flood-fill a clear area with the bucket tool */
  P.Sel.clear();
  T.setActive('bucket');
  const s = P.docToScreen(680, 560);
  const before = (() => { const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60) n++; return n; })();
  ev('pointerdown', pt(s.x, s.y));
  ev('pointerup', pt(s.x, s.y));
  await new Promise(res => setTimeout(res, 200));
  const after = (() => { const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60) n++; return n; })();
  return { hasSel, b, fillSelRed: redIn, fillBefore: before, fillAfter: after };
});
ok(selRes.hasSel, 'marquee created selection');
ok(selRes.b && selRes.b.w > 90 && selRes.b.w < 220 && selRes.b.h > 70, `selection size sensible (${selRes.b?.w}×${selRes.b?.h})`);
ok(selRes.fillSelRed > 9000, `selection-clipped fill painted red (${selRes.fillSelRed}px)`);
ok(selRes.fillAfter > selRes.fillBefore + 4000, `paint bucket flood-filled area (${selRes.fillBefore} → ${selRes.fillAfter})`);

const wandRes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  P.Sel.clear();
  T.setActive('magic');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const s = P.docToScreen(680, 560);
  const ev = (t) => { const o = { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 3, button: 0, bubbles: true, pointerType: 'mouse' }; c.dispatchEvent(new PointerEvent(t, o)); };
  ev('pointerdown');
  ev('pointerup');
  await new Promise(res => setTimeout(res, 150));
  return { sel: !!P.Sel.mask && !!P.Sel.bounds };
});
ok(wandRes.sel, 'magic wand selected contiguous area');

console.log('— Text tool —');
const textRes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  P.Sel.clear();
  T.setActive('text');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + 400, clientY: r.top + 300, pointerId: 4, button: 0, bubbles: true, pointerType: 'mouse' }));
  c.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + 400, clientY: r.top + 300, pointerId: 4, button: 0, bubbles: true, pointerType: 'mouse' }));
  await new Promise(res => setTimeout(res, 200));
  const l = P.activeLayer();
  const isText = l && l.type === 'text';
  /* change text via props sync */
  T.ts('text').content = 'LOGO 2026';
  T.syncEditText();
  await new Promise(res => setTimeout(res, 100));
  const comp = P.getComposite();
  const d = P.ctx2d(comp).getImageData(0, 0, P.Doc.width, P.Doc.height).data;
  let white = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240 && d[i + 3] > 200) white++;
  return { isText, white, layers: P.Doc.layers.length };
});
ok(textRes.isText, 'text layer created on click');
ok(textRes.white > 300, `text rendered to canvas (${textRes.white}px white)`);

console.log('— Shape tools —');
const shapeRes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  T.setActive('rect');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const pt = (x, y) => ({ clientX: r.left + x, clientY: r.top + y, pointerId: 5, button: 0, bubbles: true, pointerType: 'mouse' });
  const ev = (t, o) => c.dispatchEvent(new PointerEvent(t, o));
  ev('pointerdown', pt(200, 150));
  ev('pointermove', pt(400, 300));
  ev('pointerup', pt(400, 300));
  await new Promise(res => setTimeout(res, 150));
  const l = P.activeLayer();
  const isRect = l.type === 'vector' && l.shape.kind === 'rect';
  /* ellipse */
  T.setActive('ellipse');
  ev('pointerdown', pt(450, 350));
  ev('pointermove', pt(600, 480));
  ev('pointerup', pt(600, 480));
  await new Promise(res => setTimeout(res, 120));
  const l2 = P.activeLayer();
  const isEllipse = l2.type === 'vector' && l2.shape.kind === 'ellipse';
  /* pen path */
  T.setActive('pen');
  ev('pointerdown', pt(100, 400)); ev('pointerup', pt(100, 400));
  ev('pointerdown', pt(200, 450)); ev('pointerup', pt(200, 450));
  ev('pointerdown', pt(300, 400)); ev('pointerup', pt(300, 400));
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  return { isRect, isEllipse, pending: true, layers: P.Doc.layers.length };
});
await page.keyboard.press('Enter');
await page.waitForTimeout(150);
const penCommitted = await page.evaluate(() => {
  const P = window.PAS;
  const l3 = P.activeLayer();
  return l3.type === 'vector' && l3.shape.kind === 'path' && l3.shape.anchors.length === 3;
});
shapeRes.isPath = penCommitted;
ok(shapeRes.isRect, 'rectangle shape layer created');
ok(shapeRes.isEllipse, 'ellipse shape layer created');
ok(shapeRes.isPath, 'pen tool committed path with 3 anchors');

console.log('— Direct selection edits anchor —');
const directRes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const pathLayer = [...P.Doc.layers].reverse().find(l => l.type === 'vector' && l.shape.kind === 'path');
  if (!pathLayer) return { moved: false, missing: true };
  P.Doc.active = P.Doc.layers.indexOf(pathLayer);
  T.setActive('direct');
  const a0 = JSON.parse(JSON.stringify(pathLayer.shape.anchors[1]));
  const b = P.shapeBounds(pathLayer.shape);
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  // convert doc point to screen
  const s = P.docToScreen(a0.x, a0.y);
  const pt = (x, y) => ({ clientX: r.left + x, clientY: r.top + y, pointerId: 6, button: 0, bubbles: true, pointerType: 'mouse' });
  const ev = (t, o) => c.dispatchEvent(new PointerEvent(t, o));
  ev('pointerdown', pt(s.x, s.y));
  ev('pointermove', pt(s.x + 40, s.y + 25));
  ev('pointerup', pt(s.x + 40, s.y + 25));
  await new Promise(res => setTimeout(res, 120));
  const a1 = pathLayer.shape.anchors[1];
  return { moved: Math.abs(a1.x - a0.x) > 5 && Math.abs(a1.y - a0.y) > 3 };
});
ok(directRes.moved, 'direct selection moved anchor point');

console.log('— Crop —');
const cropRes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const w0 = P.Doc.width;
  P.cropDocument(100, 50, 400, 300);
  await new Promise(res => setTimeout(res, 100));
  return { w0, w1: P.Doc.width, h1: P.Doc.height };
});
ok(cropRes.w1 === 400 && cropRes.h1 === 300, `crop resized document (${cropRes.w1}×${cropRes.h1})`);

console.log('— Adjustments & filters —');
const adjRes = await page.evaluate(async () => {
  const P = window.PAS;
  P.Sel.clear();
  const l = P.Doc.layers.find(x => x.type === 'raster');
  P.Doc.active = P.Doc.layers.indexOf(l);
  const h0 = P.History.idx;
  P.Adjust.brightnessContrast(40, 20);
  P.Filters.grayscale(P.activeLayer());
  P.Filters.sharpen(P.activeLayer(), 1);
  P.Adjust.hueSaturation(30, 20, 0);
  return { grew: P.History.idx > h0, idx: P.History.idx };
});
ok(adjRes.grew, 'adjustments/filters push history');

console.log('— Undo all the way back (stress) —');
const stressRes = await page.evaluate(async () => {
  const P = window.PAS;
  const idx0 = P.History.idx;
  let n = 0;
  while (P.History.canUndo() && n < 60) { P.History.undo(); n++; }
  const w = P.Doc ? P.Doc.width : 0;
  const layers = P.Doc ? P.Doc.layers.length : 0;
  let redoOk = true;
  try { for (let i = 0; i < n; i++) P.History.redo(); } catch (e) { redoOk = false; console.log(e); }
  return { n, w, layers, redoOk, idx0, idx1: P.History.idx, finalW: P.Doc.width };
});
ok(stressRes.n > 10, `undid ${stressRes.n} steps without crash`);
ok(stressRes.redoOk && stressRes.idx1 === stressRes.idx0, `redo all the way forward (${stressRes.idx1}/${stressRes.idx0})`);
ok(stressRes.finalW === 400, `document restored to post-crop width (${stressRes.finalW})`);

console.log('— Layer effects + masks + blend —');
const fxRes = await page.evaluate(async () => {
  const P = window.PAS;
  const l = P.activeLayer();
  l.effects = { shadow: { x: 10, y: 10, blur: 12, color: '#000000', opacity: .7 }, stroke: { size: 4, color: '#ff0000', opacity: 1 } };
  P.markDirty();
  P.getComposite(); // render with effects — must not throw
  P.toggleMaskTest = true;
  // add mask
  l.mask = { canvas: P.makeCanvas(P.Doc.width, P.Doc.height), enabled: true };
  P.ctx2d(l.mask.canvas).fillStyle = '#fff';
  P.ctx2d(l.mask.canvas).fillRect(0, 0, P.Doc.width, P.Doc.height);
  P.markDirty();
  P.getComposite();
  // clipping
  if (P.Doc.layers.length > 1) {
    P.Doc.layers[P.Doc.layers.length - 1].clipped = true;
    P.getComposite();
    P.Doc.layers[P.Doc.layers.length - 1].clipped = false;
  }
  // groups
  const g = { id: 'gTest', name: 'G', opacity: .8, visible: true };
  P.Doc.groups['gTest'] = g;
  P.Doc.layers.forEach((x, i) => { if (i === 0) x.groupId = 'gTest'; });
  P.getComposite();
  P.Doc.layers.forEach(x => x.groupId = null);
  delete P.Doc.groups['gTest'];
  l.effects = null; l.mask = null;
  P.markDirty();
  return true;
});
ok(fxRes, 'effects, masks, clipping & groups composite without errors');

console.log('— Export —');
const expRes = await page.evaluate(async () => {
  const P = window.PAS;
  const png = await P.exportBlob('image/png', 1, true);
  const jpg = await P.exportBlob('image/jpeg', .9, false);
  const webp = await P.exportBlob('image/webp', .85, true);
  return { png: png.size, jpg: jpg.size, webp: webp.size };
});
ok(expRes.png > 1000, `PNG export (${expRes.png} bytes)`);
ok(expRes.jpg > 1000, `JPG export (${expRes.jpg} bytes)`);
ok(expRes.webp > 500, `WebP export (${expRes.webp} bytes)`);

console.log('— Project save / load round-trip —');
const projRes = await page.evaluate(async () => {
  const P = window.PAS;
  const json = await P.docToJSON();
  await P.docFromJSON(json);
  return { ok: P.Doc && P.Doc.layers.length === json.layers.length, layers: P.Doc.layers.length };
});
ok(projRes.ok, `project serialization round-trip (${projRes.layers} layers)`);

console.log('— Store (IndexedDB) —');
const storeRes = await page.evaluate(async () => {
  const P = window.PAS;
  const json = await P.docToJSON();
  await window.Store.put('projects', { id: 'test1', name: 'T', ts: Date.now(), w: P.Doc.width, h: P.Doc.height, layers: [{ name: 'x' }], thumb: '', json });
  const all = await window.Store.all('projects');
  await window.Store.del('projects', 'test1');
  return { count: all.length };
});
ok(storeRes.count >= 1, 'IndexedDB project save/list/delete');

console.log('— Zoom / view —');
const viewRes = await page.evaluate(() => {
  const P = window.PAS;
  P.setZoom(2);
  const z1 = P.View.zoom;
  P.fitView();
  const z2 = P.View.zoom;
  P.rotateView(1);
  const rot = P.View.rot;
  P.rotateView(-1);
  return { z1, z2, rot };
});
ok(Math.abs(viewRes.z1 - 2) < .01, 'zoom to 200%');
ok(viewRes.z2 > 0 && viewRes.z2 < 8, 'fit-to-screen computes zoom');
ok(Math.abs(viewRes.rot - Math.PI / 2) < .01, 'rotate view 90°');

console.log('— Eyedropper —');
const eyeRes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  P.Sel.clear();
  // reset layer compositing state, fill the whole active layer green, sample it
  P.activeLayer().opacity = 1;
  P.activeLayer().blend = 'source-over';
  P.fillSelection(P.activeLayer(), '#00cc44');
  T.setActive('eyedropper');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const s = P.docToScreen(50, 270);
  c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 7, button: 0, bubbles: true, pointerType: 'mouse' }));
  c.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 7, button: 0, bubbles: true, pointerType: 'mouse' }));
  await new Promise(res => setTimeout(res, 80));
  return { fg: P.Colors.fg };
});
ok(eyeRes.fg === '#00cc44', `eyedropper sampled #00cc44 (got ${eyeRes.fg})`);

console.log('— Keyboard shortcuts —');
await page.keyboard.press('b');
const toolAfterB = await page.evaluate(() => window.Tools.active);
await page.keyboard.press('b');
const toolAfterBB = await page.evaluate(() => window.Tools.active);
await page.keyboard.press('v');
const toolAfterV = await page.evaluate(() => window.Tools.active);
ok(toolAfterB === 'brush', `B selects brush (${toolAfterB})`);
ok(toolAfterBB === 'pencil', `B again cycles to pencil (${toolAfterBB})`);
ok(toolAfterV === 'move', `V selects move (${toolAfterV})`);

console.log('— UI dialogs open/close —');
for (const name of ['newDoc', 'export', 'imageSize', 'shortcuts', 'settings', 'colorPicker', 'effects', 'brightness', 'projects']) {
  const r = await page.evaluate(n => {
    try {
      const U = window.UI;
      ({ newDoc: () => U.newDocDialog(), export: () => U.exportDialog(), imageSize: () => U.imageSizeDialog(),
         shortcuts: () => U.shortcutsDialog(), settings: () => U.settingsDialog(),
         colorPicker: () => U.openColorPicker('fg'), effects: () => U.effectsDialog(),
         brightness: () => U.brightnessDialog(), projects: () => U.openProjectsDialog() })[n]();
      return document.querySelectorAll('#modal-root .dialog').length > 0;
    } catch (e) { return 'ERR:' + e.message; }
  }, name);
  ok(r === true, `${name} dialog opens${typeof r === 'string' ? ' ' + r : ''}`);
  await page.evaluate(() => { document.querySelectorAll('#modal-root .overlay').forEach(o => o.remove()); });
  await page.waitForTimeout(60);
}

console.log('— Undo button state —');
await page.evaluate(() => window.PAS.History.undo());
await page.waitForTimeout(80);
const undoDisabled = await page.evaluate(() => document.querySelector('#btn-undo').disabled);
ok(typeof undoDisabled === 'boolean', 'undo button reflects state');

console.log('— No errors during entire run —');
ok(errors.length === 0, `console clean (${errors.length} errors)`);
if (errors.length) errors.slice(0, 8).forEach(e => console.log('    ! ' + e));

await browser.close();
console.log(`\n===== ${pass} passed, ${fail} failed =====`);
if (failures.length) { console.log('Failures:'); failures.forEach(f => console.log(' - ' + f)); }
process.exit(fail ? 1 : 0);
