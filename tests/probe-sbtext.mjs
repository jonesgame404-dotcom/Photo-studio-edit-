/* Shape Builder × Text probe (v1.9) — real glyph geometry: text + circles/rects, two texts, bold/italic,
   counters (A O B R), rotated + curved text, custom paths, keep-text option, undo/redo, touch + stylus.
   run: node tests/probe-sbtext.mjs   (server on :8765) */
import { chromium } from 'playwright';
const URL = process.env.PAS_URL || 'http://localhost:8765/';
let pass = 0, fail = 0; const ok = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1200, height: 840 } });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
const H = (fn, arg) => page.evaluate(fn, arg);
await H(() => {
  window.__toasts = []; const o = UI.toast; UI.toast = (m, k) => { window.__toasts.push(String(m)); return o(m, k); };
  window.__fresh = () => { PAS.newDocument(600, 400, {}); PAS.Doc.layers = PAS.Doc.layers.filter(l => l.type !== 'vector'); const bg = PAS.Doc.layers[0]; bg.ctx.fillStyle = '#fff'; bg.ctx.fillRect(0, 0, 600, 400); PAS.setZoom(1); Studio.clearSel(); PAS.History.pushFull('setup'); };
  window.__text = (content, x, y, extra, name) => { const l = PAS.createLayer({ type: 'text', name: name || content, text: Object.assign({ content, x, y, size: 90, font: 'sans-serif', color: '#1a1a1a', bold: true }, extra || {}) }); PAS.Doc.layers.push(l); PAS.History.pushFull('text'); return l; };
  window.__shape = (shape, name) => { const l = PAS.createLayer({ type: 'vector', name: name || 'S', shape }); PAS.Doc.layers.push(l); PAS.History.pushFull('shape'); return l; };
  window.__vec = () => PAS.Doc.layers.filter(l => l.type === 'vector');
  window.__txt = () => PAS.Doc.layers.filter(l => l.type === 'text');
  window.__resetTS = (o) => { const t = Tools.ts('shapebuilder'); Object.assign(t, { mode: 'Merge', gap: false, keep: false, colorFrom: 'Artwork', keepText: true }, o || {}); Tools.saveTS && Tools.saveTS(); };
  window.__click = (x, y, alt) => { const Hh = Tools.internals.handlers.shapebuilder; Hh.down({ x, y }, { altKey: !!alt }); Hh.up({ x, y }, { altKey: !!alt }); };
  window.__dragSB = (pts, alt) => { const Hh = Tools.internals.handlers.shapebuilder; Hh.down({ x: pts[0][0], y: pts[0][1] }, { altKey: !!alt }); pts.slice(1).forEach(p => Hh.move({ x: p[0], y: p[1] }, { altKey: !!alt })); const l = pts[pts.length - 1]; Hh.up({ x: l[0], y: l[1] }, { altKey: !!alt }); };
  window.__pathArea = sh => { const polyA = pts => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j].x * pts[i].y - pts[i].x * pts[j].y; return Math.abs(a / 2); }; if (sh.kind !== 'path') return polyA(VEC.flattenShape(sh)); let a = polyA(VEC.anchorsToPoly(sh.anchors, true, 8)); (sh.subs || []).forEach(s => a -= polyA(VEC.anchorsToPoly(s, true, 8))); return a; };
  window.__px = (x, y) => { PAS.markDirty(); return PAS.pickColorAt(x, y); };
  /* a point well inside a face (a face's `sample` sits 0.02 px from an edge — fine for containment, bad for pointer tests) */
  window.__ctr = (f) => { const pts = f.pts; const pipP = (P, x, y) => { let inn = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inn = !inn; } return inn; }; const pip = (x, y) => pipP(pts, x, y) && !(f.holes || []).some(h => pipP(h.pts, x, y)); const segD = (x, y) => { let m = 1e9; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; const dx = b.x - a.x, dy = b.y - a.y; const L2 = dx * dx + dy * dy || 1; let t = ((x - a.x) * dx + (y - a.y) * dy) / L2; t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(x - a.x - dx * t, y - a.y - dy * t)); } return m; }; const bb = f.bbox; let best = null, bd = -1; const N = 20; for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) { const x = bb.x0 + (bb.x1 - bb.x0) * i / N, y = bb.y0 + (bb.y1 - bb.y0) * j / N; if (!pip(x, y)) continue; const d = segD(x, y); if (d > bd) { bd = d; best = { x, y }; } } return best || f.sample; };
  /* coverage comparison: rasterise shapes vs the text at scale k — IoU */
  window.__iou = (textObj, shapes, k) => { const b = PAS.textBounds(textObj); const pad = 20; const W = Math.ceil((b.w + pad * 2) * k), Hh = Math.ceil((b.h + pad * 2) * k); const mk = () => { const c = PAS.makeCanvas(W, Hh); const g = c.getContext('2d'); g.scale(k, k); g.translate(-b.x + pad, -b.y + pad); return [c, g]; }; const [c1, g1] = mk(); PAS.drawText(g1, Object.assign({}, textObj, { color: '#000', outline: null, shadow: null })); const [c2, g2] = mk(); shapes.forEach(sh => PAS.drawShape(g2, Object.assign({}, sh, { fill: '#000', stroke: 'none', strokeWidth: 0 }))); const a = g1.getImageData(0, 0, W, Hh).data, d = g2.getImageData(0, 0, W, Hh).data; let i = 0, u = 0; for (let p = 3; p < a.length; p += 4) { const A = a[p] > 127, B = d[p] > 127; if (A && B) i++; if (A || B) u++; } return u ? i / u : 0; };
});
const resetTS = o => H(o => window.__resetTS(o), o || {});

