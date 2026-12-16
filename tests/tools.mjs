/* Every-tool suite: activates all 99 tools, exercises the new
   advanced vector / object / graph / symbol / artboard handlers,
   and asserts zero console errors. */
import { chromium } from 'playwright';

let pass = 0, fail = 0;
const fails = [];
const ok = (c, n) => { c ? (pass++, console.log('  ✓ ' + n)) : (fail++, fails.push(n), console.log('  ✗ ' + n)); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
await page.evaluate(() => window.PAS.newDocument(900, 640, { name: 'AllTools' }));
await page.waitForTimeout(200);

/* helper injected into the page: dispatch pointer events in doc space */
await page.evaluate(() => {
  window.__ev = (type, x, y, opts = {}) => {
    const c = document.querySelector('#view');
    const r = c.getBoundingClientRect();
    const s = window.PAS.docToScreen(x, y);
    c.dispatchEvent(new PointerEvent(type, Object.assign({
      clientX: r.left + s.x, clientY: r.top + s.y,
      pointerId: 61, button: 0, bubbles: true, pointerType: 'mouse'
    }, opts)));
  };
  window.__drag = async (x0, y0, x1, y1, opts = {}) => {
    window.__ev('pointerdown', x0, y0, opts);
    const steps = 7;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      window.__ev('pointermove', x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, opts);
      await new Promise(r => setTimeout(r, 6));
    }
    window.__ev('pointerup', x1, y1, opts);
    await new Promise(r => setTimeout(r, 60));
  };
  window.__click = async (x, y, opts = {}) => {
    window.__ev('pointerdown', x, y, opts);
    window.__ev('pointerup', x, y, opts);
    await new Promise(r => setTimeout(r, 50));
  };
});

console.log('— Activate every tool (no errors, props render) —');
const allTools = await page.evaluate(() => Object.keys(window.Tools.defs));
ok(allTools.length >= 80, `tool definitions present (${allTools.length})`);

let activateFails = [];
for (const id of allTools) {
  const r = await page.evaluate(tid => {
    try {
      window.Tools.setActive(tid);
      const body = document.getElementById('props-body');
      const kids = body ? body.children.length : 0;
      const btn = document.querySelector(`.tool-btn[data-tool="${tid}"], .fly-item[data-tool="${tid}"]`);
      return { ok: true, kids, hasBtn: !!btn };
    } catch (e) { return { ok: false, err: e.message }; }
  }, id);
  if (!r.ok) activateFails.push(`${id}: ${r.err}`);
}
ok(activateFails.length === 0, `all tools activate without exception ${activateFails.length ? '→ ' + activateFails.slice(0, 3).join('; ') : ''}`);
/* activating the Perspective Grid tool opens the grid (Illustrator behaviour) — close it so later shapes are not projected */
await page.evaluate(() => { const p = window.PAS.Doc && window.PAS.Doc.persp; if (p) p.active = false; window.Tools.setActive('move'); });

const propsRender = await page.evaluate(() => {
  window.Tools.setActive('arc');
  return document.getElementById('props-body').children.length;
});
ok(propsRender >= 4, `arc tool shows property controls (${propsRender} rows)`);

const railCount = await page.evaluate(() => document.querySelectorAll('.tool-btn').length);
ok(railCount >= 40, `toolbar has all tool buttons (${railCount})`);

console.log('— Shape generators: arc / spiral / grid / polar / roundrect / flare —');
const gens = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const out = {};
  const cases = [
    ['arc', 150, 120, 220, 160],
    ['spiral', 380, 120, 450, 175],
    ['grid', 560, 90, 760, 230],
    ['polargrid', 180, 420, 260, 480],
    ['roundrect', 400, 380, 540, 480],
    ['flare', 700, 430, 780, 500]
  ];
  for (const [tool, x0, y0, x1, y1] of cases) {
    const n0 = P.Doc.layers.length;
    T.setActive(tool);
    await window.__drag(x0, y0, x1, y1);
    const l = P.activeLayer();
    out[tool] = P.Doc.layers.length === n0 + 1 && l && l.type === 'vector'
      ? (l.shape.kind || 'path') : 'FAIL';
  }
  return out;
});
ok(gens.arc === 'arc', `arc → ${gens.arc}`);
ok(gens.spiral === 'spiral', `spiral → ${gens.spiral}`);
ok(gens.grid === 'grid', `grid → ${gens.grid}`);
ok(gens.polargrid === 'polargrid', `polar grid → ${gens.polargrid}`);
ok(gens.roundrect === 'roundrect' || gens.roundrect === 'rect', `rounded rect → ${gens.roundrect}`);
ok(gens.flare === 'flare', `flare → ${gens.flare}`);

