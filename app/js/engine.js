'use strict';
/* ============================================================
   PHOTO ART STUDIO — engine.js
   Document model · layers · composite · selection · history
   pixel operations · adjustments · filters · transforms
   ============================================================ */

/* ---------------- tiny event bus ---------------- */
const Bus = {
  _m: {},
  on(ev, fn) { (this._m[ev] ||= []).push(fn); return fn; },
  off(ev, fn) { const a = this._m[ev]; if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
  emit(ev, ...args) { (this._m[ev] || []).slice().forEach(fn => { try { fn(...args); } catch (e) { console.error(e); } }); }
};

/* ---------------- global state ---------------- */
/* platform detection — the Android build injects window.PAS_ANDROID before this script */
const Platform = {
  android: !!window.PAS_ANDROID || /Android/i.test(navigator.userAgent || ''),
  touch: matchMedia('(pointer: coarse)').matches,
  get hasKeyboard() { return true; } /* Android: the Laptop keyboard (js/laptop.js) or a Bluetooth keyboard */
};
const Settings = Object.assign({
  maxDim: 4096, autosave: true, autosaveSec: 20, exportQuality: 92,
  showChecker: true, showAnts: true, brushCursor: true, historyBudget: 260 * 1024 * 1024,
  /* keyboard shortcuts are on everywhere (Android uses the on-screen Laptop keyboard or a Bluetooth keyboard); customisable, can be turned off in Settings */
  shortcuts: true,
  pressure: true, units: 'px', rulers: false, guides: true, grid: false, gridSize: 32,
  snapGrid: false, snapPoint: true, snapPixel: false, smartGuides: true, guideColor: '#36c6ff'
}, JSON.parse(localStorage.getItem('pas.settings') || '{}'));
function saveSettings() { try { localStorage.setItem('pas.settings', JSON.stringify(Settings)); } catch (e) { } }

const Colors = Object.assign({
  fg: '#ffffff', bg: '#000000', recent: ['#ffffff', '#000000', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#1473e6', '#ffd666']
}, JSON.parse(localStorage.getItem('pas.colors') || '{}'));
function saveColors() { try { localStorage.setItem('pas.colors', JSON.stringify(Colors)); } catch (e) { } }
function setFg(c) { Colors.fg = normalizeHex(c); pushRecent(Colors.fg); saveColors(); Bus.emit('colors'); }
function setBg(c) { Colors.bg = normalizeHex(c); pushRecent(Colors.bg); saveColors(); Bus.emit('colors'); }
function pushRecent(c) {
  const i = Colors.recent.indexOf(c); if (i >= 0) Colors.recent.splice(i, 1);
  Colors.recent.unshift(c); Colors.recent = Colors.recent.slice(0, 16);
}
function normalizeHex(c) {
  if (!c) return '#000000';
  c = String(c).trim();
  if (/^#[0-9a-f]{3}$/i.test(c)) c = '#' + [...c.slice(1)].map(x => x + x).join('');
  if (!/^#[0-9a-f]{6}$/i.test(c)) {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (m) { const p = m[1].split(',').map(Number); return rgbToHex(p[0], p[1], p[2]); }
    return '#000000';
  }
  return c.toLowerCase();
}
function rgbToHex(r, g, b) {
  const h = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + h(r) + h(g) + h(b);
}
function hexToRgb(hex) {
  hex = normalizeHex(hex);
  return { r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) };
}

/* ---------------- canvas utils ---------------- */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
function ctx2d(c) { return c.getContext('2d'); }
const _pool = [];
function pooled(w, h) {
  let c = _pool.find(x => x.width === w && x.height === h);
  if (!c) { c = makeCanvas(w, h); _pool.push(c); if (_pool.length > 6) _pool.shift(); }
  return c;
}
/* stack-safe scratch canvases for nested composite use */
const _freeScratch = [], _inUseScratch = new Set();
function acquire(w, h) {
  const i = _freeScratch.findIndex(c => c.width === w && c.height === h);
  let c;
  if (i >= 0) c = _freeScratch.splice(i, 1)[0];
  else c = makeCanvas(w, h);
  _inUseScratch.add(c);
  return c;
}
function release(c) {
  if (!_inUseScratch.has(c)) return;
  _inUseScratch.delete(c);
  if (_freeScratch.length < 10) _freeScratch.push(c);
}
function clearCtx(g) { g.clearRect(0, 0, g.canvas.width, g.canvas.height); }

/* ============================================================
   DOCUMENT
   ============================================================ */
let Doc = null;
let _uid = 1;

function createLayer(opts = {}) {
  const type = opts.type || 'raster';
  const l = {
    id: _uid++, name: opts.name || 'Layer', type,
    x: opts.x || 0, y: opts.y || 0,
    visible: opts.visible !== false, locked: false,
    opacity: opts.opacity ?? 1, blend: 'source-over',
    mask: null, clipped: false, effects: null, groupId: null, layerId: opts.layerId || null,
    _pix: true, _vdirty: true, _vcache: null, _fx: null, _fxdirty: true
  };
  if (type === 'raster') {
    const w = opts.w || (Doc ? Doc.width : 1024), h = opts.h || (Doc ? Doc.height : 1024);
    l.canvas = makeCanvas(w, h); l.ctx = ctx2d(l.canvas);
    l.ctx.lineCap = 'round'; l.ctx.lineJoin = 'round';
  } else if (type === 'vector') {
    l.shape = opts.shape;
  } else if (type === 'text') {
    l.text = opts.text;
  } else if (type === 'graph') {
    l.graph = opts.graph || null;
  } else if (type === 'blend') {
    l.blend = opts.blend || null;
  } else if (type === 'mesh') {
    l.mesh = opts.mesh || null;
  } else if (type === 'symbols') {
    l.instances = opts.instances || [];
  }
  return l;
}

function newDocument(w, h, opts = {}) {
  w = Math.max(1, Math.min(16384, Math.round(w)));
  h = Math.max(1, Math.min(16384, Math.round(h)));
  Doc = { width: w, height: h, layers: [], groups: {}, active: 0, name: opts.name || 'Untitled', _dirty: true, _comp: null };
  Doc.artboards = [{ id: 1, name: 'Artboard 1', x: 0, y: 0, w, h, bg: null }];
  Doc.activeAB = 0;
  Doc.symbols = [];
  Doc.slices = [];
  const bg = createLayer({ name: opts.transparent ? 'Layer 1' : 'Background', w, h });
  if (!opts.transparent) {
    bg.name = 'Background';
    bg.ctx.fillStyle = opts.bg || '#ffffff';
    bg.ctx.fillRect(0, 0, w, h);
  }
  Doc.layers.push(bg);
  Doc.active = 0;
  History.reset();
  Sel.clear(true);
  Bus.emit('doc');
  fitView();
  return Doc;
}

function markDirty() { if (Doc) { Doc._dirty = true; } Bus.emit('draw'); }
function activeLayer() { return Doc ? Doc.layers[Doc.active] : null; }
function layerIndex(id) { return Doc ? Doc.layers.findIndex(l => l.id === id) : -1; }

function rasterize(l) {
  if (l.type === 'raster') return l;
  const c = makeCanvas(Doc.width, Doc.height);
  const g = ctx2d(c);
  if (l.type === 'vector') drawShape(g, l.shape, 1);
  else if (l.type === 'text') drawText(g, l.text);
  else if (window.VEC) { const src = layerSource(l); if (src) g.drawImage(src, 0, 0); }
  const old = l.type;
  delete l.shape; delete l.text; delete l.graph; delete l.blend; delete l.mesh; delete l.instances;
  l.type = 'raster'; l.canvas = c; l.ctx = g; l._vcache = null;
  l._pix = true;
  if (old !== 'raster') Bus.emit('layers');
  return l;
}

/* ============================================================
   VECTOR SHAPES & TEXT RENDERERS
   ============================================================ */
const CUSTOM_SHAPES = {
  heart(p, x, y, w, h) {
    p.moveTo(x + w / 2, y + h * .92);
    p.bezierCurveTo(x - w * .08, y + h * .55, x + w * .1, y + h * .1, x + w / 2, y + h * .3);
    p.bezierCurveTo(x + w * .9, y + h * .1, x + w * 1.08, y + h * .55, x + w / 2, y + h * .92);
  },
  arrow(p, x, y, w, h) {
    p.moveTo(x, y + h * .3); p.lineTo(x + w * .6, y + h * .3); p.lineTo(x + w * .6, y + h * .05);
    p.lineTo(x + w, y + h * .5); p.lineTo(x + w * .6, y + h * .95); p.lineTo(x + w * .6, y + h * .7);
    p.lineTo(x, y + h * .7); p.closePath();
  },
  bolt(p, x, y, w, h) {
    p.moveTo(x + w * .55, y); p.lineTo(x + w * .15, y + h * .55); p.lineTo(x + w * .48, y + h * .55);
    p.lineTo(x + w * .38, y + h); p.lineTo(x + w * .85, y + h * .4); p.lineTo(x + w * .52, y + h * .4);
    p.lineTo(x + w * .7, y); p.closePath();
  },
  burst(p, x, y, w, h) {
    const cx = x + w / 2, cy = y + h / 2, spikes = 12;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 ? .34 : .5, a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(a) * w * r, py = cy + Math.sin(a) * h * r;
      i ? p.lineTo(px, py) : p.moveTo(px, py);
    }
    p.closePath();
  },
  badge(p, x, y, w, h) {
    const cx = x + w / 2, cy = y + h / 2, n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      p[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * w * .5, cy + Math.sin(a) * h * .5);
      const a2 = a + Math.PI / n;
      p.lineTo(cx + Math.cos(a2) * w * .36, cy + Math.sin(a2) * h * .36);
    }
    p.closePath();
  },
  triangle(p, x, y, w, h) { p.moveTo(x + w / 2, y); p.lineTo(x + w, y + h); p.lineTo(x, y + h); p.closePath(); },
  diamond(p, x, y, w, h) { p.moveTo(x + w / 2, y); p.lineTo(x + w, y + h / 2); p.lineTo(x + w / 2, y + h); p.lineTo(x, y + h / 2); p.closePath(); }
};

