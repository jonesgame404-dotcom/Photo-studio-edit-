import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await p.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
const r = await p.evaluate(async () => {
  const out = {};
  const P = window.PAS, S = window.Studio;
  P.newDocument(600, 400, { name: 'studio' });
  out.menus = [...document.querySelectorAll('#menubar .menu > button')].map(b => b.textContent);
  out.dock = !!document.querySelector('#studio-dock');
  out.shortcutsOn = P.Settings.shortcuts;
  out.cmdCount = S.Cmd.list().length;
  // two overlapping rects
  let a = P.createLayer({ type: 'vector', name: 'A', shape: { kind: 'rect', x: 50, y: 50, w: 200, h: 200, fill: '#ff0000', stroke: 'none', strokeWidth: 0 } });
  let c = P.createLayer({ type: 'vector', name: 'B', shape: { kind: 'ellipse', cx: 250, cy: 250, rx: 120, ry: 120, fill: '#00ff00', stroke: 'none', strokeWidth: 0 } });
  P.Doc.layers.push(a, c); P.Doc.active = P.Doc.layers.length - 1; P.History.pushFull('setup');
  S.setSel([a.id, c.id], c.id);
  const n0 = P.Doc.layers.length;
  out.divide = S.pathfinder('divide'); out.divideLayers = P.Doc.layers.length - n0; // expect +1 (3 faces -2 src)
  P.History.undo(); const [a2, c2] = P.Doc.layers.slice(1); S.setSel([a2.id, c2.id], c2.id);
  out.unite = S.pathfinder('unite'); out.uniteCount = P.Doc.layers.length; // 1 bg +1
  const u = P.activeLayer(); out.uniteBounds = P.shapeBounds(u.shape);
  P.History.undo(); { const [a2, c2] = P.Doc.layers.slice(1); S.setSel([a2.id, c2.id], c2.id); }
  out.minus = S.pathfinder('minusFront'); const mb = P.shapeBounds(P.activeLayer().shape); out.minusBounds = mb;
  P.History.undo();
  const [a3, c3] = P.Doc.layers.slice(1);
  // align
  S.setSel([a3.id, c3.id], c3.id); S.align('left'); out.alignedLeft = [P.shapeBounds(a3.shape).x, P.shapeBounds(c3.shape).x];
  // offset
  S.setSel([a3.id], a3.id); P.Doc.active = P.layerIndex(a3.id); S.offsetPath(10); out.offsetB = P.shapeBounds(P.activeLayer().shape);
  // appearance: extra stroke + effect render
  a = a3; c = c3;
  a.shape.strokes = [{ color: '#0000ff', width: 12, opacity: 1 }]; a.effects = { innerGlow: { blur: 10, color: '#ffffff', opacity: .8 }, blur: { radius: 0 } };
  P.invalidateLayer(a); P.markDirty(); P.getComposite();
  out.hasFx = P.hasEffects(a);
  // live roughen
  a.shape.live = { roughen: { size: 6, detail: 10 }, seed: 3 }; P.invalidateLayer(a); P.getComposite();
  out.livePath = !!S.liveShapePath(a.shape);
  // guides + snap
  P.Settings.rulers = true; P.Settings.snapPoint = true; S.guides().push({ axis: 'x', pos: 100 });
  P.fitView(); const sp = P.docToScreen(102, 300); window.Tools.setActive('rect'); const sn = P.screenToDoc(sp.x, sp.y); out.snapX = sn.x;
  // shortcut keys: custom assign + handle
  S.Keys.set('cmd:obj.front', 'Ctrl+Alt+Shift+F'); out.keyLabel = S.Keys.labelForCmd('Bring to Front', '');
  const ev = new KeyboardEvent('keydown', { key: 'F', ctrlKey: true, altKey: true, shiftKey: true, bubbles: true, cancelable: true }); window.dispatchEvent(ev); out.keyHandled = ev.defaultPrevented;
  S.Keys.set('cmd:obj.front', null);
  // panel render
  S.showPanel('appearance'); out.appearanceHTML = document.querySelector('#dock-body').children.length;
  S.showPanel('transform'); out.transformHTML = document.querySelector('#dock-body').children.length;
  // duplicate non-destructive
  S.setSel([c.id], c.id); P.Doc.active = P.layerIndex(c.id); S.Cmd.run('obj.duplicate'); out.dupType = P.activeLayer().type, out.dupName = P.activeLayer().name;
  return out;
});
console.log(JSON.stringify(r, null, 1)); console.log('errors:', errs);
await p.screenshot({ path: 'shots/13-studio.png' });
await b.close();