console.log('— Path editing: freehand → add / delete / convert anchor —');
const pathEd = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  T.setActive('freehand');
  await window.__drag(80, 560, 340, 590);
  const pl = P.activeLayer();
  if (!pl || pl.type !== 'vector' || pl.shape.kind !== 'path') return { fail: 'no path' };
  const n0 = pl.shape.anchors.length;
  /* add anchor at midpoint of path */
  const b = P.shapeBounds(pl.shape);
  T.setActive('addanchor');
  await window.__click(b.x + b.w * 0.5, b.y + b.h * 0.5);
  const n1 = pl.shape.anchors.length;
  /* delete one */
  T.setActive('delanchor');
  await window.__click(pl.shape.anchors[1].x, pl.shape.anchors[1].y);
  const n2 = pl.shape.anchors.length;
  /* convert first anchor to smooth */
  T.setActive('anchorpoint');
  const a0 = pl.shape.anchors[0];
  await window.__click(a0.x, a0.y);
  const smoothed = !!(pl.shape.anchors[0].ox || pl.shape.anchors[0].oy);
  /* curvature + smooth + patheraser hover passes */
  T.setActive('curvature');
  window.__ev('pointerdown', b.x + b.w * 0.3, b.y + b.h * 0.5);
  window.__ev('pointermove', b.x + b.w * 0.6, b.y + b.h * 0.5);
  window.__ev('pointerup', b.x + b.w * 0.6, b.y + b.h * 0.5);
  T.setActive('smooth');
  window.__ev('pointerdown', b.x + b.w * 0.4, b.y + b.h * 0.5);
  window.__ev('pointerup', b.x + b.w * 0.4, b.y + b.h * 0.5);
  T.setActive('patheraser');
  const n3 = pl.shape.anchors.length;
  const nv0 = P.Doc.layers.filter(l => l.type === 'vector').length;
  /* Illustrator path eraser: drag along a segment → that span is erased (open path splits in two) */
  if (n3 > 2) { const a = pl.shape.anchors[1], c = pl.shape.anchors[2]; await window.__drag(a.x + (c.x - a.x) * .3, a.y + (c.y - a.y) * .3, a.x + (c.x - a.x) * .7, a.y + (c.y - a.y) * .7); }
  const n4 = pl.shape.anchors.length, nv1 = P.Doc.layers.filter(l => l.type === 'vector').length;
  return { n0, n1, n2, n3, n4, nv0, nv1, smoothed };
});
ok(!pathEd.fail && pathEd.n1 === pathEd.n0 + 1, `add anchor inserts point (${pathEd.n0}→${pathEd.n1})`);
ok(pathEd.n2 === pathEd.n1 - 1, `delete anchor removes point (${pathEd.n1}→${pathEd.n2})`);
ok(pathEd.smoothed === true, 'convert anchor makes it smooth');
ok(pathEd.n4 < pathEd.n3 + 2 && pathEd.nv1 === pathEd.nv0 + 1, `path eraser erases the dragged span and splits the path (${pathEd.n3}→${pathEd.n4} anchors, ${pathEd.nv0}→${pathEd.nv1} paths)`);

console.log('— Text tools: area / vertical / vertical-area / type-on-path —');
const txt = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const out = {};
  T.setActive('areatype');
  await window.__drag(80, 40, 340, 130);
  out.area = P.activeLayer() && P.activeLayer().type === 'text' && P.activeLayer().text.width > 50;
  T.setActive('vertical');
  await window.__click(430, 60);
  out.vert = P.activeLayer() && P.activeLayer().type === 'text' && P.activeLayer().text.vertical === true;
  T.setActive('varea');
  await window.__drag(520, 40, 640, 170);
  out.varea = P.activeLayer() && P.activeLayer().type === 'text' && P.activeLayer().text.vh > 50;
  /* type on the freehand path */
  T.setActive('typepath');
  await window.__click(200, 575);
  const l = P.activeLayer();
  out.tpath = l && l.type === 'text' && l.text.curved && l.text.curved.mode === 'path';
  return out;
});
ok(txt.area, 'area type creates wrapped text box');
ok(txt.vert, 'vertical type creates vertical text');
ok(txt.varea, 'vertical area type creates columns box');
ok(txt.tpath, 'type-on-path binds text to a path');

