/* Shape Builder probe — real vector geometry: merge / subtract / divide / gap / self-intersection / undo-redo / touch */
import { chromium } from 'playwright';
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1100, height: 820 } });
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = await page.evaluate(async () => {
  const out = {}; const SB = window.ShapeBuilder, P = PAS;
  const st = { fill: '#ff0000', stroke: 'none', strokeWidth: 0 };
  const circle = (cx, cy, r, extra) => ({ kind: 'ellipse', cx, cy, rx: r, ry: r, ...st, ...extra });
  const rect = (x, y, w, h, extra) => ({ kind: 'rect', x, y, w, h, ...st, ...extra });
  const area = sh => Math.abs(VEC.boundsOfPoly ? VEC.flattenShape(sh).reduce((a, p, i, A) => { const q = A[(i + 1) % A.length]; return a + (p.x * q.y - q.x * p.y); }, 0) / 2 : 0);
  const fresh = (shapes) => { P.newDocument(400, 400, {}); P.Doc.layers = P.Doc.layers.filter(l => l.type !== 'vector'); const ids = shapes.map((sh, i) => { const l = P.createLayer({ type: 'vector', name: 'S' + i, shape: sh }); P.Doc.layers.push(l); return l.id; }); P.History.pushFull('setup'); Studio.setSel(ids, ids[ids.length - 1]); Tools.setActive('shapebuilder'); return ids; };
  const vec = () => P.Doc.layers.filter(l => l.type === 'vector');
  const resetTS = () => { const t = Tools.ts('shapebuilder'); Object.assign(t, { mode: 'Merge', gap: false, keep: false, colorFrom: 'Artwork' }); };
  const pathArea = sh => { if (sh.kind !== 'path') { const q = VEC.flattenShape(sh); let b = 0; for (let i = 0, j = q.length - 1; i < q.length; j = i++) b += q[j].x * q[i].y - q[i].x * q[j].y; return Math.abs(b / 2); } const poly = VEC.anchorsToPoly(sh.anchors, true, 24); let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j].x * poly[i].y - poly[i].x * poly[j].y; let tot = Math.abs(a / 2); (sh.subs || []).forEach(s => { const q = VEC.anchorsToPoly(s, true, 24); let b = 0; for (let i = 0, j = q.length - 1; i < q.length; j = i++) b += q[j].x * q[i].y - q[i].x * q[j].y; tot -= Math.abs(b / 2); }); return tot; };

  /* ---- 1. arrangement of two circles → 3 regions ---- */
  resetTS();
  fresh([circle(150, 200, 80), circle(230, 200, 80)]);
  let arr = SB.arrangement(true);
  out.twoCircleRegions = arr.regions.length;
  out.lens = SB.regionAt(arr, 190, 200); out.lensContainers = out.lens && out.lens.containers.slice();
  const left = SB.regionAt(arr, 100, 200); out.leftContainers = left && left.containers.slice();
  const lensArea = Math.abs(out.lens.area); out.lensArea = lensArea;
  /* analytic lens area: r=80, d=80 → 2r²acos(d/2r) − (d/2)√(4r²−d²) */
  out.lensExpected = 2 * 80 * 80 * Math.acos(80 / 160) - 40 * Math.sqrt(4 * 6400 - 6400);
  delete out.lens;

  /* ---- 2. merge: drag across all three regions → ONE path, union area ≈ 2πr² − lens ---- */
  const H = Tools.internals.handlers.shapebuilder;
  const nH = P.History.entries ? P.History.entries.length : null;
  H.down({ x: 100, y: 200 }, { altKey: false }); H.move({ x: 190, y: 200 }, { altKey: false }); H.move({ x: 280, y: 200 }, { altKey: false }); H.up({ x: 280, y: 200 }, { altKey: false });
  out.mergeLayers = vec().length; out.mergeKind = vec()[0].shape.kind; out.mergeClosed = vec()[0].shape.closed;
  out.mergeSubs = (vec()[0].shape.subs || []).length;
  out.mergeArea = pathArea(vec()[0].shape); out.mergeExpected = 2 * Math.PI * 6400 - out.lensExpected;
  out.mergeAnchors = vec()[0].shape.anchors.length;
  out.mergeCurved = vec()[0].shape.anchors.some(a => a.ox || a.oy || a.ix || a.iy);
  out.mergeFill = vec()[0].shape.fill;
  out.mergeHistoryDelta = P.History.entries ? P.History.entries.length - nH : null;
  /* undo / redo */
  P.History.undo(); out.afterUndo = vec().length; P.History.redo(); out.afterRedo = vec().length; P.History.undo();

  /* ---- 3. subtract (Alt+click lens) → 2 layers, each a crescent, total area = 2πr² − 2·lens ---- */
  resetTS(); Studio.setSel(vec().map(l => l.id), vec()[0].id);
  H.down({ x: 190, y: 200 }, { altKey: true }); H.up({ x: 190, y: 200 }, { altKey: true });
  out.subLayers = vec().length; out.subArea = vec().reduce((a, l) => a + pathArea(l.shape), 0); out.subExpected = 2 * Math.PI * 6400 - 2 * out.lensExpected;
  out.subHit = PAS.hitShape(vec()[0].shape, 190, 200, 0) || PAS.hitShape(vec()[1].shape, 190, 200, 0); /* lens must be empty now */
  P.History.undo();

  /* ---- 4. divide mode (click lens) → lens becomes its own layer; originals trimmed → 3 layers ---- */
  resetTS(); Tools.ts('shapebuilder').mode = 'Divide'; Studio.setSel(vec().map(l => l.id), vec()[0].id);
  H.down({ x: 190, y: 200 }, {}); H.up({ x: 190, y: 200 }, {});
  out.divLayers = vec().length; out.divTotal = vec().reduce((a, l) => a + pathArea(l.shape), 0); out.divExpected = 2 * Math.PI * 6400 - out.lensExpected;
  out.divLensLayer = vec().filter(l => Math.abs(pathArea(l.shape) - out.lensExpected) < 60).length;
  P.History.undo();

  /* ---- 5. divide all + keep originals ---- */
  resetTS(); Tools.ts('shapebuilder').keep = true; Tools.ts('shapebuilder').mode = 'Divide'; Studio.setSel(vec().map(l => l.id), vec()[0].id);
  SB.divideAll(); out.divAllLayers = vec().length; /* 2 originals + 3 regions */
  P.History.undo();

  /* ---- 6. rect + ellipse + star (3 shapes, mixed primitives) ---- */
  resetTS();
  fresh([rect(60, 60, 200, 160), circle(260, 220, 90, { fill: '#00ff00' }), { kind: 'star', cx: 150, cy: 250, r1: 110, r2: 50, points: 5, rot: 0, ...st, fill: '#0000ff' }]);
  arr = SB.arrangement(true); out.threeRegions = arr.regions.length;
  const hovered = SB.regionAt(arr, 200, 180); out.threeHoverContainers = hovered && hovered.containers.length;
  const total = arr.regions.reduce((a, r) => a + Math.abs(r.area) - (r.holes || []).reduce((h, c) => h + Math.abs(c.area), 0), 0);
  out.threeTotal = total; /* union area must be ≤ sum of parts and ≥ each part */
  out.threeMax = Math.max(200 * 160, Math.PI * 8100);
  /* merge everything via a drag through all regions */
  H.down({ x: 70, y: 70 }, {}); H.move({ x: 200, y: 180 }, {}); arr.regions.forEach(rg => rg.faces.forEach(f => SB.state.sel.add(f))); H.up({ x: 200, y: 180 }, {});
  out.threeMergeLayers = vec().length; out.threeMergeArea = vec().length ? vec().reduce((a, l) => a + pathArea(l.shape), 0) : 0;
  P.History.undo();

  /* ---- 7. self-intersecting path (bow-tie) alone → 2 regions; divide splits into 2 triangles ---- */
  resetTS();
  fresh([{ kind: 'path', closed: true, anchors: [{ x: 50, y: 50 }, { x: 250, y: 250 }, { x: 250, y: 50 }, { x: 50, y: 250 }].map(p => ({ ...p, ix: 0, iy: 0, ox: 0, oy: 0 })), ...st }]);
  arr = SB.arrangement(true); out.bowRegions = arr.regions.length;
  Tools.ts('shapebuilder').mode = 'Divide'; SB.divideAll(); out.bowLayers = vec().length; out.bowArea = vec().reduce((a, l) => a + pathArea(l.shape), 0); /* 2 × (200*100/2) = 20000 */
  P.History.undo();

  /* ---- 8. gap detection: two rects 2px apart with a rail above/below that leaves a 2px gap on each side ---- */
  resetTS();
  fresh([rect(50, 50, 100, 100), rect(152, 50, 100, 100), rect(50, 30, 98, 18), rect(154, 30, 98, 18)]);
  Tools.ts('shapebuilder').gap = false; arr = SB.arrangement(true); out.gapOff = arr.regions.length;
  Tools.ts('shapebuilder').gap = true; Tools.ts('shapebuilder').gapSize = 3; arr = SB.arrangement(true); out.gapOn = arr.regions.length;
  const gapRegion = SB.regionAt(arr, 151, 100, 0); out.gapRegionFound = !!gapRegion && gapRegion.containers.length === 0;
  /* enclosed empty areas are regions even without gap detection (Illustrator) */
  resetTS();
  fresh([rect(50, 50, 100, 100), rect(152, 50, 100, 100), rect(50, 30, 202, 25), rect(50, 145, 202, 25)]);
  arr = SB.arrangement(true); const ch = SB.regionAt(arr, 151, 100, 0); out.channelRegion = !!ch && ch.containers.length === 0;
  /* tolerant hit: click on the stroke band just outside a shape still finds its region */
  resetTS();
  fresh([rect(50, 50, 100, 100, { stroke: '#000', strokeWidth: 12 }), rect(300, 300, 50, 50)]);
  arr = SB.arrangement(true); const nearR = SB.regionAt(arr, 46, 100); out.strokeHit = !!nearR && nearR.containers.length === 1; out.farMiss = !SB.regionAt(arr, 20, 100);
  /* ---- 9. compound path (ring) + rect through the hole → hole respected; single-region merge extracts the region ---- */
  resetTS();
  const sq = (x, y, s) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }].map(q => ({ ...q, ix: 0, iy: 0, ox: 0, oy: 0 }));
  fresh([{ kind: 'path', closed: true, anchors: sq(50, 50, 200), subs: [sq(100, 100, 100)], ...st }, rect(130, 130, 200, 200, { fill: '#00ff00' })]);
  arr = SB.arrangement(true);
  const holeOnly = SB.regionAt(arr, 110, 110, 0); out.ringHoleEmpty = !!holeOnly && holeOnly.containers.length === 0; /* inside hole, outside rect → enclosed empty region */
  const holeRect = SB.regionAt(arr, 140, 140); out.ringHoleRect = holeRect && holeRect.containers.slice();
  H.down({ x: 60, y: 60 }, {}); H.up({ x: 60, y: 60 }, {}); /* merge click on ring-only region → extracted; ring remainder (L) + rect stay */
  out.ringLayers = vec().length; out.ringTotal = vec().reduce((a, l) => a + pathArea(l.shape), 0); out.ringExpected = 30000 + 40000; /* extracted region + ring remainder + untouched rect */
  /* ---- 10. ring + small rect inside the hole → merge on ring keeps the hole as a sub-path ---- */
  resetTS();
  fresh([{ kind: 'path', closed: true, anchors: sq(50, 50, 200), subs: [sq(100, 100, 100)], ...st }, rect(140, 140, 20, 20, { fill: '#00ff00' })]);
  arr = SB.arrangement(true); out.ring2Regions = arr.regions.length;
  H.down({ x: 60, y: 60 }, {}); H.up({ x: 60, y: 60 }, {});
  out.ring2Layers = vec().length; out.ring2Subs = Math.max(...vec().map(l => (l.shape.subs || []).length)); out.ring2Area = vec().reduce((a, l) => a + pathArea(l.shape), 0);
  return out;
});
console.log(JSON.stringify(r, null, 1));
const near = (a, b, tol) => Math.abs(a - b) <= tol;
ok(r.twoCircleRegions === 3, 'two circles → 3 regions');
ok(r.lensContainers && r.lensContainers.length === 2 && r.leftContainers.length === 1, 'region containers (lens=2 shapes, left=1)');
ok(near(r.lensArea, r.lensExpected, r.lensExpected * 0.01), `lens area analytic ${r.lensArea.toFixed(1)} vs ${r.lensExpected.toFixed(1)}`);
ok(r.mergeLayers === 1 && r.mergeKind === 'path' && r.mergeClosed && r.mergeSubs === 0, 'merge → single closed path, no holes');
ok(near(r.mergeArea, r.mergeExpected, r.mergeExpected * 0.01), `merge area ${r.mergeArea.toFixed(1)} vs ${r.mergeExpected.toFixed(1)}`);
ok(r.mergeCurved && r.mergeAnchors <= 12, `merge keeps Béziers (anchors=${r.mergeAnchors}, curved=${r.mergeCurved})`);
ok(r.mergeFill === '#ff0000', 'merge style from artwork');
ok(r.mergeHistoryDelta === 1 || r.mergeHistoryDelta === null, 'single history entry per apply');
ok(r.afterUndo === 2 && r.afterRedo === 1, 'undo / redo restore layers');
ok(r.subLayers === 2 && near(r.subArea, r.subExpected, r.subExpected * 0.01) && !r.subHit, `alt-subtract lens → 2 crescents ${r.subArea.toFixed(1)} vs ${r.subExpected.toFixed(1)}`);
ok(r.divLayers === 3 && near(r.divTotal, r.divExpected, r.divExpected * 0.01) && r.divLensLayer === 1, `divide lens → 3 layers total ${r.divTotal.toFixed(1)}`);
ok(r.divAllLayers === 5, 'divide all + keep originals → 5 layers');
ok(r.threeRegions >= 6 && r.threeHoverContainers === 2, `rect+ellipse+star → ${r.threeRegions} regions`);
ok(r.threeTotal >= r.threeMax && r.threeTotal <= 200 * 160 + Math.PI * 8100 + 30000, `three-shape union area sane ${r.threeTotal.toFixed(0)}`);
ok(r.threeMergeLayers === 1 && near(r.threeMergeArea, r.threeTotal, r.threeTotal * 0.02), `three-shape merge → 1 layer (${r.threeMergeArea.toFixed(0)})`);
ok(r.bowRegions === 2 && r.bowLayers === 2 && near(r.bowArea, 20000, 50), `self-intersecting bow-tie → 2 regions / divide → 2 layers (${r.bowArea.toFixed(0)})`);
ok(r.gapOn >= r.gapOff + 1 && r.gapRegionFound, `gap detection adds enclosed gap region (${r.gapOff} → ${r.gapOn})`);
ok(r.channelRegion, 'enclosed empty area between shapes is a region');
ok(r.strokeHit && r.farMiss, 'click on the stroke band resolves to the nearest region; far clicks do not');
ok(r.ringHoleEmpty && r.ringHoleRect && r.ringHoleRect.length === 1, 'compound path hole respected (hole = empty enclosed region, hole∩rect = rect region)');
ok(r.ringLayers === 3 && near(r.ringTotal, r.ringExpected, 1), `single-region merge extracts region (${r.ringLayers} layers, area ${r.ringTotal})`);
ok(r.ring2Regions === 3 && r.ring2Layers === 2 && r.ring2Subs === 1 && near(r.ring2Area, 30400, 1), `ring hole kept as sub-path after merge (${r.ring2Area})`);

