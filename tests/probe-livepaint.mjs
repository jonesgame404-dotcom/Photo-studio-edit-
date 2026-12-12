/* Live Paint Bucket (K) + Live Paint Selection (Shift+L) — end-to-end probe (v1.6.0)
   run: node tests/probe-livepaint.mjs   (server on :8765) */
import { chromium, devices } from 'playwright';
const URL = process.env.PAS_URL || 'http://localhost:8765/';
let pass = 0, fail = 0; const ok = (c, m) => { (c ? pass++ : fail++); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
await page.evaluate(() => { window.__toasts = []; const o = UI.toast; UI.toast = (m, k) => { window.__toasts.push(m); return o(m, k); }; });
const toasts = () => page.evaluate(() => (window.__toasts || []).splice(0));
const sx = async (x, y) => page.evaluate(([x, y]) => { const a = PAS.docToScreen(x, y); const v = document.getElementById('view').getBoundingClientRect(); return { x: v.left + a.x, y: v.top + a.y }; }, [x, y]);
const clickDoc = async (x, y, mods = []) => { const a = await sx(x, y); for (const m of mods) await page.keyboard.down(m); await page.mouse.move(a.x, a.y); await page.waitForTimeout(40); await page.mouse.down(); await page.mouse.up(); for (const m of mods) await page.keyboard.up(m); await page.waitForTimeout(120); };
const hoverDoc = async (x, y) => { const a = await sx(x, y); await page.mouse.move(a.x, a.y); await page.waitForTimeout(80); };
const dragDoc = async (x0, y0, x1, y1, steps = 12) => { const a = await sx(x0, y0), c = await sx(x1, y1); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps }); await page.mouse.up(); await page.waitForTimeout(120); };
const px = (x, y) => page.evaluate(([x, y]) => { PAS.markDirty(); return PAS.pickColorAt(x, y); }, [x, y]);
const pxs = async (pts) => { const o = []; for (const p of pts) o.push(await px(p[0], p[1])); return o; };
const mkDoc = (w, h) => page.evaluate(([w, h]) => { PAS.newDocument(w, h, {}); PAS.Doc.layers = PAS.Doc.layers.filter(l => l.type !== 'vector'); PAS.setZoom(1); Studio.clearSel(); PAS.History.pushFull('doc'); }, [w, h]);
const addShapes = (shapes) => page.evaluate(shapes => { const ids = shapes.map((sh, i) => { const l = PAS.createLayer({ type: 'vector', name: 'S' + i, shape: sh }); PAS.Doc.layers.push(l); PAS.invalidateLayer(l); return l.id; }); PAS.History.pushFull('shapes'); return ids; }, shapes);
const selAll = () => page.evaluate(() => { const ids = PAS.Doc.layers.filter(l => l.type === 'vector').map(l => l.id); Studio.setSel(ids, ids[ids.length - 1]); return ids; });
const setFg = c => page.evaluate(c => PAS.setFg(c), c);
const setBg = c => page.evaluate(c => PAS.setBg(c), c);
const tool = () => page.evaluate(() => Tools.active);
const lp = () => page.evaluate(() => { const gs = LivePaint.groups(); return gs.map(g => { const c = LivePaint.ensure(g); const grp = PAS.Doc.groups[g]; return { id: g, name: grp.name, regions: c && c.arr ? c.arr.regions.length : -1, chains: c ? c.chains.length : -1, faces: grp.livePaint.faces.length, edges: grp.livePaint.edges.length, gap: grp.livePaint.gap }; }); });
const hist = () => page.evaluate(() => ({ idx: PAS.History.idx, n: PAS.History.entries.length, label: PAS.History.entries[PAS.History.idx] && PAS.History.entries[PAS.History.idx].label }));
const setTS = (o) => page.evaluate(o => { Object.assign(Tools.ts('livepaint'), o); Tools.saveTS(); PAS.Bus.emit('props'); }, o);
const undo = async () => { await page.keyboard.press('Escape'); await page.evaluate(() => PAS.History.undo()); await page.waitForTimeout(60); };
const redo = async () => { await page.evaluate(() => PAS.History.redo()); await page.waitForTimeout(60); };
const BLK = { stroke: '#000000', strokeWidth: 2 };

/* ---------- 1 · tool registration & shortcut ---------- */
await page.evaluate(() => Tools.setActive('move'));
await page.keyboard.press('k'); await page.waitForTimeout(50);
ok((await tool()) === 'livepaint', 'K activates the Live Paint Bucket');
const def = await page.evaluate(() => { const d = Tools.internals.defs.livepaint; return { name: d.name, props: Tools.propsOf('livepaint').map(p => p.k), handler: !!Tools.internals.handlers.livepaint && typeof Tools.internals.handlers.livepaint.overlay === 'function' }; });
ok(def.name === 'Live Paint Bucket Tool' && def.handler, 'tool def + handler registered (' + def.name + ')');
ok(['paintFills', 'paintStrokes', 'fillMode', 'strokeMode', 'strokeWidth', 'strokeStyle', 'strokeOpacity', 'gapMode', 'highlight', 'highlightColor', 'swatchPreview', 'make', 'rel', 'exp'].every(k => def.props.includes(k)), 'options: fills/strokes, fill & stroke sources, stroke width/style/opacity, gap presets, highlight colour, make/release/expand');
await page.keyboard.press('Shift+L'); await page.waitForTimeout(50);
ok((await tool()) === 'liveselect', 'Shift+L activates the Live Paint Selection tool');
const menu = await page.evaluate(() => ['obj.livePaintMake', 'obj.livePaintRelease', 'obj.livePaintExpand', 'obj.livePaintGaps', 'obj.livePaintCloseGaps'].every(id => Studio.Cmd.map.has(id)));
ok(menu, 'Object › Live Paint commands (Make / Release / Expand / Gap Options / Close Gaps) registered');