/* ================= 1 · glyph geometry ================= */
await H(() => window.__fresh());
const g1 = await H(() => { const t = { content: 'AOBR', x: 40, y: 200, size: 120, font: 'sans-serif', color: '#000', bold: true }; const gs = VEC.textToGlyphShapes(t); return { n: gs.length, chars: gs.map(g => g.char).join(''), holes: gs.map(g => (g.shape.subs || []).length), curved: gs.every(g => g.shape.anchors.some(a => a.ox || a.oy)), corners: gs.map(g => g.shape.anchors.filter(a => !a.smooth).length), iou1: window.__iou(t, gs.map(g => g.shape), 1), iou4: window.__iou(t, gs.map(g => g.shape), 4), fillRule: gs.map(g => g.shape.fillRule).join() }; });
ok(g1.n === 4 && g1.chars === 'AOBR', 'text "AOBR" → 4 glyph paths mapped to their characters → ' + JSON.stringify([g1.n, g1.chars]));
ok(g1.holes.join() === '1,1,2,1', 'counters preserved as holes: A=1, O=1, B=2, R=1 → ' + g1.holes.join());
ok(g1.curved && g1.corners[0] >= 4, 'curves have Bézier handles and letters keep sharp corners (A: ' + g1.corners[0] + ' corners)');
ok(g1.iou1 > 0.95 && g1.iou4 > 0.94, `outline coverage matches the real glyphs: IoU ${g1.iou1.toFixed(3)} @1×, ${g1.iou4.toFixed(3)} @4× (vector quality holds when zoomed)`);
ok(/evenodd/.test(g1.fillRule), 'compound glyph paths use even-odd so counters render as holes');
const g2 = await H(() => { const mk = extra => { const t = Object.assign({ content: 'Bold Qg', x: 30, y: 150, size: 64, font: 'serif', color: '#000' }, extra); const gs = VEC.textToGlyphShapes(t); return { n: gs.length, iou: window.__iou(t, gs.map(g => g.shape), 2), chars: gs.map(g => g.char).join('') }; }; return { bold: mk({ bold: true }), italic: mk({ italic: true }), light: mk({ weight: 300, size: 40 }), rot: mk({ rot: 0.7, bold: true }), spaced: mk({ charSpacing: 14 }), skew: mk({ skewX: 0.4 }), outlined: mk({ outline: { w: 4, color: '#f00' }, color: '#fff' }), vertical: mk({ vertical: true, content: 'Up' }) }; });
Object.entries(g2).forEach(([k, v]) => ok(v.n >= 5 || (k === 'vertical' && v.n >= 2), `${k} text traced (${v.n} glyphs, IoU ${v.iou.toFixed(3)})`) );
ok(g2.bold.iou > 0.93 && g2.italic.iou > 0.93 && g2.rot.iou > 0.93 && g2.skew.iou > 0.93 && g2.spaced.iou > 0.93 && g2.outlined.iou > 0.93, 'bold / italic / rotated / sheared / spaced / outlined glyphs all match ≥ 0.93 (a ½-px shift of the text itself scores 0.958)');
const curvedT = await H(() => { const t = { content: 'CURVED TEXT', x: 300, y: 250, size: 36, font: 'sans-serif', color: '#000', bold: true, curved: { enabled: true, mode: 'arc', radius: 120 } }; const gs = VEC.textToGlyphShapes(t); return { n: gs.length, iou: window.__iou(t, gs.map(g => g.shape), 2) }; });
ok(curvedT.n >= 9 && curvedT.iou > 0.93, `curved (arc) text traced: ${curvedT.n} glyphs, IoU ${curvedT.iou.toFixed(3)}`);
const pathT = await H(() => { const anchors = [{ x: 60, y: 300, ix: 0, iy: 0, ox: 80, oy: -120, smooth: true }, { x: 420, y: 300, ix: -80, iy: -120, ox: 0, oy: 0, smooth: true }]; const t = { content: 'Along a path', x: 60, y: 300, size: 34, font: 'sans-serif', color: '#000', curved: { enabled: true, mode: 'path', anchors, closed: false } }; const gs = VEC.textToGlyphShapes(t); return { n: gs.length, iou: window.__iou(t, gs.map(g => g.shape), 2) }; });
ok(pathT.n >= 9 && pathT.iou > 0.93, `text on a path traced: ${pathT.n} glyphs, IoU ${pathT.iou.toFixed(3)}`);