/* ---- UI: tool activation, props panel, hover highlight, real pointer drag & touch ---- */
await page.evaluate(() => { PAS.newDocument(400, 400, {}); PAS.Doc.layers = PAS.Doc.layers.filter(l => l.type !== 'vector'); const mk = sh => { const l = PAS.createLayer({ type: 'vector', name: 'c', shape: sh }); PAS.Doc.layers.push(l); return l.id; }; const st = { fill: '#ff0000', stroke: 'none', strokeWidth: 0 }; const ids = [mk({ kind: 'ellipse', cx: 150, cy: 200, rx: 80, ry: 80, ...st }), mk({ kind: 'ellipse', cx: 230, cy: 200, rx: 80, ry: 80, ...st })]; PAS.History.pushFull('setup'); Studio.setSel(ids, ids[1]); Tools.setActive('select'); PAS.setZoom(1); });
await page.keyboard.press('Shift+M');
ok(await page.evaluate(() => Tools.active === 'shapebuilder' || (typeof Tools.active === 'function' && Tools.active() === 'shapebuilder')), 'Shift+M activates Shape Builder');
const labels = await page.evaluate(() => [...document.querySelectorAll('#props label, #props .lbl, #props .row, #props')].map(e => e.textContent).join(' '));
ok(/Mode/.test(labels) && /Gap detection/.test(labels) && /Fill colour/.test(labels) && /Stroke width/.test(labels) && /preview colour/i.test(labels) && /Keep original/.test(labels) && /Undo/.test(labels) && /Redo/.test(labels), 'properties panel has all controls');
const scr = await page.evaluate(() => { const a = PAS.docToScreen(190, 200); const v = document.getElementById('view').getBoundingClientRect(); return { x: v.left + a.x, y: v.top + a.y, z: PAS.View.zoom }; });
await page.mouse.move(scr.x, scr.y); await page.waitForTimeout(80);
ok(await page.evaluate(() => !!ShapeBuilder.state.hover && ShapeBuilder.state.hover.containers.length === 2), 'mouse hover highlights the lens region');
await page.mouse.move(scr.x - 90, scr.y); await page.mouse.down(); await page.mouse.move(scr.x, scr.y, { steps: 6 }); await page.mouse.move(scr.x + 90, scr.y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(100);
ok(await page.evaluate(() => PAS.Doc.layers.filter(l => l.type === 'vector').length === 1), 'real mouse drag merges both circles');
await page.keyboard.press('Control+z'); await page.waitForTimeout(50);
ok(await page.evaluate(() => PAS.Doc.layers.filter(l => l.type === 'vector').length === 2), 'Ctrl+Z after merge');
/* Alt-click subtract via mouse */
await page.evaluate(() => { const ids = PAS.Doc.layers.filter(l => l.type === 'vector').map(l => l.id); Studio.setSel(ids, ids[1]); });
await page.keyboard.down('Alt'); await page.mouse.click(scr.x, scr.y); await page.keyboard.up('Alt'); await page.waitForTimeout(100);
ok(await page.evaluate(() => { const v = PAS.Doc.layers.filter(l => l.type === 'vector'); return v.length === 2 && !v.some(l => PAS.hitShape(l.shape, 190, 200, 0)); }), 'Alt+click removes the lens');
await page.keyboard.press('Control+z');
/* touch */
const ctx = await b.newContext({ viewport: { width: 420, height: 820 }, hasTouch: true, isMobile: true }); const m = await ctx.newPage(); m.on('pageerror', e => console.log('PAGEERROR(m)', e.message));
await m.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
await m.evaluate(() => { PAS.newDocument(400, 400, {}); PAS.Doc.layers = PAS.Doc.layers.filter(l => l.type !== 'vector'); const st = { fill: '#ff0000', stroke: 'none', strokeWidth: 0 }; const mk = sh => { const l = PAS.createLayer({ type: 'vector', name: 'c', shape: sh }); PAS.Doc.layers.push(l); return l.id; }; const ids = [mk({ kind: 'ellipse', cx: 150, cy: 200, rx: 80, ry: 80, ...st }), mk({ kind: 'ellipse', cx: 230, cy: 200, rx: 80, ry: 80, ...st })]; PAS.History.pushFull('setup'); Studio.setSel(ids, ids[1]); Tools.setActive('shapebuilder'); });
const ms = await m.evaluate(() => { const a = PAS.docToScreen(190, 200); const v = document.getElementById('view').getBoundingClientRect(); return { x: v.left + a.x, y: v.top + a.y, z: PAS.View.zoom }; });
const cdp = await ctx.newCDPSession(m);
const tp = (x, y) => ({ x: Math.round(x), y: Math.round(y) });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(ms.x - 60 * ms.z, ms.y)] });
for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(ms.x - 60 * ms.z + 120 * ms.z * i / 8, ms.y)] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await m.waitForTimeout(150);
ok(await m.evaluate(() => PAS.Doc.layers.filter(l => l.type === 'vector').length === 1), 'touch drag merges on phone layout');
await m.screenshot({ path: 'shots/27-sb-phone.png' });
await ctx.close();
await page.evaluate(() => { const ids = PAS.Doc.layers.filter(l => l.type === 'vector').map(l => l.id); Studio.setSel(ids, ids[1]); PAS.requestRender(); });
await page.mouse.move(scr.x, scr.y); await page.waitForTimeout(100);
await page.screenshot({ path: 'shots/26-sb-desktop.png' });