/* ---------- 2 · overlapping circles: make, hover, click fill ---------- */
await mkDoc(500, 400);
await addShapes([{ kind: 'ellipse', cx: 180, cy: 200, rx: 110, ry: 110, fill: '#ff0000', ...BLK }, { kind: 'ellipse', cx: 320, cy: 200, rx: 110, ry: 110, fill: '#00ff00', ...BLK }]);
await selAll(); await page.keyboard.press('k'); await setTS({ fillMode: 'Swatch', paintFills: true, paintStrokes: false, gapMode: 'Off', highlight: true, highlightColor: '#ff3b30' });
await setFg('#0000ff');
await toasts(); await clickDoc(250, 200); let t = await toasts();
let g = await lp();
ok(g.length === 1 && g[0].regions === 3 && g[0].chains === 4, `first click on selected paths makes a Live Paint group: 3 regions, 4 edges (${JSON.stringify(g)})`);
let c = await pxs([[100, 200], [250, 200], [400, 200]]);
ok(c[1] === '#0000ff' && c[0] === '#ff0000' && c[2] === '#00ff00', `lens filled with the Fill swatch, other faces keep artwork colours (${c})`);
ok(t.some(m => /Live Paint Group: 2 paths, 3 regions, 4 edges/.test(m)), 'make toast reports paths / regions / edges (' + t.join(' | ') + ')');
let h = await hist();
ok(/Live Paint/.test(h.label || ''), 'history entry created (' + h.label + ')');
/* hover highlight */
await hoverDoc(100, 200);
let hov = await page.evaluate(() => { const s = LivePaint.state.hover; return s && { kind: s.kind, key: s.region && s.region.key }; });
ok(hov && hov.kind === 'face', 'hovering a face sets the hover highlight (' + JSON.stringify(hov) + ')');
/* highlight is drawn on the view canvas in the highlight colour */
const red = await page.evaluate(() => { const v = document.getElementById('view'); const g = v.getContext('2d'); const a = PAS.docToScreen(180, 92); const dpr = PAS.viewDpr; const d = g.getImageData(Math.round(a.x * dpr) - 6, Math.round(a.y * dpr) - 6, 12, 12).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 120 && d[i + 2] < 120) n++; return n; });
ok(red > 0, 'highlight outline visible on the canvas at the face boundary (' + red + ' px)');
/* highlight colour setting */
await setTS({ highlightColor: '#00ffee' }); await hoverDoc(102, 200);
const cyan = await page.evaluate(() => { const v = document.getElementById('view'); const g = v.getContext('2d'); const a = PAS.docToScreen(180, 92); const dpr = PAS.viewDpr; const d = g.getImageData(Math.round(a.x * dpr) - 6, Math.round(a.y * dpr) - 6, 12, 12).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100 && d[i + 1] > 200 && d[i + 2] > 180) n++; return n; });
ok(cyan > 0, 'highlight colour setting changes the outline colour');
await setTS({ highlightColor: '#ff3b30' });
/* click other faces & recolour */
await setFg('#ffff00'); await clickDoc(100, 200);
await setFg('#ff00ff'); await clickDoc(250, 200);
c = await pxs([[100, 200], [250, 200], [400, 200]]);
ok(c[0] === '#ffff00' && c[1] === '#ff00ff' && c[2] === '#00ff00', `recolouring an already painted face replaces its fill (${c})`);
g = await lp(); ok(g[0].faces === 2, 'one paint entry per face (repaint does not accumulate): ' + g[0].faces);
/* undo / redo */
await undo(); c = await pxs([[250, 200]]); ok(c[0] === '#0000ff', 'undo restores previous face colour');
await undo(); c = await pxs([[100, 200]]); ok(c[0] === '#ff0000', 'second undo restores artwork fill');
await redo(); await redo(); c = await pxs([[100, 200], [250, 200]]); ok(c[0] === '#ffff00' && c[1] === '#ff00ff', 'redo re-applies both paints');
/* originals untouched */
const orig = await page.evaluate(() => PAS.Doc.layers.filter(l => l.type === 'vector').map(l => l.shape.kind + ':' + l.shape.fill + ':' + l.shape.cx));
ok(orig.join() === 'ellipse:#ff0000:180,ellipse:#00ff00:320', 'original paths are not modified or rasterised (' + orig.join(' ') + ')');
/* no region → message, nothing painted */
await toasts(); await page.evaluate(() => Studio.clearSel()); await clickDoc(30, 30); t = await toasts();
ok(t.some(m => /No Live Paint region|Select vector paths/.test(m)), 'clicking empty canvas shows a message instead of painting (' + t.join(' | ') + ')');