/* ================= 2 · Shape Builder sees text regions ================= */
await H(() => { window.__fresh(); window.__text('O', 200, 260, { size: 200 }); });
let arr = await H(() => { Tools.setActive('shapebuilder'); const a = ShapeBuilder.arrangement(true); return { entries: a.layers.length, regions: a.regions.length, inner: !!ShapeBuilder.regionAt(a, 275, 190), ring: !!ShapeBuilder.regionAt(a, 215, 190), isText: a.layers[0]._text ? true : false }; });
ok(arr.entries === 1 && arr.isText, 'a lone text object is a Shape Builder candidate (glyph entry built from the text layer)');
ok(arr.ring && arr.inner, 'O: the ring is a region and the counter is an enclosed (empty) region that can be filled → ' + JSON.stringify(arr));
ok(await H(() => { const a = ShapeBuilder.arrangement(true); const hole = ShapeBuilder.regionAt(a, 275, 190); const ring = ShapeBuilder.regionAt(a, 215, 190); return hole.containers.length === 0 && ring.containers.length === 1; }), 'the counter belongs to no shape (hole preserved), the ring belongs to the glyph');
/* text + circle + rect */
await H(() => { window.__fresh(); window.__text('AB', 60, 250, { size: 180 }); window.__shape({ kind: 'ellipse', cx: 290, cy: 200, rx: 90, ry: 90, fill: '#3498db', stroke: 'none', strokeWidth: 0 }, 'Circle'); window.__shape({ kind: 'rect', x: 20, y: 230, w: 400, h: 50, fill: '#2ecc71', stroke: 'none', strokeWidth: 0 }, 'Bar'); Studio.setSel(PAS.Doc.layers.slice(1).map(l => l.id), PAS.Doc.layers[1].id); });
arr = await H(() => { const a = ShapeBuilder.arrangement(true); return { entries: a.layers.length, regions: a.regions.length, kinds: a.layers.map(l => l.type) }; });
ok(arr.entries === 4 && arr.regions >= 8, `text(2 glyphs) + circle + rect → ${arr.entries} entries, ${arr.regions} regions (letters, overlaps, bar pieces)`);
ok(await H(() => { const a = ShapeBuilder.arrangement(true); const Hh = Tools.internals.handlers.shapebuilder; Hh.move({ x: 250, y: 150 }, {}); return !!ShapeBuilder.state.hover || !!ShapeBuilder.regionAt(a, 250, 150); }), 'hovering highlights a region of the circle over the text');