/* ================= v1.5.1 — region-detection fixes ================= */
const sx = async (x, y) => page.evaluate(([x, y]) => { const a = PAS.docToScreen(x, y); const v = document.getElementById('view').getBoundingClientRect(); return { x: v.left + a.x, y: v.top + a.y }; }, [x, y]);
const clickDoc = async (x, y, mods = []) => { const a = await sx(x, y); for (const m of mods) await page.keyboard.down(m); await page.mouse.move(a.x, a.y); await page.waitForTimeout(40); await page.mouse.down(); await page.mouse.up(); for (const m of mods) await page.keyboard.up(m); await page.waitForTimeout(120); };
const dragDoc = async (x0, y0, x1, y1, steps = 10) => { const a = await sx(x0, y0), c = await sx(x1, y1); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps }); await page.mouse.up(); await page.waitForTimeout(100); };
const toasts = () => page.evaluate(() => (window.__toasts || []).splice(0));
await page.evaluate(() => { window.__toasts = []; const o = UI.toast; UI.toast = (m, k) => { window.__toasts.push(m); return o(m, k); }; });
const mkDoc = (w, h) => page.evaluate(([w, h]) => { PAS.newDocument(w, h, {}); PAS.setZoom(1); Studio.clearSel(); }, [w, h]);
const addShapes = (shapes) => page.evaluate(shapes => { const ids = shapes.map((sh, i) => { const l = PAS.createLayer({ type: 'vector', name: 'S' + i, shape: sh }); PAS.Doc.layers.push(l); PAS.invalidateLayer(l); return l.id; }); PAS.History.pushFull('shapes'); return ids; }, shapes);
const nVec = () => page.evaluate(() => PAS.Doc.layers.filter(l => l.type === 'vector').length);
const ST = { fill: '#ff5500', stroke: 'none', strokeWidth: 0 };