/* ---------- 3 · drag across faces ---------- */
await setFg('#123456'); await dragDoc(90, 200, 410, 200, 24);
c = await pxs([[100, 200], [250, 200], [400, 200]]);
ok(c.every(v => v === '#123456'), `dragging the bucket across three faces paints them all (${c})`);
h = await hist(); const before = h.idx; await undo(); c = await pxs([[100, 200], [250, 200], [400, 200]]);
ok(c[0] === '#ffff00' && c[1] === '#ff00ff' && c[2] === '#00ff00', 'a drag is ONE history step (single undo restores all three)');

/* ---------- 4 · edge painting (Shift / Paint strokes) ---------- */
await setBg('#00a0ff'); await setTS({ strokeWidth: 10, strokeStyle: 'Solid', strokeOpacity: 100, strokeMode: 'Swatch' });
await clickDoc(180, 90, ['Shift']);           /* outer arc of the left circle */
c = await pxs([[180, 90], [180, 310], [320, 90]]);
ok(c[0] === '#00a0ff' && c[1] === '#00a0ff' && c[2] === '#000000', `Shift-click paints an edge with the Stroke swatch & width (left arc=${c[0]},${c[1]} right arc=${c[2]})`);
await setTS({ paintStrokes: true, paintFills: false, strokeStyle: 'Dashed', strokeWidth: 6 }); await setBg('#ff8800');
await clickDoc(320, 90);
const dashed = await page.evaluate(() => { let on = 0, off = 0; for (let x = 300; x < 340; x++) { const c = PAS.pickColorAt(x, 90); if (c === '#ff8800') on++; else off++; } return { on, off }; });
ok(dashed.on > 0 && dashed.off > 0, `dashed stroke style paints a dashed edge (${JSON.stringify(dashed)})`);
await setTS({ strokeStyle: 'Solid', strokeOpacity: 40, strokeWidth: 8 }); await setBg('#0000ff'); await clickDoc(290, 200); /* the lens' right boundary (arc of the left circle) */
const alpha = await page.evaluate(() => { const c = PAS.getComposite().getContext('2d'); const d = c.getImageData(287, 200, 1, 1).data; return [d[0], d[1], d[2]]; });
ok(alpha[2] > alpha[0] && alpha[0] > 60, `edge opacity 40 % blends with the face below (rgb ${alpha})`);
await setTS({ strokeMode: 'None' }); await clickDoc(320, 90);
c = await pxs([[320, 90]]); ok(c[0] !== '#ff8800' && c[0] !== '#000000', 'Stroke "None" removes an edge stroke (' + c[0] + ')');
await setTS({ strokeMode: 'Colour', stroke: '#22cc22', strokeWidth: 4, strokeStyle: 'Solid', strokeOpacity: 100 }); await clickDoc(320, 90);
c = await pxs([[320, 90]]); ok(c[0] === '#22cc22', 'Stroke "Colour" paints with the tool colour (' + c[0] + ')');
g = await lp(); ok(g[0].edges >= 3, 'edge paint entries stored on the group: ' + g[0].edges);
await setTS({ paintStrokes: false, paintFills: true, strokeMode: 'Swatch' });

/* ---------- 5 · eyedropper (Alt-click) ---------- */
await setFg('#000000'); await clickDoc(100, 200, ['Alt']);
const fg = await page.evaluate(() => PAS.Colors.fg);
ok(fg === '#ffff00', 'Alt-click samples the face fill into the Fill swatch (' + fg + ')');

/* ---------- 6 · gradient & pattern fills, Fill = None ---------- */
await setTS({ fillMode: 'Gradient', fillGrad: { type: 'linear', angle: 0, stops: [{ t: 0, color: '#ff0000', alpha: 1 }, { t: 1, color: '#0000ff', alpha: 1 }] } });
await clickDoc(400, 200);
const gr = await page.evaluate(() => { const c = PAS.getComposite().getContext('2d'); const a = c.getImageData(340, 200, 1, 1).data, b = c.getImageData(420, 200, 1, 1).data; return { l: [a[0], a[2]], r: [b[0], b[2]] }; });
ok(gr.l[0] > gr.r[0] && gr.r[1] > gr.l[1], `gradient fill: red → blue across the face (${JSON.stringify(gr)})`);
await setTS({ fillMode: 'Pattern', patternPreset: 'checker' }); await setFg('#000000'); await setBg('#ffffff'); await clickDoc(400, 200);
const pat = await page.evaluate(() => { const s = new Set(); for (let x = 350; x < 420; x += 3) s.add(PAS.pickColorAt(x, 200)); return s.size; });
ok(pat >= 2, 'pattern fill paints a checker pattern (' + pat + ' colours)');
await setTS({ fillMode: 'None' }); await clickDoc(400, 200);
c = await pxs([[400, 200]]); ok(c[0] === '#ffffff' || c[0] === null, 'Fill "None" clears a face (shows the layer below: ' + c[0] + ')');
await setTS({ fillMode: 'Colour', fill: '#8800ff' }); await clickDoc(400, 200);
c = await pxs([[400, 200]]); ok(c[0] === '#8800ff', 'Fill "Colour" uses the tool colour');
await setTS({ fillMode: 'Swatch' });