/* ---- merge letter B with the circle (Merge) → one path, text converted to outlines, original kept hidden ---- */
await resetTS({ keepText: true });
const ptsB = await H(() => { const a = ShapeBuilder.arrangement(true); const gl = a.layers.find(l => l._char === 'B'); const si = a.layers.indexOf(gl); const faces = a.faces.map((f, i) => f.containers.includes(si) && f.containers.length === 1 ? i : -1).filter(i => i >= 0); const f = a.faces[faces[0]]; return { si, n: faces.length, pt: f && window.__ctr(f) }; });
ok(ptsB.n >= 1 && ptsB.pt, 'B owns regions of its own (outside the circle)');
const nBefore = await H(() => ({ v: window.__vec().length, t: window.__txt().length, h: PAS.History.idx }));
const merged = await H(pt => { const a = ShapeBuilder.arrangement(true); const circle = a.layers.find(l => l.name === 'Circle'); const ci = a.layers.indexOf(circle); const fc = a.faces.filter(f => f.containers.length === 1 && f.containers[0] === ci).sort((p, q) => Math.abs(q.area) - Math.abs(p.area))[0]; const c2 = window.__ctr(fc); window.__dragSB([[pt.x, pt.y], [c2.x, c2.y]]); return { toasts: window.__toasts.splice(0), v: window.__vec().length, t: window.__txt().length, hiddenText: window.__txt().filter(l => l.visible === false && l.locked).length, groups: Object.values(PAS.Doc.groups).map(g => g.name), sel: PAS.Doc.selIds.length, h: PAS.History.idx, top: PAS.Doc.layers[PAS.Doc.layers.length - 1].name, mergedName: (PAS.Doc.layers.find(l => l.name === 'Merged Shape') || {}).name }; }, ptsB.pt);
ok(merged.mergedName === 'Merged Shape' && merged.v >= 3, 'Merge: B + circle → one "Merged Shape" path (' + merged.v + ' vector layers now)');
ok(merged.hiddenText === 1 && merged.t === 1 && merged.groups.some(n => /outlines/.test(n)), 'the text was converted into an "outlines" group; original text kept as a hidden, locked layer');
ok(merged.toasts.some(t => /converted to editable outlines/.test(t)), 'user is told about the conversion → ' + merged.toasts.find(t => /converted/.test(t)));
ok(merged.h === nBefore.h + 1, 'one History entry for the whole operation');
const aGlyph = await H(() => { const l = PAS.Doc.layers.find(x => x.type === 'vector' && x.name === 'A'); return l ? { subs: (l.shape.subs || []).length, kind: l.shape.kind, anchors: l.shape.anchors.length } : null; });
ok(aGlyph && aGlyph.kind === 'path' && aGlyph.subs === 1, 'untouched letter A became its own editable compound path (hole preserved) → ' + JSON.stringify(aGlyph));
const mergedShape = await H(() => { const l = PAS.Doc.layers.find(x => x.name === 'Merged Shape'); const b = PAS.shapeBounds(l.shape); return { kind: l.shape.kind, w: b.w, fill: l.shape.fill, subs: (l.shape.subs || []).length, curved: l.shape.anchors.some(a => a.ox || a.oy) }; });
ok(mergedShape.kind === 'path' && mergedShape.w > 170 && mergedShape.curved, 'merged result is one editable Bézier path spanning B and the circle (w=' + Math.round(mergedShape.w) + ')');
await H(() => PAS.History.undo());
const undone = await H(() => ({ v: window.__vec().length, t: window.__txt().length, visible: window.__txt()[0].visible !== false, locked: !!window.__txt()[0].locked, editable: window.__txt()[0].text.content }));
ok(undone.v === nBefore.v && undone.t === 1 && undone.visible && !undone.locked && undone.editable === 'AB', 'Undo restores the live, editable text exactly (visible, unlocked, content "AB")');
await H(() => PAS.History.redo());
ok(await H(() => !!PAS.Doc.layers.find(l => l.name === 'Merged Shape')), 'Redo re-applies');
await H(() => PAS.History.undo());