/* 1 · disjoint groups: a big background rect far from two overlapping circles (was: every face of the circles classified as a hole → "No region") */
await mkDoc(900, 600); await addShapes([{ kind: 'rect', x: 500, y: 50, w: 380, h: 500, ...ST }, { kind: 'ellipse', cx: 150, cy: 300, rx: 90, ry: 90, ...ST }, { kind: 'ellipse', cx: 250, cy: 300, rx: 90, ry: 90, ...ST }]);
let arr = await page.evaluate(() => { const a = ShapeBuilder.arrangement(true); return { n: a.regions.length, lens: !!ShapeBuilder.regionAt(a, 200, 300, 0), left: !!ShapeBuilder.regionAt(a, 90, 300, 0), big: !!ShapeBuilder.regionAt(a, 700, 300, 0) }; });
ok(arr.n === 4 && arr.lens && arr.left && arr.big, `disjoint groups: 4 regions, every shape hit-testable (${JSON.stringify(arr)})`);
await page.keyboard.press('Shift+M'); await clickDoc(200, 300);
let t = await toasts(); ok(!t.some(m => /No region/.test(m)) && (await nVec()) === 4, `click in the lens merges it (toasts: ${t.join(' | ')})`);
await page.keyboard.press('Control+z');
/* nested: small circle fully inside a big rect, not touching */
await mkDoc(600, 600); await addShapes([{ kind: 'rect', x: 50, y: 50, w: 500, h: 500, ...ST }, { kind: 'ellipse', cx: 300, cy: 300, rx: 80, ry: 80, ...ST }]);
arr = await page.evaluate(() => { const a = ShapeBuilder.arrangement(true); const c = ShapeBuilder.regionAt(a, 300, 300, 0), o = ShapeBuilder.regionAt(a, 100, 100, 0); return { n: a.regions.length, c: c && c.containers.join(), o: o && o.containers.join() }; });
ok(arr.n === 2 && arr.c === '0,1' && arr.o === '0', `nested circle-in-rect: inner = both shapes, outer ring = rect only (${JSON.stringify(arr)})`);