/* ---------- 7 · recalculation after transforms / edits ---------- */
await page.evaluate(() => { const l = PAS.Doc.layers.find(l => l.type === 'vector'); l.shape.cx += 40; PAS.invalidateLayer(l); PAS.History.pushFull('Move'); });
c = await pxs([[140, 200], [280, 200], [415, 200]]);
ok(c[0] === '#ffff00' && c[1] === '#ff00ff' && c[2] === '#8800ff', `moving a member path keeps the paint on the right faces (${c})`);
g = await lp(); ok(g[0].regions === 3, 'regions recalculated after move: ' + g[0].regions);
await page.evaluate(() => { const l = PAS.Doc.layers.filter(l => l.type === 'vector')[1]; l.shape.rx = 60; l.shape.ry = 60; PAS.invalidateLayer(l); PAS.History.pushFull('Scale'); });
g = await lp(); c = await pxs([[140, 200], [340, 200]]);
ok(g[0].regions === 3 && c[0] === '#ffff00', 'reshaping a member recalculates regions, paint follows (' + g[0].regions + ' regions, ' + c + ')');
await undo(); await undo();
/* move with the Selection tool via the UI */
await page.evaluate(() => Tools.setActive('move'));
await page.evaluate(() => { const l = PAS.Doc.layers.find(l => l.type === 'vector'); Studio.setSel([l.id], l.id); });
await dragDoc(130, 200, 130, 240, 10);
const moved = await page.evaluate(() => PAS.Doc.layers.find(l => l.type === 'vector').shape.cy);
c = await pxs([[100, 240]]);
ok(Math.abs(moved - 240) < 3 && c[0] === '#ffff00', `Selection tool drag moves the original path (cy=${moved}) and its face paint follows (${c[0]})`);
await undo(); await page.keyboard.press('k');

/* ---------- 8 · rectangles, stars, Béziers, compound paths, lines ---------- */
await mkDoc(600, 500);
await addShapes([{ kind: 'rect', x: 50, y: 50, w: 250, h: 200, fill: '#dddddd', ...BLK }, { kind: 'rect', x: 180, y: 150, w: 250, h: 200, fill: '#bbbbbb', ...BLK },
  { kind: 'star', cx: 450, cy: 120, r: 90, points: 5, r1: 90, r2: 40, rot: 0, fill: '#ffcc00', ...BLK },
  { kind: 'path', closed: true, fill: '#88ccff', ...BLK, anchors: [{ x: 60, y: 320, ox: 80, oy: -120 }, { x: 300, y: 320, ix: -80, iy: -120, ox: 40, oy: 80 }, { x: 180, y: 460, ix: 60, iy: 20 }] },
  { kind: 'path', closed: true, fill: '#ff8888', ...BLK, anchors: [{ x: 330, y: 300 }, { x: 560, y: 300 }, { x: 560, y: 480 }, { x: 330, y: 480 }], subs: [[{ x: 400, y: 350 }, { x: 490, y: 350 }, { x: 490, y: 430 }, { x: 400, y: 430 }]] }]);
await selAll(); await setFg('#00ff00'); await clickDoc(240, 200);
g = await lp();
ok(g.length === 1 && g[0].regions >= 6, `mixed group (rects, star, Bézier, compound path): ${g[0].regions} regions, ${g[0].chains} edges`);
c = await pxs([[240, 200], [100, 100], [350, 180]]);
ok(c[0] === '#00ff00' && c[1] === '#dddddd' && c[2] === '#bbbbbb', `only the rect overlap gets painted (${c})`);
await setFg('#ff00ff'); await clickDoc(450, 120); c = await pxs([[450, 120], [450, 60]]);
ok(c[0] === '#ff00ff', 'star face fills (' + c + ')');
await setFg('#0000ff'); await clickDoc(180, 360); c = await pxs([[180, 360]]);
ok(c[0] === '#0000ff', 'Bézier path face fills');
await setFg('#00ffff'); await clickDoc(350, 320); c = await pxs([[350, 320], [445, 390]]);
ok(c[0] === '#00ffff' && c[1] === '#ffffff', `compound path: ring fills, the hole stays empty (${c})`);
await setFg('#ff0000'); await clickDoc(445, 390); c = await pxs([[445, 390], [350, 320]]);
ok(c[0] === '#ff0000' && c[1] === '#00ffff', `the hole is its own paintable face (${c})`);
/* crossing lines: open paths fence a region */
await mkDoc(400, 400);
await addShapes([{ kind: 'line', x1: 50, y1: 300, x2: 350, y2: 300, fill: 'none', stroke: '#000', strokeWidth: 3 }, { kind: 'line', x1: 80, y1: 320, x2: 250, y2: 40, fill: 'none', stroke: '#000', strokeWidth: 3 }, { kind: 'line', x1: 320, y1: 320, x2: 150, y2: 40, fill: 'none', stroke: '#000', strokeWidth: 3 }]);
await selAll(); await setFg('#ffaa00'); await clickDoc(200, 250);
g = await lp(); c = await pxs([[200, 250], [60, 60]]);
ok(g[0].regions === 1 && c[0] === '#ffaa00' && c[1] === '#ffffff', `three crossing LINES enclose one paintable triangle (${g[0].regions} region, ${c})`);
ok(g[0].chains === 9, 'lines split into 9 edges at the crossings (' + g[0].chains + ')');