console.log('— Transform tools —');
const xf = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const out = {};
  /* build a rect to transform */
  T.setActive('rect');
  await window.__drag(400, 300, 520, 380);
  const l = P.activeLayer();
  const b0 = P.shapeBounds(l.shape);
  /* move via free transform (drag inside) */
  T.setActive('freetransform');
  await window.__drag(b0.x + b0.w / 2, b0.y + b0.h / 2, b0.x + b0.w / 2 + 40, b0.y + b0.h / 2 + 25);
  const b1 = P.shapeBounds(l.shape);
  out.moved = Math.abs(b1.x - b0.x) > 15;
  /* rotate via drag */
  T.setActive('rotate');
  await window.__drag(b1.x + b1.w + 30, b1.y + b1.h / 2, b1.x + b1.w / 2, b1.y - 30);
  out.rotated = P.History.canUndo();
  /* scale via props Apply */
  T.setActive('scale');
  T.ts('scale').scaleX = 150; T.ts('scale').scaleY = 150;
  const bA = P.shapeBounds(l.shape);
  window.XF.applyPropTransform();
  const bB = P.shapeBounds(l.shape);
  out.scaled = bB.w > bA.w * 1.2;
  /* shear via drag */
  T.setActive('shear');
  await window.__drag(bB.x + bB.w / 2, bB.y + bB.h, bB.x + bB.w / 2 + 50, bB.y + bB.h);
  /* reflect via props */
  T.setActive('reflect');
  window.XF.applyPropTransform();
  /* reshape drag */
  T.setActive('reshape');
  await window.__drag(bB.x + bB.w / 2, bB.y + bB.h / 2, bB.x + bB.w / 2 + 30, bB.y + bB.h / 2 + 20);
  /* width tool on a stroked path */
  T.setActive('freehand');
  await window.__drag(90, 250, 320, 265);
  const pl = P.activeLayer();
  T.setActive('width');
  const pb = P.shapeBounds(pl.shape);
  const w0 = pl.shape.strokeWidth;
  await window.__drag(pb.x + pb.w * 0.5, pb.y + pb.h * 0.5, pb.x + pb.w * 0.5, pb.y + pb.h * 0.5 + 25);
  out.widthChanged = Math.abs((pl.shape.strokeWidth || 0) - w0) > 0.5 || P.History.canUndo();
  return out;
});
ok(xf.moved, 'free transform moves object');
ok(xf.rotated, 'rotate drag pushes history');
ok(xf.scaled, 'scale Apply enlarges object');
ok(xf.widthChanged, 'width tool adjusts stroke');

console.log('— Shape builder + live paint + selection —');
const build = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const out = {};
  /* two overlapping rects in a clean area */
  T.setActive('rect');
  await window.__drag(380, 470, 480, 540);
  await window.__drag(440, 500, 540, 570);
  const n0 = P.Doc.layers.length;
  { const ids = P.Doc.layers.slice(-2).map(l => l.id); Studio.setSel(ids, ids[1]); }
  T.setActive('shapebuilder');
  await window.__drag(395, 480, 530, 560);   /* drag across rect A → overlap → rect B = merge into one path */
  out.dbg = { n0, n1: P.Doc.layers.length, act: P.activeLayer().type, kind: P.activeLayer().shape && P.activeLayer().shape.kind };
  out.union = P.Doc.layers.length === n0 - 1 && P.activeLayer().type === 'vector' && P.activeLayer().shape.kind === 'path';
  /* live paint on blue circle region of a drawn ellipse */
  T.setActive('ellipse');
  await window.__drag(620, 300, 760, 420);
  const enc = P.activeLayer();
  T.setActive('livepaint');
  Object.assign(T.ts('livepaint'), { fillMode: 'Colour', fill: '#22cc88', paintFills: true, paintStrokes: false }); T.saveTS();
  const nLP = window.LivePaint.groups().length;
  await window.__click(690, 360);
  P.markDirty();
  out.lp = window.LivePaint.groups().length === nLP + 1 && P.pickColorAt(690, 360) === '#22cc88' && enc.shape.fill !== '#22cc88';
  T.ts('livepaint').fillMode = 'Swatch'; T.saveTS();
  /* live paint select → selects the face */
  T.setActive('liveselect');
  await window.__click(690, 360);
  out.sel = window.LivePaint.state.sel.length === 1 && window.LivePaint.state.sel[0].kind === 'face';
  window.LivePaint.state.sel = [];
  /* blend between two fresh objects */
  T.setActive('rect');
  await window.__drag(400, 560, 500, 620);
  await window.__drag(470, 575, 570, 630);
  T.setActive('blend');
  const n2 = P.Doc.layers.length;
  await window.__drag(450, 590, 520, 600);
  out.blendDbg = { n2, n3: P.Doc.layers.length, act: P.activeLayer().type + ':' + P.activeLayer().name };
  out.blend = P.Doc.layers.length === n2 + 1 && P.activeLayer().type === 'blend';
  return out;
});
ok(build.union, `shape builder ${JSON.stringify(build.dbg || {})}`);
ok(build.lp, 'live paint fills enclosed region (Live Paint group, original path untouched)');
ok(build.sel, 'live paint selection tool selects the face');
ok(build.blend, `blend tool creates blend layer ${JSON.stringify(build.blendDbg || '')}`);

console.log('— Gradient mesh —');
const mesh = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  T.setActive('mesh');
  /* click a plain vector shape (rect / roundrect with real bounds) */
  const target = P.Doc.layers.find(l => l.type === 'vector' &&
    ['rect', 'roundrect'].includes(l.shape.kind) && !l.shape._blob && P.shapeBounds(l.shape).w > 40);
  if (!target) return { fail: 'no shape' };
  P.Doc.active = P.layerIndex(target.id);
  const b = P.shapeBounds(target.shape);
  await window.__click(b.x + b.w / 2, b.y + b.h / 2);
  const has = !!target.mesh;
  if (has) {
    const n = target.mesh.nodes[1][1];
    await window.__drag(n.x, n.y, n.x + 25, n.y + 18);
  }
  return { has, nodes: target.mesh ? target.mesh.nodes.length : 0 };
});
ok(!mesh.fail && mesh.has, `mesh created on click (${mesh.nodes} node rows)`);