/* 2 · fully-rounded thin rect used to produce NaN vertices that poisoned the whole arrangement */
await mkDoc(800, 600); await addShapes([{ kind: 'rect', x: 556, y: 153, w: 6.7, h: 190, r: 31, fill: 'none', stroke: '#000', strokeWidth: 4 }, { kind: 'ellipse', cx: 560, cy: 250, rx: 120, ry: 90, ...ST }]);
arr = await page.evaluate(() => { const a = ShapeBuilder.arrangement(true); return { n: a.regions.length, finite: a.verts.every(v => isFinite(v.x) && isFinite(v.y)), hit: !!ShapeBuilder.regionAt(a, 500, 250, 0) }; });
ok(arr.finite && arr.n >= 3 && arr.hit, `fully-rounded sliver rect: finite geometry, ${arr.n} regions, ellipse still hit-testable`);

/* 3 · open path with a fill is closed with a straight chord (as the canvas paints it), not a curved one */
await mkDoc(800, 600); await addShapes([{ kind: 'path', closed: false, anchors: [{ x: 590, y: 374, ix: -18, iy: -6, ox: 18, oy: 6, smooth: true }, { x: 540, y: 468, ix: 48, iy: -54, ox: -48, oy: 54, smooth: true }, { x: 458, y: 412, ix: -6, iy: 16, ox: 6, oy: -16, smooth: true }, { x: 464, y: 341, ix: 4, iy: 23, ox: -4, oy: -23, smooth: true }, { x: 543, y: 270, ix: 0, iy: 0, ox: 0, oy: 0 }], ...ST }, { kind: 'rect', x: 400, y: 200, w: 100, h: 100, ...ST }]);
arr = await page.evaluate(() => { const a = ShapeBuilder.arrangement(true); const sh = PAS.Doc.layers.find(l => l.type === 'vector').shape; const c = document.createElement('canvas').getContext('2d'); const p = PAS.shapePath(sh); let agree = 0, total = 0; for (let x = 440; x < 600; x += 7) for (let y = 260; y < 470; y += 7) { const inCanvas = c.isPointInPath(p, x, y); const r = ShapeBuilder.regionAt(a, x, y, 0); const inSB = !!(r && r.containers.includes(0)); total++; if (inCanvas === inSB) agree++; } return { agree, total }; });
ok(arr.agree / arr.total > 0.97, `open filled path: region matches the painted fill on ${arr.agree}/${arr.total} sample points`);