function shapePath(sh) {
  const p = new Path2D();
  if (sh.persp && window.VEC) { window.VEC.pathFromShape(p, sh); return p; }
  switch (sh.kind) {
    case 'rect':
    case 'roundrect': {
      let { x, y, w, h, r = 0 } = sh;
      if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
      const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
      if (rr > 0 && p.roundRect) p.roundRect(x, y, w, h, rr);
      else p.rect(x, y, w, h);
      break;
    }
    case 'ellipse': p.ellipse(sh.cx, sh.cy, Math.abs(sh.rx), Math.abs(sh.ry), 0, 0, Math.PI * 2); break;
    case 'line': p.moveTo(sh.x1, sh.y1); p.lineTo(sh.x2, sh.y2); break;
    case 'polygon': {
      for (let i = 0; i < sh.sides; i++) {
        const a = sh.rot - Math.PI / 2 + i * Math.PI * 2 / sh.sides;
        const px = sh.cx + Math.cos(a) * sh.r, py = sh.cy + Math.sin(a) * sh.r;
        i ? p.lineTo(px, py) : p.moveTo(px, py);
      }
      p.closePath(); break;
    }
    case 'star': {
      for (let i = 0; i < sh.points * 2; i++) {
        const r = i % 2 ? sh.r2 : sh.r1;
        const a = sh.rot - Math.PI / 2 + i * Math.PI / sh.points;
        const px = sh.cx + Math.cos(a) * r, py = sh.cy + Math.sin(a) * r;
        i ? p.lineTo(px, py) : p.moveTo(px, py);
      }
      p.closePath(); break;
    }
    case 'custom': CUSTOM_SHAPES[sh.name](p, sh.x, sh.y, sh.w, sh.h); break;
    case 'path': {
      const A = sh.anchors;
      if (!A.length) break;
      p.moveTo(A[0].x, A[0].y);
      for (let i = 1; i < A.length; i++) bezierSeg(p, A[i - 1], A[i]);
      if (sh.closed) { bezierSeg(p, A[A.length - 1], A[0]); p.closePath(); }
      /* compound path: sub-paths (holes / islands) — filled with the even-odd rule, see fillRuleOf() */
      (sh.subs || []).forEach(sub => {
        if (!sub || sub.length < 2) return;
        p.moveTo(sub[0].x, sub[0].y);
        for (let i = 1; i < sub.length; i++) bezierSeg(p, sub[i - 1], sub[i]);
        if (sh.subClosed !== false) { bezierSeg(p, sub[sub.length - 1], sub[0]); p.closePath(); }
      });
      break;
    }
    default:
      /* arc / spiral / grid / polargrid / flare etc → vector module */
      if (window.VEC) window.VEC.pathFromShape(p, sh);
      break;
  }
  return p;
}
function fillRuleOf(sh) { return sh && sh.fillRule ? sh.fillRule : (sh && sh.subs && sh.subs.length ? 'evenodd' : 'nonzero'); }
function bezierSeg(p, a, b) {
  if ((a.ox || a.oy || b.ix || b.iy)) {
    p.bezierCurveTo(a.x + (a.ox || 0), a.y + (a.oy || 0), b.x + (b.ix || 0), b.y + (b.iy || 0), b.x, b.y);
  } else p.lineTo(b.x, b.y);
}
function drawShape(g, sh, alpha = 1) {
  if (sh.kind === 'flare' && window.VEC && window.VEC.renderFlare) {
    g.save(); g.globalAlpha *= alpha; window.VEC.renderFlare(g, sh); g.restore(); return;
  }
  const p = (sh.live && window.Studio && Studio.liveShapePath) ? Studio.liveShapePath(sh) : shapePath(sh);
  g.save(); g.globalAlpha *= alpha;
  const fill = sh.fill;
  const hasFill = !!(fill && fill !== 'none');
  if (sh.fills && sh.fills.length) sh.fills.forEach(f => {
    if (!f || f.color === 'none' || f.hidden) return;
    g.save(); g.globalAlpha *= (f.opacity ?? 1); g.fillStyle = f.color || '#888'; g.fill(p, fillRuleOf(sh)); g.restore();
  });
  if (hasFill) {
    if (typeof fill === 'object' && window.VEC && window.VEC.drawFill(g, sh, p)) { /* VEC handled it */ }
    else if (typeof fill === 'object') { g.fillStyle = (fill.color || '#1473e6'); g.fill(p, fillRuleOf(sh)); }
    else { g.fillStyle = fill; g.fill(p, fillRuleOf(sh)); }
  }
  if (sh.strokes && sh.strokes.length) [...sh.strokes].sort((a, b) => (b.width || 0) - (a.width || 0)).forEach(st => {
    if (!st || st.color === 'none' || st.hidden || !(st.width > 0)) return;
    g.save(); g.globalAlpha *= (st.opacity ?? 1); g.strokeStyle = st.color; g.lineWidth = st.width;
    g.lineJoin = st.join || 'round'; g.lineCap = st.cap || 'round';
    if (st.dash && st.dash.length) g.setLineDash(st.dash);
    g.stroke(p); g.restore();
  });
  if (sh.stroke && sh.stroke !== 'none' && sh.strokeWidth > 0) {
    g.strokeStyle = sh.stroke;
    g.lineJoin = 'round'; g.lineCap = 'round';
    if (sh.dash && sh.dash.length) g.setLineDash(sh.dash);
    const varW = sh.kind === 'path' && sh.anchors.some(a => a.w != null);
    if (varW && window.VEC && window.VEC.strokeVar(g, sh)) { /* variable width handled */ }
    else {
      g.lineWidth = sh.strokeWidth;
      if (sh.kind === 'line' || (sh.kind === 'path' && !sh.closed)) g.lineWidth = Math.max(sh.strokeWidth, 1);
      g.stroke(p);
    }
    g.setLineDash([]);
  }
  if (fill === 'none' && (!sh.stroke || sh.stroke === 'none')) { g.fillStyle = '#888'; g.fill(p, fillRuleOf(sh)); }
  g.restore();
}
function shapeBounds(sh) {
  if (sh.persp && window.VEC) return window.VEC.boundsOfPoly(window.VEC.flattenShape(sh));
  switch (sh.kind) {
    case 'rect': case 'custom': case 'roundrect': case 'grid':
      return { x: Math.min(sh.x, sh.x + (sh.w || 0)), y: Math.min(sh.y, sh.y + (sh.h || 0)), w: Math.abs(sh.w || 0), h: Math.abs(sh.h || 0) };
    case 'arc': case 'spiral': case 'polargrid': case 'flare': {
      const r = Math.abs(sh.r || sh.size || 100) + (sh.strokeWidth || 0);
      return { x: (sh.cx || 0) - r, y: (sh.cy || 0) - r, w: r * 2, h: r * 2 };
    }
    case 'ellipse': return { x: sh.cx - Math.abs(sh.rx), y: sh.cy - Math.abs(sh.ry), w: Math.abs(sh.rx) * 2, h: Math.abs(sh.ry) * 2 };
    case 'line': return { x: Math.min(sh.x1, sh.x2), y: Math.min(sh.y1, sh.y2), w: Math.abs(sh.x2 - sh.x1), h: Math.abs(sh.y2 - sh.y1) };
    case 'polygon': case 'star': return { x: sh.cx - sh.r, y: sh.cy - sh.r, w: sh.r * 2, h: sh.r * 2 };
    case 'path': {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      sh.anchors.forEach(a => { x0 = Math.min(x0, a.x); y0 = Math.min(y0, a.y); x1 = Math.max(x1, a.x); y1 = Math.max(y1, a.y); });
      if (x0 > x1) return { x: 0, y: 0, w: 0, h: 0 };
      const pad = (sh.strokeWidth || 0);
      return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
    }
  }
  return { x: 0, y: 0, w: 0, h: 0 };
}
function translateShape(sh, dx, dy) {
  switch (sh.kind) {
    case 'rect': case 'custom': case 'roundrect': case 'grid': sh.x += dx; sh.y += dy; break;
    case 'ellipse': case 'arc': case 'spiral': case 'polargrid': case 'flare': sh.cx += dx; sh.cy += dy; break;
    case 'line': sh.x1 += dx; sh.y1 += dy; sh.x2 += dx; sh.y2 += dy; break;
    case 'polygon': case 'star': sh.cx += dx; sh.cy += dy; break;
    case 'path': sh.anchors.forEach(a => { a.x += dx; a.y += dy; }); break;
  }
}
function scaleShape(sh, k) {
  switch (sh.kind) {
    case 'rect': case 'custom': case 'roundrect': case 'grid': sh.x *= k; sh.y *= k; sh.w *= k; sh.h *= k; if (sh.r) sh.r *= k; break;
    case 'ellipse': sh.cx *= k; sh.cy *= k; sh.rx *= k; sh.ry *= k; break;
    case 'arc': case 'spiral': case 'polargrid': sh.cx *= k; sh.cy *= k; sh.r = (sh.r || 0) * k; break;
    case 'flare': sh.cx *= k; sh.cy *= k; sh.size = (sh.size || 0) * k; break;
    case 'line': sh.x1 *= k; sh.y1 *= k; sh.x2 *= k; sh.y2 *= k; sh.strokeWidth *= k; break;
    case 'polygon': case 'star': sh.cx *= k; sh.cy *= k; sh.r *= k; if (sh.r2) sh.r2 *= k; break;
    case 'path': sh.anchors.forEach(a => { a.x *= k; a.y *= k; a.ix *= k; a.iy *= k; a.ox *= k; a.oy *= k; }); sh.strokeWidth *= k; break;
  }
}
function hitShape(sh, x, y, tol = 6) {
  const b = shapeBounds(sh);
  if (x < b.x - tol || y < b.y - tol || x > b.x + b.w + tol || y > b.y + b.h + tol) return false;
  try {
    const g = document.createElement('canvas').getContext('2d');
    g.lineWidth = Math.max(tol * 2, (sh.strokeWidth || 1) + tol);
    if (sh.kind === 'line' || (sh.kind === 'path' && !sh.closed && !sh.fill)) return g.isPointInStroke(shapePath(sh), x, y);
    if (sh.fill && sh.fill !== 'none') { if (g.isPointInPath(shapePath(sh), x, y, fillRuleOf(sh))) return true; }
    if (sh.stroke && sh.stroke !== 'none') return g.isPointInStroke(shapePath(sh), x, y);
    return g.isPointInPath(shapePath(sh), x, y, fillRuleOf(sh));
  } catch (e) { return false; }
}