/* ---------- 9 · gap detection ---------- */
await mkDoc(400, 400);
/* an open "C" path with a 5-px gap at the right: no region without gap detection */
await addShapes([{ kind: 'path', closed: false, fill: 'none', stroke: '#000', strokeWidth: 2, anchors: [{ x: 300, y: 97 }, { x: 100, y: 100 }, { x: 100, y: 300 }, { x: 300, y: 300 }, { x: 300, y: 103 }] }]);
await selAll(); await setTS({ gapMode: 'Off' }); await toasts(); await clickDoc(200, 200);
g = await lp(); ok(g.length === 1 && g[0].regions === 0, 'gap Off: open path with a 6-px gap has no region (' + (g[0] && g[0].regions) + ')');
await setTS({ gapMode: 'Small' }); await page.waitForTimeout(50); g = await lp();
ok(g[0].gap.mode === 'Small' && g[0].regions === 0, 'gap Small (3 px) does not bridge a 6-px gap');
await setTS({ gapMode: 'Medium' }); await page.waitForTimeout(50); g = await lp();
ok(g[0].gap.mode === 'Medium' && g[0].regions === 1, 'gap Medium (6 px) closes it → 1 region');
await setFg('#00cc00'); await clickDoc(200, 200); c = await pxs([[200, 200], [350, 200]]);
ok(c[0] === '#00cc00' && c[1] === '#ffffff', `region with a bridged gap fills, outside stays clean (${c})`);
await setTS({ gapMode: 'Large' }); g = await lp(); ok(g[0].gap.mode === 'Large' && g[0].regions === 1, 'gap Large (12 px) still 1 region');
await setTS({ gapMode: 'Custom', gapSize: 2 }); g = await lp(); ok(g[0].gap.mode === 'Custom' && g[0].regions === 0, 'custom gap 2 px → gap re-opens (0 regions)');
await setTS({ gapMode: 'Custom', gapSize: 8 }); g = await lp(); ok(g[0].regions === 1, 'custom gap 8 px → closed again');
await undo(); g = await lp(); ok(g[0].gap.mode === 'Custom' && g[0].gap.size === 2 && g[0].regions === 0, 'gap option changes are undoable (' + JSON.stringify(g[0].gap) + ', ' + g[0].regions + ' regions)');
await redo(); g = await lp(); ok(g[0].gap.size === 8 && g[0].regions === 1, 'redo gap option');
const nBefore = await page.evaluate(() => PAS.Doc.layers.length);
await page.evaluate(() => LivePaint.closeGaps());
const nAfter = await page.evaluate(() => PAS.Doc.layers.length);
await setTS({ gapMode: 'Off' }); g = await lp();
ok(nAfter > nBefore && g[0].regions === 1, `Close Gaps with Paths adds ${nAfter - nBefore} invisible path(s); the region survives with gap detection Off (${g[0].regions})`);

/* ---------- 10 · Live Paint Selection tool ---------- */
await mkDoc(500, 400);
await addShapes([{ kind: 'ellipse', cx: 180, cy: 200, rx: 110, ry: 110, fill: '#ff0000', ...BLK }, { kind: 'ellipse', cx: 320, cy: 200, rx: 110, ry: 110, fill: '#00ff00', ...BLK }]);
await selAll(); await page.evaluate(() => LivePaint.make(Studio.selLayers()));
await page.keyboard.press('Shift+L'); await clickDoc(100, 200); await clickDoc(400, 200, ['Shift']);
let sel = await page.evaluate(() => LivePaint.state.sel.map(s => s.kind));
ok(sel.join() === 'face,face', 'Live Paint Selection: click + Shift-click selects two faces');
await setFg('#112233'); await page.waitForTimeout(80);
c = await pxs([[100, 200], [400, 200], [250, 200]]);
ok(c[0] === '#112233' && c[1] === '#112233' && c[2] === '#00ff00', `changing the Fill swatch recolours the selected faces only (${c})`);
await clickDoc(180, 90); sel = await page.evaluate(() => LivePaint.state.sel.map(s => s.kind));
ok(sel.join() === 'edge', 'clicking an edge selects it (replacing the selection)');
await page.keyboard.press('Delete'); await page.waitForTimeout(80); c = await pxs([[180, 90]]);
ok(c[0] !== '#000000', 'Delete removes the paint from the selected edge (' + c[0] + ')');
await dragDoc(40, 40, 460, 360); sel = await page.evaluate(() => LivePaint.state.sel.length);
ok(sel >= 6, 'marquee selects faces and edges (' + sel + ')');
await page.keyboard.press('Escape');

/* ---------- 11 · release & expand ---------- */
const nV = await page.evaluate(() => PAS.Doc.layers.filter(l => l.type === 'vector').length);
await page.evaluate(() => LivePaint.expand());
const ex = await page.evaluate(() => ({ lp: LivePaint.groups().length, n: PAS.Doc.layers.filter(l => l.type === 'vector').length, names: PAS.Doc.layers.filter(l => l.type === 'vector').map(l => l.name), fills: PAS.Doc.layers.filter(l => l.type === 'vector' && l.shape.fill !== 'none').map(l => l.shape.fill) }));
ok(ex.lp === 0 && ex.n > nV && ex.names.some(n => /^Face/.test(n)) && ex.names.some(n => /^Edge/.test(n)), `Expand → ${ex.n} ordinary vector paths (faces + edges), no Live Paint group left`);
c = await pxs([[100, 200], [250, 200]]); ok(c[0] === '#112233' && c[1] === '#00ff00', 'expanded artwork looks the same');
await undo(); g = await lp(); ok(g.length === 1 && g[0].faces === 2, 'undo Expand brings the Live Paint group back with its paint');
await page.evaluate(() => LivePaint.release());
const rel = await page.evaluate(() => ({ lp: LivePaint.groups().length, n: PAS.Doc.layers.filter(l => l.type === 'vector').length }));
c = await pxs([[100, 200], [250, 200]]);
ok(rel.lp === 0 && rel.n === 2 && c[0] === '#ff0000' && c[1] === '#00ff00', 'Release restores the original two paths and their artwork colours');
await undo(); g = await lp(); ok(g.length === 1, 'undo Release restores the group');