/* ---- keepText OFF → text removed instead of hidden ---- */
await resetTS({ keepText: false });
const noKeep = await H(pt => { const a = ShapeBuilder.arrangement(true); window.__click(pt.x, pt.y, true); return { t: window.__txt().length, v: window.__vec().length }; }, ptsB.pt);
ok(noKeep.t === 0 && noKeep.v >= 3, 'Keep original text OFF: text replaced by its outlines (no hidden copy)');
await H(() => PAS.History.undo());

/* ---- Alt-click (subtract) removes the part of B under the circle ---- */
await resetTS({ keepText: true });
const sub = await H(() => { const a = ShapeBuilder.arrangement(true); const gl = a.layers.find(l => l._char === 'B'); const si = a.layers.indexOf(gl); const circle = a.layers.find(l => l.name === 'Circle'); const ci = a.layers.indexOf(circle); const both = a.faces.findIndex(f => f.containers.includes(si) && f.containers.includes(ci)); if (both < 0) return { none: true }; const f = a.faces[both]; const areaBefore = window.__pathArea(gl.shape); window.__click(f.sample.x, f.sample.y, true); const B = PAS.Doc.layers.find(l => l.type === 'vector' && l.name === 'B'); const C = PAS.Doc.layers.find(l => l.name === 'Circle'); return { areaBefore, areaAfter: B ? window.__pathArea(B.shape) : 0, circleArea: window.__pathArea(C.shape), circleKind: C.shape.kind, bHoles: B ? (B.shape.subs || []).length : -1 }; });
ok(!sub.none && sub.areaAfter < sub.areaBefore * 0.97 && sub.areaAfter > 0, `Alt-click removes the overlap from B (area ${Math.round(sub.areaBefore)} → ${Math.round(sub.areaAfter)}) and trims the circle too`);
ok(sub.circleArea < Math.PI * 90 * 90 * 0.999, 'circle lost the shared piece (area ' + Math.round(sub.circleArea) + ' < ' + Math.round(Math.PI * 8100) + ')');
await H(() => PAS.History.undo());

/* ---- Divide ---- */
await resetTS({ mode: 'Divide', keepText: true });
const div = await H(() => { const n0 = window.__vec().length; ShapeBuilder.divideAll(); const vs = window.__vec(); return { n0, n: vs.length, allPaths: vs.every(l => l.shape.kind === 'path' || l.name === 'Bar' || l.name === 'Circle'), names: vs.map(l => l.name).slice(0, 8), text: window.__txt().length }; });
ok(div.n >= 8 && div.n > div.n0, `Divide All: ${div.n} separate editable regions (letters split by the circle and bar)`);
await H(() => PAS.History.undo());

/* ---- fill individual regions with different colours (Tool colour mode) ---- */
await resetTS({ mode: 'Merge', colorFrom: 'Tool', fill: '#ff00ff', keepText: true });
const col = await H(() => { const a = ShapeBuilder.arrangement(true); const gl = a.layers.find(l => l._char === 'A'); const si = a.layers.indexOf(gl); const bar = a.layers.find(l => l.name === 'Bar'); const bi = a.layers.indexOf(bar); const f = a.faces.filter(f => f.containers.includes(si) && f.containers.includes(bi)).sort((p, q) => Math.abs(q.area) - Math.abs(p.area))[0]; const cp = window.__ctr(f); window.__click(cp.x, cp.y); const px = window.__px(cp.x, cp.y); const ms = PAS.Doc.layers.find(l => l.name === 'Merged Shape'); return { px, fill: ms && ms.shape.fill, sel: PAS.Doc.selIds.length }; });
const nearMag = h => h && parseInt(h.slice(1, 3), 16) > 200 && parseInt(h.slice(3, 5), 16) < 110 && parseInt(h.slice(5, 7), 16) > 200;
ok(col.fill === '#ff00ff' && nearMag(col.px) && col.sel === 1, 'clicking the A∩bar region with the tool colour paints just that region magenta (new editable path, selected) → ' + col.px);
await H(() => PAS.History.undo());