/* ---------------- text ---------------- */
function textFontStr(t) {
  const w = t.weight || (t.bold ? 700 : 400);
  return `${t.italic ? 'italic ' : ''}${t.caps === 'small' ? 'small-caps ' : ''}${w} ${t.size}px "${t.font}", sans-serif`;
}
function applyTextCtx(g, t) {
  try { if ('wordSpacing' in g) g.wordSpacing = (t.wordSpacing || 0) + 'px'; } catch (e) { }
  try { if ('fontKerning' in g) g.fontKerning = t.kerning === false ? 'none' : 'normal'; } catch (e) { }
  try { if ('fontStretch' in g && t.stretch) g.fontStretch = t.stretch; } catch (e) { }
  try { if ('fontVariantCaps' in g) g.fontVariantCaps = t.caps === 'small' ? 'small-caps' : t.caps === 'petite' ? 'petite-caps' : t.caps === 'unicase' ? 'unicase' : 'normal'; } catch (e) { }
}
function textContentOf(t) { let c = String(t.content ?? ''); if (t.caps === 'all') c = c.toUpperCase(); else if (t.caps === 'lower') c = c.toLowerCase(); return c; }
function textLines(t) { return textContentOf(t).split('\n'); }
/* layout: wraps to t.width (area type), stacks chars when t.vertical */
function layoutLines(g, t) {
  const lines = textLines(t);
  if (t.vertical) {
    const out = [];
    lines.forEach(ln => { if (!ln) out.push(''); else [...ln].forEach(c => out.push(c)); });
    return out.length ? out : [''];
  }
  if (t.width && t.width > 4 && !t._nowrap) {
    const out = [];
    lines.forEach(ln => {
      if (!ln) { out.push(''); return; }
      const words = ln.split(/(\s+)/);
      let cur = '';
      words.forEach(w => {
        if (!w) return;
        const test = cur + w;
        if (g.measureText(test).width > t.width && cur.replace(/\s+$/, '').length) {
          out.push(cur.replace(/\s+$/, ''));
          cur = w.replace(/^\s+/, '');
        } else cur = test;
      });
      out.push(cur);
    });
    return out;
  }
  return lines;
}
function drawText(g, t) {
  g.save();
  g.font = textFontStr(t);
  applyTextCtx(g, t);
  g.textBaseline = 'alphabetic';
  /* multi-column area type: lay out at column width, then split the line list across columns */
  if (t.columns > 1 && t.width > 4 && !(t.curved && t.curved.enabled)) {
    const n = Math.min(12, Math.round(t.columns)), gutter = t.gutter ?? Math.round(t.size * .8);
    const colW = (t.width - gutter * (n - 1)) / n;
    const tt = Object.assign({}, t, { width: colW, columns: 1 });
    const all = layoutLines(g, tt);
    const per = Math.ceil(all.length / n);
    for (let c = 0; c < n; c++) {
      const part = all.slice(c * per, (c + 1) * per); if (!part.length) break;
      const sub = Object.assign({}, tt, { content: part.join('\n'), x: t.x + c * (colW + gutter), width: 0, _nowrap: true });
      drawText(g, sub);
    }
    g.restore(); return;
  }
  const lines = layoutLines(g, t);
  const lh = t.size * 1.22 * (t.lh ?? 1);
  const widths = lines.map(l => g.measureText(l || ' ').width);
  const totalW = Math.max(...widths, 1);
  let ox = t.x, oy = t.y;
  if (t.align === 'center') ox -= totalW / 2;
  else if (t.align === 'right') ox -= totalW;

  /* block transform (rotate / scale / shear) around the anchor */
  if (t.rot || (t.sx != null && t.sx !== 1) || (t.sy != null && t.sy !== 1) || t.skewX) {
    g.translate(t.x, t.y);
    if (t.rot) g.rotate(t.rot);
    const sx = t.sx ?? 1, sy = t.sy ?? 1;
    if (sx !== 1 || sy !== 1) g.scale(sx, sy);
    if (t.skewX) g.transform(1, 0, Math.tan(t.skewX), 1, 0, 0);
    g.translate(-t.x, -t.y);
  }

  /* text on an arbitrary vector path */
  if (t.curved && t.curved.enabled && t.curved.mode === 'path' && t.curved.anchors && t.curved.anchors.length > 1 && window.VEC) {
    const poly = window.VEC.anchorsToPoly(t.curved.anchors, !!t.curved.closed, 6);
    const full = String(t.content ?? '').replace(/\n/g, ' ');
    const chars = [...full];
    const sp = t.charSpacing || 0;
    const vert = !!t.vertical;   /* vertical type on path: upright glyphs, height advance */
    const vAdv = t.size * 1.22 * (t.lh ?? 1) + sp;
    const plen = window.VEC.polyLength(poly, !!t.curved.closed);
    let dist = 0;
    chars.forEach(ch => {
      const w = vert ? vAdv : g.measureText(ch).width + sp;
      const pt = window.VEC.pointAt(poly, dist + w / 2, !!t.curved.closed);
      if (pt) {
        g.save(); g.translate(pt.x, pt.y);
        g.rotate(pt.a + (t.curved.flip ? Math.PI : 0) + (vert ? Math.PI / 2 : 0));
        g.textAlign = 'center';
        paintGlyph(g, ch, 0, 0, t);
        g.restore();
      }
      dist += w;
    });
    g.textAlign = 'start';
    g.restore(); return;
  }

  if (t.curved && t.curved.enabled) {
    const r = Math.max(t.size, t.curved.radius || t.size * 4);
    const flip = !!t.curved.flip;
    const full = lines.join('\n');
    const chars = [...full];
    const wOf = c => g.measureText(c).width;
    const total = chars.reduce((a, c) => a + wOf(c), 0);
    const span = total / r;
    let a = -span / 2;
    const cx = t.x;
    const cy = flip ? t.y - r : t.y + r;   /* flip = bowl (centre above), else dome */
    chars.forEach(c => {
      if (c === '\n') { a = -span / 2; return; }
      const wA = wOf(c) / r;
      const mid = a + wA / 2;
      const px = cx + Math.sin(mid) * r;
      const py = flip ? cy + Math.cos(mid) * r : cy - Math.cos(mid) * r;
      g.save();
      g.translate(px, py);
      g.rotate(flip ? -mid : mid);
      g.textAlign = 'center';
      paintGlyph(g, c, 0, 0, t);
      g.restore();
      a += wA;
    });
    g.textAlign = 'start';
    g.restore(); return;
  }

  const rawParas = textLines(t);
  let ly = oy + (t.baseline || 0);
  lines.forEach((line, i) => {
    let lx = ox + (t.indent && (i === 0 || lines[i - 1] === '') ? t.indent : 0);
    if (t.align === 'center') lx = ox + (totalW - widths[i]) / 2;
    else if (t.align === 'right') lx = ox + (totalW - widths[i]);
    const paraEnd = i === lines.length - 1 || lines[i + 1] === '' || (t.width > 4 && rawParas.some(p => p.endsWith(line.trim()) && p.length && line.length && p.trim().endsWith(line.trim())));
    t._lineIdx = i;
    if (t.align === 'justify' && t.width > 4 && !paraEnd && line.includes(' ')) paintJustified(g, line, ox, ly, t.width, t);
    else paintLine(g, line, lx, ly, t);
    t._lineIdx = null;
    ly += lh + ((line === '' && t.paraSpace) ? t.paraSpace : 0);
  });
  g.restore();
}
function paintJustified(g, str, x, y, width, t) {
  const words = str.split(' ').filter(w => w.length);
  if (words.length < 2) { paintLine(g, str, x, y, t); return; }
  const ww = words.map(w => g.measureText(w).width + (t.charSpacing ? [...w].length * t.charSpacing : 0));
  const gap = (width - ww.reduce((a, b) => a + b, 0)) / (words.length - 1);
  let cx = x; words.forEach((w, i) => { paintLine(g, w, cx, y, Object.assign({}, t, { underline: false })); cx += ww[i] + gap; });
  if (t.underline) { g.save(); g.fillStyle = t.color; g.fillRect(x, y + t.size * .12, width, Math.max(1, t.size * .06)); g.restore(); }
}
function paintLine(g, str, x, y, t) {
  if (t.charFx && str && t._lineIdx != null) {
    /* touch type: per-character offset / scale / rotation (keys "line:index") */
    let cx = x, i = 0;
    for (const ch of str) {
      const fx = t.charFx[t._lineIdx + ':' + i]; const adv = g.measureText(ch).width + (t.charSpacing || 0);
      if (fx) { g.save(); g.translate(cx + adv / 2 + (fx.dx || 0), y + (fx.dy || 0)); g.rotate(fx.rot || 0); g.scale(fx.sx || 1, fx.sy || 1); g.translate(-adv / 2, 0); paintGlyph(g, ch, 0, 0, t); g.restore(); }
      else paintGlyph(g, ch, cx, y, t);
      cx += adv + (fx ? (fx.adv || 0) : 0); i++;
    }
    return;
  }
  if (t.charSpacing && str) {
    let cx = x;
    for (const ch of str) { paintGlyph(g, ch, cx, y, t); cx += g.measureText(ch).width + t.charSpacing; }
  } else if (str) paintGlyph(g, str, x, y, t);
  if ((t.underline || t.strike) && str) {
    const w = g.measureText(str).width + (t.charSpacing ? Math.max(0, [...str].length - 1) * t.charSpacing : 0);
    g.save(); g.fillStyle = t.color;
    if (t.underline) g.fillRect(x, y + t.size * .12, w, Math.max(1, t.size * .06));
    if (t.strike) g.fillRect(x, y - t.size * .3, w, Math.max(1, t.size * .06));
    g.restore();
  }
}
function paintGlyph(g, str, x, y, t) {
  if (!str) return;
  if (t.shadow && t.shadow.blur + Math.abs(t.shadow.x) + Math.abs(t.shadow.y) > 0) {
    g.save();
    g.shadowColor = t.shadow.color || 'rgba(0,0,0,.6)';
    g.shadowBlur = t.shadow.blur || 0;
    g.shadowOffsetX = t.shadow.x || 0; g.shadowOffsetY = t.shadow.y || 0;
    g.fillStyle = t.color; g.fillText(str, x, y); g.restore();
  }
  if (t.outline && t.outline.w > 0) {
    g.lineJoin = 'round'; g.strokeStyle = t.outline.color || '#000';
    g.lineWidth = t.outline.w * 2; g.strokeText(str, x, y);
  }
  g.fillStyle = t.color; g.fillText(str, x, y);
}
/* per-character boxes (doc space, ignores rotation/curve) → [{line,idx,ch,x,y,w,h}] */
function textCharBoxes(t) {
  const c = makeCanvas(8, 8), g = ctx2d(c); g.font = textFontStr(t); applyTextCtx(g, t);
  const lines = layoutLines(g, t); const lh = t.size * 1.22 * (t.lh ?? 1);
  const widths = lines.map(l => g.measureText(l).width + (t.charSpacing ? Math.max(0, [...l].length - 1) * t.charSpacing : 0));
  const totalW = t.width > 4 ? t.width : Math.max(...widths, 1);
  let ox = t.x; if (!(t.width > 4)) { if (t.align === 'center') ox = t.x - totalW / 2; else if (t.align === 'right') ox = t.x - totalW; }
  const out = []; let ly = t.y + (t.baseline || 0);
  lines.forEach((line, li) => {
    let lx = ox; if (t.align === 'center') lx = ox + (totalW - widths[li]) / 2; else if (t.align === 'right') lx = ox + (totalW - widths[li]);
    let cx = lx, i = 0;
    for (const ch of line) { const w = g.measureText(ch).width; out.push({ line: li, idx: i, ch, x: cx, y: ly - t.size * .8, w, h: t.size }); cx += w + (t.charSpacing || 0); i++; }
    ly += lh + ((line === '' && t.paraSpace) ? t.paraSpace : 0);
  });
  return out;
}
function textBounds(t) {
  const c = makeCanvas(8, 8), g = ctx2d(c);
  g.font = textFontStr(t);
  applyTextCtx(g, t);
  const lines = layoutLines(g, t);
  let w = Math.max(...lines.map(l => g.measureText(l || ' ').width), 10);
  const lh = t.size * 1.22 * (t.lh ?? 1);
  let h = lh * Math.max(1, lines.length);
  if (t.columns > 1 && t.width > 4) { w = t.width; h = lh * Math.ceil(lines.length * 1.0 / Math.min(12, Math.round(t.columns))) * 1.15 + lh; }
  let x = t.x, y = t.y - t.size * .8;
  if (t.align === 'center') x -= w / 2; else if (t.align === 'right') x -= w;
  if (t.curved && t.curved.enabled && t.curved.mode !== 'path') {
    const r = Math.max(t.size, t.curved.radius || t.size * 4);
    return { x: t.x - r, y: t.y - r, w: r * 2, h: r * 2 + t.size };
  }
  if (t.curved && t.curved.enabled && t.curved.mode === 'path' && t.curved.anchors && window.VEC) {
    const b = window.VEC.boundsOfPoly(window.VEC.anchorsToPoly(t.curved.anchors, !!t.curved.closed, 6));
    const pad = t.size;
    return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
  }
  let box = { x, y, w, h: h + t.size * .4 };
  if (t.rot || (t.sx != null && t.sx !== 1) || (t.sy != null && t.sy !== 1) || t.skewX) {
    const sx = t.sx ?? 1, sy = t.sy ?? 1, cos = Math.cos(t.rot || 0), sin = Math.sin(t.rot || 0);
    const k = Math.tan(t.skewX || 0);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].forEach(([px, py]) => {
      let dx = px - t.x, dy = py - t.y;
      dx *= sx; dy *= sy;
      dx += dy * k;
      const rx = dx * cos - dy * sin, ry = dx * sin + dy * cos;
      const fx = t.x + rx, fy = t.y + ry;
      x0 = Math.min(x0, fx); y0 = Math.min(y0, fy); x1 = Math.max(x1, fx); y1 = Math.max(y1, fy);
    });
    box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  return box;
}
function translateText(t, dx, dy) { t.x += dx; t.y += dy; }

/* ============================================================
   COMPOSITE
   ============================================================ */
function layerSource(l) {
  if (l.type === 'raster') return l.canvas;
  if (!l._vcache || l._vdirty) {
    if (!l._vcache || l._vcache.width !== Doc.width || l._vcache.height !== Doc.height) l._vcache = makeCanvas(Doc.width, Doc.height);
    const g = ctx2d(l._vcache); clearCtx(g);
    if (l.type === 'vector' && l.shape) drawShape(g, l.shape);
    if (l.type === 'text' && l.text) drawText(g, l.text);
    if (window.VEC) {
      if (l.type === 'graph' && l.graph) window.VEC.renderGraph(g, l);
      if (l.type === 'blend' && l.blend) window.VEC.renderBlend(g, l);
      if (l.type === 'mesh' && l.mesh) window.VEC.renderMesh(g, l);
      if (l.type === 'symbols' && l.instances) window.VEC.renderSymbols(g, l);
    }
    l._vdirty = false;
  }
  return l._vcache;
}
function invalidateLayer(l) { l._pix = true; l._vdirty = true; l._fxdirty = true; markDirty(); }