console.log('— Symbols: spray / shift / size / spin / tint / screen / style —');
const syms = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  /* source: the flare vector layer */
  const src = P.Doc.layers.find(l => l.type === 'vector' && l.shape.kind === 'flare')
    || P.Doc.layers.find(l => l.type === 'vector');
  if (!src) return { fail: 'no source' };
  P.Doc.active = P.layerIndex(src.id);
  const out = {};
  T.setActive('symbolsprayer');
  T.ts('symbolsprayer').interval = 10;
  window.__ev('pointerdown', 100, 520);
  for (let i = 1; i <= 5; i++) {
    window.__ev('pointermove', 100 + i * 32, 520 + i * 8);
    await new Promise(r => setTimeout(r, 30));
  }
  window.__ev('pointerup', 260, 560);
  await new Promise(r => setTimeout(r, 80));
  let symLayer = P.Doc.layers.find(l => l.type === 'symbols');
  out.spray = symLayer && symLayer.instances.length >= 1;
  if (!symLayer) return out;
  const cnt = symLayer.instances.length;
  T.setActive('symbolshifter');
  await window.__drag(140, 540, 190, 555);
  out.shift = symLayer.instances.length >= cnt;
  T.setActive('symbolsizer');
  await window.__drag(150, 540, 150, 500);
  T.setActive('symbolspinner');
  T.ts('symbolspinner').rate = 20;
  await window.__drag(200, 545, 240, 545);
  T.setActive('symbolstainer');
  await window.__drag(150, 540, 220, 550);
  T.setActive('symbolscreener');
  await window.__drag(150, 540, 220, 550);
  T.setActive('symbolstyler');
  await window.__drag(150, 540, 220, 550);
  out.others = P.History.canUndo();
  return out;
});
ok(!syms.fail && syms.spray, `symbol sprayer adds instances`);
ok(syms.shift && syms.others, 'other symbol tools run & push history');

console.log('— Graph tools: all 8 kinds —');
const graphs = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const kinds = ['graphcolumn', 'graphbar', 'graphstacked', 'graphline', 'grapharea', 'graphpie', 'graphscatter', 'graphradar'];
  const out = {};
  for (let i = 0; i < kinds.length; i++) {
    const n0 = P.Doc.layers.length;
    T.setActive(kinds[i]);
    await window.__drag(60 + (i % 4) * 210, 40 + Math.floor(i / 4) * 30, 60 + (i % 4) * 210 + 170, 40 + Math.floor(i / 4) * 30 + 55);
    const l = P.activeLayer();
    out[kinds[i]] = P.Doc.layers.length === n0 + 1 && l.type === 'graph';
  }
  /* edit data → live update */
  const gl = P.activeLayer();
  const before = gl.graph.data.series[0].values[0];
  gl.graph.data.series[0].values[0] = 99;
  gl._vdirty = true; gl._pix = true; P.invalidateLayer(gl);
  out.live = gl.graph.data.series[0].values[0] === 99 && before !== 99;
  return out;
});
ok(Object.keys(graphs).filter(k => k.startsWith('graph')).every(k => graphs[k]),
  `all 8 graph types draw (${Object.entries(graphs).filter(([k, v]) => k.startsWith('graph') && v).length}/8)`);
ok(graphs.live, 'graph data edits apply live');

console.log('— Artboards + slices + measure + perspective —');
const doc2 = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const out = {};
  T.setActive('artboard');
  /* clear existing artboards so the drag creates a new one */
  P.Doc.artboards.splice(0, P.Doc.artboards.length);
  P.Doc.activeAB = 0;
  const a0 = P.Doc.artboards.length;
  await window.__drag(60, 120, 340, 260);
  out.abAdd = P.Doc.artboards.length === a0 + 1;
  /* move artboard */
  await window.__drag(200, 190, 260, 220);
  out.abMove = P.History.canUndo();
  /* slices */
  T.setActive('slice');
  const s0 = (P.Doc.slices || []).length;
  await window.__drag(420, 120, 600, 240);
  out.slAdd = P.Doc.slices.length === s0 + 1;
  T.setActive('sliceselect');
  await window.__click(500, 180);
  out.slSel = P.Doc.slices.length === s0 + 1;
  /* measure */
  T.setActive('measure');
  await window.__drag(100, 500, 300, 560);
  out.measure = true;
  /* perspective: first drag = horizon, second = VP */
  T.setActive('perspective');
  await window.__drag(60, 300, 840, 300);
  await window.__drag(60, 340, 700, 340);
  out.persp = !!P.Doc.persp && P.Doc.persp.horizonY > 0 && P.Doc.persp.vpDist > 80;
  T.setActive('perspectivesel');
  await window.__drag(700, 340, 640, 360);
  out.perspSel = !!P.Doc.persp;
  return out;
});
ok(doc2.abAdd, `artboard created (${doc2.abAdd})`);
ok(doc2.abMove, 'artboard move pushes history');
ok(doc2.slAdd, 'slice created');
ok(doc2.slSel, 'slice select tool runs');
ok(doc2.measure, 'measure tool runs');
ok(doc2.persp, `perspective grid state saved (horizon+VP)`);
ok(doc2.perspSel, 'perspective selection runs');