/* 4 · second operation after a trim: shared Bézier seam must not explode into sliver regions */
await mkDoc(800, 600); await addShapes([{ kind: 'rect', x: 100, y: 100, w: 300, h: 250, ...ST }, { kind: 'ellipse', cx: 425, cy: 350, rx: 175, ry: 150, ...ST }]);
await page.keyboard.press('Shift+M'); await clickDoc(150, 150); /* merge the rect-only region → rect trimmed to the lens, new merged shape */
arr = await page.evaluate(() => { const a = ShapeBuilder.arrangement(true); return { n: a.regions.length, faces: a.faces.length, slivers: a.faces.filter(f => f.sliver).length }; });
ok(arr.n === 3, `after trimming, the seam yields 3 regions, not ${arr.faces} (${arr.slivers} sliver faces absorbed)`);
await clickDoc(300, 280); t = await toasts();
ok(!t.some(m => /No region/.test(m)) && t.some(m => /Merge/.test(m)), `second click on the lens still merges (${t.join(' | ')})`);
/* duplicate in place (Ctrl+C / Ctrl+F) → one region, one merge */
await mkDoc(600, 600); await addShapes([{ kind: 'ellipse', cx: 300, cy: 300, rx: 120, ry: 90, ...ST }, { kind: 'ellipse', cx: 300, cy: 300, rx: 120, ry: 90, ...ST }, { kind: 'rect', x: 100, y: 100, w: 120, h: 120, ...ST }]);
arr = await page.evaluate(() => ShapeBuilder.arrangement(true).regions.length);
ok(arr === 2, `duplicate-in-place ellipse counts as one region (${arr} regions total)`);