/* ---------- 12 · zoom / pan correctness & touch ---------- */
await page.keyboard.press('k'); await page.evaluate(() => { PAS.setZoom(2.3); PAS.View.x += 37; PAS.View.y -= 21; PAS.requestRender(); });
await setFg('#00bcd4'); await clickDoc(250, 200); c = await pxs([[250, 200], [100, 200]]);
ok(c[0] === '#00bcd4' && c[1] === '#112233', `zoomed 230 % + panned: click lands on the right face (${c})`);
await page.evaluate(() => { PAS.setZoom(0.5); PAS.requestRender(); }); await setFg('#9c27b0'); await clickDoc(400, 200); c = await pxs([[400, 200]]);
ok(c[0] === '#9c27b0', 'zoomed 50 %: click lands on the right face');
await page.evaluate(() => PAS.setZoom(1));
/* touch */
const ctx = await b.newContext({ ...devices['Pixel 5'] }); const m = await ctx.newPage();
await m.goto(URL, { waitUntil: 'networkidle' }); await m.waitForTimeout(300);
await m.evaluate(() => { PAS.newDocument(400, 400, {}); PAS.Doc.layers = PAS.Doc.layers.filter(l => l.type !== 'vector'); const st = { stroke: '#000', strokeWidth: 2 }; const mk = sh => { const l = PAS.createLayer({ type: 'vector', name: 'c', shape: sh }); PAS.Doc.layers.push(l); return l.id; }; const ids = [mk({ kind: 'ellipse', cx: 150, cy: 200, rx: 90, ry: 90, fill: '#ff0000', ...st }), mk({ kind: 'ellipse', cx: 250, cy: 200, rx: 90, ry: 90, fill: '#00ff00', ...st })]; PAS.History.pushFull('setup'); Studio.setSel(ids, ids[1]); Tools.setActive('livepaint'); PAS.setFg('#0000ff'); PAS.fitView(); });
const ta = await m.evaluate(() => { const a = PAS.docToScreen(200, 200); const v = document.getElementById('view').getBoundingClientRect(); return { x: v.left + a.x, y: v.top + a.y }; });
await m.touchscreen.tap(ta.x, ta.y); await m.waitForTimeout(250);
let tc = await m.evaluate(() => { PAS.markDirty(); return [PAS.pickColorAt(200, 200), PAS.pickColorAt(100, 200)]; });
ok(tc[0] === '#0000ff' && tc[1] === '#ff0000', `touch tap paints the face under the finger (${tc})`);
/* touch drag across faces */
await m.evaluate(() => PAS.setFg('#ffeb3b'));
const t0 = await m.evaluate(() => { const a = PAS.docToScreen(90, 200), b = PAS.docToScreen(310, 200); const v = document.getElementById('view').getBoundingClientRect(); return [v.left + a.x, v.top + a.y, v.left + b.x, v.top + b.y]; });
const cdp = await ctx.newCDPSession(m);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: t0[0], y: t0[1] }] });
for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: t0[0] + (t0[2] - t0[0]) * i / 10, y: t0[1] }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await m.waitForTimeout(200);
tc = await m.evaluate(() => { PAS.markDirty(); return [PAS.pickColorAt(100, 200), PAS.pickColorAt(200, 200), PAS.pickColorAt(300, 200)]; });
ok(tc.every(v => v === '#ffeb3b'), `touch drag paints every face it crosses (${tc})`);
await m.screenshot({ path: 'shots/27-livepaint-phone.png' });
await ctx.close();

/* ---------- 13 · layer visibility, locked, project save/load, no errors ---------- */
await page.evaluate(() => { const l = PAS.Doc.layers.find(l => l.type === 'vector'); l.visible = false; PAS.invalidateLayer(l); PAS.markDirty(); });
g = await lp(); c = await pxs([[100, 200]]);
ok(g[0].regions === 1 && c[0] === '#ffffff', 'hiding a member removes its geometry from the group (' + g[0].regions + ' region)');
await page.evaluate(() => { const l = PAS.Doc.layers.find(l => l.type === 'vector'); l.visible = true; PAS.invalidateLayer(l); PAS.markDirty(); });
const json = await page.evaluate(async () => { const j = await PAS.docToJSON(); await PAS.docFromJSON(j); PAS.markDirty(); return { lp: LivePaint.groups().length, col: PAS.pickColorAt(250, 200) }; });
ok(json.lp === 1 && json.col === '#00bcd4', 'Live Paint data survives project save / load (' + JSON.stringify(json) + ')');
await page.screenshot({ path: 'shots/27-livepaint-desktop.png' });
/* no-crash: degenerate geometry */
await mkDoc(300, 300); await addShapes([{ kind: 'path', closed: true, fill: '#f00', stroke: 'none', strokeWidth: 0, anchors: [{ x: 10, y: 10 }, { x: 10, y: 10 }] }, { kind: 'rect', x: 20, y: 20, w: 0, h: 0, fill: '#0f0', stroke: 'none', strokeWidth: 0 }]);
await selAll(); await toasts(); await clickDoc(10, 10); t = await toasts();
ok(true, 'degenerate paths do not crash (' + t.join(' | ') + ')');
ok(errors.length === 0, 'no page errors (' + errors.slice(0, 3).join(' | ') + ')');