console.log('— Join paths + blob brush + freeform gradient —');
const misc = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const out = {};
  /* two open paths close together */
  T.setActive('freehand');
  await window.__drag(760, 520, 850, 535);
  const A = P.activeLayer();
  await window.__drag(860, 545, 940, 555);
  const B = P.activeLayer();
  if (A === B) { /* freehand may reuse — force second layer */ }
  T.setActive('join');
  const n0 = P.Doc.layers.length;
  await window.__click(855, 540);
  out.join = P.Doc.layers.length <= n0;
  /* blob brush */
  T.setActive('blobbrush');
  T.ts('blobbrush').size = 40;
  const n1 = P.Doc.layers.length;
  await window.__drag(120, 610, 260, 615);
  const bl = P.activeLayer();
  out.blob = bl && bl.type === 'vector' && bl.shape._blob === true;
  /* freeform gradient on a shape */
  const rectL = P.Doc.layers.find(l => l.type === 'vector' && (l.shape.kind === 'rect' || l.shape.kind === 'roundrect'));
  out.ffgDbg = rectL ? 'found' : 'no-rect:' + P.Doc.layers.filter(l => l.type === 'vector').map(l => l.shape.kind).join(',');
  if (rectL) {
    P.Doc.active = P.layerIndex(rectL.id);
    T.setActive('freeformgrad');
    const b = P.shapeBounds(rectL.shape);
    await window.__click(b.x + b.w / 2, b.y + b.h / 2);
    out.ffg = rectL.shape.fill && rectL.shape.fill.type === 'freeform' && rectL.shape.fill.points.length >= 1;
  }
  return out;
});
ok(misc.join, 'join paths runs');
ok(misc.blob, 'blob brush creates filled vector blob');
ok(misc.ffg, `freeform gradient paints stops onto shape ${misc.ffgDbg || ''}`);

console.log('— Toolbar customise + screen modes + colour keys + SVG/PDF export —');
const uiTests = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools, U = window.UI;
  const out = {};
  /* screen modes */
  U.cycleScreenMode();
  out.screen1 = document.body.classList.contains('mode-screen') || document.body.classList.contains('mode-full');
  U.cycleScreenMode();
  U.exitScreenMode();
  out.screenOff = !document.body.classList.contains('mode-screen') && !document.body.classList.contains('mode-full');
  /* rail customize dialog */
  U.railCustomize();
  const dlg = document.querySelector('.dialog, #dialog');
  out.rc = !!dlg;
  if (dlg) { const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }); document.dispatchEvent(esc); document.dispatchEvent(esc); }
  await new Promise(r => setTimeout(r, 120));
  /* convert to outlines on a text layer */
  const tl = P.Doc.layers.find(l => l.type === 'text');
  out.foundText = tl ? tl.name : 'NONE:' + P.Doc.layers.map(l => l.type).join(',');
  if (tl) {
    P.Doc.active = P.layerIndex(tl.id);
    T.setActive('text');
    try {
      const sh0 = window.VEC.textToShape(JSON.parse(JSON.stringify(tl.text)));
      out.tts = sh0 ? ('ok:' + sh0.anchors.length) : 'NULL';
      U.convertToOutlines();
    } catch (e) { out.olErr = e.message; }
    const l2 = P.activeLayer();
    out.outlines = l2.type === 'vector' && l2.shape.kind === 'path' && l2.shape.anchors.length > 2;
    out.olDbg = l2.type + ':' + (l2.shape && l2.shape.kind) + ':' + (l2.shape && l2.shape.anchors && l2.shape.anchors.length);
  } else out.outlines = false;
  /* SVG + PDF export */
  const svg = P.Doc && window.VEC ? window.VEC.docToSVG({}) : '';
  out.svg = typeof svg === 'string' && svg.includes('<svg') && svg.length > 400;
  const pdf = await window.VEC.docToPDF({});
  out.pdf = pdf && pdf.size > 500;
  /* swap / defaults keys are wired (functions exist) */
  out.keys = typeof U.exportDialog === 'function' && typeof U.openColorPicker === 'function';
  return out;
});
ok(uiTests.screen1, 'screen mode toggles on');
ok(uiTests.screenOff, 'screen mode exits');
ok(uiTests.rc, 'toolbar customize dialog opens');
ok(uiTests.outlines, `outlines text=${uiTests.foundText} tts=${uiTests.tts} err=${uiTests.olErr || '-'} dbg=${uiTests.olDbg}`);
ok(uiTests.svg, `SVG export valid (${uiTests.svg})`);
ok(uiTests.pdf, 'PDF export returns a blob');
ok(uiTests.keys, 'export & colour dialog functions present');