/* 5 · real tool flow: reverse drag (bottom-right → top-left) used to mirror the rectangle to the wrong place */
await mkDoc(800, 600); await page.evaluate(() => Tools.setActive('rect')); await dragDoc(400, 350, 100, 100);
let bnd = await page.evaluate(() => { const l = PAS.Doc.layers.find(l => l.type === 'vector'); const b = UI.objBounds(l); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h), hit: !!PAS.hitShape(l.shape, 250, 225) }; });
ok(bnd.x === 100 && bnd.y === 100 && bnd.w === 300 && bnd.h === 250 && bnd.hit, `reverse-drag rectangle lands where it was drawn (${JSON.stringify(bnd)})`);
await page.evaluate(() => Tools.setActive('ellipse')); await dragDoc(600, 500, 250, 200);
await page.evaluate(() => { Tools.setActive('move'); Studio.Cmd.run('sel.all'); }); await page.keyboard.press('Shift+M');
const hv = await sx(300, 280); await page.mouse.move(hv.x, hv.y); await page.waitForTimeout(80);
ok(await page.evaluate(() => !!ShapeBuilder.state.hover && ShapeBuilder.state.hover.containers.length === 2), 'hover over the overlap highlights the lens region');
await page.mouse.move(hv.x - 150, hv.y - 120); await page.waitForTimeout(80);
ok(await page.evaluate(() => !!ShapeBuilder.state.hover && ShapeBuilder.state.hover.containers.length === 1), 'moving to the rect-only area switches the highlight');
await clickDoc(300, 280); t = await toasts(); ok(!t.some(m => /No region/.test(m)) && (await nVec()) === 3, `click merges the lens drawn with real tools (${t.join(' | ')})`);
await page.keyboard.press('Control+z'); ok((await nVec()) === 2, 'undo restores both originals');
/* zoomed-out + panned, and zoomed-in */
await page.evaluate(() => { PAS.setZoom(0.5); PAS.View.x += 130; PAS.View.y -= 70; PAS.requestRender(); }); await clickDoc(300, 280); t = await toasts();
ok(t.some(m => /Merge/.test(m)) && (await nVec()) === 3, `merge works at 50 % zoom after panning (${t.join(' | ')})`); await page.keyboard.press('Control+z');
await page.evaluate(() => { PAS.setZoom(2); const c = PAS.docToScreen(300, 280); const v = document.getElementById('view'); PAS.View.x += v.clientWidth / 2 - c.x; PAS.View.y += v.clientHeight / 2 - c.y; PAS.requestRender(); }); await clickDoc(300, 280); t = await toasts();
ok(t.some(m => /Merge/.test(m)), `merge works at 200 % zoom (${t.join(' | ')})`); await page.keyboard.press('Control+z');
await page.evaluate(() => { PAS.setZoom(1); PAS.fitView && PAS.fitView(); });
/* Alt-click subtract + Divide mode via real pointer */
await clickDoc(300, 280, ['Alt']); t = await toasts(); ok(t.some(m => /Subtract|removed|trimmed/i.test(m)) && (await nVec()) === 2, `Alt-click subtracts the lens (${t.join(' | ')})`); await page.keyboard.press('Control+z');
await page.evaluate(() => { Tools.ts('shapebuilder').mode = 'Divide'; Tools.saveTS(); }); await clickDoc(300, 280); t = await toasts();
ok((await nVec()) === 3 && !t.some(m => /No region/.test(m)), `Divide splits the lens into its own object (${t.join(' | ')})`);
await page.evaluate(() => { Tools.ts('shapebuilder').mode = 'Merge'; Tools.saveTS(); PAS.History.undo(); });
/* locked / hidden objects are ignored */
await mkDoc(600, 600); const ids = await addShapes([{ kind: 'ellipse', cx: 200, cy: 300, rx: 100, ry: 100, ...ST }, { kind: 'ellipse', cx: 300, cy: 300, rx: 100, ry: 100, ...ST }, { kind: 'rect', x: 150, y: 250, w: 300, h: 100, ...ST }]);
await page.evaluate(id => { const l = PAS.Doc.layers.find(l => l.id === id); l.locked = true; PAS.History.pushFull('lock'); }, ids[2]);
arr = await page.evaluate(() => ShapeBuilder.arrangement(true).layers.length); ok(arr === 2, 'locked shape is excluded from the arrangement');
await page.evaluate(id => { const l = PAS.Doc.layers.find(l => l.id === id); l.locked = false; l.visible = false; PAS.History.pushFull('hide'); }, ids[2]);
arr = await page.evaluate(() => ShapeBuilder.arrangement(true).layers.length); ok(arr === 2, 'hidden shape is excluded from the arrangement');

