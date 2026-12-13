export async function install(page) {
await page.evaluate(() => {
  const P = window.PAS;
  window.__ev = (type, x, y, opts = {}) => {
    const c = document.querySelector('#view'); const r = c.getBoundingClientRect(); const s = P.docToScreen(x, y);
    c.dispatchEvent(new PointerEvent(type, Object.assign({ clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 7, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, pointerType: 'mouse', isPrimary: true }, opts)));
  };
  window.__drag = async (x0, y0, x1, y1, opts = {}, steps = 8, mid) => {
    window.__ev('pointerdown', x0, y0, opts);
    for (let i = 1; i <= steps; i++) { const t = i / steps; window.__ev('pointermove', x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, opts); if (mid && i === Math.floor(steps / 2)) await mid(); await new Promise(r => setTimeout(r, 8)); }
    window.__ev('pointerup', x1, y1, opts); await new Promise(r => setTimeout(r, 60));
  };
  window.__click = async (x, y, opts = {}) => { window.__ev('pointerdown', x, y, opts); await new Promise(r => setTimeout(r, 10)); window.__ev('pointerup', x, y, opts); await new Promise(r => setTimeout(r, 50)); };
  window.__key = (key, opts = {}) => { const ev = new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, opts)); document.dispatchEvent(ev); return ev.defaultPrevented; };
  window.__toasts = []; const ot = window.UI.toast; window.UI.toast = (m, k) => { window.__toasts.push(String(m)); return ot(m, k); };
  window.__fresh = () => {
    P.newDocument(900, 640, { name: 'Video' });
    const L = P.Doc.layers; L.length = 0;
    const bg = P.createLayer({ type: 'raster', name: 'BG' }); L.push(bg);
    P.Doc.active = 0; P.History.pushFull('setup'); P.Bus.emit('layers');
  };
  window.__addShape = (shape, name = 'S') => { const l = P.createLayer({ type: 'vector', name, shape }); P.Doc.layers.push(l); P.Doc.active = P.Doc.layers.length - 1; P.History.pushFull('add ' + name); P.Bus.emit('layers'); P.markDirty(); return l.id; };
  window.__rect = (x, y, w, h, fill = '#ff0000', stroke = 'none', extra = {}) => window.__addShape(Object.assign({ kind: 'rect', x, y, w, h, r: 0, fill, stroke, strokeWidth: 4, closed: true }, extra), 'Rect');
  window.__path = (pts, closed = true, fill = '#00aa00') => window.__addShape({ kind: 'path', anchors: pts.map(p => ({ x: p[0], y: p[1], ix: 0, iy: 0, ox: 0, oy: 0, smooth: false })), closed, fill, stroke: '#000', strokeWidth: 3 }, 'Path');
  window.__layer = id => P.Doc.layers.find(l => l.id === id);
  window.__top = () => P.Doc.layers[P.Doc.layers.length - 1];
  window.__act = () => P.activeLayer();
  window.__set = (id, k, v) => { window.Tools.ts(id)[k] = v; window.Tools.saveTS(); };
});
}