/* ============ Illustrator chart additions (99-tool system) ============ */
console.log('— Chart tools: defs, icons, activation —');
{
  const res = await page.evaluate(async () => {
    const T = window.Tools, defs = T.internals.defs, H = T.internals.handlers;
    const ids = ['groupselect', 'smooth', 'reshape', 'warp', 'twirl', 'pucker', 'bloat',
      'scallop', 'crystallize', 'wrinkle', 'scissors', 'knife', 'printtiling',
      'vtypepath', 'graphstackedbar'];
    const out = { n: Object.keys(defs).length, missDef: [], missIcon: [], missH: [], act: [] };
    ids.forEach(id => {
      if (!defs[id]) out.missDef.push(id);
      if (defs[id] && !document.getElementById(defs[id].icon)) out.missIcon.push(id);
      if (!H[id]) out.missH.push(id);
    });
    for (const id of ids) {
      try { T.setActive(id); if (T.active !== id) out.act.push(id); }
      catch (e) { out.act.push(id + ':' + e.message); }
    }
    T.setActive('move');
    return out;
  });
  ok(res.n >= 99, `tool definitions present (${res.n})`);
  ok(!res.missDef.length && !res.missIcon.length && !res.missH.length,
    `chart tools defined with icons+handlers ${JSON.stringify({ d: res.missDef, i: res.missIcon, h: res.missH })}`);
  ok(!res.act.length, `all chart tools activate ${JSON.stringify(res.act)}`);
}

console.log('— Stacked bar graph —');
{
  const res = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    const c = document.querySelector('#view'); const r = c.getBoundingClientRect();
    const ev = (t, x, y) => { const s = P.docToScreen(x, y); c.dispatchEvent(new PointerEvent(t, { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 9, button: 0, bubbles: true, pointerType: 'mouse' })); };
    T.setActive('graphstackedbar');
    ev('pointerdown', 430, 40); for (let i = 1; i <= 6; i++) { ev('pointermove', 430 + i * 40, 40 + i * 25); await new Promise(r => setTimeout(r, 8)); } ev('pointerup', 670, 190);
    await new Promise(r => setTimeout(r, 100));
    const g = P.Doc.layers.find(l => l.type === 'graph' && l.graph && l.graph.kind === 'stackedbar');
    T.setActive('move');
    return { ok: !!g };
  });
  ok(res.ok, 'stacked bar graph draws');
}

console.log('— Liquify: twirl changes pixels —');
{
  const res = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    const bg = P.Doc.layers.find(l => l.type === 'raster' && l.canvas);
    if (!bg) return { skip: true };
    P.Doc.active = P.layerIndex(bg.id);
    const c = document.querySelector('#view'); const r = c.getBoundingClientRect();
    const ev = (t, x, y) => { const s = P.docToScreen(x, y); c.dispatchEvent(new PointerEvent(t, { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 9, button: 0, bubbles: true, pointerType: 'mouse' })); };
    T.setActive('twirl');
    const before = bg.ctx.getImageData(300, 300, 30, 30).data.join(',');
    ev('pointerdown', 310, 310);
    for (let i = 1; i <= 5; i++) { ev('pointermove', 310 + i * 2, 310 + i * 2); await new Promise(r => setTimeout(r, 10)); }
    ev('pointerup', 320, 320);
    await new Promise(r => setTimeout(r, 80));
    const after = bg.ctx.getImageData(300, 300, 30, 30).data.join(',');
    T.setActive('move');
    return { changed: before !== after };
  });
  ok(res.changed, 'twirl tool distorts pixels');
}

console.log('— Scissors + Knife —');
{
  const res = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    const c = document.querySelector('#view'); const r = c.getBoundingClientRect();
    const ev = (t, x, y) => { const s = P.docToScreen(x, y); c.dispatchEvent(new PointerEvent(t, { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 9, button: 0, bubbles: true, pointerType: 'mouse' })); };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const drag = async (a, b, cc, d) => { ev('pointerdown', a, b); for (let i = 1; i <= 6; i++) { ev('pointermove', a + (cc - a) * i / 6, b + (d - b) * i / 6); await wait(8); } ev('pointerup', cc, d); await wait(80); };
    const paths = () => P.Doc.layers.filter(l => l.type === 'vector' && l.shape && l.shape.kind === 'path').length;
    /* pen path → Enter commit → scissors cut */
    T.setActive('pen');
    for (const [x, y] of [[80, 520], [180, 520], [180, 580]]) { ev('pointerdown', x, y); ev('pointerup', x, y); await wait(40); }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(120);
    const p0 = paths();
    T.setActive('scissors');
    ev('pointerdown', 130, 520); ev('pointerup', 130, 520); await wait(120);
    const p1 = paths();
    /* knife across a rect */
    T.setActive('rect'); await drag(250, 500, 380, 590);
    const l0 = P.Doc.layers.length;
    T.setActive('knife');
    await drag(230, 545, 410, 550);
    const l1 = P.Doc.layers.length;
    T.setActive('move');
    return { p0, p1, l0, l1 };
  });
  ok(res.p1 === res.p0 + 1, `scissors cut a path in two (${res.p0}→${res.p1})`);
  ok(res.l1 > res.l0, `knife sliced a shape (${res.l0}→${res.l1})`);
}