/* 6 · fuzz: random rects / ellipses / stars / polygons / Bézier paths (filled, stroked, open+filled, negative sizes, duplicates) —
      every point that is visibly inside a shape (≥1.5 px from any edge) must resolve to a region with ZERO tolerance */
const fz = await page.evaluate(() => {
  PAS.newDocument(800, 600, {}); let seed = 4242; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const R = (a, b) => a + rnd() * (b - a);
  const mkShape = () => { const k = Math.floor(rnd() * 6); const st = rnd() < .3 ? { fill: 'none', stroke: '#000', strokeWidth: R(1, 12) } : { fill: '#1473e6', stroke: rnd() < .5 ? 'none' : '#000', strokeWidth: R(0, 8) };
    if (k === 0) return { kind: 'rect', x: R(50, 600), y: R(50, 400), w: R(-250, 250), h: R(-250, 250), r: rnd() < .3 ? R(0, 40) : 0, ...st };
    if (k === 1) return { kind: 'ellipse', cx: R(100, 700), cy: R(100, 500), rx: R(10, 200), ry: R(10, 200), ...st };
    if (k === 2) return { kind: 'star', cx: R(100, 700), cy: R(100, 500), r1: R(40, 200), r2: R(10, 80), points: Math.floor(R(3, 9)), rot: R(0, 6), ...st };
    if (k === 3) return { kind: 'polygon', cx: R(100, 700), cy: R(100, 500), r: R(20, 200), sides: Math.floor(R(3, 9)), rot: R(0, 6), ...st };
    const n = Math.floor(R(3, 8)); const cx = R(100, 700), cy = R(100, 500), rr = R(40, 220); const anchors = [];
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; const r = rr * R(.4, 1); const sm = rnd() < .6; const hx = sm ? R(-60, 60) : 0, hy = sm ? R(-60, 60) : 0; anchors.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, ix: -hx, iy: -hy, ox: hx, oy: hy, smooth: sm }); }
    return { kind: 'path', closed: k === 4 || rnd() < .5, anchors, ...st }; };
  const pip = (pts, x, y) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b2 = pts[j]; if ((a.y > y) !== (b2.y > y) && x < (b2.x - a.x) * (y - a.y) / (b2.y - a.y) + a.x) ins = !ins; } return ins; };
  const out = { cases: 0, pts: 0, miss: 0, err: 0, maxMs: 0 };
  for (let c = 0; c < 150; c++) {
    PAS.Doc.layers.length = 1; const shapes = []; const n = Math.floor(R(2, 5)); for (let i = 0; i < n; i++) { const sh = mkShape(); shapes.push(sh); PAS.Doc.layers.push(PAS.createLayer({ type: 'vector', name: 's' + i, shape: sh })); }
    if (rnd() < .25) { const sh = JSON.parse(JSON.stringify(shapes[0])); shapes.push(sh); PAS.Doc.layers.push(PAS.createLayer({ type: 'vector', name: 'dup', shape: sh })); }
    Studio.clearSel(); let arr; const t0 = performance.now(); try { arr = ShapeBuilder.arrangement(true); } catch (e) { out.err++; continue; } out.maxMs = Math.max(out.maxMs, performance.now() - t0); if (!arr) { out.err++; continue; } out.cases++;
    const polys = shapes.map(sh => ({ loops: VEC.flattenLoops(sh, .3), closed: sh.kind !== 'path' || sh.closed || (sh.fill && sh.fill !== 'none') }));
    for (let k = 0; k < 40; k++) { const x = R(0, 800), y = R(0, 600); if (!polys.some(p => p.closed && p.loops.some(lp => pip(lp, x, y)))) continue;
      let near = false; polys.forEach(p => p.loops.forEach(lp => { for (let i = 0, j = lp.length - 1; i < lp.length; j = i++) { const a = lp[j], b2 = lp[i]; const dx = b2.x - a.x, dy = b2.y - a.y, L2 = dx * dx + dy * dy || 1; const tt = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L2)); if (Math.hypot(a.x + dx * tt - x, a.y + dy * tt - y) < 1.5) near = true; } })); if (near) continue;
      out.pts++; if (!ShapeBuilder.regionAt(arr, x, y, 0)) out.miss++; }
  }
  return out;
});
ok(fz.err === 0 && fz.miss === 0 && fz.pts > 500, `fuzz: ${fz.cases} random arrangements, ${fz.pts} interior points, ${fz.miss} misses, ${fz.err} errors (slowest ${fz.maxMs.toFixed(0)} ms)`);
console.log(`\n${fail ? 'FAIL' : 'PASS'} probe-shapebuilder ${pass}/${pass + fail}`);
await b.close(); process.exit(fail ? 1 : 0);