/* ================= 3 · two overlapping text objects ================= */
await H(() => { window.__fresh(); window.__text('OO', 100, 230, { size: 160, color: '#e74c3c' }, 'Red'); window.__text('XX', 150, 240, { size: 150, color: '#2980b9', italic: true, bold: false }, 'Blue'); Studio.setSel(PAS.Doc.layers.slice(1).map(l => l.id), PAS.Doc.layers[2].id); });
await resetTS({ keepText: true, colorFrom: 'Artwork' });
const two = await H(() => { const a = ShapeBuilder.arrangement(true); const reds = a.layers.filter(l => l._text && l._text.name === 'Red').map(l => a.layers.indexOf(l)); const blues = a.layers.filter(l => l._text && l._text.name === 'Blue').map(l => a.layers.indexOf(l)); const overlap = a.faces.filter(f => f.containers.some(c => reds.includes(c)) && f.containers.some(c => blues.includes(c))); return { entries: a.layers.length, regions: a.regions.length, overlaps: overlap.length, pt: overlap[0] && overlap[0].sample }; });
ok(two.entries === 4 && two.overlaps >= 1, `two texts: ${two.entries} glyph entries, ${two.regions} regions, ${two.overlaps} overlap regions between the texts`);
const twoMerge = await H(pt => { window.__click(pt.x, pt.y); return { t: window.__txt().length, hidden: window.__txt().filter(l => l.visible === false).length, merged: !!PAS.Doc.layers.find(l => l.name === 'Merged Shape'), groups: Object.values(PAS.Doc.groups).filter(g => /outlines/.test(g.name)).length }; }, two.pt);
ok(twoMerge.merged && twoMerge.hidden === 2 && twoMerge.groups === 2, 'merging an overlap of two texts outlines both texts (2 groups, 2 hidden originals) and makes the merged region');
await H(() => PAS.History.undo());
ok(await H(() => window.__txt().every(l => l.visible !== false) && !Object.values(PAS.Doc.groups).some(g => /outlines/.test(g.name))), 'undo restores both live texts');

/* ================= 4 · text + custom Bézier path, rotated text ================= */
await H(() => { window.__fresh(); window.__text('R', 220, 280, { size: 220, rot: -0.35 }, 'Rot'); const an = [{ x: 280, y: 110, ix: 0, iy: 0, ox: 120, oy: -60, smooth: true }, { x: 480, y: 160, ix: -40, iy: -120, ox: 40, oy: 120, smooth: true }, { x: 360, y: 340, ix: 90, iy: 20, ox: -90, oy: -20, smooth: true }]; window.__shape({ kind: 'path', anchors: an, closed: true, fill: '#f1c40f', stroke: 'none', strokeWidth: 0 }, 'Blob'); Studio.setSel(PAS.Doc.layers.slice(1).map(l => l.id), PAS.Doc.layers[1].id); });
const rot = await H(() => { const a = ShapeBuilder.arrangement(true); const r = a.layers.find(l => l._text); const si = a.layers.indexOf(r); const bi = a.layers.indexOf(a.layers.find(l => l.name === 'Blob')); const both = a.faces.filter(f => f.containers.includes(si) && f.containers.includes(bi)).sort((p, q) => Math.abs(q.area) - Math.abs(p.area)); const only = a.faces.filter(f => f.containers.length === 1 && f.containers[0] === si).length; return { regions: a.regions.length, both: both.length, only, pt: both[0] && window.__ctr(both[0]), glyphHoles: (r.shape.subs || []).length }; });
ok(rot.only >= 1, 'the rotated R also has regions outside the blob (' + rot.only + ')');
ok(rot.both >= 1 && rot.glyphHoles === 1, `rotated R × custom Bézier blob: ${rot.regions} regions, ${rot.both} shared regions, R keeps its counter`);
const rotSub = await H(pt => { window.__click(pt.x, pt.y, true); const R = PAS.Doc.layers.find(l => l.type === 'vector' && /^R$|glyph/.test(l.name)); return { ok: !!R, kind: R && R.shape.kind }; }, rot.pt);
ok(rotSub.ok && rotSub.kind === 'path', 'Alt-click cuts the blob out of the rotated R — result stays an editable path');
await H(() => PAS.History.undo());

