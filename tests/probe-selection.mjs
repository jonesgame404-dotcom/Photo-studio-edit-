/* Selection Tool (V) probe — objects, bbox handles, rotate, marquee, shift-click, groups, locked, images, text, panel, align, select-same, touch gesture, undo/redo */
import { chromium } from 'playwright';
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1200, height: 860 } });
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const near = (a, b, t = 1) => Math.abs(a - b) <= t;

const setup = () => page.evaluate(() => {
  PAS.newDocument(600, 500, {}); PAS.setZoom(1);
  const st = { stroke: 'none', strokeWidth: 0 };
  const mk = (name, shape) => { const l = PAS.createLayer({ type: 'vector', name, shape }); PAS.Doc.layers.push(l); return l; };
  const R = mk('Rect', { kind: 'rect', x: 50, y: 50, w: 100, h: 80, fill: '#ff0000', ...st });
  const C = mk('Circle', { kind: 'ellipse', cx: 300, cy: 100, rx: 50, ry: 50, fill: '#00aa00', ...st });
  const Pth = mk('Path', { kind: 'path', closed: true, fill: '#0000ff', ...st, anchors: [{ x: 420, y: 60 }, { x: 520, y: 60 }, { x: 560, y: 140 }, { x: 470, y: 180 }, { x: 400, y: 120 }].map((p, i) => ({ ...p, ix: i % 2 ? -15 : 0, iy: i % 2 ? 10 : 0, ox: i % 2 ? 15 : 0, oy: i % 2 ? -10 : 0 })) });
  const Tx = PAS.createLayer({ type: 'text', name: 'Text', text: { x: 60, y: 300, size: 32, font: 'Arial', color: '#222222', content: 'Hello Studio', align: 'left' } }); PAS.Doc.layers.push(Tx);
  const img = PAS.createLayer({ type: 'raster', name: 'Image', w: 600, h: 500 }); const g = img.canvas.getContext('2d'); g.fillStyle = '#ff9900'; g.fillRect(350, 300, 120, 90); PAS.Doc.layers.push(img);
  const G1 = mk('G1', { kind: 'rect', x: 60, y: 400, w: 40, h: 40, fill: '#aa00aa', ...st }); const G2 = mk('G2', { kind: 'rect', x: 120, y: 400, w: 40, h: 40, fill: '#aa00aa', ...st });
  PAS.Doc.groups = { gA: { id: 'gA', name: 'Group A' } }; G1.groupId = 'gA'; G2.groupId = 'gA';
  const L = mk('Locked', { kind: 'rect', x: 500, y: 400, w: 60, h: 60, fill: '#888888', ...st }); L.locked = true;
  PAS.Doc.layers.forEach(l => PAS.invalidateLayer(l)); PAS.History.pushFull('setup'); Studio.clearSel(); Tools.setActive('move'); if (window.LayersPanel && LayersPanel.ready) LayersPanel.setTab('props'); /* v1.8: tool properties live in the Properties tab */
  return { ids: { R: R.id, C: C.id, P: Pth.id, T: Tx.id, I: img.id, G1: G1.id, G2: G2.id, L: L.id } };
});
let { ids } = await setup();
const H = (fn) => page.evaluate(fn);
const sx = async (x, y) => page.evaluate(([x, y]) => { const a = PAS.docToScreen(x, y); const v = document.getElementById('view').getBoundingClientRect(); return { x: v.left + a.x, y: v.top + a.y }; }, [x, y]);
const bounds = id => page.evaluate(id => { const l = PAS.Doc.layers.find(l => l.id === id); const b = UI.objBounds(l); return { x: b.x, y: b.y, w: b.w, h: b.h }; }, id);
const selIds = () => page.evaluate(() => PAS.Doc.selIds.slice());
const clickDoc = async (x, y, opts = {}) => { const p = await sx(x, y); for (const m of (opts.modifiers || [])) await page.keyboard.down(m); await page.mouse.click(p.x, p.y); for (const m of (opts.modifiers || [])) await page.keyboard.up(m); await page.waitForTimeout(40); };
const dragDoc = async (x0, y0, x1, y1, steps = 8, mods = []) => { const a = await sx(x0, y0), c = await sx(x1, y1); for (const m of mods) await page.keyboard.down(m); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps }); await page.mouse.up(); for (const m of mods) await page.keyboard.up(m); await page.waitForTimeout(60); };