/* ---------- 14 · floating Live Paint panel (v1.6.1) ---------- */
await mkDoc(700, 600);
await addShapes([{ kind: 'ellipse', cx: 350, cy: 220, rx: 150, ry: 150, fill: '#1473ff', ...BLK }, { kind: 'ellipse', cx: 270, cy: 360, rx: 150, ry: 150, fill: '#ffd400', ...BLK }, { kind: 'ellipse', cx: 430, cy: 360, rx: 150, ry: 150, fill: '#ff1493', ...BLK }]);
await selAll(); await page.evaluate(() => { Tools.setActive('move'); LivePaint.panel.closedByUser = false; });
await page.keyboard.press('k'); await page.waitForTimeout(100);
const pnl = await page.evaluate(() => { const el = document.getElementById('lp-panel'); if (!el) return null; const r = el.getBoundingClientRect(); const q = s => el.querySelector(s); return { open: LivePaint.panel.isOpen(), w: r.width, title: el.querySelector('header span').textContent, controls: ['.lp-gap', '.lp-tol', '.lp-close-s', '.lp-close-m', '.lp-close-l', '.lp-fill', '.lp-fillmode', '.lp-stroke', '.lp-strokemode', '.lp-sww', '.lp-hl', '.lp-create', '.lp-edit', '.lp-release', '.lp-expand', '.lp-x', '.lp-dockbtn'].every(c => !!q(c)), labels: [...el.querySelectorAll('.lp-btn')].map(b => b.textContent) }; });
ok(pnl && pnl.open && pnl.title === 'Live Paint' && pnl.controls, 'floating “Live Paint” panel opens with the tool and has every control (' + JSON.stringify(pnl && pnl.labels) + ')');
await page.click('#lp-panel .lp-create'); await page.waitForTimeout(100); g = await lp();
ok(g.length === 1 && g[0].name === 'Live Paint Group' && g[0].regions === 7, `panel Create → “Live Paint Group” with 7 regions (${JSON.stringify(g[0])})`);
await page.selectOption('#lp-panel .lp-gap', 'Medium'); await page.waitForTimeout(80); g = await lp();
let tol = await page.$eval('#lp-panel .lp-tol', e => e.value);
ok(g[0].gap.mode === 'Medium' && tol === '6', `panel Gap Detection select → group gap Medium, tolerance shows 6 px (${tol})`);
await page.fill('#lp-panel .lp-tol', '2.5'); await page.$eval('#lp-panel .lp-tol', e => e.dispatchEvent(new Event('change'))); await page.waitForTimeout(80); g = await lp();
ok(g[0].gap.mode === 'Custom' && g[0].gap.size === 2.5, 'panel Gap Tolerance → Custom 2.5 px (' + JSON.stringify(g[0].gap) + ')');
await page.selectOption('#lp-panel .lp-fillmode', 'Colour'); let fm = await page.evaluate(() => Tools.ts('livepaint').fillMode); ok(fm === 'Colour', 'panel Fill dropdown sets the fill source');
await page.selectOption('#lp-panel .lp-fillmode', 'Swatch');
await page.selectOption('#lp-panel .lp-strokemode', 'None'); await page.waitForTimeout(80); await page.$eval('#lp-panel .lp-sww', e => { e.value = '7'; e.dispatchEvent(new Event('change')); });
let sm = await page.evaluate(() => [Tools.ts('livepaint').strokeMode, Tools.ts('livepaint').strokeWidth]); ok(sm[0] === 'None' && sm[1] === 7, 'panel Stroke dropdown + width work (' + sm + ')');
await page.selectOption('#lp-panel .lp-strokemode', 'Swatch');
await page.uncheck('#lp-panel .lp-hl'); let hl = await page.evaluate(() => Tools.ts('livepaint').highlight); ok(hl === false, 'panel Highlight Regions checkbox toggles the highlight');
await page.check('#lp-panel .lp-hl');
await setFg('#00c853'); await clickDoc(300, 290); c = await pxs([[300, 290]]); ok(c[0] === '#00c853', 'painting still works while the panel is open (' + c[0] + ')');
await page.evaluate(() => PAS.setFg('#ff6d00'));
const swc = await page.$eval('#lp-panel .lp-fill', e => getComputedStyle(e).backgroundColor); ok(swc === 'rgb(255, 109, 0)', 'panel Fill swatch mirrors the Fill square (' + swc + ')');
await page.click('#lp-panel .lp-fill'); await page.waitForTimeout(100);
const picker = await page.evaluate(() => !!document.querySelector('#modal-root .dialog, #modal-root .overlay, .cp, #cp')); ok(picker, 'clicking the Fill swatch opens the colour picker');
await page.keyboard.press('Escape'); await page.waitForTimeout(100);
/* hint bubble */
await hoverDoc(200, 470);
const bubble = await page.evaluate(() => { const v = document.getElementById('view'); const g = v.getContext('2d'); const a = PAS.docToScreen(200 + 60, 470 - 24); const dpr = PAS.viewDpr; const d = g.getImageData(Math.round(a.x * dpr), Math.round(a.y * dpr) - 4, 40, 8).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] > 90 && d[i + 1] < 140 && d[i + 2] > 200) n++; return n; });
ok(bubble > 0, '“Click to fill this region” hint bubble is drawn next to the pointer (' + bubble + ' px)');
await setTS({ hints: false }); await hoverDoc(202, 470);
const bubble2 = await page.evaluate(() => { const v = document.getElementById('view'); const g = v.getContext('2d'); const a = PAS.docToScreen(200 + 60, 470 - 24); const dpr = PAS.viewDpr; const d = g.getImageData(Math.round(a.x * dpr), Math.round(a.y * dpr) - 4, 40, 8).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] > 90 && d[i + 1] < 140 && d[i + 2] > 200) n++; return n; });
ok(bubble2 === 0, 'hint option off hides the bubble'); await setTS({ hints: true });
/* drag the panel by its header */
const hb = await page.$eval('#lp-panel header', e => { const r = e.getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; });
await page.mouse.move(hb.x, hb.y); await page.mouse.down(); await page.mouse.move(hb.x - 200, hb.y + 120, { steps: 8 }); await page.mouse.up();
const hb2 = await page.$eval('#lp-panel header', e => { const r = e.getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; });
ok(Math.abs(hb2.x - (hb.x - 200)) < 4 && Math.abs(hb2.y - (hb.y + 120)) < 4, `panel drags by its header (${Math.round(hb.x)},${Math.round(hb.y)} → ${Math.round(hb2.x)},${Math.round(hb2.y)})`);
/* Edit / Release / Expand buttons */
await page.click('#lp-panel .lp-edit'); await page.waitForTimeout(80); ok((await tool()) === 'liveselect', 'panel Edit switches to the Live Paint Selection tool');
await page.click('#lp-panel .lp-release'); await page.waitForTimeout(80); g = await lp(); ok(g.length === 0, 'panel Release releases the group');
await undo(); await page.click('#lp-panel .lp-expand'); await page.waitForTimeout(120);
const exp2 = await page.evaluate(() => ({ lp: LivePaint.groups().length, faces: PAS.Doc.layers.filter(l => /^Face/.test(l.name)).length })); ok(exp2.lp === 0 && exp2.faces >= 6, `panel Expand → ${exp2.faces} face paths`);
await undo();
/* close gaps buttons */
await mkDoc(400, 400);
await addShapes([{ kind: 'path', closed: false, fill: 'none', stroke: '#000', strokeWidth: 2, anchors: [{ x: 300, y: 97 }, { x: 100, y: 100 }, { x: 100, y: 300 }, { x: 300, y: 300 }, { x: 300, y: 103 }] }]);
await selAll(); await page.keyboard.press('k'); await page.evaluate(() => { Tools.ts('livepaint').gapMode = 'Off'; Tools.saveTS(); LivePaint.make(Studio.selLayers()); });
await toasts(); await page.click('#lp-panel .lp-close-s'); await page.waitForTimeout(80); t = await toasts(); g = await lp();
ok(/No gaps up to 3 px/.test(t.join()) && g[0].regions === 0, 'Close Small Gaps: a 6-px gap is left alone (' + t.join(' | ') + ')');
await page.click('#lp-panel .lp-close-m'); await page.waitForTimeout(80); t = await toasts(); g = await lp();
ok(/closed with invisible path/.test(t.join()) && g[0].regions === 1, 'Close Medium Gaps bridges it with a real path → 1 region (gap detection still Off)');
await undo(); g = await lp(); ok(g[0].regions === 0, 'Close Gaps is undoable');
await page.click('#lp-panel .lp-close-l'); await page.waitForTimeout(80); g = await lp(); ok(g[0].regions === 1, 'Close Large Gaps works too');
/* dock & close */
await page.click('#lp-panel .lp-dockbtn'); await page.waitForTimeout(120);
const dock = await page.evaluate(() => ({ floatOpen: LivePaint.panel.isOpen(), dockHas: !!document.querySelector('#dock-body .lp-create') }));
ok(!dock.floatOpen && dock.dockHas, 'dock button moves the panel into the dock (Window › Live Paint)');
await page.evaluate(() => Studio.Cmd.run('win.livePaintFloat')); await page.waitForTimeout(80); ok(await page.evaluate(() => LivePaint.panel.isOpen()), 'Window › Live Paint Panel (floating) re-opens it');
await page.click('#lp-panel .lp-x'); ok(!(await page.evaluate(() => LivePaint.panel.isOpen())), '✕ closes the panel');
await page.evaluate(() => Tools.setActive('move')); await page.keyboard.press('k'); await page.waitForTimeout(80);
ok(!(await page.evaluate(() => LivePaint.panel.isOpen())), 'a panel closed by the user stays closed when the tool is re-activated');
ok(errors.length === 0, 'no page errors after panel tests (' + errors.slice(0, 3).join(' | ') + ')');

console.log(`\n${fail ? 'FAIL' : 'PASS'} probe-livepaint ${pass}/${pass + fail}`);
await b.close(); process.exit(fail ? 1 : 0);
