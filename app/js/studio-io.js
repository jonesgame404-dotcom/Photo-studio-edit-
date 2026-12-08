/* ============================================================
   PHOTO ART STUDIO — studio-io.js
   SVG import (editable paths) · Image Trace · Place / Links · 
   Export for Screens & Print (batch, scales, DPI, bleed, crop marks,
   CMYK vector PDF, EPS, ZIP) · Templates · Document Setup · Version history
   ============================================================ */
const StudioIO = (() => {
  'use strict';
  const P = window.PAS, Bus = P.Bus, History = P.History, Settings = P.Settings;
  const V = () => window.VEC, U = () => window.UI, S = () => window.Studio;
  const doc = () => P.Doc;
  const toast = (m, k) => U() && U().toast(m, k);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n2 = v => Math.round(v * 100) / 100;
  const F = () => S().F;

  /* ============================================================
     SVG IMPORT — keeps curves as editable bezier anchors
     ============================================================ */
  const M = {
    mul: (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]],
    ap: (m, x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }),
    parse(str) {
      let m = [1, 0, 0, 1, 0, 0]; if (!str) return m;
      const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g; let r;
      while ((r = re.exec(str))) {
        const a = r[2].trim().split(/[\s,]+/).map(Number); let t;
        switch (r[1]) {
          case 'matrix': t = a; break;
          case 'translate': t = [1, 0, 0, 1, a[0] || 0, a[1] || 0]; break;
          case 'scale': t = [a[0], 0, 0, a.length > 1 ? a[1] : a[0], 0, 0]; break;
          case 'rotate': { const an = a[0] * Math.PI / 180, c = Math.cos(an), s = Math.sin(an); t = [c, s, -s, c, 0, 0]; if (a.length > 2) t = M.mul(M.mul([1, 0, 0, 1, a[1], a[2]], t), [1, 0, 0, 1, -a[1], -a[2]]); break; }
          case 'skewX': t = [1, 0, Math.tan(a[0] * Math.PI / 180), 1, 0, 0]; break;
          case 'skewY': t = [1, Math.tan(a[0] * Math.PI / 180), 0, 1, 0, 0]; break;
        }
        if (t) m = M.mul(m, t);
      }
      return m;
    }
  };
  /* path data → array of subpaths, each {anchors:[{x,y,ix,iy,ox,oy}], closed} (in local coords) */
  function parsePathD(d) {
    const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
    const subs = []; let cur = null, cmd = '', i = 0, x = 0, y = 0, sx = 0, sy = 0, px = null, py = null, lastC = '';
    const num = () => parseFloat(toks[i++]);
    const start = (nx, ny) => { cur = { anchors: [{ x: nx, y: ny, ix: 0, iy: 0, ox: 0, oy: 0 }], closed: false }; subs.push(cur); x = sx = nx; y = sy = ny; };
    const line = (nx, ny) => { if (!cur) start(x, y); cur.anchors.push({ x: nx, y: ny, ix: 0, iy: 0, ox: 0, oy: 0 }); x = nx; y = ny; };
    const cubic = (x1, y1, x2, y2, nx, ny) => { if (!cur) start(x, y); const a = cur.anchors[cur.anchors.length - 1]; a.ox = x1 - a.x; a.oy = y1 - a.y; cur.anchors.push({ x: nx, y: ny, ix: x2 - nx, iy: y2 - ny, ox: 0, oy: 0 }); px = x2; py = y2; x = nx; y = ny; };
    const quad = (qx, qy, nx, ny) => { cubic(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), nx + 2 / 3 * (qx - nx), ny + 2 / 3 * (qy - ny), nx, ny); px = qx; py = qy; };
    const arc = (rx, ry, rot, large, sweep, nx, ny) => {
      /* endpoint → centre parametrisation, then split into cubic segments */
      if (rx === 0 || ry === 0) { line(nx, ny); return; }
      const phi = rot * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
      const dx = (x - nx) / 2, dy = (y - ny) / 2, x1 = cp * dx + sp * dy, y1 = -sp * dx + cp * dy;
      rx = Math.abs(rx); ry = Math.abs(ry); const lam = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry); if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
      const sgn = large === sweep ? -1 : 1; const num_ = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1; const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
      const co = sgn * Math.sqrt(Math.max(0, num_ / den)); const cx1 = co * rx * y1 / ry, cy1 = -co * ry * x1 / rx;
      const cx = cp * cx1 - sp * cy1 + (x + nx) / 2, cy = sp * cx1 + cp * cy1 + (y + ny) / 2;
      const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
      const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry); let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
      if (!sweep && dt > 0) dt -= Math.PI * 2; if (sweep && dt < 0) dt += Math.PI * 2;
      const segs = Math.ceil(Math.abs(dt) / (Math.PI / 2)); const d = dt / segs;
      let t = t1;
      for (let k = 0; k < segs; k++) {
        const t2 = t + d, kap = 4 / 3 * Math.tan((t2 - t) / 4);
        const p0 = [Math.cos(t), Math.sin(t)], p3 = [Math.cos(t2), Math.sin(t2)];
        const p1 = [p0[0] - kap * p0[1], p0[1] + kap * p0[0]], p2 = [p3[0] + kap * p3[1], p3[1] - kap * p3[0]];
        const tr = (p) => ({ x: cp * rx * p[0] - sp * ry * p[1] + cx, y: sp * rx * p[0] + cp * ry * p[1] + cy });
        const a = tr(p1), b2 = tr(p2), c = tr(p3);
        cubic(a.x, a.y, b2.x, b2.y, c.x, c.y);
        t = t2;
      }
      x = nx; y = ny;
    };
    while (i < toks.length) {
      const tk = toks[i];
      if (/[a-zA-Z]/.test(tk)) { cmd = tk; i++; if (cmd === 'Z' || cmd === 'z') { if (cur) { cur.closed = true; x = sx; y = sy; } cur = null; lastC = cmd; continue; } }
      const rel = cmd === cmd.toLowerCase(); const C = cmd.toUpperCase();
      const rx0 = rel ? x : 0, ry0 = rel ? y : 0;
      switch (C) {
        case 'M': { const nx = num() + rx0, ny = num() + ry0; start(nx, ny); cmd = rel ? 'l' : 'L'; break; }
        case 'L': line(num() + rx0, num() + ry0); break;
        case 'H': line(num() + rx0, y); break;
        case 'V': line(x, num() + ry0); break;
        case 'C': cubic(num() + rx0, num() + ry0, num() + rx0, num() + ry0, num() + rx0, num() + ry0); break;
        case 'S': { const r1x = /[CS]/i.test(lastC) && px != null ? 2 * x - px : x, r1y = /[CS]/i.test(lastC) && py != null ? 2 * y - py : y; cubic(r1x, r1y, num() + rx0, num() + ry0, num() + rx0, num() + ry0); break; }
        case 'Q': quad(num() + rx0, num() + ry0, num() + rx0, num() + ry0); break;
        case 'T': { const qx = /[QT]/i.test(lastC) && px != null ? 2 * x - px : x, qy = /[QT]/i.test(lastC) && py != null ? 2 * y - py : y; quad(qx, qy, num() + rx0, num() + ry0); break; }
        case 'A': arc(num(), num(), num(), num(), num(), num() + rx0, num() + ry0); break;
        default: i++; break;
      }
      lastC = C; if (!/[CSQT]/.test(C)) { px = py = null; }
      if (isNaN(x) || isNaN(y)) break;
    }
    return subs.filter(s => s.anchors.length >= 2 || (s.anchors.length === 1 && false));
  }
  function cssColor(v, fallback) {
    if (!v || v === 'none' || v === 'transparent') return 'none';
    if (v.startsWith('url(')) return fallback || '#888888';
    if (v === 'currentColor') return '#000000';
    try { const c = P.makeCanvas(1, 1), g = P.ctx2d(c); g.fillStyle = '#000'; g.fillStyle = v; const out = g.fillStyle; if (typeof out === 'string' && out.startsWith('#')) return out; if (out.startsWith('rgba')) { const m = out.match(/[\d.]+/g); return P.rgbToHex(+m[0], +m[1], +m[2]); } return P.normalizeHex(out); } catch (e) { return fallback || '#000000'; }
  }
  function importSVG(text, name = 'SVG') {
    const dom = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = dom.querySelector('svg'); if (!root) throw new Error('Not an SVG file');
    const pe = dom.querySelector('parsererror'); if (pe) throw new Error('SVG parse error');
    /* class → style map from <style> blocks (simple selectors) */
    const classes = {};
    dom.querySelectorAll('style').forEach(st => { const re = /([^{}]+)\{([^}]*)\}/g; let r; while ((r = re.exec(st.textContent))) { r[1].split(',').forEach(sel => { sel = sel.trim(); if (sel.startsWith('.')) classes[sel.slice(1)] = (classes[sel.slice(1)] || '') + ';' + r[2]; }); } });
    const gradients = {};
    dom.querySelectorAll('linearGradient, radialGradient').forEach(g => { const stops = [...g.querySelectorAll('stop')].map(s => ({ o: parseFloat(s.getAttribute('offset') || 0) / (String(s.getAttribute('offset') || '').includes('%') ? 100 : 1), c: cssColor(s.getAttribute('stop-color') || (s.getAttribute('style') || '').match(/stop-color:\s*([^;]+)/)?.[1] || '#000'), a: parseFloat(s.getAttribute('stop-opacity') ?? 1) })); gradients[g.id] = { kind: g.tagName === 'linearGradient' ? 'linear' : 'radial', stops, x1: g.getAttribute('x1'), y1: g.getAttribute('y1'), x2: g.getAttribute('x2'), y2: g.getAttribute('y2'), href: g.getAttribute('href') || g.getAttribute('xlink:href') }; });
    Object.values(gradients).forEach(g => { if (!g.stops.length && g.href && gradients[g.href.slice(1)]) g.stops = gradients[g.href.slice(1)].stops; });
    const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    let W = parseFloat(root.getAttribute('width')) || (vb.length === 4 ? vb[2] : 800), Hh = parseFloat(root.getAttribute('height')) || (vb.length === 4 ? vb[3] : 600);
    if (/[a-z%]/i.test(root.getAttribute('width') || '') && !/px/.test(root.getAttribute('width'))) { if (vb.length === 4) { W = vb[2]; Hh = vb[3]; } }
    let base = [1, 0, 0, 1, 0, 0];
    if (vb.length === 4) { const s = Math.min(W / vb[2], Hh / vb[3]); base = [s, 0, 0, s, -vb[0] * s, -vb[1] * s]; }
    const newDoc = !doc();
    if (newDoc) P.newDocument(Math.max(16, Math.round(W)), Math.max(16, Math.round(Hh)), { name: name.replace(/\.svg$/i, ''), transparent: true });
    const D = doc();
    const made = [];
    const styleOf = (el, inh) => {
      const st = Object.assign({}, inh);
      const attrs = ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'stroke-dasharray', 'display', 'visibility', 'font-style'];
      const cls = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean).map(c => classes[c] || '').join(';');
      const inline = cls + ';' + (el.getAttribute('style') || '');
      attrs.forEach(a => { if (el.hasAttribute(a)) st[a] = el.getAttribute(a); });
      inline.split(';').forEach(kv => { const [k, v] = kv.split(':').map(s => s && s.trim()); if (k && v && attrs.includes(k)) st[k] = v; });
      return st;
    };
    const fillOf = (st, id) => {
      const f = st.fill === undefined ? '#000000' : st.fill;
      if (typeof f === 'string' && f.startsWith('url(')) { const g = gradients[f.replace(/url\(["']?#?([^"')]+)["']?\)/, '$1')]; if (g && g.stops.length) return { type: g.kind, angle: 0, stops: g.stops.map(s => ({ pos: s.o, color: s.c })) }; return '#888888'; }
      return cssColor(f);
    };
    const groupStack = [];
    const walk = (el, ctm, inh) => {
      const tag = el.tagName; if (!tag) return;
      const st = styleOf(el, inh);
      if (st.display === 'none' || st.visibility === 'hidden') return;
      const m = M.mul(ctm, M.parse(el.getAttribute('transform')));
      if (tag === 'defs' || tag === 'style' || tag === 'clipPath' || tag === 'mask' || tag === 'metadata' || tag === 'title' || tag === 'desc' || tag === 'linearGradient' || tag === 'radialGradient' || tag === 'symbol' || tag === 'pattern' || tag === 'filter') return;
      if (tag === 'g' || tag === 'svg' || tag === 'a' || tag === 'switch') {
        let gid = null;
        if (tag === 'g' && el.children.length > 1) { gid = 'g' + Math.random().toString(36).slice(2, 8); D.groups = D.groups || {}; D.groups[gid] = { id: gid, name: el.getAttribute('id') || 'Group' }; groupStack.push(gid); }
        [...el.children].forEach(ch => walk(ch, m, st));
        if (gid) groupStack.pop();
        return;
      }
      if (tag === 'use') { const ref = (el.getAttribute('href') || el.getAttribute('xlink:href') || '').slice(1); const t = dom.getElementById(ref); if (t) { const m2 = M.mul(m, [1, 0, 0, 1, parseFloat(el.getAttribute('x') || 0), parseFloat(el.getAttribute('y') || 0)]); if (t.tagName === 'symbol') [...t.children].forEach(ch => walk(ch, m2, st)); else walk(t, m2, st); } return; }
      const op = parseFloat(st.opacity ?? 1);
      const sw = parseFloat(st['stroke-width'] ?? 1) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      const stroke = st.stroke ? cssColor(st.stroke) : 'none';
      const style = { fill: fillOf(st), stroke, strokeWidth: stroke === 'none' ? 0 : sw };
      if (st['stroke-dasharray'] && st['stroke-dasharray'] !== 'none') style.dash = st['stroke-dasharray'].split(/[\s,]+/).map(Number).filter(n => !isNaN(n));
      const pushLayer = (shape, nm) => { if (!shape) return; const l = P.createLayer({ type: 'vector', name: el.getAttribute('id') || nm, shape }); l.opacity = isNaN(op) ? 1 : Math.max(0, Math.min(1, op)); if (groupStack.length) l.groupId = groupStack[groupStack.length - 1]; D.layers.push(l); made.push(l); };
      const subsToShape = (subs) => {
        const tr = subs.map(s => ({ closed: s.closed, anchors: s.anchors.map(a => { const p = M.ap(m, a.x, a.y), o = M.ap(m, a.x + a.ox, a.y + a.oy), q = M.ap(m, a.x + a.ix, a.y + a.iy); return { x: p.x, y: p.y, ox: o.x - p.x, oy: o.y - p.y, ix: q.x - p.x, iy: q.y - p.y, smooth: !!(a.ox || a.oy || a.ix || a.iy) }; }) }));
        if (!tr.length) return null;
        const main = tr[0];
        const sh = { kind: 'path', anchors: main.anchors, closed: main.closed || (style.fill !== 'none' && tr.length > 1), ...style };
        if (tr.length > 1) { sh.subs = tr.slice(1).map(s => s.anchors); sh.compound = true; if (style.fill !== 'none') sh.closed = true; }
        return sh;
      };
      const g = a => parseFloat(el.getAttribute(a) || 0);
      switch (tag) {
        case 'path': pushLayer(subsToShape(parsePathD(el.getAttribute('d') || '')), 'Path'); break;
        case 'rect': { const x = g('x'), y = g('y'), w = g('width'), h = g('height'), rx = g('rx') || g('ry'); const subs = rx > 0 ? parsePathD(`M${x + rx},${y}H${x + w - rx}A${rx},${rx} 0 0 1 ${x + w},${y + rx}V${y + h - rx}A${rx},${rx} 0 0 1 ${x + w - rx},${y + h}H${x + rx}A${rx},${rx} 0 0 1 ${x},${y + h - rx}V${y + rx}A${rx},${rx} 0 0 1 ${x + rx},${y}Z`) : parsePathD(`M${x},${y}H${x + w}V${y + h}H${x}Z`); pushLayer(subsToShape(subs), 'Rectangle'); break; }
        case 'circle': case 'ellipse': { const cx = g('cx'), cy = g('cy'), rx = tag === 'circle' ? g('r') : g('rx'), ry = tag === 'circle' ? g('r') : g('ry'); const subs = parsePathD(`M${cx + rx},${cy}A${rx},${ry} 0 1 1 ${cx - rx},${cy}A${rx},${ry} 0 1 1 ${cx + rx},${cy}Z`); pushLayer(subsToShape(subs), tag === 'circle' ? 'Circle' : 'Ellipse'); break; }
        case 'line': { const subs = parsePathD(`M${g('x1')},${g('y1')}L${g('x2')},${g('y2')}`); const sh = subsToShape(subs); if (sh) { sh.closed = false; sh.fill = 'none'; if (!sh.strokeWidth) { sh.stroke = '#000'; sh.strokeWidth = 1; } } pushLayer(sh, 'Line'); break; }
        case 'polyline': case 'polygon': { const pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number); let d = ''; for (let k = 0; k + 1 < pts.length; k += 2) d += (k ? 'L' : 'M') + pts[k] + ',' + pts[k + 1]; if (tag === 'polygon') d += 'Z'; const sh = subsToShape(parsePathD(d)); if (sh && tag === 'polyline') { sh.closed = false; if (st.fill === undefined) sh.fill = 'none'; } pushLayer(sh, tag === 'polygon' ? 'Polygon' : 'Polyline'); break; }
        case 'text': {
          const content = [...el.querySelectorAll('tspan')].length ? [...el.querySelectorAll('tspan')].map(t => t.textContent).join('\n') : el.textContent.trim();
          if (!content) break;
          const pt = M.ap(m, g('x'), g('y')); const sc = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
          const anchor = st['text-anchor'] === 'middle' ? 'center' : st['text-anchor'] === 'end' ? 'right' : 'left';
          const t = { content, x: pt.x, y: pt.y, size: Math.max(4, parseFloat(st['font-size'] || 16) * sc), font: (st['font-family'] || 'Arial').split(',')[0].replace(/['"]/g, '').trim(), weight: /bold|[6-9]00/.test(st['font-weight'] || '') ? 700 : 400, italic: st['font-style'] === 'italic', color: style.fill === 'none' ? '#000000' : (typeof style.fill === 'string' ? style.fill : '#000000'), align: anchor, lh: 1 };
          const rot = Math.atan2(m[1], m[0]); if (Math.abs(rot) > 1e-4) t.rot = rot;
          const l = P.createLayer({ type: 'text', name: content.slice(0, 20), text: t }); l.opacity = isNaN(op) ? 1 : op; if (groupStack.length) l.groupId = groupStack[groupStack.length - 1]; D.layers.push(l); made.push(l); break;
        }
        case 'image': {
          const href = el.getAttribute('href') || el.getAttribute('xlink:href'); if (!href) break;
          const x = g('x'), y = g('y'), w = g('width'), h = g('height');
          const im = new Image(); im.onload = () => { const l = P.createLayer({ name: 'Image', w: D.width, h: D.height }); const gg = l.ctx; gg.save(); gg.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]); gg.drawImage(im, x, y, w || im.width, h || im.height); gg.restore(); D.layers.push(l); P.invalidateLayer(l); History.pushFull('SVG image'); P.markDirty(); U().renderLayers(); }; im.src = href; break;
        }
        default: break;
      }
    };
    walk(root, M.mul(base, [1, 0, 0, 1, 0, 0]), {});
    if (!made.length) throw new Error('No drawable content found in the SVG');
    D.active = D.layers.length - 1; D.selIds = made.map(l => l.id);
    made.forEach(l => P.invalidateLayer(l));
    History.pushFull('Import SVG'); P.markDirty(); Bus.emit('doc'); S().refresh();
    toast(`Imported ${made.length} editable object${made.length > 1 ? 's' : ''} from ${name}`, 'ok');
    return made;
  }

  /* ============================================================
     IMAGE TRACE — raster → editable vector layers
     ============================================================ */
  function quantize(data, w, h, k, ignoreWhite) {
    /* median-cut palette on a subsample */
    const px = [];
    const step = Math.max(1, Math.floor((w * h) / 20000));
    for (let i = 0; i < w * h; i += step) { const a = data[i * 4 + 3]; if (a < 128) continue; const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]; if (ignoreWhite && r > 245 && g > 245 && b > 245) continue; px.push([r, g, b]); }
    if (!px.length) return [[128, 128, 128]];
    let boxes = [px];
    while (boxes.length < k) {
      boxes.sort((a, b) => b.length - a.length);
      const box = boxes.shift(); if (box.length < 2) { boxes.push(box); break; }
      let best = 0, bi = 0;
      for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; box.forEach(p => { lo = Math.min(lo, p[c]); hi = Math.max(hi, p[c]); }); if (hi - lo > best) { best = hi - lo; bi = c; } }
      box.sort((a, b) => a[bi] - b[bi]);
      const mid = box.length >> 1; boxes.push(box.slice(0, mid), box.slice(mid));
    }
    return boxes.map(b => { const s = [0, 0, 0]; b.forEach(p => { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }); return s.map(v => Math.round(v / b.length)); });
  }
  function traceImage(canvas, o) {
    const w = canvas.width, h = canvas.height;
    const g = P.ctx2d(canvas); const img = g.getImageData(0, 0, w, h), d = img.data;
    const minArea = Math.max(1, o.minArea || 4);
    const layersOut = [];
    const maskFor = (pred, fill, name) => {
      const m = new ImageData(w, h); let n = 0;
      for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] >= 128 && pred(i)) { m.data[i * 4 + 3] = 255; m.data[i * 4] = m.data[i * 4 + 1] = m.data[i * 4 + 2] = 255; n++; }
      if (n < minArea) return;
      let loops = V().traceMask(m, o.tol || 1.5).filter(lp => lp.length >= 3);
      loops = loops.filter(lp => Math.abs(polyArea(lp)) >= minArea);
      if (!loops.length) return;
      const sh = V().loopsToShape(loops, { fill, stroke: 'none', strokeWidth: 0 });
      if (sh) layersOut.push({ sh, name });
    };
    const lum = i => d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114;
    if (o.mode === 'bw') { const th = o.threshold ?? 128; maskFor(i => lum(i) < th, o.color || '#000000', 'Black'); }
    else if (o.mode === 'gray') {
      const n = Math.max(2, o.levels || 4);
      for (let k = 0; k < n; k++) { const lo = k * 256 / n, hi = (k + 1) * 256 / n; if (o.ignoreWhite && k === n - 1) continue; const v = Math.round((lo + hi) / 2); maskFor(i => { const L = lum(i); return L >= lo && L < hi; }, P.rgbToHex(v, v, v), `Gray ${k + 1}`); }
    } else {
      const pal = quantize(d, w, h, Math.max(2, o.colors || 6), o.ignoreWhite);
      const idx = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) { let bi = 0, bd = 1e9; const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2]; for (let k = 0; k < pal.length; k++) { const dd = (r - pal[k][0]) ** 2 + (gg - pal[k][1]) ** 2 + (b - pal[k][2]) ** 2; if (dd < bd) { bd = dd; bi = k; } } idx[i] = bi; }
      /* darkest first → stacks like a print */
      const order = pal.map((c, k) => k).sort((a, b) => (pal[b][0] + pal[b][1] + pal[b][2]) - (pal[a][0] + pal[a][1] + pal[a][2]));
      order.forEach(k => { const c = pal[k]; if (o.ignoreWhite && c[0] > 245 && c[1] > 245 && c[2] > 245) return; maskFor(i => idx[i] === k, P.rgbToHex(c[0], c[1], c[2]), `Colour ${k + 1}`); });
    }
    return layersOut;
  }
  function polyArea(p) { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const q = p[(i + 1) % n]; a += p[i].x * q.y - q.x * p[i].y; } return a / 2; }
  const TRACE_PRESETS = { 'High fidelity photo': { mode: 'color', colors: 16, tol: 1, minArea: 6 }, 'Low fidelity photo': { mode: 'color', colors: 6, tol: 2, minArea: 12 }, '3 colours': { mode: 'color', colors: 3, tol: 2, minArea: 10 }, '6 colours': { mode: 'color', colors: 6, tol: 1.5, minArea: 8 }, 'Shades of gray': { mode: 'gray', levels: 5, tol: 1.5, minArea: 8 }, 'Black and white logo': { mode: 'bw', threshold: 128, tol: 1.2, minArea: 4, ignoreWhite: true }, 'Sketched art': { mode: 'bw', threshold: 90, tol: .8, minArea: 2, ignoreWhite: true }, 'Silhouettes': { mode: 'bw', threshold: 200, tol: 2, minArea: 20, ignoreWhite: true }, 'Line art': { mode: 'bw', threshold: 60, tol: .8, minArea: 2, ignoreWhite: true } };
  function imageTraceDialog() {
    const l = P.activeLayer();
    if (!l || l.type !== 'raster') { toast('Select a pixel (image) layer to trace', 'err'); return; }
    const o = { mode: 'color', colors: 6, levels: 4, threshold: 128, tol: 1.5, minArea: 8, ignoreWhite: true, keep: false };
    let preview = [], gid = null;
    const clearPreview = () => { if (preview.length) { const ids = new Set(preview.map(x => x.id)); doc().layers = doc().layers.filter(x => !ids.has(x.id)); preview = []; } if (gid && doc().groups) delete doc().groups[gid]; gid = null; };
    const run = () => {
      clearPreview();
      /* work on a bounded copy (≤ 1.2 MP) for speed */
      const bb = V().alphaBBox ? V().alphaBBox(l.canvas) : null;
      const src = l.canvas; const sc = Math.min(1, Math.sqrt(1.2e6 / (src.width * src.height)));
      const c = P.makeCanvas(Math.max(2, Math.round(src.width * sc)), Math.max(2, Math.round(src.height * sc))); P.ctx2d(c).drawImage(src, 0, 0, c.width, c.height);
      const out = traceImage(c, o);
      gid = 'tr' + Math.random().toString(36).slice(2, 7); doc().groups = doc().groups || {}; doc().groups[gid] = { id: gid, name: 'Image Trace' };
      const i0 = P.layerIndex(l.id);
      out.forEach((r, k) => {
        if (sc !== 1 || l.x || l.y) V().transformShape(r.sh, [1 / sc, 0, 0, 1 / sc, l.x, l.y]);
        const nl = P.createLayer({ type: 'vector', name: r.name, shape: r.sh }); nl.groupId = gid;
        doc().layers.splice(i0 + 1 + k, 0, nl); preview.push(nl);
      });
      P.markDirty(); U().renderLayers(); U().updateStatus && U().updateStatus();
      const anchors = preview.reduce((s, x) => s + x.shape.anchors.length + (x.shape.subs || []).reduce((a, b) => a + b.length, 0), 0);
      const info = document.querySelector('#tr-info'); if (info) info.textContent = `${preview.length} path layer(s) · ${anchors} anchors`;
    };
    U().openDialog({
      title: 'Image Trace', cls: 'narrow',
      body(b) {
        const f = F();
        b.appendChild(f.select('Preset', '', [['', 'Custom'], ...Object.keys(TRACE_PRESETS).map(k => [k, k])], v => { if (TRACE_PRESETS[v]) { Object.assign(o, TRACE_PRESETS[v]); rebuild(); run(); } }));
        const box = document.createElement('div'); b.appendChild(box);
        const rebuild = () => {
          box.innerHTML = '';
          box.appendChild(f.select('Mode', o.mode, [['color', 'Colour'], ['gray', 'Grayscale'], ['bw', 'Black & White']], v => { o.mode = v; rebuild(); run(); }));
          if (o.mode === 'color') box.appendChild(f.range('Colours', o.colors, 2, 30, (v, done) => { o.colors = v; if (done) run(); }));
          if (o.mode === 'gray') box.appendChild(f.range('Grays', o.levels, 2, 12, (v, done) => { o.levels = v; if (done) run(); }));
          if (o.mode === 'bw') box.appendChild(f.range('Threshold', o.threshold, 1, 255, (v, done) => { o.threshold = v; if (done) run(); }));
          box.appendChild(f.range('Path smoothing', o.tol, .5, 5, (v, done) => { o.tol = v; if (done) run(); }, { step: .1 }));
          box.appendChild(f.range('Ignore specks smaller than', o.minArea, 1, 200, (v, done) => { o.minArea = v; if (done) run(); }, { unit: ' px²' }));
          box.appendChild(f.check('Ignore white', o.ignoreWhite, v => { o.ignoreWhite = v; run(); }));
          box.appendChild(f.check('Keep original image layer', o.keep, v => o.keep = v));
        };
        rebuild();
        const info = document.createElement('p'); info.className = 'hint'; info.id = 'tr-info'; b.appendChild(info);
        b.appendChild(f.hint('Each colour becomes its own editable path layer in a group. Use Expand / Pathfinder afterwards to refine.'));
        setTimeout(run, 20);
      },
      buttons: [{ label: 'Cancel', cancel: true, onClick: c => { clearPreview(); P.markDirty(); U().renderLayers(); c(); } },
      { label: 'Trace', primary: true, onClick: c => { if (!preview.length) { toast('Nothing traced — adjust the settings', 'err'); return; } if (!o.keep) { doc().layers.splice(P.layerIndex(l.id), 1); } doc().active = P.layerIndex(preview[preview.length - 1].id); doc().selIds = preview.map(x => x.id); preview = []; History.pushFull('Image Trace'); P.markDirty(); S().refresh(); c(); toast('Traced to vector', 'ok'); } }]
    });
  }

  /* ============================================================
     PLACE · LINKS
     ============================================================ */
  async function placeFile(file, mode = 'embed') {
    if (!file) return;
    const name = file.name;
    if (/\.svg$/i.test(name) || file.type === 'image/svg+xml') { importSVG(await file.text(), name); return; }
    if (/\.pdf$/i.test(name)) { toast('PDF placing needs the PDF renderer — export/import SVG for vector PDF content', 'err'); return; }
    if (!file.type.startsWith('image/')) { toast('Unsupported file type', 'err'); return; }
    const bmp = await createImageBitmap(file);
    if (!doc()) { P.importImage(bmp, name); doc().layers[0].link = { name, size: file.size, type: file.type, embedded: true, ts: Date.now() }; return; }
    const D = doc();
    const l = P.createLayer({ name: name.replace(/\.[^.]+$/, ''), w: D.width, h: D.height });
    const k = Math.min(1, D.width / bmp.width, D.height / bmp.height);
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    l.ctx.imageSmoothingQuality = 'high'; l.ctx.drawImage(bmp, Math.round((D.width - w) / 2), Math.round((D.height - h) / 2), w, h);
    l.link = { name, size: file.size, type: file.type, embedded: mode === 'embed', ts: Date.now(), w: bmp.width, h: bmp.height, placedW: w, placedH: h };
    D.layers.splice(D.active + 1, 0, l); D.active = D.active + 1;
    P.invalidateLayer(l); History.pushFull('Place ' + name); P.markDirty(); S().refresh();
    toast(`Placed ${name}${k < 1 ? ` (scaled to ${Math.round(k * 100)}%)` : ''}`, 'ok');
  }
  function pickFile(accept, cb) { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => cb(i.files[0]); i.click(); }
  function relink(l) {
    pickFile('image/*', async f => {
      if (!f) return; const bmp = await createImageBitmap(f);
      const bb = V().alphaBBox ? V().alphaBBox(l.canvas) : null;
      const g = l.ctx; g.clearRect(0, 0, l.canvas.width, l.canvas.height);
      if (bb && bb.w > 0) g.drawImage(bmp, bb.x, bb.y, bb.w, bb.h); else g.drawImage(bmp, 0, 0);
      l.link = Object.assign(l.link || {}, { name: f.name, size: f.size, type: f.type, embedded: true, missing: false, ts: Date.now(), w: bmp.width, h: bmp.height });
      P.invalidateLayer(l); History.pushFull('Relink'); P.markDirty(); S().refresh(); toast('Relinked to ' + f.name, 'ok');
    });
  }
  function renderLinks(body) {
    const f = F(); const imgs = doc() ? doc().layers.filter(l => l.type === 'raster') : [];
    body.appendChild(f.row(f.btn('Place…', () => pickFile('image/*,.svg', fl => placeFile(fl, 'embed')), 'mini'), f.btn('Place as link…', () => pickFile('image/*', fl => placeFile(fl, 'link')), 'mini')));
    if (!imgs.length) { body.appendChild(f.hint('No image layers. Place an image to see it here.')); return; }
    imgs.slice().reverse().forEach(l => {
      const r = document.createElement('div'); r.className = 'link-row' + (l.link && l.link.missing ? ' missing' : '');
      const lk = l.link || {};
      r.innerHTML = `<div class="link-main"><b>${esc(l.name)}</b><span class="hint">${esc(lk.name || 'embedded pixels')}${lk.w ? ` · ${lk.w}×${lk.h}` : ''}${lk.size ? ` · ${(lk.size / 1024).toFixed(0)} KB` : ''} · ${lk.missing ? '<span style="color:#ff8a8e">MISSING</span>' : lk.embedded === false ? 'linked' : 'embedded'}</span></div>`;
      r.appendChild(f.row(f.btn('Relink', () => relink(l), 'mini'), f.btn('Replace', () => relink(l), 'mini'), f.btn(lk.embedded === false ? 'Embed' : 'Go to', () => { if (lk.embedded === false) { lk.embedded = true; History.pushFull('Embed'); S().refresh(); } else { doc().active = P.layerIndex(l.id); S().setSel([l.id], l.id); } }, 'mini')));
      body.appendChild(r);
    });
    body.appendChild(f.hint('Linked images are saved as references only in project files (smaller files); re-link them when a project reports a missing file.'));
  }

  /* ============================================================
     EXPORT: PNG DPI (pHYs) · ZIP · vector/CMYK PDF · EPS · batch
     ============================================================ */
  const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8, start = 0, end = u8.length) { let c = 0xFFFFFFFF; for (let i = start; i < end; i++) c = crcTable[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  async function pngWithDpi(blob, dpi) {
    const u8 = new Uint8Array(await blob.arrayBuffer());
    const ppm = Math.round(dpi / 0.0254);
    const chunk = new Uint8Array(21); const dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1; dv.setUint32(17, crc32(chunk, 4, 17));
    /* insert after IHDR (8 sig + 25 IHDR) */
    const out = new Uint8Array(u8.length + 21); out.set(u8.subarray(0, 33), 0); out.set(chunk, 33); out.set(u8.subarray(33), 54);
    return new Blob([out], { type: 'image/png' });
  }
  async function makeZip(files) {
    /* files: [{name, blob}] — STORE method */
    const enc = new TextEncoder(); const parts = []; const central = []; let off = 0;
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer()); const nm = enc.encode(f.name); const crc = crc32(data);
      const lh = new Uint8Array(30 + nm.length); const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true); dv.setUint16(8, 0, true); dv.setUint16(10, 0, true); dv.setUint16(12, 0x21, true); dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true); dv.setUint16(26, nm.length, true); dv.setUint16(28, 0, true); lh.set(nm, 30);
      const ch = new Uint8Array(46 + nm.length); const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0x21, true); cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, nm.length, true); cv.setUint32(42, off, true); ch.set(nm, 46);
      parts.push(lh, data); central.push(ch); off += lh.length + data.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new Uint8Array(22); const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, cdSize, true); ev.setUint32(16, off, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }
  async function flate(u8) { const cs = new CompressionStream('deflate'); const buf = await new Response(new Blob([u8]).stream().pipeThrough(cs)).arrayBuffer(); return new Uint8Array(buf); }
  const hexRgb = h => { const c = P.hexToRgb(P.normalizeHex(h)); return [c.r / 255, c.g / 255, c.b / 255]; };
  const rgb2cmyk = ([r, g, b]) => { const k = 1 - Math.max(r, g, b); if (k >= 1) return [0, 0, 0, 1]; return [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k]; };
  const colorOp = (hex, cmyk, fill) => { const rgb = hexRgb(hex); if (cmyk) { const c = rgb2cmyk(rgb); return `${c.map(n2).join(' ')} ${fill ? 'k' : 'K'}`; } return `${rgb.map(n2).join(' ')} ${fill ? 'rg' : 'RG'}`; };
  /* pieces of a layer as PDF/EPS path ops (y flipped later via CTM) */
  function layerPaths(l) {
    const out = [];
    const emit = (sh, extra = {}) => {
      const loops = V().flattenLoops(sh, .8); if (!loops.length) return;
      const ops = loops.map(lp => lp.map((p, i) => `${n2(p.x)} ${n2(p.y)} ${i ? 'l' : 'm'}`).join('\n') + '\nh').join('\n');
      out.push({ ops, fill: typeof sh.fill === 'string' ? sh.fill : null, gradient: typeof sh.fill === 'object' ? sh.fill : null, stroke: sh.stroke && sh.stroke !== 'none' && sh.strokeWidth > 0 ? sh.stroke : null, sw: sh.strokeWidth || 0, open: sh.kind === 'line' || (sh.kind === 'path' && !sh.closed), ...extra });
    };
    if (l.type === 'vector' && l.shape) {
      const sh = l.shape;
      const geom = sh.live && S().liveLoops ? { ...sh, kind: 'path', anchors: V().polyToAnchors(S().liveLoops(sh)[0], true), subs: S().liveLoops(sh).slice(1).map(p => V().polyToAnchors(p, true)), live: undefined } : sh;
      (sh.fills || []).forEach(f => emit({ ...geom, fill: f.color, stroke: 'none' }, { alpha: f.opacity }));
      emit(geom);
      (sh.strokes || []).forEach(st => emit({ ...geom, fill: 'none', stroke: st.color, strokeWidth: st.width }, { alpha: st.opacity }));
    } else if (l.type === 'text' && l.text) { const sh = V().textToShape(l.text); if (sh) emit(sh); }
    return out;
  }
  async function exportPDF(o) {
    /* o: {rect, cmyk, bleed(px), marks, vector:true, dpi} */
    const D = doc(); const r = o.rect || { x: 0, y: 0, w: D.width, h: D.height };
    const bleed = o.bleed || 0, mk = o.marks ? 30 : 0;
    const pageW = r.w + bleed * 2 + mk * 2, pageH = r.h + bleed * 2 + mk * 2;
    const scale = 72 / (o.dpi || 96);   /* doc px → pt */
    const objs = []; const addObj = (body, stream) => { objs.push({ body, stream }); return objs.length; };
    const xobjs = []; const gs = new Map(); const gsName = a => { const k = n2(a); if (!gs.has(k)) gs.set(k, 'GS' + gs.size); return gs.get(k); };
    let content = '';
    content += `q\n${n2(scale)} 0 0 ${n2(-scale)} ${n2(mk * scale)} ${n2(pageH * scale - mk * scale)} cm\n`;   /* flip y: doc space with origin top-left of bleed box */
    content += `${n2(bleed - r.x)} ${n2(bleed - r.y)} 0 0 cm\n`.replace(/^([-\d.]+) ([-\d.]+) 0 0 cm/, '1 0 0 1 $1 $2 cm');
    /* clip to bleed box */
    content += `${n2(r.x - bleed)} ${n2(r.y - bleed)} ${n2(r.w + bleed * 2)} ${n2(r.h + bleed * 2)} re W n\n`;
    const imageObj = async (canvas, x, y, w, h) => {
      const img = P.ctx2d(canvas).getImageData(0, 0, canvas.width, canvas.height); const n = canvas.width * canvas.height;
      const comps = o.cmyk ? 4 : 3; const px = new Uint8Array(n * comps), al = new Uint8Array(n); let hasAlpha = false;
      for (let i = 0; i < n; i++) { const R = img.data[i * 4], G = img.data[i * 4 + 1], Bb = img.data[i * 4 + 2]; al[i] = img.data[i * 4 + 3]; if (al[i] < 255) hasAlpha = true; if (o.cmyk) { const c = rgb2cmyk([R / 255, G / 255, Bb / 255]); px[i * 4] = c[0] * 255; px[i * 4 + 1] = c[1] * 255; px[i * 4 + 2] = c[2] * 255; px[i * 4 + 3] = c[3] * 255; } else { px[i * 3] = R; px[i * 3 + 1] = G; px[i * 3 + 2] = Bb; } }
      const [pc, ac] = await Promise.all([flate(px), hasAlpha ? flate(al) : null]);
      let sm = null; if (ac) sm = addObj(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${ac.length} >>`, ac);
      const id = addObj(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /${o.cmyk ? 'DeviceCMYK' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /FlateDecode /Length ${pc.length}${sm ? ` /SMask ${sm} 0 R` : ''} >>`, pc);
      const nm = 'Im' + (xobjs.length + 1); xobjs.push([nm, id]);
      return `q ${n2(w)} 0 0 ${n2(-h)} ${n2(x)} ${n2(y + h)} cm /${nm} Do Q\n`;
    };
    for (const l of D.layers) {
      if (!l.visible || l.opacity <= 0) continue;
      const b = S().B(l); if (!b || b.x > r.x + r.w + bleed || b.y > r.y + r.h + bleed || b.x + b.w < r.x - bleed || b.y + b.h < r.y - bleed) continue;
      const alphaOp = l.opacity < 1 ? `/${gsName(l.opacity)} gs ` : '';
      const simpleVector = o.vector && (l.type === 'vector' || l.type === 'text') && !P.hasEffects(l) && !l.mask && !l.clipped && !(l.type === 'vector' && (typeof l.shape.fill === 'object' || l.shape.kind === 'flare' || (l.shape.anchors && l.shape.anchors.some(a => a.w != null))));
      if (simpleVector) {
        const parts = layerPaths(l);
        content += `q ${alphaOp}\n`;
        parts.forEach(pp => {
          const a2 = pp.alpha != null && pp.alpha < 1 ? `/${gsName(pp.alpha * l.opacity)} gs ` : '';
          content += `q ${a2}${pp.ops}\n`;
          const doFill = pp.fill && pp.fill !== 'none' && !pp.open, doStroke = !!pp.stroke;
          if (doFill) content += colorOp(pp.fill, o.cmyk, true) + '\n'; if (doStroke) content += colorOp(pp.stroke, o.cmyk, false) + ` ${n2(pp.sw)} w 1 J 1 j\n`;
          content += (doFill && doStroke ? 'B' : doFill ? 'f' : doStroke ? 'S' : 'n') + ' Q\n';
        });
        content += 'Q\n';
      } else {
        /* raster fallback: this layer with its effects, cropped to the export box */
        const src = P.makeCanvas(D.width, D.height); const g = P.ctx2d(src);
        const vis = D.layers.map(x => x.visible); D.layers.forEach(x => x.visible = x === l); P.markDirty(); g.drawImage(P.getComposite(), 0, 0); D.layers.forEach((x, i) => x.visible = vis[i]); P.markDirty();
        const bb = V().alphaBBox(src); if (!bb || bb.w <= 0) continue;
        const c = P.makeCanvas(bb.w, bb.h); P.ctx2d(c).drawImage(src, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
        content += `q ${alphaOp}` + await imageObj(c, bb.x, bb.y, bb.w, bb.h) + 'Q\n';
      }
    }
    content += 'Q\n';
    /* crop marks + bleed info in page space (pt) */
    if (o.marks) {
      const L = mk * scale, Wp = pageW * scale, Hp = pageH * scale, bl = bleed * scale, len = 18, gap = 6;
      const x0 = L + bl, x1 = Wp - L - bl, y0 = L + bl, y1 = Hp - L - bl;
      content += `q 0 0 0 1 K 0.3 w\n`;
      [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(([x, y]) => {
        const sx = x === x0 ? -1 : 1, sy = y === y0 ? -1 : 1;
        content += `${n2(x + sx * gap)} ${n2(y)} m ${n2(x + sx * (gap + len))} ${n2(y)} l S\n${n2(x)} ${n2(y + sy * gap)} m ${n2(x)} ${n2(y + sy * (gap + len))} l S\n`;
      });
      /* registration-style colour bar */
      if (o.cmyk) { const cols = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]; cols.forEach((c, i) => { content += `${c.join(' ')} k ${n2(x0 + i * 12)} ${n2(y1 + bl + 8)} 10 10 re f\n`; }); }
      content += 'Q\n';
    }
    const contentU8 = await flate(new TextEncoder().encode(content));
    const cid = addObj(`<< /Length ${contentU8.length} /Filter /FlateDecode >>`, contentU8);
    const gsDict = [...gs.entries()].map(([a, nm]) => `/${nm} << /ca ${a} /CA ${a} >>`).join(' ');
    const resId = addObj(`<< /ExtGState << ${gsDict} >> /XObject << ${xobjs.map(([nm, id]) => `/${nm} ${id} 0 R`).join(' ')} >> >>`);
    const Wp = n2(pageW * scale), Hp = n2(pageH * scale), L = n2(mk * scale), bl = n2(bleed * scale);
    const pageId = addObj(`<< /Type /Page /Parent PARENT /MediaBox [0 0 ${Wp} ${Hp}] /BleedBox [${L} ${L} ${n2(pageW * scale - mk * scale)} ${n2(pageH * scale - mk * scale)}] /TrimBox [${n2(mk * scale + bleed * scale)} ${n2(mk * scale + bleed * scale)} ${n2(pageW * scale - mk * scale - bleed * scale)} ${n2(pageH * scale - mk * scale - bleed * scale)}] /Contents ${cid} 0 R /Resources ${resId} 0 R >>`);
    const pagesId = addObj(`<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`);
    objs[pageId - 1].body = objs[pageId - 1].body.replace('PARENT', `${pagesId} 0 R`);
    const infoId = addObj(`<< /Producer (PHOTO ART STUDIO) /Title (${(D.name || 'Artwork').replace(/[()\\]/g, '')}) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}) >>`);
    const catId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R${o.cmyk ? ' /OutputIntents [<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (CMYK generic) /Info (Generic CMYK — naive RGB conversion) >>]' : ''} >>`);
    const enc = new TextEncoder(); const chunks = []; const offs = []; let pos = 0;
    const push = d => { const u = typeof d === 'string' ? enc.encode(d) : d; chunks.push(u); pos += u.length; };
    push('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n');
    objs.forEach((ob, i) => { offs[i + 1] = pos; push(`${i + 1} 0 obj\n${ob.body}\n`); if (ob.stream) { push('stream\n'); push(ob.stream); push('\nendstream\n'); } push('endobj\n'); });
    const xref = pos;
    push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + objs.map((_, i) => String(offs[i + 1]).padStart(10, '0') + ' 00000 n \n').join(''));
    push(`trailer\n<< /Size ${objs.length + 1} /Root ${catId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, { type: 'application/pdf' });
  }
  async function exportEPS(o) {
    const D = doc(); const r = o.rect || { x: 0, y: 0, w: D.width, h: D.height }; const scale = 72 / (o.dpi || 96);
    const W = n2(r.w * scale), H = n2(r.h * scale);
    let s = `%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: PHOTO ART STUDIO\n%%Title: ${D.name || 'Artwork'}\n%%BoundingBox: 0 0 ${Math.ceil(W)} ${Math.ceil(H)}\n%%HiResBoundingBox: 0 0 ${W} ${H}\n%%LanguageLevel: 2\n%%EndComments\n/m{moveto}bind def /l{lineto}bind def /h{closepath}bind def /f{fill}bind def /S{stroke}bind def\ngsave\n${n2(scale)} ${n2(-scale)} scale 0 ${n2(-r.h)} translate ${n2(-r.x)} ${n2(-r.y)} translate\n`;
    const col = (hex, fill) => { const rgb = hexRgb(hex); return o.cmyk ? `${rgb2cmyk(rgb).map(n2).join(' ')} setcmykcolor` : `${rgb.map(n2).join(' ')} setrgbcolor`; };
    for (const l of D.layers) {
      if (!l.visible || l.opacity <= 0) continue;
      const simple = (l.type === 'vector' || l.type === 'text') && !P.hasEffects(l) && !(l.type === 'vector' && (typeof l.shape.fill === 'object' || l.shape.kind === 'flare'));
      if (simple) {
        layerPaths(l).forEach(pp => {
          const ops = pp.ops.replace(/\bh\b/g, 'h');
          if (pp.fill && pp.fill !== 'none' && !pp.open) s += `newpath\n${ops}\n${col(pp.fill)} f\n`;
          if (pp.stroke) s += `newpath\n${ops}\n${col(pp.stroke)} ${n2(pp.sw)} setlinewidth 1 setlinecap 1 setlinejoin S\n`;
        });
      } else {
        const src = P.makeCanvas(D.width, D.height); const g = P.ctx2d(src);
        const vis = D.layers.map(x => x.visible); D.layers.forEach(x => x.visible = x === l); P.markDirty(); g.drawImage(P.getComposite(), 0, 0); D.layers.forEach((x, i) => x.visible = vis[i]); P.markDirty();
        const bb = V().alphaBBox(src); if (!bb || bb.w <= 0) continue;
        const sc = Math.min(1, Math.sqrt(4e5 / (bb.w * bb.h)));
        const c = P.makeCanvas(Math.max(1, Math.round(bb.w * sc)), Math.max(1, Math.round(bb.h * sc))); const cg = P.ctx2d(c); cg.fillStyle = '#fff'; cg.fillRect(0, 0, c.width, c.height); cg.drawImage(src, bb.x, bb.y, bb.w, bb.h, 0, 0, c.width, c.height);
        const d = cg.getImageData(0, 0, c.width, c.height).data; let hex = '';
        for (let i = 0; i < d.length; i += 4) hex += d[i].toString(16).padStart(2, '0') + d[i + 1].toString(16).padStart(2, '0') + d[i + 2].toString(16).padStart(2, '0');
        s += `gsave\n${n2(bb.x)} ${n2(bb.y)} translate ${n2(bb.w)} ${n2(bb.h)} scale\n${c.width} ${c.height} 8 [${c.width} 0 0 ${c.height} 0 0] currentfile /ASCIIHexDecode filter false 3 colorimage\n${hex.replace(/(.{120})/g, '$1\n')}>\ngrestore\n`;
      }
    }
    s += 'grestore\nshowpage\n%%EOF\n';
    return new Blob([s], { type: 'application/postscript' });
  }
  async function rasterBlob(fmt, o) {
    /* o: {rect, scale, transparent, quality, bleed, marks, dpi, bg} */
    const D = doc(); const r = o.rect || { x: 0, y: 0, w: D.width, h: D.height }; const bl = o.bleed || 0, mk = o.marks ? 30 : 0;
    const full = P.flattenCanvas({ transparent: o.transparent && fmt !== 'image/jpeg', rect: { x: r.x - bl, y: r.y - bl, w: r.w + bl * 2, h: r.h + bl * 2 } });
    const w = Math.max(1, Math.round((full.width + mk * 2) * o.scale)), h = Math.max(1, Math.round((full.height + mk * 2) * o.scale));
    const out = P.makeCanvas(w, h); const g = P.ctx2d(out);
    if (!(o.transparent && fmt !== 'image/jpeg')) { g.fillStyle = o.bg || '#fff'; g.fillRect(0, 0, w, h); }
    g.imageSmoothingQuality = 'high'; g.drawImage(full, mk * o.scale, mk * o.scale, full.width * o.scale, full.height * o.scale);
    if (o.marks) { g.strokeStyle = '#000'; g.lineWidth = Math.max(1, o.scale); const x0 = (mk + bl) * o.scale, x1 = w - x0, y0 = x0, y1 = h - x0, len = 18 * o.scale, gap = 6 * o.scale; g.beginPath(); [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(([x, y]) => { const sx = x === x0 ? -1 : 1, sy = y === y0 ? -1 : 1; g.moveTo(x + sx * gap, y); g.lineTo(x + sx * (gap + len), y); g.moveTo(x, y + sy * gap); g.lineTo(x, y + sy * (gap + len)); }); g.stroke(); }
    let blob = await new Promise((res, rej) => out.toBlob(b2 => b2 ? res(b2) : rej(new Error('encode failed')), fmt, o.quality));
    if (fmt === 'image/png' && o.dpi && o.dpi !== 72) blob = await pngWithDpi(blob, o.dpi);
    return { blob, w, h };
  }
  function exportScreensDialog() {
    if (!doc()) { toast('Nothing to export yet', 'err'); return; }
    const D = doc(); const f = F();
    const o = { fmt: 'image/png', scope: 'doc', scales: [1], transparent: true, quality: Settings.exportQuality / 100, dpi: Settings.dpi || 72, bleed: 0, marks: false, cmyk: false, vector: true, zip: true, name: (D.name || 'artwork').replace(/[^\w-]+/g, '_') };
    const scopes = () => {
      const out = [{ id: 'doc', name: 'Whole document', rect: null }];
      (D.artboards || []).forEach((ab, i) => out.push({ id: 'ab:' + i, name: 'Artboard: ' + ab.name, rect: { x: ab.x, y: ab.y, w: ab.w, h: ab.h } }));
      (D.slices || []).forEach((sl, i) => out.push({ id: 'sl:' + i, name: 'Slice: ' + (sl.name || i + 1), rect: { x: sl.x, y: sl.y, w: sl.w, h: sl.h } }));
      const sel = S().selLayers(); if (sel.length) { const b = S().unionBounds(sel); if (b) out.push({ id: 'sel', name: `Selected objects (${sel.length})`, rect: { x: Math.floor(b.x), y: Math.floor(b.y), w: Math.ceil(b.w), h: Math.ceil(b.h) } }); }
      if ((D.artboards || []).length > 1) out.push({ id: 'allab', name: 'All artboards (batch)', multi: (D.artboards || []).map(ab => ({ name: ab.name, rect: { x: ab.x, y: ab.y, w: ab.w, h: ab.h } })) });
      return out;
    };
    U().openDialog({
      title: 'Export for Screens & Print', cls: 'wide',
      body(b) {
        const grid = document.createElement('div'); grid.className = 'grid2'; b.appendChild(grid);
        const left = document.createElement('div'); const right = document.createElement('div'); grid.appendChild(left); grid.appendChild(right);
        left.appendChild(f.select('Format', o.fmt, [['image/png', 'PNG'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP'], ['svg', 'SVG (vector)'], ['pdf', 'PDF (vector + images)'], ['eps', 'EPS (PostScript)']], v => { o.fmt = v; rebuild(); }));
        left.appendChild(f.select('Scope', o.scope, scopes().map(s => [s.id, s.name]), v => o.scope = v));
        const opts = document.createElement('div'); left.appendChild(opts);
        const sum = document.createElement('p'); sum.className = 'hint'; right.appendChild(sum);
        const pv = document.createElement('canvas'); pv.width = 320; pv.height = 220; pv.style.cssText = 'width:100%;background:repeating-conic-gradient(#444 0 25%,#333 0 50%) 0 0/16px 16px;border-radius:6px'; right.appendChild(pv);
        const drawPv = () => {
          const sc = scopes().find(s => s.id === o.scope) || scopes()[0]; const r = sc.rect || (sc.multi ? sc.multi[0].rect : null) || { x: 0, y: 0, w: D.width, h: D.height };
          const bl = o.bleed, mk = o.marks ? 30 : 0; const tw = r.w + bl * 2 + mk * 2, th = r.h + bl * 2 + mk * 2;
          const g = P.ctx2d(pv); g.clearRect(0, 0, pv.width, pv.height); const k = Math.min(pv.width / tw, pv.height / th) * .95; const ox = (pv.width - tw * k) / 2, oy = (pv.height - th * k) / 2;
          if (!o.transparent || o.fmt === 'image/jpeg' || o.fmt === 'pdf' || o.fmt === 'eps') { g.fillStyle = '#fff'; g.fillRect(ox, oy, tw * k, th * k); }
          const comp = P.getComposite(); g.drawImage(comp, r.x - bl, r.y - bl, r.w + bl * 2, r.h + bl * 2, ox + mk * k, oy + mk * k, (r.w + bl * 2) * k, (r.h + bl * 2) * k);
          if (bl) { g.strokeStyle = '#ff5c5c'; g.setLineDash([4, 3]); g.strokeRect(ox + (mk + bl) * k, oy + (mk + bl) * k, r.w * k, r.h * k); g.setLineDash([]); }
          if (o.marks) { g.strokeStyle = '#000'; const x0 = ox + (mk + bl) * k, x1 = ox + (tw - mk - bl) * k, y0 = oy + (mk + bl) * k, y1 = oy + (th - mk - bl) * k; g.beginPath(); [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(([x, y]) => { const sx = x === x0 ? -1 : 1, sy = y === y0 ? -1 : 1; g.moveTo(x + sx * 4, y); g.lineTo(x + sx * 16, y); g.moveTo(x, y + sy * 4); g.lineTo(x, y + sy * 16); }); g.stroke(); }
          const isVec = o.fmt === 'svg' || o.fmt === 'pdf' || o.fmt === 'eps';
          const sizes = isVec ? [`${S().fmtU(r.w)} × ${S().fmtU(r.h)} @ ${o.dpi} dpi`] : o.scales.map(s => `${Math.round(tw * s)}×${Math.round(th * s)} (${s}×)`);
          sum.innerHTML = `<b>${esc(sc.name)}</b><br>${sizes.join('<br>')}${o.cmyk ? '<br>CMYK (naive conversion — soft proof before print)' : ''}${bl ? `<br>Bleed ${S().fmtU(bl)}` : ''}`;
        };
        const rebuild = () => {
          opts.innerHTML = '';
          const isRaster = o.fmt.startsWith('image/');
          if (isRaster) {
            const row = document.createElement('div'); row.className = 'row wrap';
            [0.5, 1, 1.5, 2, 3, 4].forEach(s => { const c = f.check(s + '×', o.scales.includes(s), v => { o.scales = v ? [...o.scales, s].sort() : o.scales.filter(x => x !== s); if (!o.scales.length) o.scales = [1]; drawPv(); }); row.appendChild(c); });
            opts.appendChild(f.h('Sizes')); opts.appendChild(row);
            if (o.fmt !== 'image/jpeg') opts.appendChild(f.check('Transparent background', o.transparent, v => { o.transparent = v; drawPv(); }));
            if (o.fmt !== 'image/png') opts.appendChild(f.range('Quality', Math.round(o.quality * 100), 10, 100, v => o.quality = v / 100, { unit: '%' }));
          } else { opts.appendChild(f.hint(o.fmt === 'svg' ? 'Shapes, text and effects are written as editable SVG elements.' : 'Simple shapes & text are written as vector paths; gradients, effects and images are embedded as high-resolution images.')); }
          opts.appendChild(f.h('Print'));
          opts.appendChild(f.row(f.num('DPI', o.dpi, v => { o.dpi = Math.max(36, v); drawPv(); }), f.num('Bleed (' + S().unit() + ')', +S().toUnit(o.bleed).toFixed(2), v => { o.bleed = Math.max(0, S().fromUnit(v)); drawPv(); }, { step: .5 })));
          opts.appendChild(f.check('Crop marks', o.marks, v => { o.marks = v; drawPv(); }));
          if (o.fmt === 'pdf' || o.fmt === 'eps') opts.appendChild(f.select('Colour mode', o.cmyk ? 'cmyk' : 'rgb', [['rgb', 'RGB (screen)'], ['cmyk', 'CMYK (print)']], v => { o.cmyk = v === 'cmyk'; drawPv(); }));
          else opts.appendChild(f.hint('Colour: sRGB. Use PDF/EPS for CMYK print output.'));
          opts.appendChild(f.h('File'));
          const nm = document.createElement('input'); nm.value = o.name; nm.oninput = () => o.name = nm.value.replace(/[^\w-]+/g, '_') || 'artwork'; nm.onkeydown = e => e.stopPropagation(); opts.appendChild(nm);
          opts.appendChild(f.check('Pack multiple files into a ZIP', o.zip, v => o.zip = v));
          drawPv();
        };
        rebuild();
      },
      buttons: [{ label: 'Cancel', onClick: c => c() }, {
        label: 'Export', primary: true, onClick: async c => {
          try {
            U().showProgress(true);
            const sc = scopes().find(s => s.id === o.scope) || scopes()[0];
            const jobs = sc.multi ? sc.multi : [{ name: '', rect: sc.rect }];
            const files = [];
            for (const j of jobs) {
              const suffix = j.name ? '_' + j.name.replace(/[^\w-]+/g, '_') : '';
              if (o.fmt === 'svg') { const svg = V().docToSVG({ rect: j.rect || undefined }); files.push({ name: `${o.name}${suffix}.svg`, blob: new Blob([svg], { type: 'image/svg+xml' }) }); }
              else if (o.fmt === 'pdf') files.push({ name: `${o.name}${suffix}.pdf`, blob: await exportPDF({ rect: j.rect, cmyk: o.cmyk, bleed: o.bleed, marks: o.marks, vector: o.vector, dpi: o.dpi }) });
              else if (o.fmt === 'eps') files.push({ name: `${o.name}${suffix}.eps`, blob: await exportEPS({ rect: j.rect, cmyk: o.cmyk, dpi: o.dpi }) });
              else for (const s of o.scales) { const r = await rasterBlob(o.fmt, { rect: j.rect, scale: s, transparent: o.transparent, quality: o.quality, bleed: o.bleed, marks: o.marks, dpi: o.dpi * s }); const ext = o.fmt === 'image/png' ? 'png' : o.fmt === 'image/webp' ? 'webp' : 'jpg'; files.push({ name: `${o.name}${suffix}${o.scales.length > 1 ? `@${s}x` : ''}.${ext}`, blob: r.blob }); }
            }
            if (files.length > 1 && o.zip) { const z = await makeZip(files); await P.downloadBlob(`${o.name}_export.zip`, z); toast(`Exported ${files.length} files · ${(z.size / 1024).toFixed(0)} KB zip`, 'ok'); }
            else { for (const fl of files) await P.downloadBlob(fl.name, fl.blob); toast(`Exported ${files.map(x => x.name).join(', ')}`, 'ok'); }
            Settings.dpi = o.dpi; Settings.exportQuality = Math.round(o.quality * 100); P.saveSettings();
            if (window.Actions && Actions.recording) Actions.record({ cmd: 'export.screens', args: { fmt: o.fmt, scales: o.scales, scope: o.scope } });
            c();
          } catch (e) { console.error(e); toast('Export failed: ' + e.message, 'err'); } finally { U().showProgress(false); }
        }
      }]
    });
  }

  /* ============================================================
     TEMPLATES · DOCUMENT SETUP
     ============================================================ */
  const mm = v => Math.round(v * 96 / 25.4);
  const TEMPLATES = [
    { cat: 'Print', name: 'A4 Portrait', w: mm(210), h: mm(297), bleed: mm(3), dpi: 300, guides: true },
    { cat: 'Print', name: 'A4 Landscape', w: mm(297), h: mm(210), bleed: mm(3), dpi: 300, guides: true },
    { cat: 'Print', name: 'A3 Poster', w: mm(297), h: mm(420), bleed: mm(3), dpi: 300, guides: true, sample: 'poster' },
    { cat: 'Print', name: 'US Letter', w: 816, h: 1056, bleed: 12, dpi: 300, guides: true },
    { cat: 'Print', name: 'Business Card (85×55 mm)', w: mm(85), h: mm(55), bleed: mm(3), dpi: 300, guides: true, sample: 'card' },
    { cat: 'Print', name: 'Flyer A5', w: mm(148), h: mm(210), bleed: mm(3), dpi: 300, guides: true, sample: 'poster' },
    { cat: 'Web', name: 'Web 1920 × 1080', w: 1920, h: 1080, dpi: 72 },
    { cat: 'Web', name: 'Web 1440 × 900', w: 1440, h: 900, dpi: 72 },
    { cat: 'Web', name: 'Banner 728 × 90', w: 728, h: 90, dpi: 72 },
    { cat: 'Mobile', name: 'Phone 1080 × 1920', w: 1080, h: 1920, dpi: 72 },
    { cat: 'Mobile', name: 'Tablet 2048 × 1536', w: 2048, h: 1536, dpi: 72 },
    { cat: 'Social', name: 'Instagram Post 1080²', w: 1080, h: 1080, dpi: 72, sample: 'social' },
    { cat: 'Social', name: 'Instagram Story 1080 × 1920', w: 1080, h: 1920, dpi: 72, sample: 'social' },
    { cat: 'Social', name: 'YouTube Thumbnail 1280 × 720', w: 1280, h: 720, dpi: 72, sample: 'social' },
    { cat: 'Social', name: 'Twitter / X Header 1500 × 500', w: 1500, h: 500, dpi: 72 },
    { cat: 'Branding', name: 'Logo 2000 × 2000 (transparent)', w: 2000, h: 2000, dpi: 300, transparent: true, sample: 'logo' },
    { cat: 'Branding', name: 'Icon 1024 × 1024', w: 1024, h: 1024, dpi: 72, transparent: true, grid: 64 },
    { cat: 'Branding', name: 'App Icon Set (3 artboards)', w: 1024, h: 1024, dpi: 72, transparent: true, artboards: [[0, 0, 1024, 1024, 'iOS 1024'], [1100, 0, 512, 512, 'Android 512'], [1100, 600, 192, 192, 'Favicon 192'] ] }
  ];
  function applyTemplate(t) {
    const totalW = t.artboards ? Math.max(...t.artboards.map(a => a[0] + a[2])) : t.w, totalH = t.artboards ? Math.max(...t.artboards.map(a => a[1] + a[3])) : t.h;
    P.newDocument(totalW, totalH, { name: t.name, transparent: !!t.transparent });
    const D = doc();
    D.meta = { dpi: t.dpi || 72, bleed: t.bleed || 0, colorMode: t.cat === 'Print' ? 'CMYK' : 'RGB', template: t.name };
    if (t.artboards) { D.artboards = t.artboards.map((a, i) => ({ id: i + 1, name: a[4], x: a[0], y: a[1], w: a[2], h: a[3], bg: null })); }
    if (t.guides) { const m = t.bleed ? t.bleed * 2 : Math.round(Math.min(t.w, t.h) * .06); D.guides = [{ axis: 'x', pos: m }, { axis: 'x', pos: t.w - m }, { axis: 'y', pos: m }, { axis: 'y', pos: t.h - m }, { axis: 'x', pos: t.w / 2 }, { axis: 'y', pos: t.h / 2 }]; Settings.guides = true; }
    if (t.grid) { Settings.grid = true; Settings.gridSize = t.grid; }
    Settings.units = t.cat === 'Print' ? 'mm' : 'px'; Settings.dpi = t.dpi || 72; P.saveSettings();
    const addText = (content, x, y, size, color, align = 'center', weight = 700) => { const l = P.createLayer({ type: 'text', name: content.slice(0, 18), text: { content, x, y, size, font: 'Arial', weight, color, align, lh: 1.1 } }); D.layers.push(l); P.invalidateLayer(l); };
    const addRect = (x, y, w, h, fill, name) => { const l = P.createLayer({ type: 'vector', name, shape: { kind: 'rect', x, y, w, h, fill, stroke: 'none', strokeWidth: 0 } }); D.layers.push(l); P.invalidateLayer(l); };
    if (t.sample === 'poster') { addRect(0, 0, t.w, t.h * .55, '#1b2a49', 'Header band'); addText('EVENT TITLE', t.w / 2, t.h * .3, Math.round(t.w * .1), '#ffffff'); addText('Subtitle · date · venue', t.w / 2, t.h * .38, Math.round(t.w * .035), '#ffd666', 'center', 400); addText('Body text goes here — replace with your details.', t.w / 2, t.h * .7, Math.round(t.w * .03), '#222222', 'center', 400); }
    if (t.sample === 'card') { addRect(0, 0, t.w * .38, t.h, '#1473e6', 'Accent'); addText('Your Name', t.w * .42, t.h * .42, Math.round(t.h * .14), '#111111', 'left'); addText('Job title', t.w * .42, t.h * .55, Math.round(t.h * .08), '#555555', 'left', 400); addText('email@example.com · +00 000 000', t.w * .42, t.h * .8, Math.round(t.h * .07), '#333333', 'left', 400); }
    if (t.sample === 'social') { addRect(0, 0, t.w, t.h, '#f5b700', 'Background'); addText('BIG\nHEADLINE', t.w / 2, t.h / 2, Math.round(Math.min(t.w, t.h) * .14), '#111111'); }
    if (t.sample === 'logo') { const l = P.createLayer({ type: 'vector', name: 'Mark', shape: { kind: 'polygon', cx: t.w / 2, cy: t.h * .42, r: t.w * .18, sides: 6, rot: 0, fill: '#1473e6', stroke: 'none', strokeWidth: 0 } }); D.layers.push(l); addText('BRAND', t.w / 2, t.h * .75, Math.round(t.w * .12), '#111111'); }
    D.active = D.layers.length - 1;
    History.pushFull('New from template'); P.markDirty(); Bus.emit('doc'); S().refresh(); P.fitView(); P.requestRender();
    toast(`${t.name} · ${t.dpi || 72} dpi${t.bleed ? ` · ${S().fmtU(t.bleed)} bleed` : ''}`, 'ok');
  }
  function templatesDialog() {
    U().openDialog({
      title: 'New from Template', cls: 'wide',
      body(b) {
        const cats = [...new Set(TEMPLATES.map(t => t.cat))];
        b.innerHTML = cats.map(c => `<div class="sub-h">${c}</div><div class="tpl-grid">${TEMPLATES.filter(t => t.cat === c).map((t, i) => `<button class="tpl" data-n="${esc(t.name)}"><span class="tpl-box" style="aspect-ratio:${t.w}/${t.h}"></span><b>${esc(t.name)}</b><small>${t.w}×${t.h}px${t.bleed ? ' · bleed' : ''}${t.artboards ? ' · ' + t.artboards.length + ' artboards' : ''}</small></button>`).join('')}</div>`).join('');
        b.querySelectorAll('.tpl').forEach(btn => btn.onclick = () => { const t = TEMPLATES.find(x => x.name === btn.dataset.n); const go = () => { applyTemplate(t); b.closest('.overlay').remove(); }; if (doc() && History.canUndo()) U().confirmDialog('Replace current document?', 'The open document will be replaced (autosave keeps a recovery copy).', go, 'Create'); else go(); });
      },
      buttons: [{ label: 'Cancel', onClick: c => c() }]
    });
  }
  function docSetupDialog() {
    if (!doc()) { toast('Open a document first', 'err'); return; }
    const D = doc(); D.meta = D.meta || { dpi: Settings.dpi || 72, bleed: 0, colorMode: 'RGB' }; const f = F();
    let w = D.width, h = D.height, anchor = 'tl';
    U().openDialog({
      title: 'Document Setup', cls: 'narrow',
      body(b) {
        const nm = document.createElement('label'); nm.className = 'fld'; nm.innerHTML = `<span>Name</span><input value="${esc(D.name)}">`; nm.querySelector('input').onchange = e => D.name = e.target.value; nm.querySelector('input').onkeydown = e => e.stopPropagation(); b.appendChild(nm);
        b.appendChild(f.select('Units', S().unit(), ['px', 'pt', 'mm', 'cm', 'in'], v => { Settings.units = v; P.saveSettings(); b.querySelectorAll('.dim').forEach(x => x.remove()); }));
        b.appendChild(f.row(f.num('Width (' + S().unit() + ')', +S().toUnit(w).toFixed(2), v => w = Math.round(S().fromUnit(v)), { step: .5 }), f.num('Height', +S().toUnit(h).toFixed(2), v => h = Math.round(S().fromUnit(v)), { step: .5 })));
        b.appendChild(f.row(f.btn('Portrait', () => { if (w > h) { [w, h] = [h, w]; } }, 'mini'), f.btn('Landscape', () => { if (h > w) { [w, h] = [h, w]; } }, 'mini')));
        b.appendChild(f.select('Canvas anchor (when resizing)', anchor, [['tl', 'Top-left'], ['c', 'Centre']], v => anchor = v));
        b.appendChild(f.num('Resolution (dpi)', D.meta.dpi || 72, v => { D.meta.dpi = Math.max(36, v); Settings.dpi = D.meta.dpi; P.saveSettings(); }));
        b.appendChild(f.num('Bleed (' + S().unit() + ')', +S().toUnit(D.meta.bleed || 0).toFixed(2), v => D.meta.bleed = Math.max(0, S().fromUnit(v)), { step: .5 }));
        b.appendChild(f.select('Colour mode (export intent)', D.meta.colorMode || 'RGB', [['RGB', 'RGB — screen'], ['CMYK', 'CMYK — print']], v => D.meta.colorMode = v));
        b.appendChild(f.color('Artboard background', (D.artboards && D.artboards[0] && D.artboards[0].bg) || '#ffffff', v => { if (D.artboards && D.artboards[0]) D.artboards[0].bg = v === 'none' ? null : v; P.markDirty(); }));
        b.appendChild(f.hint(`Layers: ${D.layers.length} · Artboards: ${(D.artboards || []).length} · Guides: ${(D.guides || []).length}`));
      },
      buttons: [{ label: 'Cancel', onClick: c => c() }, { label: 'Apply', primary: true, onClick: c => { if (w !== D.width || h !== D.height) { const dx = anchor === 'c' ? Math.round((w - D.width) / 2) : 0, dy = anchor === 'c' ? Math.round((h - D.height) / 2) : 0; P.cropDocument(-dx, -dy, w, h); } History.pushFull('Document Setup'); U().updateStatus(); S().refresh(); c(); } }]
    });
  }

  /* ============================================================
     VERSION HISTORY  (IndexedDB snapshots per document)
     ============================================================ */
  const Versions = {
    key: () => 'versions:' + ((doc() && doc().name) || 'Untitled'),
    async list() { try { return (await Store.get('kv', this.key())) || []; } catch (e) { return []; } },
    async snapshot(label = 'Manual') {
      if (!doc()) return;
      const json = await P.docToJSON(); const t = P.flattenCanvas({ transparent: false }); const k = Math.min(120 / t.width, 90 / t.height, 1);
      const th = P.makeCanvas(Math.max(1, t.width * k), Math.max(1, t.height * k)); P.ctx2d(th).drawImage(t, 0, 0, th.width, th.height);
      const list = await this.list();
      list.unshift({ id: 'v' + Date.now(), ts: Date.now(), label, layers: doc().layers.length, w: doc().width, h: doc().height, thumb: th.toDataURL('image/jpeg', .6), json });
      while (list.length > 20) list.pop();
      await Store.put('kv', list, this.key());
      return list[0];
    },
    async restore(id) { const v = (await this.list()).find(x => x.id === id); if (!v) throw new Error('Version not found'); await this.snapshot('Before restore'); await P.docFromJSON(v.json); S().refresh(); toast('Restored version from ' + new Date(v.ts).toLocaleString(), 'ok'); },
    async dialog() {
      if (!doc()) { toast('Open a document first', 'err'); return; }
      const list = await this.list(); const self = this;
      U().openDialog({
        title: 'Version History — ' + doc().name, cls: 'wide',
        body(b) {
          b.innerHTML = `<div class="row" style="margin-bottom:8px"><button class="btn primary" id="vh-new">Save version now</button><span class="hint">Versions are also captured automatically every save and every 10 minutes of editing (max 20).</span></div><div class="vh-list">${list.length ? list.map(v => `<div class="vh-row" data-id="${v.id}"><img src="${v.thumb}"><div><b>${esc(v.label)}</b><br><span class="hint">${new Date(v.ts).toLocaleString()} · ${v.w}×${v.h} · ${v.layers} layers</span></div><span class="grow"></span><button class="mini vh-restore">Restore</button><button class="mini vh-del">✕</button></div>`).join('') : '<p class="hint">No versions yet.</p>'}</div>`;
          b.querySelector('#vh-new').onclick = async () => { await self.snapshot('Manual'); b.closest('.overlay').remove(); self.dialog(); };
          b.querySelectorAll('.vh-restore').forEach(x => x.onclick = async () => { await self.restore(x.closest('.vh-row').dataset.id); b.closest('.overlay').remove(); });
          b.querySelectorAll('.vh-del').forEach(x => x.onclick = async () => { const id = x.closest('.vh-row').dataset.id; const l2 = (await self.list()).filter(v => v.id !== id); await Store.put('kv', l2, self.key()); x.closest('.vh-row').remove(); });
        },
        buttons: [{ label: 'Close', primary: true, onClick: c => c() }]
      });
    }
  };
  let editMinutes = 0;
  setInterval(() => { if (doc() && History.canUndo()) { editMinutes++; if (editMinutes >= 10) { editMinutes = 0; Versions.snapshot('Auto').catch(() => { }); } } }, 60000);

  /* ============================================================
     PROJECT JSON hooks: link metadata, guides, meta, selIds
     ============================================================ */
  const _toJSON = P.docToJSON, _fromJSON = P.docFromJSON;
  P.docToJSON = async function () {
    const j = await _toJSON();
    const D = doc(); if (!D) return j;
    j.guides = D.guides || []; j.meta = D.meta || null; j.slices = D.slices || j.slices;
    D.layers.forEach((l, i) => { if (!j.layers[i]) return; if (l.link) { j.layers[i].link = l.link; if (l.link.embedded === false) { delete j.layers[i].pixels; j.layers[i].linkedOnly = true; } } if (l.isClipPath) j.layers[i].isClipPath = true; });
    return j;
  };
  P.docFromJSON = async function (j) {
    const missing = (j.layers || []).filter(l => l.linkedOnly);
    const r = await _fromJSON(j);
    const D = doc(); if (D) {
      D.guides = j.guides || []; D.meta = j.meta || null;
      (j.layers || []).forEach((lj, i) => { const l = D.layers[i]; if (!l) return; if (lj.link) { l.link = lj.link; if (lj.linkedOnly) l.link.missing = true; } if (lj.isClipPath) l.isClipPath = true; });
      if (missing.length) setTimeout(() => { toast(`${missing.length} linked image${missing.length > 1 ? 's are' : ' is'} missing — open the Links panel to relink`, 'err'); S().showPanel('links'); }, 300);
    }
    return r;
  };
  const _save = window.saveProjectQuick;
  window.saveProjectQuick = function () { if (doc()) Versions.snapshot('Save').catch(() => { }); return _save.apply(this, arguments); };

  /* ============================================================
     SVG / PDF drop + paste support
     ============================================================ */
  function bindDrops() {
    const stage = document.getElementById('stage');
    stage.addEventListener('drop', e => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (!f) return;
      if (/\.svg$/i.test(f.name) || f.type === 'image/svg+xml') { e.preventDefault(); e.stopImmediatePropagation(); f.text().then(t => importSVG(t, f.name)).catch(err => toast(err.message, 'err')); }
      else if (doc() && f.type.startsWith('image/') && (e.shiftKey || e.altKey)) { e.preventDefault(); e.stopImmediatePropagation(); placeFile(f); }
    }, true);
    addEventListener('paste', e => {
      const txt = e.clipboardData && e.clipboardData.getData('text/plain');
      if (txt && /^\s*<(\?xml|svg)/i.test(txt)) { e.preventDefault(); try { importSVG(txt, 'Clipboard SVG'); } catch (err) { toast(err.message, 'err'); } }
    }, true);
    const fi = document.getElementById('file-input'); if (fi) fi.accept = 'image/*,.svg,image/svg+xml';
    /* route SVG files chosen through the standard Open dialog */
    const orig = window.openImageFile;
    if (orig) window.openImageFile = async function (file) { if (file && (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml')) { try { importSVG(await file.text(), file.name); } catch (err) { toast(err.message, 'err'); } return; } return orig.apply(this, arguments); };
  }

  function init() {
    const C = S().Cmd;
    C.add('file.place', 'Place…', () => pickFile('image/*,.svg', f => placeFile(f, 'embed')), { key: 'Ctrl+Shift+P', group: 'File' });
    C.add('file.importSVG', 'Import SVG…', () => pickFile('.svg,image/svg+xml', async f => { if (!f) return; try { importSVG(await f.text(), f.name); } catch (e) { toast(e.message, 'err'); } }), { group: 'File', needsDoc: false });
    C.add('file.exportScreens', 'Export for Screens & Print…', exportScreensDialog, { key: 'Ctrl+Alt+E', group: 'File' });
    C.add('file.template', 'New from Template…', templatesDialog, { group: 'File', needsDoc: false });
    C.add('file.docSetup', 'Document Setup…', docSetupDialog, { key: 'Ctrl+Alt+P', group: 'File' });
    C.add('file.versions', 'Version History…', () => Versions.dialog(), { group: 'File' });
    C.add('file.saveVersion', 'Save Version', () => Versions.snapshot('Manual').then(() => toast('Version saved', 'ok')), { group: 'File' });
    C.add('obj.imageTrace', 'Image Trace…', imageTraceDialog, { group: 'Object' });
    C.add('obj.imageTraceAuto', 'Image Trace (6 colours)', () => { const l = P.activeLayer(); if (!l || l.type !== 'raster') return toast('Select an image layer', 'err'); const c = P.makeCanvas(l.canvas.width, l.canvas.height); P.ctx2d(c).drawImage(l.canvas, 0, 0); const out = traceImage(c, TRACE_PRESETS['6 colours']); const gid = 'tr' + Date.now(); doc().groups = doc().groups || {}; doc().groups[gid] = { id: gid, name: 'Image Trace' }; const i0 = P.layerIndex(l.id); out.forEach((r, k) => { if (l.x || l.y) V().transformShape(r.sh, [1, 0, 0, 1, l.x, l.y]); const nl = P.createLayer({ type: 'vector', name: r.name, shape: r.sh }); nl.groupId = gid; doc().layers.splice(i0 + 1 + k, 0, nl); }); doc().layers.splice(i0, 1); History.pushFull('Image Trace'); P.markDirty(); S().refresh(); return true; }, { group: 'Object' });
    const mi = id => { const c = C.map.get(id); return [c.name, c.key || '', () => C.run(id), c.needsDoc === false ? null : () => !doc()]; };
    U().addMenuItems('File', [null, mi('file.template'), mi('file.place'), mi('file.importSVG'), mi('file.docSetup'), null, mi('file.exportScreens'), null, mi('file.saveVersion'), mi('file.versions')]);
    U().addMenuItems('Object', [null, mi('obj.imageTrace')]);
    S().registerPanel('links', 'Links', renderLinks);
    C.add('win.links', 'Links', () => S().showPanel('links'), { group: 'Window', needsDoc: false, noRecord: true });
    U().buildMenubar();
    bindDrops();
  }

  return { init, importSVG, parsePathD, traceImage, imageTraceDialog, placeFile, exportPDF, exportEPS, rasterBlob, pngWithDpi, makeZip, exportScreensDialog, TEMPLATES, applyTemplate, templatesDialog, docSetupDialog, Versions, TRACE_PRESETS };
})();
window.StudioIO = StudioIO;