function maskedSource(l, owned) {
  let src = layerSource(l);
  if (l.mask && l.mask.enabled) {
    const t = acquire(Doc.width, Doc.height); if (owned) owned.push(t);
    const g = ctx2d(t);
    clearCtx(g); g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(l.mask.canvas, 0, 0);
    g.globalCompositeOperation = 'source-over';
    return t;
  }
  return src;
}
function silhouette(src, color) {
  const t = makeCanvas(src.width, src.height); const g = ctx2d(t);
  g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in';
  g.fillStyle = color; g.fillRect(0, 0, t.width, t.height);
  return t;
}
function effectsCanvas(l, src) {
  if (!l._fx || l._fx.width !== Doc.width) { l._fx = makeCanvas(Doc.width, Doc.height); l._fxdirty = true; }
  if (!l._fxdirty) return l._fx;
  const E = l._fx, g = ctx2d(E); clearCtx(g);
  const fx = l.effects || {};
  const sil = () => silhouette(src, '#000');
  if (fx.shadow && (fx.shadow.blur || fx.shadow.x || fx.shadow.y)) {
    const s = silhouette(src, fx.shadow.color || 'rgba(0,0,0,.6)');
    g.save(); g.filter = `blur(${fx.shadow.blur || 0}px)`; g.globalAlpha = fx.shadow.opacity ?? .6;
    g.drawImage(s, l.x + (fx.shadow.x || 0), l.y + (fx.shadow.y || 0)); g.restore();
  }
  if (fx.glow && fx.glow.blur > 0) {
    const s = silhouette(src, fx.glow.color || '#ffffff');
    g.save(); g.filter = `blur(${fx.glow.blur}px)`; g.globalAlpha = fx.glow.opacity ?? .7;
    g.drawImage(s, l.x, l.y); g.drawImage(s, l.x, l.y); g.restore();
  }
  if (fx.stroke && fx.stroke.size > 0) {
    const w = fx.stroke.size;
    const s = silhouette(src, fx.stroke.color || '#000');
    g.save(); g.globalAlpha = fx.stroke.opacity ?? 1;
    const dirs = [[w, 0], [-w, 0], [0, w], [0, -w], [w * .7, w * .7], [-w * .7, w * .7], [w * .7, -w * .7], [-w * .7, -w * .7]];
    dirs.forEach(([dx, dy]) => g.drawImage(s, l.x + dx, l.y + dy));
    g.restore();
  }
  /* main pixels — optionally blurred / feathered */
  if ((fx.blur && fx.blur.radius > 0) || (fx.feather && fx.feather.radius > 0)) {
    g.save();
    if (fx.blur && fx.blur.radius > 0) g.filter = `blur(${fx.blur.radius}px)`;
    if (fx.feather && fx.feather.radius > 0) {
      const t = makeCanvas(src.width, src.height), tg = ctx2d(t);
      tg.filter = `blur(${fx.feather.radius}px)`; tg.drawImage(silhouette(src, '#000'), 0, 0); tg.filter = 'none';
      tg.globalCompositeOperation = 'source-in'; tg.drawImage(src, 0, 0);
      g.drawImage(t, l.x, l.y);
    } else g.drawImage(src, l.x, l.y);
    g.restore();
  } else g.drawImage(src, l.x, l.y);
  if (fx.overlay && fx.overlay.color) {
    const s = silhouette(src, fx.overlay.color);
    g.save(); g.globalAlpha = fx.overlay.opacity ?? 1; g.drawImage(s, l.x, l.y); g.restore();
  }
  const inner = (spec, dx, dy, color, op) => {
    const inv = makeCanvas(src.width, src.height), ig = ctx2d(inv);
    ig.fillStyle = color; ig.fillRect(0, 0, inv.width, inv.height);
    ig.globalCompositeOperation = 'destination-out'; ig.drawImage(src, 0, 0);
    const t = makeCanvas(src.width, src.height), tg = ctx2d(t);
    tg.filter = `blur(${spec.blur || 0}px)`; tg.drawImage(inv, dx, dy); tg.filter = 'none';
    tg.globalCompositeOperation = 'destination-in'; tg.drawImage(src, 0, 0);
    g.save(); g.globalAlpha = op; g.drawImage(t, l.x, l.y); g.restore();
  };
  if (fx.innerShadow && (fx.innerShadow.blur || fx.innerShadow.x || fx.innerShadow.y))
    inner(fx.innerShadow, fx.innerShadow.x || 0, fx.innerShadow.y || 0, fx.innerShadow.color || '#000', fx.innerShadow.opacity ?? .6);
  if (fx.innerGlow && fx.innerGlow.blur > 0)
    inner(fx.innerGlow, 0, 0, fx.innerGlow.color || '#fff', fx.innerGlow.opacity ?? .7);
  l._fxdirty = false;
  return E;
}
function hasEffects(l) {
  const fx = l.effects; if (!fx) return false;
  return !!((fx.shadow && (fx.shadow.blur || fx.shadow.x || fx.shadow.y)) || (fx.glow && fx.glow.blur > 0) || (fx.stroke && fx.stroke.size > 0) ||
    (fx.blur && fx.blur.radius > 0) || (fx.feather && fx.feather.radius > 0) || (fx.overlay && fx.overlay.color) ||
    (fx.innerShadow && (fx.innerShadow.blur || fx.innerShadow.x || fx.innerShadow.y)) || (fx.innerGlow && fx.innerGlow.blur > 0));
}
function drawLayerInto(g, l) {
  if (!l.visible || l.opacity <= 0) return;
  const owned = [];
  let src = maskedSource(l, owned);
  const useFx = hasEffects(l);
  let drawn = false;
  if (l.clipped) {
    const idx = Doc.layers.indexOf(l);
    const base = idx > 0 ? Doc.layers[idx - 1] : null;
    if (base) {
      const bsrc = maskedSource(base, owned);
      const t = acquire(Doc.width, Doc.height); owned.push(t);
      const tg = ctx2d(t); clearCtx(tg);
      tg.drawImage(useFx ? effectsCanvas(l, src) : src, 0, 0);
      tg.globalCompositeOperation = 'destination-in';
      tg.drawImage(bsrc, 0, 0);
      tg.globalCompositeOperation = 'source-over';
      g.save(); g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend;
      g.drawImage(t, 0, 0); g.restore(); drawn = true;
    }
  }
  if (!drawn) {
    g.save(); g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend;
    if (useFx) g.drawImage(effectsCanvas(l, src), 0, 0);
    else g.drawImage(src, l.x, l.y);
    g.restore();
  }
  owned.forEach(release);
}
function getComposite() {
  if (!Doc) return null;
  if (!Doc._comp || Doc._comp.width !== Doc.width || Doc._comp.height !== Doc.height) {
    Doc._comp = makeCanvas(Doc.width, Doc.height); Doc._dirty = true;
  }
  if (!Doc._dirty) return Doc._comp;
  const g = ctx2d(Doc._comp); clearCtx(g);
  drawRun(g, Doc.layers, 0, Doc.layers.length, 0, new Map());
  Doc._dirty = false;
  return Doc._comp;
}
/* container chain of an object: [layer container?, root group, …, innermost group] (ids) */
function containerChain(l) {
  const out = []; const seen = new Set(); let gid = l.groupId;
  while (gid && Doc.groups[gid] && !seen.has(gid)) { seen.add(gid); out.unshift(gid); gid = Doc.groups[gid].parent; }
  if (l.layerId && Doc.groups[l.layerId] && Doc.groups[l.layerId].kind === 'layer') out.unshift(l.layerId);
  return out;
}
/* composite a contiguous run of layers, nesting containers (Layers panel layers → groups → sub-groups).
   Each container applies its own visibility, opacity and blend mode to its members as a whole. */
let EXPORT_MODE = false; /* true while flattening for export: non-printing layers are skipped */
function drawRun(g, layers, i, j, depth, cache) {
  const chain = l => { let c = cache.get(l); if (!c) { c = containerChain(l); cache.set(l, c); } return c; };
  while (i < j) {
    const l = layers[i];
    const key = chain(l)[depth];
    if (!key) { drawLayerInto(g, l); i++; continue; }
    let k = i; while (k < j && chain(layers[k])[depth] === key) k++;
    const grp = Doc.groups[key];
    /* groups created by Ctrl+G / Pathfinder / SVG import have no visible / opacity fields — treat as visible, opaque */
    const gOpacity = grp.opacity == null ? 1 : grp.opacity;
    const blend = grp.blend && grp.blend !== 'source-over' ? grp.blend : null;
    if (grp.visible !== false && gOpacity > 0 && !(EXPORT_MODE && grp.kind === 'layer' && grp.print === false)) {
      if (grp.kind === 'layer' && gOpacity >= 1 && !blend) drawRun(g, layers, i, k, depth + 1, cache); /* plain layer: no extra buffer */
      else {
        const t = acquire(Doc.width, Doc.height);
        const tg = ctx2d(t); clearCtx(tg);
        if (grp.livePaint && window.LivePaint) window.LivePaint.render(tg, key, layers.slice(i, k), drawLayerInto);
        else drawRun(tg, layers, i, k, depth + 1, cache);
        g.save(); g.globalAlpha = gOpacity; if (blend) g.globalCompositeOperation = blend; g.drawImage(t, 0, 0); g.restore();
        release(t);
      }
    }
    i = k;
  }
}

/* pick colour from composite */
function pickColorAt(x, y) {
  const c = getComposite(); if (!c) return null;
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= c.width || y >= c.height) return null;
  const d = ctx2d(c).getImageData(x, y, 1, 1).data;
  if (d[3] === 0) return null;
  return rgbToHex(d[0], d[1], d[2]);
}
function sampleLayerAt(l, x, y) {
  const s = l.type === 'raster' ? l.canvas : layerSource(l);
  x = Math.floor(x - l.x); y = Math.floor(y - l.y);
  if (x < 0 || y < 0 || x >= s.width || y >= s.height) return null;
  const d = ctx2d(s).getImageData(x, y, 1, 1).data;
  return { r: d[0], g: d[1], b: d[2], a: d[3] };
}

/* ============================================================
   SELECTION (alpha mask, doc space)
   ============================================================ */