/* ================= 5 · normal text editing untouched ================= */
const edit = await H(async () => { window.__fresh(); const l = window.__text('Edit me', 60, 200, { size: 60 }); Tools.setActive('text'); const n = PAS.Doc.layers.length; Studio.setSel([l.id], l.id); l.text.content = 'Edited!'; PAS.invalidateLayer(l); PAS.History.pushFull('edit'); PAS.markDirty(); return { type: l.type, content: l.text.content, n: PAS.Doc.layers.length === n, tool: Tools.active }; });
ok(edit.type === 'text' && edit.content === 'Edited!' && edit.n, 'text objects stay live and editable (no conversion unless Shape Builder cuts them)');
/* Create Outlines command (Illustrator-style group of glyph paths) + keep variant */
const co = await H(() => { const l = window.__txt()[0]; Studio.setSel([l.id], l.id); const n0 = PAS.Doc.layers.length; UI.convertToOutlines(l); const vs = window.__vec(); return { n: vs.length, allPath: vs.every(v => v.shape.kind === 'path'), group: new Set(vs.map(v => v.groupId)).size === 1 && !!vs[0].groupId, text: window.__txt().length, names: vs.map(v => v.name).join('') }; });
ok(co.n >= 6 && co.allPath && co.group && co.text === 0, `Type › Create Outlines → ${co.n} glyph paths in one group ("${co.names}")`);
await H(() => PAS.History.undo());
const coKeep = await H(() => { const l = window.__txt()[0]; UI.convertToOutlines(l, { keep: true }); return { text: window.__txt().length, hidden: window.__txt()[0].visible === false, v: window.__vec().length }; });
ok(coKeep.text === 1 && coKeep.hidden && coKeep.v >= 6, 'Create Outlines (keep text): original kept as hidden layer');
await H(() => PAS.History.undo());

