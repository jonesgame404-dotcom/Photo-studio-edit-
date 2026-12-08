import { chromium } from 'playwright';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await p.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
const r = await p.evaluate(async () => {
  const out = {}; const P = window.PAS, S = window.Studio, T = window.Tools, W = window.StudioWarp;
  P.newDocument(600, 400, {});
  out.tools = ['puppet', 'touchtype', 'lineardim'].map(t => !!T.defs[t]);
  out.railHas = { liquify: T.RAIL_GROUPS.find(g => g.id === 'liquify').members.includes('puppet'), text: T.RAIL_GROUPS.find(g => g.id === 'text').members.includes('touchtype'), color: T.RAIL_GROUPS.find(g => g.id === 'color').members.slice(-3) };
  // MLS: 2 pins, move one → similarity (rotation+scale) check: midpoint stays, perpendicular preserved
  const f = W.mlsSolver([{ x: 0, y: 0, tx: 0, ty: 0 }, { x: 100, y: 0, tx: 100, ty: 50 }]);
  out.mlsMid = f({ x: 50, y: 0 }); out.mlsPerp = f({ x: 50, y: 20 });
  // vector puppet
  const rect = P.createLayer({ type: 'vector', name: 'R', shape: { kind: 'rect', x: 100, y: 100, w: 200, h: 100, fill: '#f00', stroke: 'none', strokeWidth: 0 } }); P.Doc.layers.push(rect); P.Doc.active = P.Doc.layers.length - 1; P.History.pushFull('setup');
  T.setActive('puppet'); const H = T.internals.handlers.puppet;
  H.down({ x: 100, y: 100 }, {}); H.down({ x: 100, y: 200 }, {}); H.down({ x: 300, y: 150 }, {}); H.move({ x: 300, y: 150 }, {}); H.up({ x: 300, y: 150 }, {});
  H.down({ x: 300, y: 150 }, {}); H.move({ x: 320, y: 60 }, {}); await new Promise(r => requestAnimationFrame(r)); H.up({ x: 320, y: 60 }, {});
  out.pathKind = rect.shape.kind; out.anchors = rect.shape.anchors.length; const pinA = rect.shape.anchors.find(a => Math.abs(a.y) < 110 && a.x > 250); out.movedCorner = rect.shape.anchors.map(a => [Math.round(a.x), Math.round(a.y)]);
  H.key({ key: 'Enter' }); out.undoAfterCommit = P.History.canUndo(); out.layerStillVector = rect.type;
  // raster puppet
  const rl = P.Doc.layers[0]; const g = P.ctx2d(rl.canvas); g.fillStyle = '#0f0'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#00f'; g.fillRect(200, 100, 100, 100); P.invalidateLayer(rl); P.Doc.active = 0; P.History.pushFull('raster');
  H.down({ x: 50, y: 50 }, {}); H.down({ x: 550, y: 350 }, {}); H.down({ x: 250, y: 150 }, {}); H.up({}, {}); H.down({ x: 250, y: 150 }, {}); H.move({ x: 350, y: 150 }, {}); await new Promise(r => requestAnimationFrame(r)); await new Promise(r => setTimeout(r, 30)); H.up({ x: 350, y: 150 }, {}); H.key({ key: 'Enter' });
  const px = P.ctx2d(rl.canvas).getImageData(340, 150, 1, 1).data; const px2 = P.ctx2d(rl.canvas).getImageData(210, 150, 1, 1).data; out.rasterMoved = [[...px].slice(0, 3), [...px2].slice(0, 3)];
  // touch type
  const tl = P.createLayer({ type: 'text', name: 'T', text: { content: 'ABCD', x: 50, y: 300, size: 60, font: 'Arial', color: '#000', align: 'left', lh: 1 } }); P.Doc.layers.push(tl); P.Doc.active = P.Doc.layers.length - 1; P.History.pushFull('text');
  const boxes = P.textCharBoxes(tl.text); out.boxes = boxes.map(b => [b.ch, Math.round(b.x), Math.round(b.w)]);
  T.setActive('touchtype'); const TT = T.internals.handlers.touchtype; const b1 = boxes[1]; const cx = b1.x + b1.w / 2, cy = b1.y + b1.h / 2;
  TT.down({ x: cx, y: cy }, {}); TT.move({ x: cx + 10, y: cy - 30 }, {}); TT.up({}, {}); out.charFx = tl.text.charFx; P.invalidateLayer(tl); P.getComposite();
  const tb = P.ctx2d(P.layerSource(tl)); out.charRenderedAbove = tb.getImageData(Math.round(cx + 10), Math.round(b1.y - 30 + b1.h * .5), 1, 1).data[3] > 0;
  // print preview helpers
  const flat = P.flattenCanvas({ transparent: false }); out.ink = W.inkCoverage(flat); out.proof = !!W.softProof(flat);
  out.cmds = ['file.printPreview', 'obj.puppet'].map(c => !!S.Cmd.map.get(c));
  return out;
});
console.log(JSON.stringify(r, null, 1)); console.log('errors:', errs); await b.close();