const Sel = {
  mask: null, bounds: null, mode: 'new', feather: 0, _pix: true, _v: 0,
  _edgeAll: null, _edgeA: null, _edgeB: null, _animT: 0,

  ensure() {
    if (!this.mask) {
      this.mask = makeCanvas(Doc.width, Doc.height);
      this._pix = true;
    }
    if (this.mask.width !== Doc.width || this.mask.height !== Doc.height) {
      const m = makeCanvas(Doc.width, Doc.height);
      ctx2d(m).drawImage(this.mask, 0, 0);
      this.mask = m; this._pix = true;
    }
    return this.mask;
  },
  clear(silent) {
    this.mask = null; this.bounds = null; this._pix = true; this._v++;
    if (!silent) { markDirty(); Bus.emit('sel'); }
  },
  /* paint a shape path (Path2D, doc space) into the selection */
  applyPath(path, mode = this.mode, feather = 0) {
    if (!Doc) return;
    const t = makeCanvas(Doc.width, Doc.height); const g = ctx2d(t);
    g.fillStyle = '#fff'; g.fill(path);
    let src = t;
    if (feather > 0) {
      const t2 = makeCanvas(Doc.width, Doc.height); const g2 = ctx2d(t2);
      g2.filter = `blur(${feather}px)`;
      g2.drawImage(t, 0, 0);
      g2.filter = 'none';
      src = t2;
    }
    this.applyMaskCanvas(src, mode);
  },
  applyMaskCanvas(src, mode = this.mode) {
    const m = this.ensure();
    const g = ctx2d(m);
    if (mode === 'new') { clearCtx(g); g.drawImage(src, 0, 0); }
    else if (mode === 'add') { g.drawImage(src, 0, 0); }
    else if (mode === 'sub') { g.globalCompositeOperation = 'destination-out'; g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-over'; }
    else if (mode === 'intersect') { g.globalCompositeOperation = 'destination-in'; g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-over'; }
    this.afterChange();
  },
  setRect(x, y, w, h, mode, feather) {
    const p = new Path2D(); p.rect(x, y, w, h); this.applyPath(p, mode, feather);
  },
  setEllipse(x, y, w, h, mode, feather) {
    const p = new Path2D(); p.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    this.applyPath(p, mode, feather);
  },
  setPoly(points, closed, mode, feather) {
    if (points.length < 2) return;
    const p = new Path2D(); p.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) p.lineTo(points[i].x, points[i].y);
    if (closed) p.closePath();
    this.applyPath(p, mode, feather);
  },
  invert() {
    if (!Doc) return;
    const m = this.ensure(); const g = ctx2d(m);
    const d = g.getImageData(0, 0, m.width, m.height);
    const p = d.data;
    for (let i = 3; i < p.length; i += 4) p[i] = 255 - p[i];
    g.putImageData(d, 0, 0);
    this.afterChange();
  },
  afterChange() {
    this.computeBounds(); this.buildEdges(); this._pix = true; this._v++;
    markDirty(); Bus.emit('sel');
  },
  computeBounds() {
    if (!this.mask) { this.bounds = null; return; }
    const m = this.mask;
    const d = ctx2d(m).getImageData(0, 0, m.width, m.height).data;
    let x0 = m.width, y0 = m.height, x1 = -1, y1 = -1;
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width; x++) {
        if (d[(y * m.width + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) { this.bounds = null; if (this.mask) { /* keep empty mask */ } }
    else this.bounds = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  },
  buildEdges() {
    this._edgeAll = this._edgeA = this._edgeB = null;
    if (!this.mask || !this.bounds) return;
    const { x: bx, y: by, w: bw, bh: bhh } = { ...this.bounds, bh: this.bounds.h };
    const m = this.mask;
    const src = ctx2d(m).getImageData(bx, by, bw, bhh);
    const sd = src.data;
    const mk = colorFn => { const c = makeCanvas(bw, bhh); return { c, g: ctx2d(c) }; };
    const A = mk(), B = mk(), All = mk();
    const out = [A, B, All];
    const img = out.map(o => o.g.createImageData(bw, bhh));
    const at = (x, y) => (x < 0 || y < 0 || x >= bw || y >= bhh) ? 0 : sd[(y * bw + x) * 4 + 3];
    for (let y = 0; y < bhh; y++) {
      for (let x = 0; x < bw; x++) {
        const a = at(x, y);
        if (a <= 8) continue;
        if (at(x - 1, y) <= 8 || at(x + 1, y) <= 8 || at(x, y - 1) <= 8 || at(x, y + 1) <= 8) {
          const i = (y * bw + x) * 4;
          const target = ((x + y) & 1) ? img[1] : img[0];
          target.data[i] = 255; target.data[i + 1] = 255; target.data[i + 2] = 255; target.data[i + 3] = 255;
          const all = img[2];
          all.data[i] = 0; all.data[i + 1] = 0; all.data[i + 2] = 0; all.data[i + 3] = 255;
        }
      }
    }
    A.g.putImageData(img[0], 0, 0); B.g.putImageData(img[1], 0, 0); All.g.putImageData(img[2], 0, 0);
    this._edgeA = A.c; this._edgeB = B.c; this._edgeAll = All.c;
    this._edgePos = { x: bx, y: by };
  },
  /* draw marching ants into a ctx already transformed to doc space */
  drawAnts(g) {
    if (!Settings.showAnts || !this.mask || !this.bounds || !this._edgeAll) return;
    const t = performance.now();
    const phase = (Math.floor(t / 380) % 2);
    const { x, y } = this._edgePos;
    g.save();
    g.drawImage(this._edgeAll, x, y);
    g.globalAlpha = .95;
    g.drawImage(phase ? this._edgeB : this._edgeA, x, y);
    g.globalAlpha = .35;
    g.drawImage(phase ? this._edgeA : this._edgeB, x, y);
    g.restore();
  },
  /* convert mask → Path2D-ish via rect list? For clipping drawing ops we use mask directly */
  clipStamp(g, dx, dy, dw, dh) {
    /* clip a stamp region (doc-space rect) to the selection */
    if (!this.mask) return;
    g.save();
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(this.mask, dx, dy, dw, dh, dx, dy, dw, dh);
    g.restore();
  },
  serialize() {
    if (!this.mask) return null;
    const d = ctx2d(this.mask).getImageData(0, 0, this.mask.width, this.mask.height);
    return { w: this.mask.width, h: this.mask.height, data: d };
  },
  deserialize(s) {
    if (!s) { this.mask = null; this.bounds = null; this._v++; return; }
    this.mask = makeCanvas(s.w, s.h);
    ctx2d(this.mask).putImageData(s.data, 0, 0);
    this.computeBounds(); this.buildEdges(); this._v++;
  }
};

/* does doc point lie inside selection? */
function inSelection(x, y) {
  if (!Sel.mask) return true;
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= Sel.mask.width || y >= Sel.mask.height) return false;
  return ctx2d(Sel.mask).getImageData(x, y, 1, 1).data[3] > 16;
}

/* ============================================================
   HISTORY
   ============================================================ */
const History = {
  entries: [], idx: -1, bytes: 0, _base: null,

  reset() {
    this.entries = []; this.idx = -1; this.bytes = 0;
    this.push('Initial');
  },
  stateSize(s) {
    let n = 0;
    (s.layers || []).forEach(L => { n += (L.pix ? L.pix.data.length : 0) + (L.maskPix ? L.maskPix.data.length : 0) + 400; });
    n += s.sel && s.sel.data ? s.sel.data.data.length : 0;
    return n;
  },
  capture() {
    const st = {
      w: Doc.width, h: Doc.height, name: Doc.name,
      active: Doc.active,
      groups: JSON.parse(JSON.stringify(Doc.groups)),
      layers: Doc.layers.map(l => {
        const o = {
          id: l.id, name: l.name, type: l.type, x: l.x, y: l.y,
          visible: l.visible, locked: l.locked, opacity: l.opacity, blend: l.blend,
          clipped: l.clipped, groupId: l.groupId, layerId: l.layerId || null,
          effects: l.effects ? JSON.parse(JSON.stringify(l.effects)) : null
        };
        if (l.type === 'vector') o.shape = JSON.parse(JSON.stringify(l.shape));
        if (l.type === 'text') o.text = JSON.parse(JSON.stringify(l.text));
        if (l.graph) o.graph = JSON.parse(JSON.stringify(l.graph));
        if (l.blend) o.blend = JSON.parse(JSON.stringify(l.blend));
        if (l.mesh) o.mesh = JSON.parse(JSON.stringify(l.mesh));
        if (l.instances) o.instances = JSON.parse(JSON.stringify(l.instances));
        if (l.type === 'raster' && l._pix) o.pix = ctx2d(l.canvas).getImageData(0, 0, l.canvas.width, l.canvas.height);
        if (l.mask && l._pix) o.maskPix = ctx2d(l.mask.canvas).getImageData(0, 0, l.mask.canvas.width, l.mask.canvas.height);
        if (l.mask) o.hasMask = true, o.maskEnabled = l.mask.enabled;
        return o;
      }),
      sel: Sel._pix ? (Sel.mask ? Sel.serialize() : null) : undefined,
      selHas: Sel._pix ? !!Sel.mask : undefined
    };
    if (Doc.artboards) st.artboards = JSON.parse(JSON.stringify(Doc.artboards)), st.activeAB = Doc.activeAB || 0;
    if (Doc.symbols) st.symbols = JSON.parse(JSON.stringify(Doc.symbols));
    if (Doc.slices) st.slices = JSON.parse(JSON.stringify(Doc.slices));
    if (Doc.persp) st.persp = JSON.parse(JSON.stringify(Doc.persp));
    return st;
  },
  push(label = 'Edit') {
    if (!Doc) return;
    if (this.idx < this.entries.length - 1) {
      for (let i = this.idx + 1; i < this.entries.length; i++) this.bytes -= this.stateSize(this.entries[i]);
      this.entries.length = this.idx + 1;
    }
    const st = this.capture();
    st.label = label;
    /* structural change → full pixel snapshot for safety */
    this.entries.push(st);
    this.idx = this.entries.length - 1;
    this.bytes += this.stateSize(st);
    Doc.layers.forEach(l => l._pix = false);
    Sel._pix = false;
    this.evict();
    Bus.emit('history');
  },
  /* push with all pixels (structural ops) */
  pushFull(label) {
    Doc.layers.forEach(l => l._pix = true);
    Sel._pix = true;
    this.push(label);
  },
  evict() {
    while (this.bytes > Settings.historyBudget && this.entries.length > 3) {
      const dropped = this.entries.shift();
      this.bytes -= this.stateSize(dropped);
      this.idx--;
      /* merge missing pixels forward so restore can always find them */
      const next = this.entries[0];
      if (next) {
        dropped.layers.forEach((dl, i) => {
          const nl = next.layers.find(x => x.id === dl.id);
          if (nl && dl.pix && !nl.pix) nl.pix = dl.pix;
          if (nl && dl.maskPix && !nl.maskPix) nl.maskPix = dl.maskPix;
        });
        if (Object.prototype.hasOwnProperty.call(dropped, 'sel') && !Object.prototype.hasOwnProperty.call(next, 'sel')) {
          next.sel = dropped.sel; next.selHas = dropped.selHas;
        }
      }
    }
    if (this.idx < 0 && this.entries.length) this.idx = 0;
  },
  restore(st) {
    if (!Doc || !st) return;
    Doc.width = st.w; Doc.height = st.h; Doc.name = st.name;
    Doc.groups = JSON.parse(JSON.stringify(st.groups));
    /* build layers, resolving pixels from nearest entry ≤ current */
    const findPix = (id, fromIdx) => {
      for (let i = fromIdx; i >= 0; i--) {
        const L = this.entries[i].layers.find(x => x.id === id);
        if (L && L.pix) return L.pix;
        if (L && L.shape && !L.pix && this.entries[i].layers.find(x => x.id === id)) { /* keep looking if this entry has no pix */ }
      }
      return null;
    };
    const findMask = (id, fromIdx) => {
      for (let i = fromIdx; i >= 0; i--) {
        const L = this.entries[i].layers.find(x => x.id === id);
        if (L && L.maskPix) return L.maskPix;
      }
      return null;
    };
    const eIdx = this.entries.indexOf(st);
    const layers = st.layers.map(SL => {
      let l;
      if (SL.type === 'raster') {
        l = createLayer({ name: SL.name, w: st.w, h: st.h });
        const pix = findPix(SL.id, eIdx);
        if (pix) ctx2d(l.canvas).putImageData(pix, 0, 0);
      } else if (SL.type === 'vector') {
        l = createLayer({ name: SL.name, type: 'vector', shape: JSON.parse(JSON.stringify(SL.shape)) });
      } else if (SL.type === 'graph') {
        l = createLayer({ name: SL.name, type: 'graph', graph: JSON.parse(JSON.stringify(SL.graph || {})) });
      } else if (SL.type === 'blend') {
        l = createLayer({ name: SL.name, type: 'blend', blend: JSON.parse(JSON.stringify(SL.blend || {})) });
      } else if (SL.type === 'mesh') {
        l = createLayer({ name: SL.name, type: 'mesh', mesh: JSON.parse(JSON.stringify(SL.mesh || {})) });
      } else if (SL.type === 'symbols') {
        l = createLayer({ name: SL.name, type: 'symbols', instances: JSON.parse(JSON.stringify(SL.instances || [])) });
      } else {
        l = createLayer({ name: SL.name, type: 'text', text: JSON.parse(JSON.stringify(SL.text)) });
      }
      l.id = SL.id; l.x = SL.x; l.y = SL.y; l.visible = SL.visible; l.locked = SL.locked;
      l.opacity = SL.opacity; l.blend = SL.blend; l.clipped = SL.clipped; l.groupId = SL.groupId; l.layerId = SL.layerId || null;
      l.effects = SL.effects ? JSON.parse(JSON.stringify(SL.effects)) : null;
      if (SL.hasMask) {
        l.mask = { canvas: makeCanvas(st.w, st.h), enabled: SL.maskEnabled !== false };
        const mp = findMask(SL.id, eIdx);
        if (mp) ctx2d(l.mask.canvas).putImageData(mp, 0, 0);
      }
      l._pix = false; l._vdirty = true; l._fxdirty = true;
      return l;
    });
    Doc.layers = layers;
    Doc.active = Math.min(st.active, layers.length - 1);
    if (st.artboards) { Doc.artboards = JSON.parse(JSON.stringify(st.artboards)); Doc.activeAB = st.activeAB || 0; }
    if (st.symbols) Doc.symbols = JSON.parse(JSON.stringify(st.symbols));
    if (st.slices) Doc.slices = JSON.parse(JSON.stringify(st.slices));
    Doc.persp = st.persp ? JSON.parse(JSON.stringify(st.persp)) : null;
    /* selection — nearest entry that recorded a selection state */
    let selState, selHas = false;
    for (let i = eIdx; i >= 0; i--) {
      const ent = this.entries[i];
      if (Object.prototype.hasOwnProperty.call(ent, 'sel')) {
        selState = ent.sel; selHas = !!ent.selHas; break;
      }
    }
    if (selHas && selState) Sel.deserialize(selState); else Sel.clear(true);
    Sel._pix = false;
    Doc._dirty = true;
    Bus.emit('doc'); Bus.emit('layers'); Bus.emit('sel'); markDirty();
  },
  undo() {
    if (this.idx > 0) { this.idx--; this.restore(this.entries[this.idx]); Bus.emit('history'); return true; }
    return false;
  },
  redo() {
    if (this.idx < this.entries.length - 1) { this.idx++; this.restore(this.entries[this.idx]); Bus.emit('history'); return true; }
    return false;
  },
  canUndo() { return this.idx > 0; },
  canRedo() { return this.idx < this.entries.length - 1; },
  clearRedo() { }
};

/* ============================================================
   PIXEL OPERATIONS / ADJUSTMENTS / FILTERS
   ============================================================ */
let _previewMode = false;
function setPreviewMode(v) { _previewMode = v; }
function restoreLayerPixels(l, data) {
  rasterize(l);
  ctx2d(l.canvas).putImageData(data, 0, 0);
  invalidateLayer(l);
}

/* apply fn(Uint8ClampedArray, w, h) to layer pixels (respecting selection) */
function applyPixelOp(l, fn, label = 'Adjust') {
  rasterize(l);
  const c = l.canvas, w = c.width, h = c.height;
  const g = ctx2d(c);
  let img;
  let clip = null;
  if (Sel.mask && Sel.bounds) {
    const b = Sel.bounds;
    const lx0 = Math.max(0, b.x - l.x), ly0 = Math.max(0, b.y - l.y);
    const lx1 = Math.min(w, b.x + b.w - l.x), ly1 = Math.min(h, b.y + b.h - l.y);
    const sw = lx1 - lx0, sh = ly1 - ly0;
    if (sw <= 0 || sh <= 0) return;
    img = g.getImageData(lx0, ly0, sw, sh);
    clip = { x: lx0, y: ly0, w: sw, h: sh, mask: ctx2d(Sel.mask).getImageData(lx0 + l.x, ly0 + l.y, sw, sh) };
  } else img = g.getImageData(0, 0, w, h);
  fn(img.data, img.width, img.height, clip);
  if (clip) {
    const d = img.data, m = clip.mask.data;
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] * (m[i] / 255);
    g.putImageData(img, clip.x, clip.y);
  } else g.putImageData(img, 0, 0);
  invalidateLayer(l);
  if (!_previewMode) History.push(label);
}

const Adjust = {
  brightnessContrast(b, c) {
    const l = activeLayer(); if (!l) return;
    const cv = c / 100, br = b * 2.55;
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) {
        for (let k = i; k < i + 3; k++) {
          let v = d[k] + br;
          v = (v - 128) * (1 + cv) + 128;
          d[k] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }, 'Brightness/Contrast');
  },
  exposure(ev) {
    const l = activeLayer(); if (!l) return;
    const m = Math.pow(2, ev);
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = Math.min(255, d[i] * m);
        d[i + 1] = Math.min(255, d[i + 1] * m);
        d[i + 2] = Math.min(255, d[i + 2] * m);
      }
    }, 'Exposure');
  },
  hueSaturation(hue, sat, light) {
    const l = activeLayer(); if (!l) return;
    const hr = hue * Math.PI / 180, sr = 1 + sat / 100, lr = light / 100;
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) {
        let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), df = mx - mn;
        let h = 0; const s = mx === 0 ? 0 : df / mx; let v = mx;
        if (df) {
          if (mx === r) h = ((g - b) / df) % 6;
          else if (mx === g) h = (b - r) / df + 2; else h = (r - g) / df + 4;
          h *= 60; if (h < 0) h += 360;
        }
        h = (h + hr + 360) % 360;
        let ns = Math.max(0, Math.min(1, s * sr));
        let nv = Math.max(0, Math.min(1, v + lr));
        const c2 = nv * ns, x = c2 * (1 - Math.abs((h / 60) % 2 - 1)), mm = nv - c2;
        let rr = 0, gg = 0, bb = 0;
        if (h < 60) { rr = c2; gg = x; } else if (h < 120) { rr = x; gg = c2; }
        else if (h < 180) { gg = c2; bb = x; } else if (h < 240) { gg = x; bb = c2; }
        else if (h < 300) { rr = x; bb = c2; } else { rr = c2; bb = x; }
        d[i] = (rr + mm) * 255; d[i + 1] = (gg + mm) * 255; d[i + 2] = (bb + mm) * 255;
      }
    }, 'Hue/Saturation');
  },
  temperature(t) {
    const l = activeLayer(); if (!l) return;
    const k = t / 100;
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = Math.min(255, d[i] + 46 * k);
        d[i + 2] = Math.max(0, d[i + 2] - 46 * k);
        d[i + 1] = Math.min(255, d[i + 1] + 10 * Math.abs(k) * (k > 0 ? 1 : 1));
      }
    }, 'Temperature');
  },
  colorBalance(shadows, mids, highlights, tone) {
    /* shadows/mids/highlights: {r,g,b} shifts -100..100 */
    const l = activeLayer(); if (!l) return;
    const ranges = {
      shadows: (L) => L < .33, mids: (L) => L >= .33 && L < .66, highlights: (L) => L >= .66
    };
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
        const L = .2126 * r + .7152 * g + .0722 * b;
        const src = tone === 'shadows' ? shadows : tone === 'highlights' ? highlights : mids;
        const w = (tone === 'all')
          ? 1 : (ranges[tone](L) ? 1 : 0);
        if (!w) continue;
        d[i] = Math.max(0, Math.min(255, d[i] + src.r * .6));
        d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + src.g * .6));
        d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + src.b * .6));
      }
    }, 'Color Balance');
  },
  autoEnhance() {
    const l = activeLayer(); if (!l) return;
    applyPixelOp(l, d => {
      let mn = 255, mx = 0, sum = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const L = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11);
        if (d[i + 3] > 8) { mn = Math.min(mn, L); mx = Math.max(mx, L); sum += L; n++; }
      }
      if (!n) return;
      const mean = sum / n, sd = Math.sqrt(Math.max(1, n) * 0 + Math.max(1, (function () { let s = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 8) { const L = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; s += (L - mean) ** 2; } return s / n; })()));
      const gain = Math.min(2.2, 64 / Math.max(8, sd));
      const off = 128 - mean * gain;
      for (let i = 0; i < d.length; i += 4) {
        for (let k = i; k < i + 3; k++) {
          let v = d[k] * gain + off;
          /* gentle S-curve */
          v = v < 0 ? 0 : v > 255 ? 255 : v;
          const x = v / 255;
          v = (x * x * (3 - 2 * x)) * 255;
          d[k] = v;
        }
      }
    }, 'Auto Enhance');
  }
};