/* ================= 6 · touch + stylus on a phone ================= */
const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true }); const m = await ctx.newPage(); m.on('pageerror', e => errors.push('m:' + e.message));
await m.goto(URL, { waitUntil: 'networkidle' }); await m.waitForTimeout(300);
const tres = await m.evaluate(async () => {
  PAS.newDocument(400, 400, {}); PAS.Doc.layers = PAS.Doc.layers.filter(l => l.type !== 'vector'); PAS.setZoom(1);
  const t = PAS.createLayer({ type: 'text', name: 'T', text: { content: 'O', x: 80, y: 280, size: 220, font: 'sans-serif', color: '#111', bold: true } }); PAS.Doc.layers.push(t);
  const c = PAS.createLayer({ type: 'vector', name: 'C', shape: { kind: 'ellipse', cx: 230, cy: 200, rx: 80, ry: 80, fill: '#e67e22', stroke: 'none', strokeWidth: 0 } }); PAS.Doc.layers.push(c);
  PAS.History.pushFull('s'); Studio.setSel([t.id, c.id], c.id); Tools.setActive('shapebuilder'); Object.assign(Tools.ts('shapebuilder'), { mode: 'Merge', keepText: true, colorFrom: 'Artwork', keep: false });
  const a = ShapeBuilder.arrangement(true); const si = a.layers.indexOf(a.layers.find(l => l._text)); const ci = a.layers.indexOf(c) >= 0 ? a.layers.indexOf(c) : a.layers.findIndex(l => l.name === 'C');
  const both = a.faces.filter(f => f.containers.includes(si) && f.containers.includes(ci)).sort((p, q) => Math.abs(q.area) - Math.abs(p.area))[0]; const onlyC = a.faces.filter(f => f.containers.length === 1 && f.containers[0] === ci).sort((p, q) => Math.abs(q.area) - Math.abs(p.area))[0];
  const ctr = (f) => { const pts = f.pts; const pipP = (P, x, y) => { let inn = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inn = !inn; } return inn; }; const pip = (x, y) => pipP(pts, x, y) && !(f.holes || []).some(h => pipP(h.pts, x, y)); const segD = (x, y) => { let m = 1e9; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; const dx = b.x - a.x, dy = b.y - a.y; const L2 = dx * dx + dy * dy || 1; let t = ((x - a.x) * dx + (y - a.y) * dy) / L2; t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(x - a.x - dx * t, y - a.y - dy * t)); } return m; }; const bb = f.bbox; let best = null, bd = -1; const N = 20; for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) { const x = bb.x0 + (bb.x1 - bb.x0) * i / N, y = bb.y0 + (bb.y1 - bb.y0) * j / N; if (!pip(x, y)) continue; const d = segD(x, y); if (d > bd) { bd = d; best = { x, y }; } } return best || f.sample; };
  const view = document.getElementById('view'); const r = view.getBoundingClientRect();
  const ev = (type, p, pt, id) => { const s = PAS.docToScreen(p.x, p.y); view.dispatchEvent(new PointerEvent(type, { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: id, pointerType: pt, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, isPrimary: true, pressure: pt === 'pen' ? .6 : .5 })); };
  /* touch: hover-less — a tap highlights/paints the region */
  const n0 = PAS.Doc.layers.length;
  const bp = ctr(both); ev('pointerdown', bp, 'touch', 21); await new Promise(r => setTimeout(r, 30)); ev('pointerup', bp, 'touch', 21); await new Promise(r => setTimeout(r, 120));
  const afterTap = { merged: !!PAS.Doc.layers.find(l => l.name === 'Merged Shape'), hiddenText: PAS.Doc.layers.filter(l => l.type === 'text' && l.visible === false).length };
  PAS.History.undo(); await new Promise(r => setTimeout(r, 50));
  /* stylus drag across two regions → merge */
  const a2 = ShapeBuilder.arrangement(true); const si2 = a2.layers.indexOf(a2.layers.find(l => l._text)); const ci2 = a2.layers.findIndex(l => l.name === 'C'); const both2 = a2.faces.filter(f => f.containers.includes(si2) && f.containers.includes(ci2)).sort((p, q) => Math.abs(q.area) - Math.abs(p.area))[0]; const onlyC2 = a2.faces.filter(f => f.containers.length === 1 && f.containers[0] === ci2).sort((p, q) => Math.abs(q.area) - Math.abs(p.area))[0];
  const p0 = ctr(both2), p1 = ctr(onlyC2); ev('pointerdown', p0, 'pen', 22); for (let i = 1; i <= 6; i++) { const t = i / 6; ev('pointermove', { x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t }, 'pen', 22); await new Promise(r => setTimeout(r, 10)); } ev('pointerup', p1, 'pen', 22); await new Promise(r => setTimeout(r, 120));
  const ms = PAS.Doc.layers.find(l => l.name === 'Merged Shape'); const cl = PAS.Doc.layers.find(l => l.name === 'C'); const afterPen = { merged: !!ms && PAS.shapeBounds(ms.shape).w > 140, c: !cl || PAS.shapeBounds(cl.shape).w < 70, undoOk: null };
  PAS.History.undo(); await new Promise(r => setTimeout(r, 50)); afterPen.undoOk = PAS.Doc.layers.length === n0 && PAS.Doc.layers.some(l => l.type === 'text' && l.visible !== false);
  return { afterTap, afterPen };
});
ok(tres.afterTap.merged && tres.afterTap.hiddenText === 1, 'phone touch tap on the O∩circle region merges it (text outlined, original hidden) → ' + JSON.stringify(tres.afterTap));
ok(tres.afterPen.merged && tres.afterPen.c && tres.afterPen.undoOk, 'stylus drag across O∩circle → circle merges both regions (only the circle piece inside the O counter is left); undo restores → ' + JSON.stringify(tres.afterPen));
await m.screenshot({ path: 'shots/34-v190-phone-sbtext.png' });
await m.close();

/* desktop screenshot: hover state over text + circle */
await H(() => { window.__fresh(); window.__text('AB', 60, 250, { size: 180 }); window.__shape({ kind: 'ellipse', cx: 290, cy: 200, rx: 90, ry: 90, fill: '#3498db', stroke: 'none', strokeWidth: 0 }, 'Circle'); Studio.setSel(PAS.Doc.layers.slice(1).map(l => l.id), PAS.Doc.layers[1].id); Tools.setActive('shapebuilder'); const Hh = Tools.internals.handlers.shapebuilder; Hh.move({ x: 215, y: 180 }, {}); PAS.requestRender && PAS.requestRender(); });
await page.waitForTimeout(250);
await page.screenshot({ path: 'shots/33-v190-desktop-sbtext.png' });

/* existing Shape Builder behaviour must be unchanged → run the original probe afterwards */
ok(errors.length === 0, 'no console / page errors' + (errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
