import { chromium } from 'playwright';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await p.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
const r = await p.evaluate(async () => {
  const out = {}; const P = window.PAS, S = window.Studio, T = window.Tools, X = window.StudioTools2;
  P.newDocument(800, 600, {});
  out.newTools = ['shaper', 'rotateview', 'objectsonpath', 'dimension'].map(t => !!T.defs[t] && !!T.internals.handlers[t]);
  out.names = { move: T.defs.move.name, brush: T.defs.brush.name, text: T.defs.text.name, line: T.defs.line.name, livepaint: T.defs.livepaint.name };
  out.cats = [...new Set(Object.values(T.defs).map(d => d.grp))].sort(); out.groupSep = T.GROUP_SEP;
  out.noKeysAdded = ['shaper', 'rotateview', 'objectsonpath', 'dimension', 'puppet', 'touchtype'].every(t => !T.defs[t].key && !T.defs[t].skey);
  out.railIcons = [...document.querySelectorAll('#toolrail use')].map(u => u.getAttribute('href') || u.getAttribute('xlink:href')).filter(h => /shaper|onpath|dimension|rot-r/.test(h)).length;
  // shaper gestures
  const circle = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2; circle.push({ x: 200 + Math.cos(a) * 60 + (Math.random() - .5) * 4, y: 200 + Math.sin(a) * 60 + (Math.random() - .5) * 4 }); }
  out.recCircle = X.recognise(circle).kind;
  const rectG = []; [[0, 0], [100, 0], [100, 60], [0, 60], [0, 0]].forEach(([x, y], i, arr) => { if (!i) return; const [px, py] = arr[i - 1]; for (let k = 0; k < 10; k++) rectG.push({ x: 300 + px + (x - px) * k / 10 + (Math.random() - .5) * 2, y: 300 + py + (y - py) * k / 10 + (Math.random() - .5) * 2 }); }); rectG.push({ x: 302, y: 301 });
  out.recRect = X.recognise(rectG).kind;
  const tri = []; [[0, 60], [50, 0], [100, 60], [0, 60]].forEach(([x, y], i, arr) => { if (!i) return; const [px, py] = arr[i - 1]; for (let k = 0; k < 12; k++) tri.push({ x: 500 + px + (x - px) * k / 12, y: 300 + py + (y - py) * k / 12 }); }); tri.push({ x: 501, y: 361 });
  const tr = X.recognise(tri); out.recTri = tr.kind + ':' + tr.sides;
  const lineG = []; for (let i = 0; i <= 20; i++) lineG.push({ x: 100 + i * 10, y: 500 + i * 2 + (Math.random() - .5) }); out.recLine = X.recognise(lineG).kind;
  const scr = []; for (let i = 0; i < 30; i++) scr.push({ x: 200 + (i % 2 ? 40 : -40) + i, y: 200 + i * 3 }); out.recScribble = X.recognise(scr).kind;
  // shaper tool end-to-end
  T.setActive('shaper'); const H = T.internals.handlers.shaper; const n0 = P.Doc.layers.length; H.down(circle[0]); circle.forEach(pt => H.move(pt)); H.up(); out.shaperLayer = P.Doc.layers.length - n0 === 1 ? P.Doc.layers.at(-1).shape.kind : 'none';
  // scribble erase over it
  const el = P.Doc.layers.at(-1); const sb = P.shapeBounds(el.shape); const scr2 = []; for (let i = 0; i < 30; i++) scr2.push({ x: sb.x + sb.w / 2 + (i % 2 ? 20 : -20) + i * .5, y: sb.y + 10 + i * 2 }); H.down(scr2[0]); scr2.forEach(pt => H.move(pt)); H.up(); out.scribbleErased = !P.Doc.layers.includes(el);
  // rotate view
  T.setActive('rotateview'); T.ts('rotateview').angle = 45; P.Bus.emit('props'); out.viewRot = Math.round(P.View.rot * 180 / Math.PI); S.Cmd.run('view.resetRotation'); out.viewReset = P.View.rot;
  // objects on path
  const path = P.createLayer({ type: 'vector', name: 'Curve', shape: { kind: 'path', closed: false, anchors: [{ x: 100, y: 450, ox: 80, oy: -120, ix: 0, iy: 0, smooth: true }, { x: 500, y: 450, ox: 0, oy: 0, ix: -80, iy: -120, smooth: true }], fill: 'none', stroke: '#000', strokeWidth: 2 } });
  const dots = [0, 1, 2].map(i => P.CUSTOM_SHAPES ? null : null).map((_, i) => P.createLayer({ type: 'vector', name: 'Dot' + i, shape: { kind: 'ellipse', cx: 50 + i * 30, cy: 550, rx: 8, ry: 8, fill: '#f00', stroke: 'none', strokeWidth: 0 } }));
  P.Doc.layers.push(path, ...dots); P.Doc.active = P.Doc.layers.length - 1; P.History.pushFull('setup'); S.setSel(dots.map(d => d.id), dots[2].id);
  T.setActive('objectsonpath'); Object.assign(T.ts('objectsonpath'), { count: 5, align: true, offset: 0, spanStart: 0, spanEnd: 100, flip: false, reverse: false });
  const OP = T.internals.handlers.objectsonpath; OP.down({ x: 300, y: 360 }); OP.up({ x: 300, y: 360 });
  const placed = P.Doc.layers.filter(l => l.onPath); out.onPathCount = placed.length; out.onPathPos = placed.map(l => { const bb = P.shapeBounds(l.shape); return [Math.round(bb.x + bb.w / 2), Math.round(bb.y + bb.h / 2)]; });
  out.onPathFirstLast = [out.onPathPos[0], out.onPathPos.at(-1)];
  // dimension tool: auto → distance (drag), radius (click circle)
  T.setActive('dimension'); const DM = T.internals.handlers.dimension; const n1 = P.Doc.layers.length; DM.down({ x: 600, y: 100 }); DM.move({ x: 700, y: 100 }); DM.up({ x: 700, y: 100 });
  out.dimLinearLayers = P.Doc.layers.length - n1; out.dimLabel = P.Doc.layers.at(-1).text && P.Doc.layers.at(-1).text.content;
  const circ = P.createLayer({ type: 'vector', name: 'C', shape: { kind: 'ellipse', cx: 650, cy: 300, rx: 40, ry: 40, fill: '#0f0', stroke: 'none', strokeWidth: 0 } }); P.Doc.layers.push(circ); P.History.pushFull('c'); const n2 = P.Doc.layers.length;
  DM.down({ x: 688, y: 300 }); DM.up({ x: 688, y: 300 }); out.dimRadial = P.Doc.layers.length - n2; out.dimRadialLabel = P.Doc.layers.at(-1).text && P.Doc.layers.at(-1).text.content;
  T.ts('dimension').mode = 'Angle'; const n3 = P.Doc.layers.length; DM.down({ x: 100, y: 100 }); DM.up(); DM.down({ x: 200, y: 100 }); DM.up(); DM.down({ x: 100, y: 0 }); DM.up(); out.dimAngle = P.Doc.layers.length - n3; out.dimAngleLabel = P.Doc.layers.at(-1).text && P.Doc.layers.at(-1).text.content;
  out.undo = P.History.canUndo(); out.shortcutsDesktopStillWork = P.Settings.shortcuts;
  return out;
});
console.log(JSON.stringify(r, null, 1)); console.log('errors:', errs);
await p.evaluate(() => { Tools.setActive('shaper'); }); await p.screenshot({ path: 'shots/17-tools2.png' }); await b.close();