/* ---------------- filters ---------------- */
const Filters = {
  boxBlurPass(g, w, h, r) {
    const src = ctx2d(g.canvas).getImageData(0, 0, w, h);
    const out = g.createImageData(w, h);
    const sd = src.data, od = out.data;
    const div = r * 2 + 1;
    for (let y = 0; y < h; y++) {
      let ra = 0, ga = 0, ba = 0, aa = 0;
      for (let i = -r; i <= r; i++) {
        const x = Math.min(w - 1, Math.max(0, i)), p = (y * w + x) * 4;
        ra += sd[p]; ga += sd[p + 1]; ba += sd[p + 2]; aa += sd[p + 3];
      }
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        od[p] = ra / div; od[p + 1] = ga / div; od[p + 2] = ba / div; od[p + 3] = aa / div;
        const xr = Math.min(w - 1, x + r + 1), xl = Math.max(0, x - r);
        const pr = (y * w + xr) * 4, pl = (y * w + xl) * 4;
        ra += sd[pr] - sd[pl]; ga += sd[pr + 1] - sd[pl + 1]; ba += sd[pr + 2] - sd[pl + 2]; aa += sd[pr + 3] - sd[pl + 3];
      }
    }
    g.putImageData(out, 0, 0);
  },
  boxBlurV(g, w, h, r) {
    const src = ctx2d(g.canvas).getImageData(0, 0, w, h);
    const out = g.createImageData(w, h);
    const sd = src.data, od = out.data;
    const div = r * 2 + 1;
    for (let x = 0; x < w; x++) {
      let ra = 0, ga = 0, ba = 0, aa = 0;
      for (let i = -r; i <= r; i++) {
        const y = Math.min(h - 1, Math.max(0, i)), p = (y * w + x) * 4;
        ra += sd[p]; ga += sd[p + 1]; ba += sd[p + 2]; aa += sd[p + 3];
      }
      for (let y = 0; y < h; y++) {
        const p = (y * w + x) * 4;
        od[p] = ra / div; od[p + 1] = ga / div; od[p + 2] = ba / div; od[p + 3] = aa / div;
        const yb = Math.min(h - 1, y + r + 1), yt = Math.max(0, y - r);
        const pb = (yb * w + x) * 4, pt = (yt * w + x) * 4;
        ra += sd[pb] - sd[pt]; ga += sd[pb + 1] - sd[pt + 1]; ba += sd[pb + 2] - sd[pt + 2]; aa += sd[pb + 3] - sd[pt + 3];
      }
    }
    g.putImageData(out, 0, 0);
  },
  blur(l, radius) {
    if (radius < .3) return;
    rasterize(l);
    const r = Math.round(radius);
    const g = ctx2d(l.canvas), w = g.canvas.width, h = g.canvas.height;
    if (Sel.mask && Sel.bounds) {
      const b = Sel.bounds;
      const rx = Math.max(0, b.x - l.x), ry = Math.max(0, b.y - l.y);
      const rw = Math.min(w - rx, b.w - Math.max(0, l.x - b.x));
      const rh = Math.min(h - ry, b.h - Math.max(0, l.y - b.y));
      if (rw > 0 && rh > 0) {
        const region = makeCanvas(rw, rh), rg = ctx2d(region);
        rg.drawImage(l.canvas, rx, ry, rw, rh, 0, 0, rw, rh);
        for (let k = 0; k < 2; k++) { this.boxBlurPass(rg, rw, rh, r); this.boxBlurV(rg, rw, rh, r); }
        /* replace pixels inside selection with blurred region */
        const ov = makeCanvas(w, h), og = ctx2d(ov);
        og.drawImage(region, rx, ry);
        og.globalCompositeOperation = 'destination-in';
        og.drawImage(Sel.mask, -l.x, -l.y);
        og.globalCompositeOperation = 'source-over';
        g.save();
        g.globalCompositeOperation = 'destination-out';
        g.drawImage(Sel.mask, -l.x, -l.y);
        g.globalCompositeOperation = 'source-over';
        g.drawImage(ov, 0, 0);
        g.restore();
      }
    } else {
      this.boxBlurPass(g, w, h, r); this.boxBlurV(g, w, h, r);
      this.boxBlurPass(g, w, h, r); this.boxBlurV(g, w, h, r);
    }
    invalidateLayer(l); History.push('Blur');
  },
  sharpen(l, amount = 1) {
    rasterize(l);
    const g = ctx2d(l.canvas), w = g.canvas.width, h = g.canvas.height;
    const src = g.getImageData(0, 0, w, h);
    const out = g.createImageData(w, h);
    const sd = src.data, od = out.data;
    const a = amount;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
          od[p] = sd[p]; od[p + 1] = sd[p + 1]; od[p + 2] = sd[p + 2]; od[p + 3] = sd[p + 3];
          continue;
        }
        for (let k = 0; k < 3; k++) {
          const c = sd[p + k];
          const blur = (sd[p + k - 4] + sd[p + k + 4] + sd[p + k - w * 4] + sd[p + k + w * 4]) / 4;
          let v = c + (c - blur) * a * 2;
          od[p + k] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
        od[p + 3] = sd[p + 3];
      }
    }
    g.putImageData(out, 0, 0);
    invalidateLayer(l); History.push('Sharpen');
  },
  grayscale(l) {
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) {
        const v = d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114;
        d[i] = d[i + 1] = d[i + 2] = v;
      }
    }, 'Desaturate');
  },
  sepia(l) {
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g2 = d[i + 1], b = d[i + 2];
        d[i] = Math.min(255, r * .393 + g2 * .769 + b * .189);
        d[i + 1] = Math.min(255, r * .349 + g2 * .686 + b * .168);
        d[i + 2] = Math.min(255, r * .272 + g2 * .534 + b * .131);
      }
    }, 'Sepia');
  },
  invert(l) {
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
    }, 'Invert');
  },
  vignette(l, strength = .55, radius = .85) {
    rasterize(l);
    const g = ctx2d(l.canvas), w = g.canvas.width, h = g.canvas.height;
    const t = makeCanvas(w, h), tg = ctx2d(t);
    const grd = tg.createRadialGradient(w / 2, h / 2, Math.min(w, h) * radius * .3, w / 2, h / 2, Math.max(w, h) * radius * .75);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(.62, 'rgba(0,0,0,0)');
    grd.addColorStop(1, `rgba(0,0,0,${strength})`);
    tg.fillStyle = grd; tg.fillRect(0, 0, w, h);
    g.drawImage(t, 0, 0);
    invalidateLayer(l); History.push('Vignette');
  },
  noise(l, amount = 18) {
    applyPixelOp(l, d => {
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const n = (Math.random() - .5) * amount;
        d[i] += n; d[i + 1] += n; d[i + 2] += n;
      }
    }, 'Noise');
  },
  pixelate(l, size = 8) {
    rasterize(l);
    const g = ctx2d(l.canvas), w = g.canvas.width, h = g.canvas.height;
    const sw = Math.max(1, Math.floor(w / size)), sh = Math.max(1, Math.floor(h / size));
    const t = makeCanvas(sw, sh), tg = ctx2d(t);
    tg.imageSmoothingEnabled = false;
    tg.drawImage(l.canvas, 0, 0, sw, sh);
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, w, h);
    g.drawImage(t, 0, 0, sw, sh, 0, 0, w, h);
    g.imageSmoothingEnabled = true;
    invalidateLayer(l); History.push('Pixelate');
  }
};