ok(await H(() => Tools.active === 'move' && Tools.defs.move.name === 'Selection Tool' && Tools.defs.move.key === 'V'), 'V = Selection Tool');
/* ---- click select / shift add / deselect ---- */
await clickDoc(100, 90); ok((await selIds()).join() === String(ids.R), 'click selects rectangle');
await clickDoc(300, 100, { modifiers: ['Shift'] }); ok((await selIds()).sort().join() === [ids.R, ids.C].sort().join(), 'Shift-click adds circle');
await clickDoc(300, 100, { modifiers: ['Shift'] }); ok((await selIds()).join() === String(ids.R), 'Shift-click again removes circle');
await clickDoc(250, 250); ok((await selIds()).length === 0, 'click on empty canvas deselects');
/* ---- marquee ---- */
await dragDoc(20, 20, 360, 200); ok((await selIds()).sort().join() === [ids.R, ids.C].sort().join(), 'marquee selects rect + circle (touch rule)');
await dragDoc(380, 30, 580, 200, 8, ['Shift']); ok((await selIds()).length === 3, 'Shift-marquee adds the path');
/* ---- select all / layers panel ---- */
await H(() => Studio.Cmd.run('sel.all')); const all = await selIds(); ok(all.length === 7 && !all.includes(ids.L), 'Select All objects skips locked + background');
await H(() => Studio.clearSel());
await page.evaluate(id => { const row = document.querySelector(`#layer-list .layer[data-id="${id}"]`); row && row.click(); }, ids.P); await page.waitForTimeout(60);
ok((await selIds()).includes(ids.P) && await H(() => PAS.activeLayer().name === 'Path'), 'Layers panel click selects the path');
/* ---- groups ---- */
await clickDoc(80, 420); ok((await selIds()).sort().join() === [ids.G1, ids.G2].sort().join(), 'clicking a grouped object selects the whole group');
await clickDoc(80, 420, { modifiers: ['Control'] }); ok((await selIds()).join() === String(ids.G1), 'Ctrl-click selects inside the group');
/* ---- locked ---- */
await clickDoc(530, 430); ok(!(await selIds()).includes(ids.L), 'locked object cannot be selected on canvas');
/* ---- move by drag (vector), with undo ---- */
await clickDoc(100, 90); const b0 = await bounds(ids.R);
await dragDoc(100, 90, 160, 130); const b1 = await bounds(ids.R);
ok(near(b1.x - b0.x, 60, 1.5) && near(b1.y - b0.y, 40, 1.5), `drag moves rect (Δ ${(b1.x - b0.x).toFixed(1)}, ${(b1.y - b0.y).toFixed(1)})`);
ok(await H(() => PAS.Doc.layers.find(l => l.name === 'Rect').shape.kind === 'rect'), 'rect stays an editable rect after move');
await page.keyboard.press('Control+z'); const b2 = await bounds(ids.R); ok(near(b2.x, b0.x) && near(b2.y, b0.y), 'Ctrl+Z undoes the move');
await page.keyboard.press('Control+Shift+z'); const b2r = await bounds(ids.R); ok(near(b2r.x, b1.x), 'redo restores the move');
await page.keyboard.press('Control+z');
/* ---- accidental movement guard ---- */
await (async () => { const p = await sx(100, 90); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 1, p.y + 1); await page.mouse.up(); })();
const b3 = await bounds(ids.R); ok(near(b3.x, b0.x, 0.01) && near(b3.y, b0.y, 0.01), 'sub-3px drag does not move the object');
/* ---- scale via corner handle (Shift = proportional) ---- */
await clickDoc(100, 90);
await dragDoc(b0.x + b0.w, b0.y + b0.h, b0.x + b0.w + 50, b0.y + b0.h + 20); const b4 = await bounds(ids.R);
ok(near(b4.w, b0.w + 50, 1.5) && near(b4.h, b0.h + 20, 1.5) && near(b4.x, b0.x, 0.5), `SE handle scales freely (${b4.w.toFixed(0)}×${b4.h.toFixed(0)})`);
await page.keyboard.press('Control+z');
await dragDoc(b0.x + b0.w, b0.y + b0.h, b0.x + b0.w + 100, b0.y + b0.h + 10, 8, ['Shift']); const b5 = await bounds(ids.R);
ok(near(b5.w / b5.h, b0.w / b0.h, 0.02), `Shift-drag keeps proportions (${(b5.w / b5.h).toFixed(3)} vs ${(b0.w / b0.h).toFixed(3)})`);
await page.keyboard.press('Control+z');
/* side handle: only width */
await dragDoc(b0.x + b0.w, b0.y + b0.h / 2, b0.x + b0.w + 40, b0.y + b0.h / 2 + 30); const b6 = await bounds(ids.R);
ok(near(b6.w, b0.w + 40, 1.5) && near(b6.h, b0.h, 0.5), 'E handle changes width only');
await page.keyboard.press('Control+z');
/* ---- rotate with the rotation handle ---- */
const cx = b0.x + b0.w / 2, cy = b0.y + b0.h / 2;
await dragDoc(cx, b0.y - 26, cx + 60, cy, 10); /* from top handle to the right side → ~90° */
const rot = await H(() => { const l = PAS.Doc.layers.find(l => l.name === 'Rect'); return { kind: l.shape.kind, rot: l._rot, b: UI.objBounds(l) }; });
ok(rot.kind === 'path' && near(Math.abs(rot.rot), 90, 6) && near(rot.b.w, b0.h, 2) && near(rot.b.h, b0.w, 2), `rotation handle rotates ~90° (${rot.rot && rot.rot.toFixed(1)}°) → vector path`);
await page.keyboard.press('Control+z');
ok(await H(() => PAS.Doc.layers.find(l => l.name === 'Rect').shape.kind === 'rect'), 'undo restores the original rect primitive');
/* ---- complex path keeps Béziers after scale ---- */
await clickDoc(480, 110); const pb0 = await bounds(ids.P);
await dragDoc(pb0.x + pb0.w, pb0.y + pb0.h, pb0.x + pb0.w + 30, pb0.y + pb0.h + 30);
ok(await H(() => { const l = PAS.Doc.layers.find(l => l.name === 'Path'); return l.shape.kind === 'path' && l.shape.anchors.length === 5 && l.shape.anchors.some(a => a.ox || a.iy); }), 'complex path keeps its 5 Bézier anchors after scaling');
await page.keyboard.press('Control+z');
/* ---- text stays text ---- */
await clickDoc(120, 292); ok((await selIds()).join() === String(ids.T), 'click selects text object');
const tb0 = await bounds(ids.T); await dragDoc(120, 292, 170, 342);
ok(await H(() => { const l = PAS.Doc.layers.find(l => l.name === 'Text'); return l.type === 'text' && l.text.content === 'Hello Studio'; }), 'text remains editable text after move');
await dragDoc(tb0.x + 50 + tb0.w, tb0.y + 50 + tb0.h, tb0.x + 50 + tb0.w + 40, tb0.y + 50 + tb0.h + 20, 8, ['Shift']);
ok(await H(() => { const l = PAS.Doc.layers.find(l => l.name === 'Text'); return l.type === 'text' && (l.text.sx || 1) > 1.05; }), 'text scaled via sx/sy (still text)');
await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
/* ---- image (raster) move keeps pixels ---- */
await clickDoc(400, 340); ok((await selIds()).join() === String(ids.I), 'click selects image by its pixels');
await dragDoc(400, 340, 430, 360);
ok(await H(() => { const l = PAS.Doc.layers.find(l => l.name === 'Image'); const g = l.canvas.getContext('2d'); return near0(l.x, 30) && near0(l.y, 20) && g.getImageData(400, 340, 1, 1).data[0] === 255; function near0(a, b) { return Math.abs(a - b) < 1.5; } }), 'image moved by offset (no resampling)');
await page.keyboard.press('Control+z');
/* ---- multi-select transform together + Alt-drag duplicate ---- */
await clickDoc(100, 90); await clickDoc(300, 100, { modifiers: ['Shift'] });
const ub = await H(() => SelectionTool.bbox());
await dragDoc(100, 90, 120, 110); const rb = await bounds(ids.R), cb = await bounds(ids.C);
ok(near(rb.x - b0.x, 20, 1.5) && near(cb.x - 250, 20, 1.5), 'multiple selected objects move together');
await page.keyboard.press('Control+z');
const n0 = await H(() => PAS.Doc.layers.length);
await dragDoc(100, 90, 100, 200, 8, ['Alt']);
const dup = await H(() => ({ n: PAS.Doc.layers.length, sel: PAS.Doc.selIds.length, names: PAS.Doc.layers.map(l => l.name) }));
ok(dup.n === n0 + 2 && dup.sel === 2 && dup.names.includes('Rect copy'), 'Alt-drag duplicates both selected objects');
const orig = await bounds(ids.R); ok(near(orig.x, b0.x) && near(orig.y, b0.y), 'originals stay in place');
await page.keyboard.press('Control+z'); ok(await H(() => PAS.Doc.layers.length) === n0, 'undo removes the duplicates');
/* ---- keyboard nudge ---- */
await clickDoc(100, 90); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
const nb = await bounds(ids.R); ok(near(nb.x, b0.x + 1) && near(nb.y, b0.y + 10), 'arrow keys nudge 1px / Shift 10px');
await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
/* ---- properties panel ---- */
await clickDoc(100, 90);
const panel = await H(() => { const w = document.querySelector('.st-panel'); return w ? { x: +w.querySelector('[data-k=x]').value, y: +w.querySelector('[data-k=y]').value, w: +w.querySelector('[data-k=w]').value, h: +w.querySelector('[data-k=h]').value, rot: w.querySelector('[data-k=rot]').value, sx: w.querySelector('[data-k=sx]').value, op: w.querySelector('[data-k=op]').value, fill: w.querySelector('[data-a=fill]').value, text: w.textContent } : null; });
ok(panel && near(panel.x, b0.x) && near(panel.w, b0.w) && panel.rot === '0' && panel.sx === '100' && panel.op === '100' && panel.fill === '#ff0000', `panel shows X/Y/W/H/rotation/scale/opacity/fill (${panel && panel.x},${panel && panel.w})`);
ok(panel && /Align/.test(panel.text) && /Distribute/.test(panel.text) && /Same Appearance/.test(panel.text) && /Lock proportions/.test(panel.text) && /Stroke width/.test(panel.text), 'panel has align, distribute, select-same, lock proportions, stroke width');
await page.fill('.st-panel [data-k=x]', '200'); await page.press('.st-panel [data-k=x]', 'Enter'); await page.waitForTimeout(50);
ok(near((await bounds(ids.R)).x, 200), 'X field moves the object');
await page.fill('.st-panel [data-k=rot]', '45'); await page.press('.st-panel [data-k=rot]', 'Enter'); await page.waitForTimeout(50);
const rb45 = await bounds(ids.R); ok(near(rb45.w, (b0.w + b0.h) * Math.SQRT1_2, 2), `rotation field rotates 45° (bbox w ${rb45.w.toFixed(1)})`);
await page.fill('.st-panel [data-k=rot]', '0'); await page.press('.st-panel [data-k=rot]', 'Enter'); await page.waitForTimeout(50);
ok(near((await bounds(ids.R)).w, b0.w, 1), 'rotation back to 0 restores width');
await page.evaluate(() => document.querySelector('.st-panel .st-lock').click()); await page.fill('.st-panel [data-k=w]', '200'); await page.press('.st-panel [data-k=w]', 'Enter'); await page.waitForTimeout(50);
const lb = await bounds(ids.R); ok(near(lb.w, 200, 1) && near(lb.h, 200 * b0.h / b0.w, 1), 'W with locked proportions scales H too');
await page.evaluate(() => document.querySelector('.st-panel .st-lock').click());
await page.fill('.st-panel [data-k=op]', '50'); await page.press('.st-panel [data-k=op]', 'Enter'); await page.waitForTimeout(50);
ok(await H(() => Math.abs(PAS.Doc.layers.find(l => l.name === 'Rect').opacity - .5) < 1e-6), 'opacity field');
await page.evaluate(() => { const i = document.querySelector('.st-panel [data-a=fill]'); i.value = '#123456'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
ok(await H(() => PAS.Doc.layers.find(l => l.name === 'Rect').shape.fill === '#123456'), 'fill colour field');
await page.fill('.st-panel [data-k=sw]', '6'); await page.press('.st-panel [data-k=sw]', 'Enter'); await page.waitForTimeout(50);
ok(await H(() => PAS.Doc.layers.find(l => l.name === 'Rect').shape.strokeWidth === 6), 'stroke width field');
{ const labels = await H(() => PAS.History.entries.slice(-10).map(e => e.label)); console.log('   history after panel edits:', JSON.stringify(labels));
  for (let i = 0; i < 12; i++) { const done = await H(() => { const l = PAS.Doc.layers.find(l => l.name === 'Rect'); return l.shape.kind === 'rect' && l.shape.fill === '#ff0000' && Math.abs(UI.objBounds(l).x - 50) < 1; }); if (done) break; await page.keyboard.press('Control+z'); }
  ok(await H(() => { const l = PAS.Doc.layers.find(l => l.name === 'Rect'); return l.shape.kind === 'rect' && l.shape.fill === '#ff0000' && (l.opacity ?? 1) === 1 && !l.shape.strokeWidth; }), 'undo chain restores the rect after panel edits'); }
/* ---- flip ---- */
await clickDoc(480, 110); const fp0 = await H(() => PAS.Doc.layers.find(l => l.name === 'Path').shape.anchors.map(a => a.x));
await H(() => Studio.Cmd.run('obj.flipH')); const fp1 = await H(() => PAS.Doc.layers.find(l => l.name === 'Path').shape.anchors.map(a => a.x));
ok(fp1.every((x, i) => Math.abs((x - pb0.x) - (pb0.x + pb0.w - fp0[i])) < 0.5), 'Flip Horizontal mirrors anchors about the centre');
await page.keyboard.press('Control+z');
/* ---- align & distribute ---- */
await page.evaluate(ids => { window.__ids = ids; Studio.setSel([ids.R, ids.C, ids.P], ids.P); }, ids);
await H(() => SelectionTool.align('top'));
const tops = await Promise.all([bounds(ids.R), bounds(ids.C), bounds(ids.P)]); ok(tops.every(t => near(t.y, Math.min(...tops.map(q => q.y)), 0.5)), 'Align top (to selection)');
await page.keyboard.press('Control+z');
await H(() => { Tools.ts('move').alignTo = 'Canvas'; SelectionTool.align('hcenter'); Tools.ts('move').alignTo = 'Selection'; });
const cs = await Promise.all([bounds(ids.R), bounds(ids.C)]); ok(cs.every(c => near(c.x + c.w / 2, 300, 0.5)), 'Align horizontal centre to canvas');
await page.keyboard.press('Control+z');
await H(() => Studio.distribute('h')); const ds = (await Promise.all([bounds(ids.R), bounds(ids.C), bounds(ids.P)])).map(q => q.x + q.w / 2).sort((a, b) => a - b);
ok(near(ds[1] - ds[0], ds[2] - ds[1], 0.5), 'Distribute horizontally equalises centres');
await page.keyboard.press('Control+z');
/* ---- select same ---- */
await page.evaluate(ids => Studio.setSel([ids.G1], ids.G1), ids);
await H(() => Studio.Cmd.run('sel.sameFillColor')); ok((await selIds()).sort().join() === [ids.G1, ids.G2].sort().join(), 'Select Same Fill Colour');
await H(() => Studio.Cmd.run('sel.sameShapeType')); { const got = await H(() => PAS.Doc.selIds.map(id => { const l = PAS.Doc.layers.find(l => l.id === id); return l.name + ':' + (l.shape ? l.shape.kind : l.type); })); const allL = await H(() => PAS.Doc.layers.map(l => l.name + ':' + (l.shape ? l.shape.kind : l.type) + (l.locked ? ':L' : '') + (l.visible === false ? ':H' : '') + ':' + (l.shape && JSON.stringify(l.shape.fill)))); ok(got.length === 3, `Select Same Shape Type (3 rects, locked excluded) ${JSON.stringify(got)} ${JSON.stringify(allL)}`); }
await H(() => Studio.Cmd.run('sel.invert')); ok((await selIds()).length === 4, 'Invert Selection');
await H(() => Studio.Cmd.run('sel.similar')); ok((await selIds()).length >= 1, 'Select Similar runs');
await page.evaluate(ids => Studio.setSel([ids.R, ids.C], ids.C), ids);
await H(() => Studio.Cmd.run('obj.group')); ok(await H(() => { const a = PAS.Doc.layers.find(l => l.name === 'Rect'), c = PAS.Doc.layers.find(l => l.name === 'Circle'); return a.groupId && a.groupId === c.groupId; }), 'Group');
await H(() => Studio.Cmd.run('obj.ungroup')); ok(await H(() => !PAS.Doc.layers.find(l => l.name === 'Rect').groupId), 'Ungroup');
await H(() => Studio.Cmd.run('obj.lock')); ok(await H(() => PAS.Doc.layers.find(l => l.name === 'Rect').locked), 'Lock Selection'); await page.keyboard.press('Control+z');
await H(() => Studio.Cmd.run('obj.hide')); ok(await H(() => !PAS.Doc.layers.find(l => l.name === 'Rect').visible), 'Hide Selection'); await page.keyboard.press('Control+z');
/* ---- hover highlight + cursors ---- */
await H(() => Studio.clearSel());
let p = await sx(300, 100); await page.mouse.move(p.x, p.y); await page.waitForTimeout(60);
ok(await H(() => SelectionTool.state.hover && SelectionTool.state.hover.name === 'Circle'), 'hover highlights the object under the pointer');
await clickDoc(300, 100); p = await sx(350, 150); await page.mouse.move(p.x, p.y); await page.waitForTimeout(60);
ok(await H(() => document.getElementById('view').style.cursor === 'nwse-resize'), 'resize cursor over the SE handle');
/* ---- history count: one entry per gesture ---- */
const hc0 = await H(() => PAS.History.idx); await dragDoc(300, 100, 320, 120); const hc1 = await H(() => ({ n: PAS.History.idx, labels: PAS.History.entries.slice(-3).map(e => e.label) })); ok(hc1.n === hc0 + 1, `one history entry per drag (${JSON.stringify(hc1.labels)})`);
await page.keyboard.press('Control+z');
await page.screenshot({ path: 'shots/28-sel-desktop.png' });
/* ---- touch: tap select, drag move, two-finger scale/rotate ---- */
const ctx = await b.newContext({ viewport: { width: 420, height: 820 }, hasTouch: true, isMobile: true }); const m = await ctx.newPage(); m.on('pageerror', e => console.log('PAGEERROR(m)', e.message));
await m.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
await m.evaluate(() => { PAS.newDocument(400, 400, {}); const l = PAS.createLayer({ type: 'vector', name: 'R', shape: { kind: 'rect', x: 100, y: 150, w: 120, h: 100, fill: '#ff0000', stroke: 'none', strokeWidth: 0 } }); PAS.Doc.layers.push(l); PAS.History.pushFull('setup'); Studio.clearSel(); Tools.setActive('move'); });
const cdp = await ctx.newCDPSession(m);
const msx = async (x, y) => m.evaluate(([x, y]) => { const a = PAS.docToScreen(x, y); const v = document.getElementById('view').getBoundingClientRect(); return { x: Math.round(v.left + a.x), y: Math.round(v.top + a.y) }; }, [x, y]);
const tp = (p) => ({ x: p.x, y: p.y });
let q = await msx(160, 200);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(q)] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await m.waitForTimeout(80);
ok(await m.evaluate(() => PAS.Doc.selIds.length === 1), 'tap selects on phone');
const mb0 = await m.evaluate(() => UI.objBounds(PAS.Doc.layers.find(l => l.name === 'R')));
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(q)] });
for (let i = 1; i <= 6; i++) { const z = await msx(160 + 40 * i / 6, 200 + 30 * i / 6); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(z)] }); }
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await m.waitForTimeout(80);
const mb1 = await m.evaluate(() => UI.objBounds(PAS.Doc.layers.find(l => l.name === 'R')));
ok(near(mb1.x - mb0.x, 40, 2) && near(mb1.y - mb0.y, 30, 2), `touch drag moves (Δ ${(mb1.x - mb0.x).toFixed(1)}, ${(mb1.y - mb0.y).toFixed(1)})`);
/* two-finger pinch on the selected object → scale */
const c1 = await msx(170, 230), c2 = await msx(210, 230);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(c1)] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(c1), tp(c2)] });
for (let i = 1; i <= 6; i++) { const a = await msx(170 - 20 * i / 6, 230), c = await msx(210 + 20 * i / 6, 230); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(a), tp(c)] }); }
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [tp(c1)] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await m.waitForTimeout(100);
const mb2 = await m.evaluate(() => ({ b: UI.objBounds(PAS.Doc.layers.find(l => l.name === 'R')), z: PAS.View.zoom }));
ok(near(mb2.b.w / mb1.w, 2, 0.15) && near(mb2.b.h / mb1.h, 2, 0.15), `two-finger pinch scales the object ×${(mb2.b.w / mb1.w).toFixed(2)}`);
await m.keyboard.press('Control+z'); const mb3 = await m.evaluate(() => UI.objBounds(PAS.Doc.layers.find(l => l.name === 'R'))); ok(near(mb3.w, mb1.w, 0.5), 'undo after gesture');
await m.screenshot({ path: 'shots/29-sel-phone.png' }); await ctx.close();
console.log(`\n${fail ? 'FAIL' : 'PASS'} probe-selection ${pass}/${pass + fail}`);
await b.close(); process.exit(fail ? 1 : 0);