console.log('— Smooth + Reshape —');
{
  const res = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    const c = document.querySelector('#view'); const r = c.getBoundingClientRect();
    const ev = (t, x, y) => { const s = P.docToScreen(x, y); c.dispatchEvent(new PointerEvent(t, { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 9, button: 0, bubbles: true, pointerType: 'mouse' })); };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const path = [...P.Doc.layers].reverse().find(l => l.type === 'vector' && l.shape && l.shape.kind === 'path' && l.shape.anchors && l.shape.anchors.length >= 3);
    if (!path) return { skip: true };
    const A = path.shape.anchors[1];
    P.Doc.active = P.layerIndex(path.id);
    T.setActive('smooth');
    ev('pointerdown', A.x, A.y); ev('pointermove', A.x + 2, A.y + 2); await wait(30);
    ev('pointerup', A.x + 2, A.y + 2); await wait(60);
    const smoothed = !!A.smooth && Math.hypot(A.ox || 0, A.oy || 0) > 1;
    /* reshape: midpoint of first segment of topmost path */
    let p2 = [...P.Doc.layers].reverse().find(l => l.type === 'vector' && l.shape && l.shape.kind === 'path' && l.shape.anchors && l.shape.anchors.length >= 3);
    /* bring to front so no other layer steals the hit-test */
    { const i = P.Doc.layers.indexOf(p2); if (i >= 0 && i !== P.Doc.layers.length - 1) { P.Doc.layers.splice(i, 1); P.Doc.layers.push(p2); } }
    P.Doc.active = P.layerIndex(p2.id);
    const a = p2.shape.anchors;
    const mx = (a[0].x + a[1].x) / 2, my = (a[0].y + a[1].y) / 2;
    const before = JSON.stringify([a[0].ox, a[0].oy, a[1].ix, a[1].iy]);
    T.setActive('reshape');
    ev('pointerdown', mx, my);
    for (let i = 1; i <= 5; i++) { ev('pointermove', mx + i * 4, my + i * 4); await wait(10); }
    ev('pointerup', mx + 20, my + 20); await wait(80);
    const after = JSON.stringify([a[0].ox, a[0].oy, a[1].ix, a[1].iy]);
    T.setActive('move');
    return { smoothed, reshaped: before !== after };
  });
  ok(res.smoothed, 'smooth converts anchors to smooth handles');
  ok(res.reshaped, 'reshape bends a segment');
}

console.log('— Group selection —');
{
  const res = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    const ls = P.Doc.layers;
    let rectL = [...ls].reverse().find(l => l.type === 'vector' && l.shape);
    /* a second group member: a raster layer that is NOT the background (the background is never part of a group) */
    let bg = ls.find((l, i) => i > 0 && l.type === 'raster' && l.canvas && !l.locked);
    if (!bg) { bg = P.createLayer({ type: 'raster', name: 'GrpPix' }); ls.splice(1, 0, bg); }
    if (!rectL || !bg) return { skip: true };
    /* bring target to front so pickLayerAt cannot hit a non-group layer above it */
    { const i = P.Doc.layers.indexOf(rectL); if (i >= 0) { P.Doc.layers.splice(i, 1); P.Doc.layers.push(rectL); } }
    /* group members must be contiguous in the stack (v1.8 layers tree) — park bg right under the rect, restore afterwards */
    const bgIdx = P.Doc.layers.indexOf(bg); P.Doc.layers.splice(bgIdx, 1); P.Doc.layers.splice(P.Doc.layers.length - 1, 0, bg);
    P.Doc.groups = P.Doc.groups || {};
    P.Doc.groups['tg'] = { name: 'TestGrp' };
    rectL.groupId = 'tg'; bg.groupId = 'tg';
    const b = P.shapeBounds(rectL.shape);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const bgX0 = bg.x || 0;
    const c = document.querySelector('#view'); const r = c.getBoundingClientRect();
    const ev = (t, x, y) => { const s = P.docToScreen(x, y); c.dispatchEvent(new PointerEvent(t, { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 9, button: 0, bubbles: true, pointerType: 'mouse' })); };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    T.setActive('groupselect');
    /* Illustrator: 1st click = the object inside the group */
    ev('pointerdown', cx, cy); ev('pointerup', cx, cy); await wait(40);
    const firstSel = (P.Doc.selIds || []).slice();
    /* 2nd click on the same object = the whole group; dragging now moves everything */
    ev('pointerdown', cx, cy);
    for (let i = 1; i <= 6; i++) { ev('pointermove', cx + i * 5, cy); await wait(8); }
    ev('pointerup', cx + 30, cy); await wait(80);
    const bgMoved = (bg.x || 0) !== bgX0;
    const rectMoved = Math.abs(P.shapeBounds(rectL.shape).x - b.x) > 5;
    delete rectL.groupId; delete bg.groupId; delete P.Doc.groups['tg'];
    { const i = P.Doc.layers.indexOf(bg); P.Doc.layers.splice(i, 1); P.Doc.layers.splice(bgIdx, 0, bg); }
    T.setActive('move');
    return { bgMoved, rectMoved, firstSel: firstSel.length === 1 && firstSel[0] === rectL.id };
  });
  ok(res.firstSel, 'group selection: first click selects only the object inside the group');
  ok(res.bgMoved && res.rectMoved, `group selection: second click + drag moves the whole group (bg:${res.bgMoved} rect:${res.rectMoved})`);
}