/* ---------------- flood fill ---------------- */
function floodFill(l, x, y, color, tolerance = 32, contiguous = true) {
  rasterize(l);
  const g = ctx2d(l.canvas), w = g.canvas.width, h = g.canvas.height;
  x = Math.floor(x - l.x); y = Math.floor(y - l.y);
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const idx = (y * w + x) * 4;
  const t0 = [d[idx], d[idx + 1], d[idx + 2], d[idx + 3]];
  const fc = hexToRgb(color);
  const tol = tolerance * tolerance * 3;
  const match = i => {
    const dr = d[i] - t0[0], dg = d[i + 1] - t0[1], db = d[i + 2] - t0[2], da = d[i + 3] - t0[3];
    return dr * dr + dg * dg + db * db + da * da <= tol;
  };
  const selMask = Sel.mask ? ctx2d(Sel.mask).getImageData(0, 0, Sel.mask.width, Sel.mask.height).data : null;
  const MW = Sel.mask ? Sel.mask.width : 0;
  const inSel = (p) => {
    if (!selMask) return true;
    const dx = (p % w) + l.x, dy = ((p / w) | 0) + l.y;
    if (dx < 0 || dy < 0 || dx >= MW || dy >= Sel.mask.height) return false;
    return selMask[(dy * MW + dx) * 4 + 3] > 16;
  };
  const replaced = new Uint8Array(w * h);
  let count = 0;
  if (contiguous) {
    const visited = new Uint8Array(w * h);
    const stack = [y * w + x];
    while (stack.length) {
      const p = stack.pop();
      if (visited[p]) continue;
      visited[p] = 1;
      const i = p * 4;
      if (!match(i) || !inSel(p)) continue;
      replaced[p] = 1; count++;
      const px = p % w, py = (p / w) | 0;
      if (px > 0) stack.push(p - 1);
      if (px < w - 1) stack.push(p + 1);
      if (py > 0) stack.push(p - w);
      if (py < h - 1) stack.push(p + w);
    }
  } else {
    /* fill every matching pixel in the layer (respecting the selection) */
    for (let p = 0; p < w * h; p++) {
      if (!inSel(p)) continue;
      if (!match(p * 4)) continue;
      replaced[p] = 1; count++;
    }
  }
  if (!count) return;
  for (let p = 0; p < replaced.length; p++) {
    if (!replaced[p]) continue;
    const i = p * 4;
    d[i] = fc.r; d[i + 1] = fc.g; d[i + 2] = fc.b; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  invalidateLayer(l);
  History.push('Paint Bucket');
}

/* ---------------- gradient ---------------- */
function drawGradient(l, x0, y0, x1, y1, opts = {}) {
  rasterize(l);
  const g = ctx2d(l.canvas);
  const c0 = hexToRgb(opts.c0 || Colors.fg), c1 = hexToRgb(opts.c1 || Colors.bg);
  let grd;
  if (opts.type === 'radial') grd = g.createRadialGradient(x0, y0, 0, x0, y0, Math.hypot(x1 - x0, y1 - y0));
  else grd = g.createLinearGradient(x0, y0, x1, y1);
  grd.addColorStop(0, `rgba(${c0.r},${c0.g},${c0.b},1)`);
  grd.addColorStop(1, `rgba(${c1.r},${c1.g},${c1.b},1)`);
  const t = pooled(Doc.width, Doc.height); const tg = ctx2d(t);
  clearCtx(tg);
  tg.fillStyle = grd; tg.fillRect(0, 0, Doc.width, Doc.height);
  if (Sel.mask) {
    tg.globalCompositeOperation = 'destination-in';
    tg.drawImage(Sel.mask, 0, 0);
    tg.globalCompositeOperation = 'source-over';
  }
  g.drawImage(t, -l.x, -l.y);
  invalidateLayer(l);
  History.push('Gradient');
}

/* ---------------- background removal (edge flood) ---------------- */
function removeBackground(l, tolerance = 40, corners = 'all') {
  rasterize(l);
  const g = ctx2d(l.canvas), w = g.canvas.width, h = g.canvas.height;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const seeds = [];
  if (corners === 'all' || corners === 'top') {
    for (let x = 0; x < w; x += 2) { seeds.push([x, 0]); seeds.push([x, h - 1]); }
    for (let y = 0; y < h; y += 2) { seeds.push([0, y]); seeds.push([w - 1, y]); }
  }
  const tol = tolerance * tolerance * 3;
  const visited = new Uint8Array(w * h);
  const stack = seeds.map(([sx, sy]) => sy * w + sx);
  const seedCols = [];
  /* average border colour */
  let sr = 0, sg = 0, sb = 0, sn = 0;
  for (let x = 0; x < w; x += 4) { const i = (x) * 4; sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; sn++; }
  const ar = sr / sn, ag = sg / sn, ab = sb / sn;
  while (stack.length) {
    const p = stack.pop();
    if (p < 0 || p >= w * h || visited[p]) continue;
    visited[p] = 1;
    const i = p * 4;
    const dr = d[i] - ar, dg = d[i + 1] - ag, db = d[i + 2] - ab;
    if (dr * dr + dg * dg + db * db > tol) continue;
    d[i + 3] = 0;
    const px = p % w, py = (p / w) | 0;
    if (px > 0) stack.push(p - 1);
    if (px < w - 1) stack.push(p + 1);
    if (py > 0) stack.push(p - w);
    if (py < h - 1) stack.push(p + w);
  }
  g.putImageData(img, 0, 0);
  invalidateLayer(l);
  History.push('Remove Background');
}

/* ============================================================
   DOCUMENT OPERATIONS
   ============================================================ */
function importImage(img, name) {
  let w = img.width, h = img.height;
  const max = Settings.maxDim;
  let scaled = false;
  if (Math.max(w, h) > max) {
    const k = max / Math.max(w, h);
    w = Math.round(w * k); h = Math.round(h * k); scaled = true;
  }
  newDocument(w, h, { name: name || 'Imported', transparent: true });
  const l = Doc.layers[0];
  l.name = (name || 'Photo').replace(/\.[^.]+$/, '');
  l.ctx.imageSmoothingQuality = 'high';
  l.ctx.drawImage(img, 0, 0, w, h);
  l._pix = true;
  History.pushFull('Import');
  if (scaled) Bus.emit('toast', `Image resized to ${w}×${h} for smooth editing`, 'ok');
  Bus.emit('doc');
  return Doc;
}

function cropDocument(x, y, w, h) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  if (w < 1 || h < 1) return;
  Doc.layers.forEach(l => {
    if (l.type === 'raster') {
      const c = makeCanvas(w, h), g = ctx2d(c);
      g.drawImage(l.canvas, l.x - x, l.y - y);
      l.canvas = c; l.ctx = g; l.x = 0; l.y = 0;
      if (l.mask) {
        const m = makeCanvas(w, h), mg = ctx2d(m);
        mg.drawImage(l.mask.canvas, -x, -y);
        l.mask.canvas = m;
      }
      l._fxdirty = true;
    } else if (l.type === 'vector') { translateShape(l.shape, -x, -y); }
    else if (l.type === 'text') { translateText(l.text, -x, -y); }
    l._vdirty = true;
  });
  Doc.width = w; Doc.height = h;
  Doc._comp = null;
  if (Sel.mask) {
    const m = makeCanvas(w, h); ctx2d(m).drawImage(Sel.mask, -x, -y);
    Sel.mask = m; Sel.afterChange();
  } else Sel.clear(true);
  History.pushFull('Crop');
  fitView();
  Bus.emit('doc');
}

function resizeDocument(nw, nh, smooth = true) {
  nw = Math.max(1, Math.round(nw)); nh = Math.max(1, Math.round(nh));
  const kx = nw / Doc.width, ky = nh / Doc.height;
  Doc.layers.forEach(l => {
    if (l.type === 'raster') {
      const c = makeCanvas(nw, nh), g = ctx2d(c);
      g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = 'high';
      g.drawImage(l.canvas, l.x * kx, l.y * ky, l.canvas.width * kx, l.canvas.height * ky);
      l.canvas = c; l.ctx = g; l.x = 0; l.y = 0;
      if (l.mask) {
        const m = makeCanvas(nw, nh), mg = ctx2d(m);
        mg.imageSmoothingEnabled = smooth;
        mg.drawImage(l.mask.canvas, 0, 0, nw, nh);
        l.mask.canvas = m;
      }
      l._fxdirty = true;
    } else if (l.type === 'vector') scaleShape(l.shape, (kx + ky) / 2);
    else if (l.type === 'text') { l.text.x *= kx; l.text.y *= ky; l.text.size *= (kx + ky) / 2; }
    l._vdirty = true;
  });
  Doc.width = nw; Doc.height = nh;
  Doc._comp = null;
  if (Sel.mask) {
    const m = makeCanvas(nw, nh); ctx2d(m).drawImage(Sel.mask, 0, 0, nw, nh);
    Sel.mask = m; Sel.afterChange();
  }
  History.pushFull('Resize');
  fitView();
  Bus.emit('doc');
}

function rotateDocument(dir) { /* 90° cw / ccw */
  const W = Doc.width, H = Doc.height;
  Doc.layers.forEach(l => {
    if (l.type === 'raster') {
      const c = makeCanvas(H, W), g = ctx2d(c);
      g.translate(H / 2, W / 2);
      g.rotate(dir * Math.PI / 2);
      g.drawImage(l.canvas, -W / 2 + l.x, -H / 2 + l.y);
      l.canvas = c; l.ctx = g; l.x = 0; l.y = 0;
      if (l.mask) {
        const m = makeCanvas(H, W), mg = ctx2d(m);
        mg.translate(H / 2, W / 2); mg.rotate(dir * Math.PI / 2);
        mg.drawImage(l.mask.canvas, -W / 2, -H / 2);
        l.mask.canvas = m;
      }
      l._fxdirty = true;
    } else if (l.type === 'vector') {
      const s = l.shape;
      const rot = (px, py) => dir > 0 ? { x: H - py, y: px } : { x: py, y: W - px };
      if (s.kind === 'rect' || s.kind === 'custom') {
        const p = rot(s.x, s.y); const k = s.h;
        s.x = p.x; s.y = p.y; s.w = s.h; s.h = k;
        if (s.kind === 'rect') { s.x -= s.w; }
        else { s.x -= s.w; }
      } else if (s.kind === 'ellipse') { const p = rot(s.cx, s.cy); s.cx = p.x; s.cy = p.y; const t = s.rx; s.rx = s.ry; s.ry = t; }
      else if (s.kind === 'line') { const a = rot(s.x1, s.y1), b = rot(s.x2, s.y2); s.x1 = a.x; s.y1 = a.y; s.x2 = b.x; s.y2 = b.y; }
      else if (s.kind === 'polygon' || s.kind === 'star') { const p = rot(s.cx, s.cy); s.cx = p.x; s.cy = p.y; s.rot = (s.rot || 0) + dir * Math.PI / 2; }
      else if (s.kind === 'path') s.anchors.forEach(a => { const p = rot(a.x, a.y); const ox = a.ox, oy = a.oy, ix = a.ix, iy = a.iy; a.x = p.x; a.y = p.y; if (dir > 0) { a.ox = -oy; a.oy = ox; a.ix = -iy; a.iy = ix; } else { a.ox = oy; a.oy = -ox; a.ix = iy; a.iy = -ix; } });
      l._vdirty = true;
    } else if (l.type === 'text') {
      const t = l.text; const p = dir > 0 ? { x: H - t.y, y: t.x } : { x: t.y, y: W - t.x };
      t.x = p.x; t.y = p.y; t.rot = ((t.rot || 0) + dir * 90) % 360;
      l._vdirty = true;
    }
  });
  Doc.width = H; Doc.height = W;
  Doc._comp = null;
  if (Sel.mask) {
    const m = makeCanvas(H, W), mg = ctx2d(m);
    mg.translate(H / 2, W / 2); mg.rotate(dir * Math.PI / 2);
    mg.drawImage(Sel.mask, -W / 2, -H / 2);
    Sel.mask = m; Sel.afterChange();
  }
  History.pushFull('Rotate');
  fitView();
  Bus.emit('doc');
}

function flipDocument(axis) {
  Doc.layers.forEach(l => {
    if (l.type === 'raster') {
      const c = makeCanvas(Doc.width, Doc.height), g = ctx2d(c);
      g.save();
      if (axis === 'h') { g.translate(Doc.width, 0); g.scale(-1, 1); }
      else { g.translate(0, Doc.height); g.scale(1, -1); }
      g.drawImage(l.canvas, l.x, l.y);
      g.restore();
      l.canvas = c; l.ctx = g;
      if (l.mask) {
        const m = makeCanvas(Doc.width, Doc.height), mg = ctx2d(m);
        mg.save();
        if (axis === 'h') { mg.translate(Doc.width, 0); mg.scale(-1, 1); }
        else { mg.translate(0, Doc.height); mg.scale(1, -1); }
        mg.drawImage(l.mask.canvas, 0, 0);
        mg.restore();
        l.mask.canvas = m;
      }
      l._fxdirty = true;
    } else if (l.type === 'vector') {
      const s = l.shape;
      if (axis === 'h') {
        if (s.kind === 'rect' || s.kind === 'custom') s.x = Doc.width - s.x - s.w;
        else if (s.kind === 'ellipse') s.cx = Doc.width - s.cx;
        else if (s.kind === 'line') { const t = s.x1; s.x1 = Doc.width - s.x2; s.x2 = Doc.width - t; }
        else if (s.kind === 'polygon' || s.kind === 'star') s.cx = Doc.width - s.cx;
        else if (s.kind === 'path') s.anchors.forEach(a => { a.x = Doc.width - a.x; const o = a.ox, ii = a.ix; a.ox = -o; a.ix = -ii; });
      } else {
        if (s.kind === 'rect' || s.kind === 'custom') s.y = Doc.height - s.y - s.h;
        else if (s.kind === 'ellipse') s.cy = Doc.height - s.cy;
        else if (s.kind === 'line') { const t = s.y1; s.y1 = Doc.height - s.y2; s.y2 = Doc.height - t; }
        else if (s.kind === 'polygon' || s.kind === 'star') s.cy = Doc.height - s.cy;
        else if (s.kind === 'path') s.anchors.forEach(a => { a.y = Doc.height - a.y; const o = a.oy, ii = a.iy; a.oy = -o; a.iy = -ii; });
      }
      l._vdirty = true;
    } else if (l.type === 'text') {
      if (axis === 'h') l.text.x = Doc.width - l.text.x;
      else l.text.y = Doc.height - l.text.y;
      l._vdirty = true;
    }
    l._pix = true;
  });
  History.pushFull('Flip');
  markDirty();
  Bus.emit('doc');
}

function flattenDocument() {
  const c = makeCanvas(Doc.width, Doc.height);
  const g = ctx2d(c);
  g.drawImage(getComposite(), 0, 0);
  const l = createLayer({ name: 'Flattened', w: Doc.width, h: Doc.height });
  l.ctx.drawImage(c, 0, 0);
  Doc.layers = [l];
  Doc.groups = {}; Doc.active = 0;
  History.pushFull('Flatten');
  Bus.emit('layers'); markDirty();
}
function mergeDown() {
  const i = Doc.active;
  if (i <= 0) return;
  const top = Doc.layers[i], below = Doc.layers[i - 1];
  rasterize(top); rasterize(below);
  const g = below.ctx;
  g.save();
  g.globalAlpha = top.opacity; g.globalCompositeOperation = top.blend;
  g.drawImage(top.canvas, top.x - below.x, top.y - below.y);
  g.restore();
  below._pix = true;
  Doc.layers.splice(i, 1);
  Doc.active = i - 1;
  History.pushFull('Merge Down');
  Bus.emit('layers'); markDirty();
}

/* fill / stroke helpers */
function fillSelection(l, color) {
  rasterize(l);
  const g = ctx2d(l.canvas);
  g.save();
  if (Sel.mask) {
    const t = pooled(Doc.width, Doc.height), tg = ctx2d(t);
    clearCtx(tg); tg.fillStyle = color; tg.fillRect(0, 0, Doc.width, Doc.height);
    tg.globalCompositeOperation = 'destination-in'; tg.drawImage(Sel.mask, 0, 0);
    tg.globalCompositeOperation = 'source-over';
    g.drawImage(t, -l.x, -l.y);
  } else { g.fillStyle = color; g.fillRect(0, 0, l.canvas.width, l.canvas.height); }
  g.restore();
  invalidateLayer(l); History.push('Fill');
}

/* ============================================================
   VIEW (zoom / pan / rotate)
   ============================================================ */
const View = { zoom: 1, panX: 0, panY: 0, rot: 0 };
let viewCanvas = null, viewCtx = null, viewDpr = 1;

function fitView() {
  if (!Doc || !viewCanvas) return;
  const vw = viewCanvas.width / viewDpr, vh = viewCanvas.height / viewDpr;
  const pad = 34;
  const k = Math.min((vw - pad) / Doc.width, (vh - pad) / Doc.height);
  View.zoom = Math.max(.02, Math.min(8, k));
  View.panX = 0; View.panY = 0; View.rot = 0;
  Bus.emit('view');
}
function setZoom(z, cx, cy) {
  if (!Doc) return;
  const old = View.zoom;
  z = Math.max(.02, Math.min(64, z));
  if (z === old) return;
  if (cx == null) { cx = viewCanvas.width / viewDpr / 2; cy = viewCanvas.height / viewDpr / 2; }
  /* keep doc point under (cx,cy) stable */
  const before = screenToDocRaw(cx, cy);
  View.zoom = z;
  const after = screenToDocRaw(cx, cy);
  View.panX += (after.x - before.x) * z * Math.cos(View.rot) - (after.y - before.y) * z * Math.sin(View.rot);
  View.panY += (after.x - before.x) * z * -Math.sin(View.rot) + (after.y - before.y) * z * Math.cos(View.rot);
  Bus.emit('view'); markDirty();
}
function docToScreen(x, y) {
  const vw = viewCanvas.width / viewDpr, vh = viewCanvas.height / viewDpr;
  const cx = vw / 2 + View.panX, cy = vh / 2 + View.panY;
  const dx = (x - Doc.width / 2) * View.zoom, dy = (y - Doc.height / 2) * View.zoom;
  const c = Math.cos(View.rot), s = Math.sin(View.rot);
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}
function screenToDocRaw(sx, sy) {
  const vw = viewCanvas.width / viewDpr, vh = viewCanvas.height / viewDpr;
  const cx = vw / 2 + View.panX, cy = vh / 2 + View.panY;
  const dx = sx - cx, dy = sy - cy;
  const c = Math.cos(-View.rot), s = Math.sin(-View.rot);
  const rx = dx * c - dy * s, ry = dx * s + dy * c;
  return { x: rx / View.zoom + Doc.width / 2, y: ry / View.zoom + Doc.height / 2 };
}
function screenToDoc(sx, sy) {
  const p = screenToDocRaw(sx, sy);
  return p;
}
function rotateView(dir) {
  View.rot += dir * Math.PI / 2;
  Bus.emit('view'); markDirty();
}

/* ============================================================
   RENDER DISPLAY
   ============================================================ */
let _rafPending = false;
function requestRender() {
  if (_rafPending) return;
  _rafPending = true;
  requestAnimationFrame(() => { _rafPending = false; renderView(); });
}
Bus.on('draw', requestRender);
Bus.on('view', requestRender);

function renderView() {
  if (!viewCtx) return;
  const g = viewCtx, W = viewCanvas.width, H = viewCanvas.height;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, W, H);
  if (!Doc) return;
  g.setTransform(viewDpr, 0, 0, viewDpr, 0, 0);
  const vw = W / viewDpr, vh = H / viewDpr;
  const cx = vw / 2 + View.panX, cy = vh / 2 + View.panY;
  g.save();
  g.translate(cx, cy); g.rotate(View.rot); g.scale(View.zoom, View.zoom);
  g.translate(-Doc.width / 2, -Doc.height / 2);
  /* drop shadow under doc */
  g.save();
  g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 26 / View.zoom; g.shadowOffsetY = 6 / View.zoom;
  g.fillStyle = '#000'; g.fillRect(0, 0, Doc.width, Doc.height);
  g.restore();
  /* checkerboard */
  if (Settings.showChecker) {
    const step = 12;
    g.fillStyle = '#333338'; g.fillRect(0, 0, Doc.width, Doc.height);
    g.fillStyle = '#3d3d43';
    for (let y = 0; y < Doc.height; y += step)
      for (let x = ((y / step) % 2) * step; x < Doc.width; x += step * 2)
        g.fillRect(x, y, step, step);
  }
  const comp = getComposite();
  if (comp) g.drawImage(comp, 0, 0);
  /* shape/text layer outlines when selected */
  const al = activeLayer();
  if (al && al.visible && (al.type === 'vector' || al.type === 'text')) {
    const b = al.type === 'vector' ? shapeBounds(al.shape) : textBounds(al.text);
    g.save();
    g.strokeStyle = 'rgba(80,150,255,.9)'; g.lineWidth = 1 / View.zoom;
    g.setLineDash([5 / View.zoom, 4 / View.zoom]);
    g.strokeRect(b.x - 3 / View.zoom, b.y - 3 / View.zoom, b.w + 6 / View.zoom, b.h + 6 / View.zoom);
    g.restore();
  }
  /* crop overlay handled by tool overlay fn */
  if (window.Tools && Tools.drawOverlay) Tools.drawOverlay(g);
  Sel.drawAnts(g);
  g.restore();
  /* screen-space overlays */
  if (window.Tools && Tools.drawScreenOverlay) Tools.drawScreenOverlay(g, viewDpr, vw, vh);
}

/* ============================================================
   PROJECT SERIALIZATION
   ============================================================ */
function canvasToDataURL(c, type = 'image/png', q) { return c.toDataURL(type, q); }
function dataURLToCanvas(url) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => { const c = makeCanvas(im.width, im.height); ctx2d(c).drawImage(im, 0, 0); res(c); };
    im.onerror = rej; im.src = url;
  });
}
async function docToJSON() {
  const layers = [];
  for (const l of Doc.layers) {
    const o = {
      name: l.name, type: l.type, x: l.x, y: l.y, visible: l.visible, locked: l.locked,
      opacity: l.opacity, blend: l.blend, clipped: l.clipped, groupId: l.groupId, layerId: l.layerId || null,
      effects: l.effects
    };
    if (l.type === 'raster') o.pixels = l.canvas.toDataURL('image/png');
    if (l.type === 'vector') o.shape = l.shape;
    if (l.type === 'text') o.text = l.text;
    if (l.graph) o.graph = JSON.parse(JSON.stringify(l.graph));
    if (l.blend) o.blend = JSON.parse(JSON.stringify(l.blend));
    if (l.mesh) o.mesh = JSON.parse(JSON.stringify(l.mesh));
    if (l.instances) o.instances = JSON.parse(JSON.stringify(l.instances));
    if (l.mask) o.mask = l.mask.canvas.toDataURL('image/png'), o.maskEnabled = l.mask.enabled;
    layers.push(o);
  }
  return {
    app: 'photo-art-studio', v: 2, w: Doc.width, h: Doc.height, name: Doc.name, groups: Doc.groups,
    layers, active: Doc.active, ts: Date.now(),
    artboards: Doc.artboards || null, activeAB: Doc.activeAB || 0,
    symbols: Doc.symbols || null, slices: Doc.slices || null,
    persp: Doc.persp || null
  };
}
async function docFromJSON(j) {
  if (!j || j.app !== 'photo-art-studio') throw new Error('Not a PHOTO ART STUDIO project');
  Doc = { width: j.w, height: j.h, name: j.name || 'Project', layers: [], groups: j.groups || {}, active: 0, _dirty: true, _comp: null };
  Doc.artboards = j.artboards || [{ id: 1, name: 'Artboard 1', x: 0, y: 0, w: j.w, h: j.h, bg: null }];
  Doc.activeAB = j.activeAB || 0;
  Doc.symbols = j.symbols || [];
  Doc.slices = j.slices || [];
  Doc.persp = j.persp || null;
  for (const L of j.layers) {
    let l;
    if (L.type === 'vector') l = createLayer({ name: L.name, type: 'vector', shape: L.shape });
    else if (L.type === 'text') l = createLayer({ name: L.name, type: 'text', text: L.text });
    else if (L.type === 'graph') l = createLayer({ name: L.name, type: 'graph', graph: L.graph });
    else if (L.type === 'blend') l = createLayer({ name: L.name, type: 'blend', blend: L.blend });
    else if (L.type === 'mesh') l = createLayer({ name: L.name, type: 'mesh', mesh: L.mesh });
    else if (L.type === 'symbols') l = createLayer({ name: L.name, type: 'symbols', instances: L.instances || [] });
    else {
      l = createLayer({ name: L.name, w: j.w, h: j.h });
      if (L.pixels) { const c = await dataURLToCanvas(L.pixels); l.ctx.drawImage(c, 0, 0); }
    }
    l.x = L.x; l.y = L.y; l.visible = L.visible; l.locked = L.locked;
    l.opacity = L.opacity; l.blend = L.blend; l.clipped = L.clipped; l.groupId = L.groupId; l.layerId = L.layerId || null;
    l.effects = L.effects || null;
    if (L.mask) {
      l.mask = { canvas: makeCanvas(j.w, j.h), enabled: L.maskEnabled !== false };
      const c = await dataURLToCanvas(L.mask); l.ctx && ctx2d(l.mask.canvas).drawImage(c, 0, 0);
    }
    l._pix = false; l._vdirty = true; l._fxdirty = true;
    Doc.layers.push(l);
  }
  Doc.active = Math.min(j.active || 0, Doc.layers.length - 1);
  History.reset();
  Sel.clear(true);
  Bus.emit('doc'); Bus.emit('layers'); markDirty();
  fitView();
}

/* ============================================================
   EXPORT
   ============================================================ */
function flattenCanvas(opts = {}) {
  const c = makeCanvas(Doc.width, Doc.height);
  const g = ctx2d(c);
  if (!opts.transparent) { g.fillStyle = opts.bg || '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
  const skip = Object.values(Doc.groups || {}).some(x => x.kind === 'layer' && x.print === false);
  if (skip) { EXPORT_MODE = true; Doc._dirty = true; }
  try { g.drawImage(getComposite(), 0, 0); } finally { if (skip) { EXPORT_MODE = false; Doc._dirty = true; } }
  if (opts.rect) {
    const r = opts.rect;
    const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y));
    const w = Math.min(Doc.width - x, Math.max(1, Math.round(r.w)));
    const h = Math.min(Doc.height - y, Math.max(1, Math.round(r.h)));
    const t = makeCanvas(w, h);
    ctx2d(t).drawImage(c, x, y, w, h, 0, 0, w, h);
    return t;
  }
  return c;
}
function exportBlob(type, quality, transparent, rect) {
  return new Promise((res, rej) => {
    const c = flattenCanvas({ transparent: transparent && type !== 'image/jpeg', rect });
    c.toBlob(b => b ? res(b) : rej(new Error('Export failed')), type, quality);
  });
}
/* Save a blob to disk — uses the Android bridge inside the app, <a download> on web */
async function downloadBlob(name, blob) {
  if (window.AndroidBridge && blob) {
    try {
      const dataUrl = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(fr.error || new Error('read failed'));
        fr.readAsDataURL(blob);
      });
      window.AndroidBridge.saveFile(name, blob.type || 'application/octet-stream', dataUrl);
      return true;
    } catch (e) {
      console.warn('Android bridge save failed, falling back to browser download', e);
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a);
  a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
  return true;
}

/* expose */
window.PAS = {
  Bus, Settings, Platform, saveSettings, Colors, History, Sel, View, Adjust, Filters, CUSTOM_SHAPES,
  get Doc() { return Doc; },
  set Doc(v) { Doc = v; },
  newDocument, createLayer, activeLayer, layerIndex, rasterize, markDirty, invalidateLayer, setFg, setBg, pushRecent,
  layerSource, drawShape, drawText, shapePath, shapeBounds, hasEffects, translateShape, scaleShape, hitShape,
  textBounds, translateText, textFontStr, textCharBoxes, layoutLines, applyTextCtx,
  getComposite, containerChain, pickColorAt, sampleLayerAt,
  applyPixelOp, floodFill, drawGradient, removeBackground, flipDocument,
  setPreviewMode, restoreLayerPixels, acquire, release, bezierSeg,
  cropDocument, resizeDocument, rotateDocument, flattenDocument, mergeDown, fillSelection,
  importImage, docToJSON, docFromJSON, flattenCanvas, exportBlob, downloadBlob,
  fitView, setZoom, docToScreen, screenToDoc, rotateView, requestRender, renderView,
  makeCanvas, ctx2d, clearCtx, rgbToHex, hexToRgb, normalizeHex,
  initCanvas(c) { viewCanvas = c; viewCtx = ctx2d(c); },
  resizeCanvas() {
    if (!viewCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    viewDpr = dpr;
    const r = viewCanvas.parentElement.getBoundingClientRect();
    viewCanvas.width = Math.max(1, Math.round(r.width * dpr));
    viewCanvas.height = Math.max(1, Math.round(r.height * dpr));
    requestRender();
  },
  get viewDpr() { return viewDpr; }
};