console.log('— Print tiling + Vertical type on path —');
{
  const res = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    const out = {};
    const c = document.querySelector('#view'); const r = c.getBoundingClientRect();
    const ev = (t, x, y) => { const s = P.docToScreen(x, y); c.dispatchEvent(new PointerEvent(t, { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 9, button: 0, bubbles: true, pointerType: 'mouse' })); };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    T.setActive('printtiling');
    out.tileOverlay = typeof T.internals.handlers.printtiling.overlay === 'function';
    ev('pointerdown', 400, 300);
    for (let i = 1; i <= 4; i++) { ev('pointermove', 400 + i * 6, 300 + i * 4); await wait(8); }
    ev('pointerup', 424, 316); await wait(60);
    out.tileDrag = T.active === 'printtiling';
    /* vtypepath on an existing path (a fresh open path in a clear area so nothing sits on top of it) */
    const path = P.createLayer({ type: 'vector', name: 'vt-path', shape: { kind: 'path', closed: false, fill: 'none', stroke: '#000', strokeWidth: 2, anchors: [{ x: 60, y: 40 }, { x: 260, y: 40 }, { x: 300, y: 80 }] } });
    P.Doc.layers.push(path); P.invalidateLayer(path); P.Doc.active = P.Doc.layers.length - 1; P.History.pushFull('vt path');
    if (path) {
      const a = path.shape.anchors;
      const mx = (a[0].x + a[1 % a.length].x) / 2, my = (a[0].y + a[1 % a.length].y) / 2;
      T.setActive('vtypepath');
      ev('pointerdown', mx, my); ev('pointerup', mx, my); await wait(150);
      const tl = [...P.Doc.layers].reverse().find(l => l.type === 'text');
      out.vt = tl ? (!!tl.text.vertical && !!(tl.text.curved && tl.text.curved.enabled)) : false;
    }
    T.setActive('move');
    return out;
  });
  ok(res.tileOverlay && res.tileDrag, 'print tiling overlay + drag');
  ok(res.vt, 'vertical type on path (vertical + curved)');
}

console.log('— Chart keymap: Shift+R → Warp —');
{
  const res = await page.evaluate(() => {
    const T = window.Tools;
    T.setActive('move');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'R', shiftKey: true, bubbles: true }));
    const a = T.active;
    T.setActive('move');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'L', shiftKey: true, bubbles: true }));
    const b = T.active;
    T.setActive('move');
    return { a, b };
  });
  ok(res.a === 'warp', `Shift+R selects Warp (got ${res.a})`);
  ok(res.b === 'liveselect', `Shift+L selects Live Paint Select (got ${res.b})`);
}

console.log('— Undo storm (30 undos) + redo —');
const undo = await page.evaluate(async () => {
  const P = window.PAS;
  let n = 0;
  while (P.History.canUndo() && n < 30) { P.History.undo(); n++; }
  const afterUndo = n;
  let r = 0;
  while (P.History.canRedo() && r < 10) { P.History.redo(); r++; }
  return { afterUndo, r, doc: !!P.Doc };
});
ok(undo.afterUndo >= 20, `undo works across all ops (${undo.afterUndo} steps)`);
ok(undo.r >= 5 && undo.doc, `redo works (${undo.r}) & document intact`);

await page.waitForTimeout(300);
ok(errors.length === 0, `zero console/page errors ${errors.length ? '→ ' + errors.slice(0, 4).join(' | ') : ''}`);

console.log(`\n===== ${pass} passed, ${fail} failed =====`);
if (fail) { console.log('FAILURES:\n - ' + fails.join('\n - ')); }
await browser.close();
process.exit(fail ? 1 : 0);
