'use strict';
/* ============================================================
   PHOTO ART STUDIO — vector.js
   Vector core: flattening · tracing · booleans · transforms
   Gradients · Artboards · Slices · Symbols · Graphs · Blend
   Mesh · Perspective · SVG & PDF export
   ============================================================ */
const VEC = (() => {
  const P = window.PAS;
  const { Bus } = P;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = () => Date.now() % 1e9 + Math.floor(Math.random() * 1e6);

  /* ============================================================
     1 · GEOMETRY — flatten shapes to point loops
     ============================================================ */
  const KAPPA = 0.5522847498;

  function applyPersp(persp, x, y) {
    if (!persp) return { x, y };
    const [a, b, c, d, e, f, g, h] = persp;
    const w = g * x + h * y + 1;
    return { x: (a * x + c * y + e) / w, y: (b * x + d * y + f) / w };
  }

  /* flatten a shape kind → array of {x,y} (persp applied) */
  function flattenShape(sh, tol = 1.2) {
    const loops = flattenLoops(sh, tol);
    if (!loops.length) return [];
    /* concatenated extremes are enough for bounds; single loop passthrough */
    if (loops.length === 1) return loops[0];
    let out = [];
    loops.forEach(l => { out = out.concat(l); });
    return out;
  }
  function flattenLoops(sh, tol = 1.2) {
    const T = p => sh.persp ? applyPersp(sh.persp, p.x, p.y) : p;
    const out = [];
    switch (sh.kind) {
      case 'rect': {
        let { x, y, w, h, r = 0 } = sh;
        if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
        const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
        const pts = [];
        if (rr > 0) {
          const corners = [
            [x + rr, y + rr, Math.PI, Math.PI * 1.5],
            [x + w - rr, y + rr, Math.PI * 1.5, Math.PI * 2],
            [x + w - rr, y + h - rr, 0, Math.PI * 0.5],
            [x + rr, y + h - rr, Math.PI * 0.5, Math.PI]
          ];
          corners.forEach(([cx, cy, a0, a1]) => {
            const n = 6;
            for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr }); }
          });
        } else pts.push({ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h });
        out.push(pts.map(T)); break;
      }
      case 'ellipse': {
        const n = Math.max(16, Math.min(96, Math.round((sh.rx + sh.ry) / 4)));
        const pts = [];
        for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push({ x: sh.cx + Math.cos(a) * sh.rx, y: sh.cy + Math.sin(a) * sh.ry }); }
        out.push(pts.map(T)); break;
      }
      case 'line': out.push([{ x: sh.x1, y: sh.y1 }, { x: sh.x2, y: sh.y2 }].map(T)); break;
      case 'polygon': {
        const pts = [];
        for (let i = 0; i < sh.sides; i++) {
          const a = (sh.rot || 0) - Math.PI / 2 + i * Math.PI * 2 / sh.sides;
          pts.push({ x: sh.cx + Math.cos(a) * sh.r, y: sh.cy + Math.sin(a) * sh.r });
        }
        out.push(pts.map(T)); break;
      }
      case 'star': {
        const pts = [];
        for (let i = 0; i < sh.points * 2; i++) {
          const r = i % 2 ? sh.r2 : sh.r1;
          const a = (sh.rot || 0) - Math.PI / 2 + i * Math.PI / sh.points;
          pts.push({ x: sh.cx + Math.cos(a) * r, y: sh.cy + Math.sin(a) * r });
        }
        out.push(pts.map(T)); break;
      }
      case 'roundrect':
        out.push(...flattenLoops({ kind: 'rect', x: sh.x, y: sh.y, w: sh.w, h: sh.h, r: sh.r || 0, persp: sh.persp }, tol));
        break;
      case 'arc': {
        const r = Math.abs(sh.r || 100), cx = sh.cx || 0, cy = sh.cy || 0;
        const n = Math.max(8, Math.min(360, Math.ceil(Math.abs(sh.sweep || 90) / 3)));
        const a0 = -Math.PI / 2, sw = (sh.sweep || 90) * Math.PI / 180;
        const pts = [];
        for (let i = 0; i <= n; i++) { const a = a0 + sw * i / n; pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }); }
        if (sh.arcStyle === 'Pie') pts.push({ x: cx, y: cy });
        out.push(pts.map(T));
        break;
      }
      case 'spiral': {
        const turns = Math.max(1, Math.min(30, sh.turns || 4));
        const decay = Math.min(0.95, Math.max(0.1, sh.decay ?? 0.55));
        const r = Math.abs(sh.r || 100), cx = sh.cx || 0, cy = sh.cy || 0;
        const n = Math.max(24, Math.round(turns * 26)), pts = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const rr = r * Math.pow(decay, (1 - t) * turns);
          const a = t * turns * Math.PI * 2 - Math.PI / 2;
          pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
        }
        out.push(pts.map(T));
        break;
      }
      case 'grid': {
        const { x, y, w, h } = sh;
        const rows = Math.max(1, Math.min(40, sh.rows || 3)), cols = Math.max(1, Math.min(40, sh.cols || 3));
        for (let i = 0; i <= rows; i++) { const yy = y + h * i / rows; out.push([{ x, y: yy }, { x: x + w, y: yy }].map(T)); }
        for (let j = 0; j <= cols; j++) { const xx = x + w * j / cols; out.push([{ x: xx, y }, { x: xx, y: y + h }].map(T)); }
        break;
      }
      case 'polargrid': {
        const r = Math.abs(sh.r || 100), cx = sh.cx || 0, cy = sh.cy || 0;
        const rings = Math.max(1, Math.min(24, sh.circles || 4)), spokes = Math.max(3, Math.min(48, sh.spokes || 8));
        for (let i = 1; i <= rings; i++) {
          const rr = r * i / rings, pts = [];
          for (let k = 0; k < 36; k++) { const a = k / 36 * Math.PI * 2; pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr }); }
          out.push(pts.map(T));
        }
        for (let s = 0; s < spokes; s++) {
          const a = s / spokes * Math.PI * 2;
          out.push([{ x: cx, y: cy }, { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }].map(T));
        }
        break;
      }
      case 'path': {
        if (sh.anchors && sh.anchors.length) out.push(anchorsToPoly(sh.anchors, !!sh.closed, segsFor(sh)).map(T));
        (sh.subs || []).forEach(sub => { if (sub.length) out.push(anchorsToPoly(sub, sh.subClosed !== false, segsFor(sh)).map(T)); });
        break;
      }
      case 'custom': default: {
        /* rasterise then trace — works for any path-command shape */
        const b = rawBounds(sh);
        const pad = 4;
        const w = Math.max(2, Math.ceil(b.w + pad * 2)), h = Math.max(2, Math.ceil(b.h + pad * 2));
        const c = P.makeCanvas(w, h), g = P.ctx2d(c);
        g.translate(-b.x + pad, -b.y + pad);
        const clone = Object.assign({}, sh); clone.persp = null;
        try { P.drawShape(g, clone, 1); } catch (e) { return out; }
        const loops = traceMask(g.getImageData(0, 0, w, h), 1.4);
        loops.forEach(lp => out.push(lp.map(p => T({ x: p.x + b.x - pad, y: p.y + b.y - pad }))));
        if (!out.length) out.push([{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }].map(T));
        break;
      }
    }
    return out;
  }
  function rawBounds(sh) { const save = sh.persp; sh.persp = null; const b = P.shapeBounds(sh); sh.persp = save; return b; }
  function segsFor(sh) { return 10; }

  /* anchors (bezier) → polyline */
  function anchorsToPoly(A, closed, per = 10) {
    const pts = [];
    if (!A || !A.length) return pts;
    pts.push({ x: A[0].x, y: A[0].y });
    const n = A.length;
    const last = closed ? n : n - 1;
    for (let i = 1; i <= last; i++) {
      const a = A[i - 1], b = A[i % n];
      const c1x = a.x + (a.ox || 0), c1y = a.y + (a.oy || 0);
      const c2x = b.x + (b.ix || 0), c2y = b.y + (b.iy || 0);
      if (!(a.ox || a.oy || b.ix || b.iy)) { pts.push({ x: b.x, y: b.y }); continue; }
      for (let s = 1; s <= per; s++) {
        const t = s / per, u = 1 - t;
        pts.push({
          x: u * u * u * a.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * b.x,
          y: u * u * u * a.y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * b.y
        });
      }
    }
    return pts;
  }

  function polyLength(pts, closed = false) {
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (closed && pts.length > 1) L += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
    return L;
  }
  function pointAt(pts, dist, closed = false) {
    if (!pts || pts.length < 2) return null;
    let L = 0;
    const seg = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
    const n = pts.length;
    const total = closed ? n : n - 1;
    if (dist <= 0) { const b = pts[1] || pts[0]; return { x: pts[0].x, y: pts[0].y, a: Math.atan2(b.y - pts[0].y, b.x - pts[0].x) }; }
    for (let i = 0; i < total; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const d = seg(a, b);
      if (L + d >= dist) {
        const t = d ? (dist - L) / d : 0;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: Math.atan2(b.y - a.y, b.x - a.x) };
      }
      L += d;
    }
    const a = pts[n - 2] || pts[0], b = pts[n - 1];
    return { x: b.x, y: b.y, a: Math.atan2(b.y - a.y, b.x - a.x) };
  }
  function resamplePoly(pts, n, closed = false) {
    if (pts.length < 2) return pts.slice();
    const L = polyLength(pts, closed);
    if (L <= 0) return pts.slice();
    const out = [];
    const count = closed ? n : n; /* n samples over full length */
    for (let i = 0; i < count; i++) {
      const p = pointAt(pts, (i / count) * L, closed);
      if (p) out.push({ x: p.x, y: p.y });
    }
    return out;
  }
  function boundsOfPoly(pts) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    pts.forEach(p => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    if (x0 > x1) return { x: 0, y: 0, w: 0, h: 0 };
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  /* Douglas–Peucker (open) */
  function simplifyDP(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i0, i1] = stack.pop();
      let maxD = -1, idx = -1;
      const a = pts[i0], b = pts[i1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1e-9;
      for (let i = i0 + 1; i < i1; i++) {
        const d = Math.abs((pts[i].x - a.x) * dy - (pts[i].y - a.y) * dx) / len;
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (maxD > tol && idx > 0) { keep[idx] = 1; stack.push([i0, idx], [idx, i1]); }
    }
    const out = [];
    for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
    return out;
  }
  /* Douglas–Peucker for closed loops (split at diameter) */
  function simplifyClosed(pts, tol) {
    if (pts.length < 4) return pts.slice();
    /* diameter pair */
    let i0 = 0, best = -1;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
      if (d > best) { best = d; i0 = i; }
    }
    const A = pts.slice(0, i0 + 1), B = pts.slice(i0).concat([pts[0]]);
    const sa = simplifyDP(A, tol), sb = simplifyDP(B, tol);
    const out = sa.slice(0, -1).concat(sb.slice(0, -1));
    return out.length >= 3 ? out : pts;
  }
  function chaikin(pts, iters = 1, closed = false) {
    let cur = pts;
    for (let k = 0; k < iters; k++) {
      if (cur.length < 3) break;
      const out = [];
      const n = cur.length;
      const pairs = closed ? n : n - 1;
      if (!closed) out.push(cur[0]);
      for (let i = 0; i < pairs; i++) {
        const a = cur[i], b = cur[(i + 1) % n];
        out.push({ x: a.x * .75 + b.x * .25, y: a.y * .75 + b.y * .25 });
        out.push({ x: a.x * .25 + b.x * .75, y: a.y * .25 + b.y * .75 });
      }
      if (!closed) out.push(cur[n - 1]);
      cur = out;
    }
    return cur;
  }
  /* polyline → smooth bezier anchors (Catmull–Rom → Bezier) */
  function polyToAnchors(pts, closed = true) {
    const n = pts.length;
    if (n < 2) return pts.map(p => ({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: true }));
    const at = i => pts[closed ? ((i % n) + n) % n : clamp(i, 0, n - 1)];
    const A = [];
    for (let i = 0; i < n; i++) {
      const prev = at(i - 1), cur = at(i), next = at(i + 1);
      const dx = (next.x - prev.x) / 6, dy = (next.y - prev.y) / 6;
      A.push({
        x: cur.x, y: cur.y,
        ox: dx, oy: dy, ix: -dx, iy: -dy, smooth: true,
        w: undefined
      });
    }
    if (!closed) { A[0].ox = A[0].oy = 0; A[0].ix = -(A[1].x - A[0].x) / 3; A[0].iy = -(A[1].y - A[0].y) / 3; const L = A[n - 1], Pp = A[n - 2]; L.ix = L.iy = 0; L.ox = (L.x - Pp.x) / 3; L.oy = (L.y - Pp.y) / 3; }
    return A;
  }

  /* write flattened path into a Path2D (persp aware) */
  function pathFromShape(path2d, sh) {
    const loops = flattenLoops(sh, 1.2);
    const close = sh.closed !== false;
    loops.forEach((lp, li) => {
      if (!lp.length) return;
      path2d.moveTo(lp[0].x, lp[0].y);
      for (let i = 1; i < lp.length; i++) path2d.lineTo(lp[i].x, lp[i].y);
      if (close) path2d.closePath();
    });
    return path2d;
  }

  /* ============================================================
     2 · MARCHING SQUARES — mask → contour loops
     ============================================================ */
  function traceMask(imgData, tol = 1.4) {
    const { width: w, height: h, data } = imgData;
    if (!w || !h) return [];
    const alpha = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : data[(y * w + x) * 4 + 3];
    /* adjacency: doubled-coord points → neighbour list */
    const adj = new Map();
    const link = (ax, ay, bx, by) => {
      const ka = ax + ',' + ay, kb = bx + ',' + by;
      if (!adj.has(ka)) adj.set(ka, []);
      if (!adj.has(kb)) adj.set(kb, []);
      adj.get(ka).push(kb); adj.get(kb).push(ka);
    };
    const has = (x, y) => alpha(x, y) > 127;
    for (let y = -1; y < h; y++) {
      for (let x = -1; x < w; x++) {
        const tl = has(x, y), tr = has(x + 1, y), br = has(x + 1, y + 1), bl = has(x, y + 1);
        const idx = (tl ? 1 : 0) | (tr ? 2 : 0) | (br ? 4 : 0) | (bl ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        /* doubled midpoints */
        const Tx = 2 * x + 1, Ty = 2 * y;          /* top    */
        const Rx = 2 * x + 2, Ry = 2 * y + 1;      /* right  */
        const Bx = 2 * x + 1, By = 2 * y + 2;      /* bottom */
        const Lx = 2 * x, Ly = 2 * y + 1;          /* left   */
        const center = (alpha(x, y) + alpha(x + 1, y) + alpha(x + 1, y + 1) + alpha(x, y + 1)) / 4 > 127;
        switch (idx) {
          case 1: link(Lx, Ly, Tx, Ty); break;
          case 2: link(Tx, Ty, Rx, Ry); break;
          case 3: link(Lx, Ly, Rx, Ry); break;
          case 4: link(Rx, Ry, Bx, By); break;
          case 5: if (center) { link(Tx, Ty, Rx, Ry); link(Lx, Ly, Bx, By); } else { link(Lx, Ly, Tx, Ty); link(Rx, Ry, Bx, By); } break;
          case 6: link(Tx, Ty, Bx, By); break;
          case 7: link(Lx, Ly, Bx, By); break;
          case 8: link(Lx, Ly, Bx, By); break;
          case 9: link(Tx, Ty, Bx, By); break;
          case 10: if (center) { link(Lx, Ly, Tx, Ty); link(Rx, Ry, Bx, By); } else { link(Tx, Ty, Rx, Ry); link(Lx, Ly, Bx, By); } break;
          case 11: link(Rx, Ry, Bx, By); break;
          case 12: link(Lx, Ly, Rx, Ry); break;
          case 13: link(Tx, Ty, Rx, Ry); break;
          case 14: link(Lx, Ly, Tx, Ty); break;
        }
      }
    }
    /* walk adjacency into loops */
    const loops = [];
    const deg = k => (adj.get(k) || []).length;
    const visited = new Set();
    for (const start of adj.keys()) {
      if (visited.has(start)) continue;
      if (deg(start) < 2 && visited.size > 0 && deg(start) === 0) continue;
      /* find a neighbour not visited to begin */
      let first = null;
      for (const nb of adj.get(start) || []) { if (!visited.has(nb)) { first = nb; break; } }
      if (first == null) continue;
      const loop = [];
      let prev = start, cur = first;
      let guard = 0;
      while (cur && guard++ < 400000) {
        visited.add(cur);
        const [px, py] = cur.split(',').map(Number);
        loop.push({ x: px / 2, y: py / 2 });
        let nxt = null;
        for (const nb of adj.get(cur) || []) { if (nb !== prev && !visited.has(nb)) { nxt = nb; break; } }
        if (nxt == null) {
          /* close: maybe back to start */
          for (const nb of adj.get(cur) || []) { if (nb === start && loop.length > 2) { nxt = null; break; } if (nb !== prev && visited.has(nb) && nb === start) { nxt = null; break; } }
          break;
        }
        prev = cur; cur = nxt;
      }
      if (loop.length >= 3) loops.push(loop);
    }
    return loops.map(lp => {
      const s = simplifyClosed(lp, tol);
      return s.length >= 3 ? s : lp;
    }).filter(lp => lp.length >= 3);
  }

  /* ============================================================
     3 · MASKS · COMPONENTS · BOOLEANS
     ============================================================ */
  /* rasterise shapes (fill+stroke → white) into a canvas covering rect */
  function rasterizeShapes(shapes, rect, opts = {}) {
    const w = Math.max(1, Math.ceil(rect.w)), h = Math.max(1, Math.ceil(rect.h));
    const c = P.makeCanvas(w, h), g = P.ctx2d(c);
    g.translate(-rect.x, -rect.y);
    shapes.forEach(sh => {
      const clone = JSON.parse(JSON.stringify(sh));
      if (opts.forceFill) clone.fill = opts.forceFill;
      else if (!clone.fill || clone.fill === 'none') clone.fill = '#fff';
      if (opts.forceStroke) { clone.stroke = opts.forceStroke; if (clone.strokeWidth == null) clone.strokeWidth = 2; }
      else if (!clone.stroke || clone.stroke === 'none') { /* keep no stroke */ }
      if (typeof clone.fill === 'object') clone.fill = '#fff';
      if (clone.stroke && typeof clone.stroke === 'object') clone.stroke = '#fff';
      if (clone.fill && clone.fill !== 'none' && (!clone.stroke || clone.stroke === 'none')) { /* fill only */ }
      try { P.drawShape(g, clone, 1); } catch (e) { }
    });
    return { canvas: c, rect };
  }
  function maskFromShapes(shapes, rect, opts) { return rasterizeShapes(shapes, rect, opts); }

  /* label 4-connected components of white pixels; returns {labels, count, w, h} */
  function labelComponents(imgData) {
    const { width: w, height: h, data } = imgData;
    const labels = new Int32Array(w * h);
    let count = 0;
    const stack = new Int32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (labels[i] || data[i * 4 + 3] <= 127) continue;
      count++;
      let sp = 0; stack[sp++] = i; labels[i] = count;
      while (sp > 0) {
        const p = stack[--sp];
        const px = p % w, py = (p / w) | 0;
        if (px > 0 && !labels[p - 1] && data[(p - 1) * 4 + 3] > 127) { labels[p - 1] = count; stack[sp++] = p - 1; }
        if (px < w - 1 && !labels[p + 1] && data[(p + 1) * 4 + 3] > 127) { labels[p + 1] = count; stack[sp++] = p + 1; }
        if (py > 0 && !labels[p - w] && data[(p - w) * 4 + 3] > 127) { labels[p - w] = count; stack[sp++] = p - w; }
        if (py < h - 1 && !labels[p + w] && data[(p + w) * 4 + 3] > 127) { labels[p + w] = count; stack[sp++] = p + w; }
      }
    }
    return { labels, count, w, h };
  }
  /* sample labels along a polyline (doc → mask coords via rect) */
  function componentsAlongPath(comp, rect, pts) {
    const touched = new Set();
    if (!pts.length) return touched;
    const sample = (x, y) => {
      const mx = Math.round(x - rect.x), my = Math.round(y - rect.y);
      if (mx < 0 || my < 0 || mx >= comp.w || my >= comp.h) return;
      const L = comp.labels[my * comp.w + mx];
      if (L) touched.add(L);
    };
    sample(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(d));
      for (let s = 1; s <= steps; s++) sample(a.x + (b.x - a.x) * s / steps, a.y + (b.y - a.y) * s / steps);
    }
    return touched;
  }
  /* build mask image containing only touched components */
  function maskOfComponents(comp, touched) {
    const { w, h, labels } = comp;
    const out = new ImageData(w, h);
    const d = out.data;
    for (let i = 0; i < w * h; i++) {
      if (touched.has(labels[i])) d[i * 4 + 3] = 255;
    }
    return out;
  }
  /* trace a mask ImageData (mask-space) → loops offset into doc space */
  function traceLoops(imgData, rect, tol = 1.6) {
    return traceMask(imgData, tol).map(lp => lp.map(p => ({ x: p.x + rect.x, y: p.y + rect.y })));
  }
  /* loops → shape {kind:'path'} */
  function loopsToShape(loops, style = {}) {
    const usable = loops.filter(l => l.length >= 3);
    if (!usable.length) return null;
    const main = polyToAnchors(usable[0], true);
    const shape = {
      kind: 'path', anchors: main, closed: true,
      fill: style.fill ?? '#1473e6', stroke: style.stroke ?? 'none',
      strokeWidth: style.strokeWidth ?? 0
    };
    if (usable.length > 1) shape.subs = usable.slice(1).map(l => polyToAnchors(l, true));
    return shape;
  }
  /* boolean: layer shape minus mask loops (doc-space) → new loops */
  function shapeMinusLoops(sh, loops, rect, tol = 1.6) {
    const base = rasterizeShapes([sh], rect, { forceFill: '#fff', forceStroke: null });
    const g = P.ctx2d(base.canvas);
    g.save();
    g.globalCompositeOperation = 'destination-out';
    g.translate(-rect.x, -rect.y);
    loops.forEach(lp => {
      g.beginPath();
      lp.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
      g.closePath(); g.fillStyle = '#fff'; g.fill();
    });
    g.restore();
    const img = P.ctx2d(base.canvas).getImageData(0, 0, base.canvas.width, base.canvas.height);
    return traceLoops(img, rect, tol);
  }

  /* ============================================================
     4 · TRANSFORMS
     ============================================================ */
  function matMul(A, B) {
    /* 3x3 affine [a b c d e f] = [a c e; b d f; 0 0 1] × B */
    return [
      A[0] * B[0] + A[2] * B[1],
      A[1] * B[0] + A[3] * B[1],
      A[0] * B[2] + A[2] * B[3],
      A[1] * B[2] + A[3] * B[3],
      A[0] * B[4] + A[2] * B[5] + A[4],
      A[1] * B[4] + A[3] * B[5] + A[5]
    ];
  }
  const matApply = (m, x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  const matRot = (a, cx, cy) => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), cx - cx * Math.cos(a) + cy * Math.sin(a), cy - cx * Math.sin(a) - cy * Math.cos(a)];
  const matScale = (sx, sy, cx, cy) => [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
  const matShear = (kx, ky, cx, cy) => [1, ky, kx, 1, -kx * cy, -ky * cx];

  /* solve homography from 4 point correspondences (src→dst), returns 8-array */
  function homography(src, dst) {
    const M = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i], { x: u, y: v } = dst[i];
      M.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u]);
      M.push([0, 0, 0, x, y, 1, -x * v, -y * v, v]);
    }
    /* gaussian elimination */
    for (let col = 0; col < 8; col++) {
      let piv = col;
      for (let r = col + 1; r < 8; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      if (Math.abs(M[piv][col]) < 1e-12) return null;
      if (piv !== col) { const t = M[col]; M[col] = M[piv]; M[piv] = t; }
      const d = M[col][col];
      for (let c = col; c <= 8; c++) M[col][c] /= d;
      for (let r = 0; r < 8; r++) {
        if (r === col) continue;
        const f = M[r][col];
        if (!f) continue;
        for (let c = col; c <= 8; c++) M[r][c] -= f * M[col][c];
      }
    }
    return M.map(r => r[8]);
  }

  /* transform a shape (affine mat 6-array or homography 8-array) — baked to path */
  function transformShape(sh, m) {
    const isPersp = Array.isArray(m) && m.length === 8;
    const apply = (x, y) => {
      if (isPersp) {
        const [a, b, c, d, e, f, g, h] = m;
        const w = g * x + h * y + 1;
        return { x: (a * x + c * y + e) / w, y: (b * x + d * y + f) / w };
      }
      return matApply(m, x, y);
    };
    /* bake any existing persp first */
    if (sh.persp) {
      const loops = flattenLoops(sh, 1.2);
      const main = loops[0] || [];
      sh.kind = 'path';
      sh.anchors = main.map(p => ({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: false }));
      sh.closed = true;
      if (loops.length > 1) sh.subs = loops.slice(1).map(l => l.map(p => ({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: false })));
      delete sh.persp;
      delete sh.x; delete sh.y; delete sh.w; delete sh.h; delete sh.cx; delete sh.cy;
      delete sh.rx; delete sh.ry; delete sh.r; delete sh.r1; delete sh.r2;
      delete sh.x1; delete sh.y1; delete sh.x2; delete sh.y2; delete sh.sides; delete sh.points; delete sh.name;
    }
    const xf = p => apply(p.x, p.y);
    if (sh.kind === 'path') {
      const mapA = A => A.map(a => {
        const p = xf(a);
        const o = a.ox || a.oy ? apply(a.x + a.ox, a.y + a.oy) : null;
        const ii = a.ix || a.iy ? apply(a.x + a.ix, a.y + a.iy) : null;
        return {
          x: p.x, y: p.y,
          ox: o ? o.x - p.x : 0, oy: o ? o.y - p.y : 0,
          ix: ii ? ii.x - p.x : 0, iy: ii ? ii.y - p.y : 0,
          smooth: a.smooth, w: a.w
        };
      });
      sh.anchors = mapA(sh.anchors);
      if (sh.subs) sh.subs = sh.subs.map(mapA);
      if (sh.strokeWidth != null && !isPersp) { /* width scales with avg scale factor */ }
      return sh;
    }
    /* parametric kinds → path */
    const loops = flattenLoops(sh, 1.2);
    const main = loops[0] || [];
    const newSh = {
      kind: 'path',
      anchors: main.map(p => { const q = xf(p); return { x: q.x, y: q.y, ix: 0, oy: 0, ox: 0, iy: 0, smooth: false }; }),
      closed: sh.kind !== 'line',
      fill: sh.fill, stroke: sh.stroke, strokeWidth: sh.strokeWidth, dash: sh.dash
    };
    if (loops.length > 1) newSh.subs = loops.slice(1).map(l => l.map(p => { const q = xf(p); return { x: q.x, y: q.y, ix: 0, oy: 0, ix: 0, iy: 0, smooth: false }; }));
    /* keep radius data out; delete old fields by replacing object */
    Object.keys(sh).forEach(k => delete sh[k]);
    Object.assign(sh, newSh);
    return sh;
  }

  /* perspective: build homography that foreshortens a bbox toward a vanishing point */
  function perspDragMat(b, vx, vy, dx, side = 'right') {
    const quad = side === 'right'
      ? [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }]
      : [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
    const cy = b.y + b.h / 2;
    const dst = quad.map(p => {
      if (side === 'right' ? Math.abs(p.x - (b.x + b.w)) < 1 : Math.abs(p.x - b.x) < 1) {
        const nx = p.x + dx;
        const k = Math.max(0.05, Math.min(20, Math.abs(vx - nx) / Math.max(1, Math.abs(vx - p.x))));
        return { x: nx, y: cy + (p.y - cy) * k };
      }
      return p;
    });
    return homography(quad, dst);
  }

  /* ============================================================
     5 · DATA-LAYER TRANSLATION & BOUNDS
     ============================================================ */
  function translateLayer(l, dx, dy) {
    if (!l) return;
    if (l.type === 'graph' && l.graph) { l.graph.x = (l.graph.x || 0) + dx; l.graph.y = (l.graph.y || 0) + dy; }
    else if (l.type === 'blend' && l.blend) { P.translateShape(l.blend.a, dx, dy); P.translateShape(l.blend.b, dx, dy); }
    else if (l.type === 'mesh' && l.mesh) { l.mesh.x = (l.mesh.x || 0) + dx; l.mesh.y = (l.mesh.y || 0) + dy; }
    else if (l.type === 'symbols' && l.instances) l.instances.forEach(i => { i.x += dx; i.y += dy; });
  }
  function layerBounds(l) {
    if (!l) return null;
    if (l.type === 'graph' && l.graph) return { x: l.graph.x || 0, y: l.graph.y || 0, w: l.graph.w || 0, h: l.graph.h || 0 };
    if (l.type === 'mesh' && l.mesh) return { x: l.mesh.x || 0, y: l.mesh.y || 0, w: l.mesh.w || 0, h: l.mesh.h || 0 };
    if (l.type === 'blend' && l.blend) {
      const b1 = P.shapeBounds(l.blend.a), b2 = P.shapeBounds(l.blend.b);
      const x = Math.min(b1.x, b2.x), y = Math.min(b1.y, b2.y);
      return { x, y, w: Math.max(b1.x + b1.w, b2.x + b2.w) - x, h: Math.max(b1.y + b1.h, b2.y + b2.h) - y };
    }
    if (l.type === 'symbols' && l.instances) {
      if (!l.instances.length) return { x: 0, y: 0, w: 0, h: 0 };
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      l.instances.forEach(i => {
        const s = (i.s || 1) * 40;
        x0 = Math.min(x0, i.x - s); y0 = Math.min(y0, i.y - s);
        x1 = Math.max(x1, i.x + s); y1 = Math.max(y1, i.y + s);
      });
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    if (l.type === 'vector' && l.shape) return P.shapeBounds(l.shape);
    if (l.type === 'text' && l.text) return P.textBounds(l.text);
    if (l.type === 'raster') return { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height };
    return null;
  }

  /* ============================================================
     6 · PAINT — gradient / freeform / pattern fills, var stroke
     ============================================================ */
  function hexA(hex, a) {
    if (a == null || a >= 1) return hex;
    const c = P.hexToRgb(hex);
    const h = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${h(c.r)}${h(c.g)}${h(c.b)}${h(Math.round(a * 255))}`;
  }
  function defaultGradient(c0, c1, type = 'linear', angle = 90) {
    return { type, angle, stops: [{ t: 0, color: c0 || '#ffffff', alpha: 1 }, { t: 1, color: c1 || '#000000', alpha: 1 }] };
  }
  function makeCanvasGradient(g, f, b) {
    if (f.type === 'radial') {
      const grd = g.createRadialGradient(b.x + b.w / 2, b.y + b.h / 2, 0, b.x + b.w / 2, b.y + b.h / 2, Math.max(b.w, b.h) / 2 || 1);
      (f.stops || []).forEach(s => grd.addColorStop(clamp(s.t, 0, 1), hexA(s.color || '#000', s.alpha)));
      return grd;
    }
    const a = (f.angle ?? 90) * Math.PI / 180;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const len = (Math.abs(Math.cos(a)) * b.w + Math.abs(Math.sin(a)) * b.h) / 2 || 1;
    const grd = g.createLinearGradient(cx - Math.cos(a) * len, cy - Math.sin(a) * len, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    (f.stops || []).forEach(s => grd.addColorStop(clamp(s.t, 0, 1), hexA(s.color || '#000', s.alpha)));
    return grd;
  }
  const _patCache = new Map();
  function makePattern(g, f) {
    const preset = f.preset || 'checker';
    const c1 = f.color || '#1473e6', c2 = f.color2 || '#ffffff';
    let c = _patCache.get(preset + c1 + c2);
    if (!c) {
      const s = preset === 'noise' ? 64 : 16;
      c = P.makeCanvas(s, s);
      const x = P.ctx2d(c);
      x.fillStyle = f.bg || 'transparent';
      if (preset === 'checker') { x.fillStyle = c1; x.fillRect(0, 0, s, s); x.fillStyle = c2; x.fillRect(0, 0, s / 2, s / 2); x.fillRect(s / 2, s / 2, s / 2, s / 2); }
      else if (preset === 'dots') { x.fillStyle = c2; x.fillRect(0, 0, s, s); x.fillStyle = c1; x.beginPath(); x.arc(s / 2, s / 2, s / 5, 0, 7); x.fill(); }
      else if (preset === 'stripes') { x.fillStyle = c2; x.fillRect(0, 0, s, s); x.fillStyle = c1; for (let i = -s; i < s; i += 6) x.fillRect(i, 0, 3, s); }
      else if (preset === 'grid') { x.fillStyle = c2; x.fillRect(0, 0, s, s); x.strokeStyle = c1; x.lineWidth = 2; x.strokeRect(0, 0, s, s); }
      else if (preset === 'noise') {
        const img = x.createImageData(s, s);
        for (let i = 0; i < s * s; i++) { const v = Math.random() * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = Math.random() > .5 ? 255 : 0; }
        x.putImageData(img, 0, 0);
      }
      _patCache.set(preset + c1 + c2, c);
    }
    return g.createPattern(c, 'repeat');
  }
  /* drawShape fill hook — returns true when handled */
  function drawFill(g, sh, path) {
    const f = sh.fill;
    if (!f || typeof f !== 'object') return false;
    const b = P.shapeBounds(sh);
    if (f.type === 'linear' || f.type === 'radial') {
      g.fillStyle = makeCanvasGradient(g, f, b);
      g.fill(path);
      if (f.dither || (P.Settings && P.Settings.gradDither)) ditherOver(g, path, b, f.ditherAmount || 0.035);
      return true;
    }
    if (f.type === 'freeform') {
      g.save();
      g.clip(path);
      const pts = f.points || [];
      pts.forEach(pt => {
        const r = Math.max(4, pt.r || Math.max(b.w, b.h) / 3);
        const grd = g.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r);
        grd.addColorStop(0, hexA(pt.color || '#fff', pt.alpha ?? 1));
        grd.addColorStop(1, hexA(pt.color || '#fff', 0));
        g.fillStyle = grd;
        g.fillRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
      });
      g.restore();
      return true;
    }
    if (f.type === 'pattern') {
      if (f.preset === 'custom' && window.StudioPattern) {
        const pat = StudioPattern.canvasPattern(g, f);
        if (pat) { g.fillStyle = pat; g.fill(path); return true; }
      }
      g.fillStyle = makePattern(g, f);
      g.fill(path);
      return true;
    }
    return false;
  }
  /* gradient dithering: a tiled blue-ish noise overlay (soft-light-like) clipped to the shape breaks banding */
  let _ditherTile = null;
  function ditherTile() {
    if (_ditherTile) return _ditherTile;
    const c = P.makeCanvas(64, 64), gg = P.ctx2d(c); const im = gg.createImageData(64, 64); const d = im.data;
    for (let i = 0; i < d.length; i += 4) { const v = Math.random() < .5 ? 0 : 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    gg.putImageData(im, 0, 0); _ditherTile = c; return c;
  }
  function ditherOver(g, path, b, amount) {
    try {
      g.save(); g.clip(path); g.globalAlpha = Math.max(.01, Math.min(.3, amount)); g.globalCompositeOperation = 'overlay';
      g.fillStyle = g.createPattern(ditherTile(), 'repeat'); g.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
      g.restore();
    } catch (e) { g.restore(); }
  }
  /* variable-width stroke — subdivide segments, lerp widths */
  function strokeVar(g, sh) {
    const A = sh.anchors;
    if (!A || A.length < 2) return false;
    const base = sh.strokeWidth || 4;
    const wOf = a => (a.w != null ? a.w : base);
    g.save();
    g.strokeStyle = sh.stroke && sh.stroke !== 'none' ? sh.stroke : '#000';
    g.lineCap = 'round'; g.lineJoin = 'round';
    const segs = [];
    const n = A.length;
    const count = sh.closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = A[i], b = A[(i + 1) % n];
      segs.push([a, b, wOf(a), wOf(b)]);
    }
    segs.forEach(([a, b, w0, w1]) => {
      const c1x = a.x + (a.ox || 0), c1y = a.y + (a.oy || 0);
      const c2x = b.x + (b.ix || 0), c2y = b.y + (b.iy || 0);
      const steps = 8;
      let px = a.x, py = a.y;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps, u = 1 - t;
        const x = u * u * u * a.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * b.x;
        const y = u * u * u * a.y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * b.y;
        g.lineWidth = Math.max(.5, w0 + (w1 - w0) * t);
        g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
        px = x; py = y;
      }
    });
    g.restore();
    return true;
  }
  function lerpColor(c1, c2, t) {
    if (typeof c1 !== 'string' || typeof c2 !== 'string') return c1;
    if (c1 === 'none') return c2;
    if (c2 === 'none') return c1;
    try {
      const a = P.hexToRgb(c1), b = P.hexToRgb(c2);
      return P.rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
    } catch (e) { return c1; }
  }

  /* lens-flare starburst (shape kind 'flare') */
  function renderFlare(g, sh) {
    const cx = sh.cx || 0, cy = sh.cy || 0, s = Math.abs(sh.size || 100);
    const rays = Math.max(4, Math.min(32, sh.rays || 8));
    const halo = sh.halo == null ? 0.5 : sh.halo;
    g.save();
    const cg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(2, s * 0.34));
    cg.addColorStop(0, 'rgba(255,255,255,.96)');
    cg.addColorStop(0.35, 'rgba(255,238,180,.6)');
    cg.addColorStop(1, 'rgba(255,200,90,0)');
    g.fillStyle = cg;
    g.beginPath(); g.arc(cx, cy, Math.max(2, s * 0.34), 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + (sh.rot || 0);
      const len = s * (i % 2 ? 0.55 : 1);
      const ex = cx + Math.cos(a) * len, ey = cy + Math.sin(a) * len;
      const rg = g.createLinearGradient(cx, cy, ex, ey);
      rg.addColorStop(0, 'rgba(255,255,255,.85)');
      rg.addColorStop(1, 'rgba(255,220,120,0)');
      g.strokeStyle = rg;
      g.lineWidth = Math.max(1, s * 0.05);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke();
    }
    if (halo > 0) {
      for (let k = 1; k <= 3; k++) {
        const r = s * (0.4 + k * 0.3) * (0.65 + halo * 0.5);
        g.strokeStyle = 'rgba(255,215,140,' + Math.max(0.04, 0.3 * halo / k).toFixed(3) + ')';
        g.lineWidth = Math.max(1, s * 0.022);
        g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
      }
    }
    g.restore();
  }

  /* ============================================================
     7 · ARTBOARDS & SLICES
     ============================================================ */
  function ensureDoc() {
    if (!P.Doc) return false;
    const D = P.Doc;
    if (!D.artboards) { D.artboards = [{ id: uid(), name: 'Artboard 1', x: 0, y: 0, w: D.width, h: D.height, bg: null }]; D.activeAB = 0; }
    if (!D.symbols) D.symbols = [];
    if (!D.slices) D.slices = [];
    return true;
  }
  Bus.on('doc', () => { ensureDoc(); });
  function addArtboard(x, y, w, h) {
    if (!ensureDoc()) return null;
    const D = P.Doc;
    const ab = { id: uid(), name: `Artboard ${D.artboards.length + 1}`, x: Math.round(x), y: Math.round(y), w: Math.max(10, Math.round(w)), h: Math.max(10, Math.round(h)), bg: null };
    D.artboards.push(ab);
    D.activeAB = D.artboards.length - 1;
    return ab;
  }
  function deleteArtboard(i) {
    if (!ensureDoc()) return;
    const D = P.Doc;
    if (D.artboards.length <= 1) { D.artboards[0] = { id: uid(), name: 'Artboard 1', x: 0, y: 0, w: D.width, h: D.height, bg: null }; D.activeAB = 0; return; }
    D.artboards.splice(i, 1);
    D.activeAB = clamp(D.activeAB, 0, D.artboards.length - 1);
  }
  function dupArtboard(i) {
    if (!ensureDoc()) return null;
    const D = P.Doc;
    const src = D.artboards[clamp(i, 0, D.artboards.length - 1)];
    const ab = Object.assign({}, src, { id: uid(), name: src.name + ' copy', x: src.x + 24, y: src.y + 24 });
    D.artboards.splice(clamp(i, 0, D.artboards.length - 1) + 1, 0, ab);
    D.activeAB = D.artboards.indexOf(ab);
    return ab;
  }
  function hitArtboard(x, y) {
    if (!ensureDoc()) return -1;
    const D = P.Doc;
    for (let i = D.artboards.length - 1; i >= 0; i--) {
      const a = D.artboards[i];
      if (x >= a.x && y >= a.y && x <= a.x + a.w && y <= a.y + a.h) return i;
    }
    return -1;
  }
  const activeArtboard = () => (ensureDoc() && P.Doc.artboards[P.Doc.activeAB]) || null;

  function addSlice(x, y, w, h) {
    if (!ensureDoc()) return null;
    const D = P.Doc;
    const s = { id: uid(), name: `Slice ${D.slices.length + 1}`, x: Math.round(x), y: Math.round(y), w: Math.max(4, Math.round(w)), h: Math.max(4, Math.round(h)) };
    D.slices.push(s);
    return s;
  }
  function deleteSlice(i) { if (ensureDoc()) P.Doc.slices.splice(i, 1); }
  function hitSlice(x, y) {
    if (!ensureDoc()) return -1;
    const S = P.Doc.slices;
    for (let i = S.length - 1; i >= 0; i--) {
      const s = S[i];
      if (x >= s.x && y >= s.y && x <= s.x + s.w && y <= s.y + s.h) return i;
    }
    return -1;
  }

  /* ============================================================
     8 · SYMBOLS
     ============================================================ */
  function newSymbolFromLayer(l) {
    if (!ensureDoc() || !l) return null;
    const snap = { name: l.name || 'Symbol' };
    if (l.type === 'raster') { snap.type = 'raster'; snap.pixels = l.canvas.toDataURL('image/png'); snap.bx = l.x; snap.by = l.y; }
    else if (l.type === 'vector') { snap.type = 'vector'; snap.shape = JSON.parse(JSON.stringify(l.shape)); }
    else if (l.type === 'text') { snap.type = 'text'; snap.text = JSON.parse(JSON.stringify(l.text)); }
    else return null;
    const sym = { id: uid(), name: `Symbol ${P.Doc.symbols.length + 1}`, snap };
    P.Doc.symbols.push(sym);
    return sym;
  }
  const _symCache = new Map();
  function symbolCanvas(sym) {
    let entry = _symCache.get(sym.id);
    if (entry && entry.v === sym.v) return entry;
    const snap = sym.snap;
    let bounds;
    if (snap.type === 'raster') bounds = { x: snap.bx || 0, y: snap.by || 0, w: 0, h: 0 };
    else if (snap.type === 'vector') bounds = P.shapeBounds(snap.shape);
    else bounds = P.textBounds(snap.text);
    const pad = 6;
    const w = Math.max(4, Math.ceil(bounds.w + pad * 2)), h = Math.max(4, Math.ceil(bounds.h + pad * 2));
    const c = P.makeCanvas(w, h), g = P.ctx2d(c);
    if (snap.type === 'raster') {
      /* async decode cached */
      if (!entry || !entry.decoded) {
        entry = entry || { v: sym.v };
        const img = new Image();
        img.onload = () => { entry.decoded = true; entry.img = img; entry.ready = true; _symCache.set(sym.id, entry); P.markDirty(); };
        img.src = snap.pixels;
        entry.img = entry.img || null;
      }
      if (entry.img) g.drawImage(entry.img, -(snap.bx || 0) + pad, -(snap.by || 0) + pad);
      else { /* placeholder until decoded */ g.fillStyle = '#888'; g.fillRect(0, 0, w, h); }
    } else if (snap.type === 'vector') {
      g.translate(-bounds.x + pad, -bounds.y + pad);
      P.drawShape(g, snap.shape, 1);
    } else {
      g.translate(-bounds.x + pad, -bounds.y + pad);
      P.drawText(g, snap.text);
    }
    const out = { v: sym.v, canvas: c, ox: bounds.x - pad, oy: bounds.y - pad, ready: true };
    _symCache.set(sym.id, out);
    return out;
  }
  function findSymbol(id) { return ensureDoc() && P.Doc.symbols.find(s => s.id === id); }
  function addInstance(layer, x, y, opts = {}) {
    if (!ensureDoc()) return null;
    if (!layer || layer.type !== 'symbols') return null;
    const inst = {
      symId: opts.symId, x, y,
      s: opts.s ?? 1, rot: opts.rot ?? 0,
      tint: opts.tint ?? null, tintAmt: opts.tintAmt ?? .6,
      alpha: opts.alpha ?? 1, style: opts.style || 'none'
    };
    layer.instances.push(inst);
    return inst;
  }
  function renderSymbols(g, l) {
    if (!l.instances || !l.instances.length) return;
    l.instances.forEach(inst => {
      const sym = findSymbol(inst.symId);
      if (!sym) return;
      const sc = symbolCanvas(sym);
      if (!sc || !sc.canvas) return;
      g.save();
      g.globalAlpha *= clamp(inst.alpha ?? 1, 0, 1);
      g.translate(inst.x, inst.y);
      if (inst.rot) g.rotate(inst.rot);
      const s = inst.s || 1;
      g.scale(s, s);
      if (inst.style === 'blur') g.filter = 'blur(3px)';
      else if (inst.style === 'mono') g.filter = 'grayscale(1)';
      else if (inst.style === 'glow') g.shadowColor = '#7fd4ff', g.shadowBlur = 12;
      g.drawImage(sc.canvas, -sc.canvas.width / 2, -sc.canvas.height / 2);
      g.filter = 'none';
      if (inst.tint) {
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = hexA(inst.tint, clamp(inst.tintAmt ?? .6, 0, 1));
        g.fillRect(-sc.canvas.width / 2, -sc.canvas.height / 2, sc.canvas.width, sc.canvas.height);
        g.globalCompositeOperation = 'source-over';
      }
      g.restore();
    });
  }
  /* find symbol layer (create on demand) */
  function symbolLayer(create = true) {
    if (!ensureDoc()) return null;
    let l = P.Doc.layers.find(x => x.type === 'symbols' && !x.locked);
    if (!l && create) {
      l = P.createLayer({ type: 'symbols', name: 'Symbols', instances: [] });
      P.Doc.layers.push(l);
      P.Doc.active = P.Doc.layers.length - 1;
      Bus.emit('layers');
    }
    return l;
  }
  function instancesAt(x, y, radius = 26) {
    const out = [];
    P.Doc.layers.forEach(l => {
      if (l.type !== 'symbols' || !l.visible || l.locked) return;
      l.instances.forEach((inst, i) => {
        const d = Math.hypot(inst.x - x, inst.y - y);
        if (d < radius * (inst.s || 1)) out.push({ l, inst, i, d });
      });
    });
    return out.sort((a, b) => a.d - b.d);
  }

  /* ============================================================
     9 · GRAPHS
     ============================================================ */
  const GRAPH_COLORS = ['#1473e6', '#ffd666', '#3ddc97', '#ff6b6b', '#a78bfa', '#4dd0e1', '#f78ca0', '#c0e8a4'];
  function defaultGraphData(kind) {
    return {
      cats: ['Q1', 'Q2', 'Q3', 'Q4'],
      series: [
        { name: 'Series A', values: [64, 55, 81, 72] },
        { name: 'Series B', values: [43, 68, 52, 60] }
      ]
    };
  }
  function newGraph(kind, rect) {
    return {
      kind, x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h),
      data: defaultGraphData(kind),
      opts: { labels: true, legend: true, grid: true, colors: GRAPH_COLORS.slice(0, 6) }
    };
  }
  function renderGraph(g, l) {
    const gr = l.graph; if (!gr) return;
    const { x, y, w, h } = gr;
    const o = gr.opts || {}, data = gr.data || defaultGraphData(gr.kind);
    const colors = o.colors || GRAPH_COLORS;
    const cats = data.cats || [], series = data.series || [];
    g.save();
    /* panel */
    g.fillStyle = 'rgba(23,26,32,.92)';
    roundRect(g, x, y, w, h, 8); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1; g.stroke();
    const padL = 40, padR = 14, padT = 14, padB = 26;
    const legendH = (o.legend && series.length) ? 18 : 0;
    const px = x + padL, py = y + padT, pw = Math.max(10, w - padL - padR), ph = Math.max(10, h - padT - padB - legendH);
    const maxV = maxOfData(data, gr.kind);
    const minV = gr.kind === 'scatter' || gr.kind === 'radar' ? 0 : Math.min(0, maxOfData(data, gr.kind, true));
    g.font = '11px system-ui, sans-serif';
    g.textBaseline = 'middle';

    if (o.grid && gr.kind !== 'pie' && gr.kind !== 'radar') {
      g.strokeStyle = 'rgba(255,255,255,.08)';
      g.fillStyle = 'rgba(255,255,255,.5)';
      g.textAlign = 'right';
      const ticks = 4;
      for (let i = 0; i <= ticks; i++) {
        const v = minV + (maxV - minV) * i / ticks;
        const yy = py + ph - ph * i / ticks;
        g.beginPath(); g.moveTo(px, yy); g.lineTo(px + pw, yy); g.stroke();
        g.fillText(fmtNum(v), px - 6, yy);
      }
    }
    g.textAlign = 'center';
    const nC = Math.max(1, cats.length);
    const colW = pw / nC;

    switch (gr.kind) {
      case 'column': case 'stacked': {
        const nS = Math.max(1, series.length);
        cats.forEach((c, ci) => {
          let stackBase = 0;
          series.forEach((s, si) => {
            const v = +s.values[ci] || 0;
            const bw = gr.kind === 'stacked' ? colW * .7 : colW * .7 / nS;
            const bx = gr.kind === 'stacked'
              ? px + ci * colW + colW * .15
              : px + ci * colW + colW * .15 + si * bw;
            const bh = ph * (v - minV) / (maxV - minV || 1);
            const by = gr.kind === 'stacked'
              ? py + ph - ph * (v + stackBase - minV) / (maxV - minV || 1)
              : py + ph - bh;
            g.fillStyle = colors[si % colors.length];
            roundRect(g, bx, gr.kind === 'stacked' ? by : by, bw - 1, gr.kind === 'stacked' ? py + ph - by : bh, 3);
            g.fill();
            if (gr.kind === 'stacked') stackBase += v;
            if (o.labels && gr.kind !== 'stacked') { g.fillStyle = '#e8edf7'; g.textAlign = 'center'; g.fillText(fmtNum(v), bx + bw / 2, by - 7); }
          });
          g.fillStyle = 'rgba(255,255,255,.65)'; g.textAlign = 'center';
          g.fillText(String(c), px + ci * colW + colW / 2, py + ph + 13);
        });
        break;
      }
      case 'bar': {
        const nS = Math.max(1, series.length);
        cats.forEach((c, ci) => {
          series.forEach((s, si) => {
            const v = +s.values[ci] || 0;
            const bh = ph / nC * .7 / nS;
            const by = py + ci * (ph / nC) + (ph / nC) * .15 + si * bh;
            const bw = pw * (v - minV) / (maxV - minV || 1);
            g.fillStyle = colors[si % colors.length];
            roundRect(g, px, by, Math.max(1, bw), bh - 1, 3); g.fill();
            if (o.labels) { g.fillStyle = '#e8edf7'; g.textAlign = 'left'; g.fillText(fmtNum(v), px + Math.max(1, bw) + 5, by + bh / 2); }
          });
          g.fillStyle = 'rgba(255,255,255,.65)'; g.textAlign = 'right';
          g.fillText(String(c), px - 6, py + ci * (ph / nC) + ph / nC / 2);
        });
        break;
      }
      case 'stackedbar': {
        const rowH = ph / nC;
        cats.forEach((c, ci) => {
          const bh = rowH * .7;
          const by = py + ci * rowH + rowH * .15;
          let stack = px;
          series.forEach((s, si) => {
            const v = +s.values[ci] || 0;
            const bw = Math.max(1, pw * (v - minV) / (maxV - minV || 1));
            g.fillStyle = colors[si % colors.length];
            roundRect(g, stack, by, bw, bh - 1, 3); g.fill();
            stack += bw;
          });
          g.fillStyle = 'rgba(255,255,255,.65)'; g.textAlign = 'right';
          g.fillText(String(c), px - 6, by + bh / 2);
        });
        break;
      }
      case 'line': case 'area': {
        series.forEach((s, si) => {
          const pts = cats.map((c, ci) => ({ x: px + ci * colW + colW / 2, y: py + ph - ph * ((+s.values[ci] || 0) - minV) / (maxV - minV || 1) }));
          if (gr.kind === 'area' && pts.length) {
            g.fillStyle = hexA(colors[si % colors.length], .3);
            g.beginPath(); g.moveTo(pts[0].x, py + ph);
            pts.forEach(p => g.lineTo(p.x, p.y));
            g.lineTo(pts[pts.length - 1].x, py + ph); g.closePath(); g.fill();
          }
          g.strokeStyle = colors[si % colors.length]; g.lineWidth = 2;
          g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke();
          pts.forEach(p => { g.fillStyle = colors[si % colors.length]; g.beginPath(); g.arc(p.x, p.y, 3, 0, 7); g.fill(); });
          if (o.labels) { g.fillStyle = '#e8edf7'; g.textAlign = 'center'; pts.forEach(p => g.fillText(fmtNum(valsOf(s, cats)[pts.indexOf(p)] ?? ''), p.x, p.y - 9)); }
        });
        cats.forEach((c, ci) => { g.fillStyle = 'rgba(255,255,255,.65)'; g.textAlign = 'center'; g.fillText(String(c), px + ci * colW + colW / 2, py + ph + 13); });
        break;
      }
      case 'pie': {
        const s0 = series[0] || { values: [] };
        const vals = cats.map((c, ci) => Math.max(0, +s0.values[ci] || 0));
        const total = vals.reduce((a, b) => a + b, 0) || 1;
        const cx = px + pw / 2, cy = py + ph / 2, r = Math.min(pw, ph) / 2 - 4;
        let a0 = -Math.PI / 2;
        vals.forEach((v, i) => {
          const a1 = a0 + v / total * Math.PI * 2;
          g.fillStyle = colors[i % colors.length];
          g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r, a0, a1); g.closePath(); g.fill();
          if (o.labels && v / total > .04) {
            const am = (a0 + a1) / 2;
            g.fillStyle = '#fff'; g.textAlign = 'center';
            g.fillText(Math.round(v / total * 100) + '%', cx + Math.cos(am) * r * .62, cy + Math.sin(am) * r * .62);
          }
          a0 = a1;
        });
        break;
      }
      case 'scatter': {
        series.forEach((s, si) => {
          cats.forEach((c, ci) => {
            const v = +s.values[ci] || 0;
            const jx = px + ci * colW + colW / 2 + ((si % 2) ? colW * .16 : -colW * .16) * (si > 1 ? 1 : 1);
            const jy = py + ph - ph * (v - minV) / (maxV - minV || 1);
            g.fillStyle = hexA(colors[si % colors.length], .85);
            g.beginPath(); g.arc(jx, jy, 4.5, 0, 7); g.fill();
          });
          g.fillStyle = 'rgba(255,255,255,.65)'; g.textAlign = 'center';
        });
        cats.forEach((c, ci) => { g.fillStyle = 'rgba(255,255,255,.65)'; g.textAlign = 'center'; g.fillText(String(c), px + ci * colW + colW / 2, py + ph + 13); });
        break;
      }
      case 'radar': {
        const cx = px + pw / 2, cy = py + ph / 2, R = Math.min(pw, ph) / 2 - 6;
        const n = Math.max(3, cats.length);
        g.strokeStyle = 'rgba(255,255,255,.12)';
        for (let ring = 1; ring <= 4; ring++) {
          g.beginPath();
          for (let i = 0; i <= n; i++) {
            const a = -Math.PI / 2 + i / n * Math.PI * 2;
            const rr = R * ring / 4;
            const xx = cx + Math.cos(a) * rr, yy = cy + Math.sin(a) * rr;
            i ? g.lineTo(xx, yy) : g.moveTo(xx, yy);
          }
          g.stroke();
        }
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + i / n * Math.PI * 2;
          g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
          g.fillStyle = 'rgba(255,255,255,.65)'; g.textAlign = 'center';
          g.fillText(String(cats[i] ?? ''), cx + Math.cos(a) * (R + 10), cy + Math.sin(a) * (R + 10));
        }
        series.forEach((s, si) => {
          g.strokeStyle = colors[si % colors.length]; g.fillStyle = hexA(colors[si % colors.length], .18);
          g.beginPath();
          cats.forEach((c, ci) => {
            const v = +s.values[ci] || 0;
            const a = -Math.PI / 2 + ci / n * Math.PI * 2;
            const rr = R * (v - minV) / (maxV - minV || 1);
            const xx = cx + Math.cos(a) * rr, yy = cy + Math.sin(a) * rr;
            ci ? g.lineTo(xx, yy) : g.moveTo(xx, yy);
          });
          g.closePath(); g.fill(); g.stroke();
        });
        break;
      }
    }
    /* legend */
    if (o.legend && series.length) {
      let lx = px;
      const ly = y + h - 12;
      g.textAlign = 'left'; g.textBaseline = 'middle';
      series.forEach((s, si) => {
        g.fillStyle = colors[si % colors.length];
        g.fillRect(lx, ly - 4, 10, 8);
        g.fillStyle = 'rgba(255,255,255,.75)';
        g.fillText(s.name || `Series ${si + 1}`, lx + 14, ly);
        lx += 14 + g.measureText(s.name || `Series ${si + 1}`).width + 16;
      });
    }
    g.restore();
  }
  function valsOf(s) { return s.values || []; }
  function maxOfData(data, kind, wantMin) {
    let m = wantMin ? 0 : -Infinity;
    (data.series || []).forEach(s => (s.values || []).forEach(v => {
      v = +v || 0;
      if (wantMin) m = Math.min(m, v); else m = Math.max(m, v);
    }));
    if (!wantMin && m === -Infinity) m = 1;
    if (wantMin && m === 0) m = 0;
    if (!wantMin && m === 0) m = 1;
    return m;
  }
  function fmtNum(v) { return Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v * 100) / 100); }
  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, r);
    else { g.rect(x, y, w, h); }
  }

  /* ============================================================
     10 · BLEND
     ============================================================ */
  function newBlend(shapeA, shapeB, steps = 8) {
    return { a: JSON.parse(JSON.stringify(shapeA)), b: JSON.parse(JSON.stringify(shapeB)), steps };
  }
  function renderBlend(g, l) {
    const bl = l.blend; if (!bl) return;
    const steps = clamp(bl.steps || 8, 1, 60);
    const closed = !!(bl.a.closed && bl.b.closed);
    const N = 48;
    const pa = resamplePoly(flattenLoops(bl.a, 1.5)[0] || [], N, closed);
    const pb = resamplePoly(flattenLoops(bl.b, 1.5)[0] || [], N, closed);
    if (pa.length < 2 || pb.length < 2) return;
    const fillA = typeof bl.a.fill === 'string' ? bl.a.fill : '#1473e6';
    const fillB = typeof bl.b.fill === 'string' ? bl.b.fill : '#1473e6';
    const stA = typeof bl.a.stroke === 'string' ? bl.a.stroke : 'none';
    const stB = typeof bl.b.stroke === 'string' ? bl.b.stroke : 'none';
    const wA = bl.a.strokeWidth || 0, wB = bl.b.strokeWidth || 0;
    g.save();
    for (let k = 1; k <= steps; k++) {
      const t = k / (steps + 1);
      const pts = pa.map((p, i) => ({ x: p.x + (pb[i].x - p.x) * t, y: p.y + (pb[i].y - p.y) * t }));
      g.beginPath();
      pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
      if (closed) g.closePath();
      const fill = fillA === 'none' || fillB === 'none' ? (fillA === 'none' ? fillB : fillA) : lerpColor(fillA, fillB, t);
      if (fill && fill !== 'none') { g.fillStyle = fill; g.fill(); }
      const stroke = stA === 'none' && stB === 'none' ? 'none' : (stA === 'none' ? stB : stB === 'none' ? stA : lerpColor(stA, stB, t));
      if (stroke !== 'none' && (wA || wB)) {
        g.strokeStyle = stroke; g.lineWidth = wA + (wB - wA) * t;
        g.lineJoin = 'round'; g.lineCap = 'round';
        g.stroke();
      }
    }
    g.restore();
  }

  /* ============================================================
     11 · GRADIENT MESH
     ============================================================ */
  function newMesh(rect, rows = 4, cols = 4, sampler) {
    rows = clamp(Math.round(rows), 2, 12); cols = clamp(Math.round(cols), 2, 12);
    const nodes = [];
    for (let r = 0; r <= rows; r++) {
      const row = [];
      for (let c = 0; c <= cols; c++) {
        const x = rect.x + rect.w * c / cols, y = rect.y + rect.h * r / rows;
        const col = sampler ? sampler(x, y) : (r + c) % 2 ? '#1473e6' : '#ffd666';
        row.push({ x, y, color: col || '#888888' });
      }
      nodes.push(row);
    }
    return { x: rect.x, y: rect.y, w: rect.w, h: rect.h, rows, cols, nodes };
  }
  function renderMesh(g, l) {
    const m = l.mesh; if (!m || !m.nodes) return;
    const { rows, cols, nodes } = m;
    const sub = 5;
    g.save();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const n00 = nodes[r][c], n10 = nodes[r][c + 1], n01 = nodes[r + 1][c], n11 = nodes[r + 1][c + 1];
        for (let sy = 0; sy < sub; sy++) {
          for (let sx = 0; sx < sub; sx++) {
            const u0 = sx / sub, u1 = (sx + 1) / sub, v0 = sy / sub, v1 = (sy + 1) / sub;
            const px = (u, v) => ({
              x: (n00.x * (1 - u) + n10.x * u) * (1 - v) + (n01.x * (1 - u) + n11.x * u) * v,
              y: (n00.y * (1 - u) + n10.y * u) * (1 - v) + (n01.y * (1 - u) + n11.y * u) * v
            });
            const col = (u, v) => {
              const cA = P.hexToRgb(n00.color), cB = P.hexToRgb(n10.color), cC = P.hexToRgb(n01.color), cD = P.hexToRgb(n11.color);
              const L = (a, b, t) => a + (b - a) * t;
              const r = L(L(cA.r, cB.r, u), L(cC.r, cD.r, u), v);
              const gg = L(L(cA.g, cB.g, u), L(cC.g, cD.g, u), v);
              const b2 = L(L(cA.b, cB.b, u), L(cC.b, cD.b, u), v);
              return P.rgbToHex(r, gg, b2);
            };
            const cm = col((u0 + u1) / 2, (v0 + v1) / 2);
            const p0 = px(u0, v0), p1 = px(u1, v0), p2 = px(u1, v1), p3 = px(u0, v1);
            g.fillStyle = cm;
            g.beginPath();
            g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.lineTo(p3.x, p3.y);
            g.closePath(); g.fill();
          }
        }
      }
    }
    g.restore();
  }
  function hitMeshNode(m, x, y, tol = 9) {
    if (!m || !m.nodes) return null;
    let best = null, bd = tol;
    m.nodes.forEach((row, r) => row.forEach((n, c) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bd) { bd = d; best = { r, c }; }
    }));
    return best;
  }

  /* ============================================================
     12 · TEXT → VECTOR OUTLINES
     ============================================================ */
  /* ------------------------------------------------------------
     12b · TEXT → GLYPH OUTLINES (v1.9)
     The browser gives no access to font outlines, so the glyphs are rasterised with the real
     text engine at a high supersampling factor (≥ 220 px per em, up to 8×) and traced back
     into Bézier paths: every connected glyph becomes one compound path (outer contour + its
     counters / holes, even-odd), corners stay sharp, curves get smooth tangents. Works for
     any font / weight / style, rotated, sheared, scaled, outlined, vertical and curved text
     because it uses PAS.drawText itself.                                                    */
  function textGeometryOf(t) {
    const T = Object.assign({}, t); T.color = '#000'; T.shadow = null; T.outline = null; T.effects = null;
    const b = P.textBounds(T);
    const pad = Math.max(10, (T.size || 24) * 0.7);
    const w0 = Math.max(4, b.w + pad * 2), h0 = Math.max(4, b.h + pad * 2);
    let k = Math.min(8, Math.max(3, Math.ceil(300 / Math.max(6, T.size || 24))));
    const maxPix = 14e6; if (w0 * h0 * k * k > maxPix) k = Math.max(1, Math.floor(Math.sqrt(maxPix / (w0 * h0))));
    const W = Math.ceil(w0 * k), H = Math.ceil(h0 * k);
    const c = P.makeCanvas(W, H), g = P.ctx2d(c);
    g.scale(k, k); g.translate(-b.x + pad, -b.y + pad);
    try { P.drawText(g, T); } catch (e) { return { loops: [], k, off: { x: 0, y: 0 } }; }
    const img = g.getImageData(0, 0, W, H);
    const raw = traceMask(img, Math.max(0.5, k * 0.18));
    const off = { x: b.x - pad, y: b.y - pad };
    const loops = raw.map(lp => lp.map(p => ({ x: p.x / k + off.x, y: p.y / k + off.y }))).filter(lp => lp.length >= 3);
    return { loops, k, off };
  }
  const loopArea = pts => { let a = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p.x * q.y - q.x * p.y; } return a / 2; };
  const loopBox = pts => { let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18; pts.forEach(p => { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };
  const pip = (pts, x, y) => { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / ((b.y - a.y) || 1e-12) + a.x) inside = !inside; } return inside; };
  /* polyline (already simplified) → anchors with corner detection */
  function fitGlyphLoop(pts, cornerDeg = 46) {
    const n = pts.length; if (n < 3) return null;
    const out = [];
    const cosLim = Math.cos(cornerDeg * Math.PI / 180);
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n], cur = pts[i], next = pts[(i + 1) % n];
      const ax = cur.x - prev.x, ay = cur.y - prev.y, bx = next.x - cur.x, by = next.y - cur.y;
      const la = Math.hypot(ax, ay) || 1e-9, lb = Math.hypot(bx, by) || 1e-9;
      const cosT = (ax * bx + ay * by) / (la * lb);
      const corner = cosT < cosLim;           /* turn sharper than cornerDeg → corner anchor */
      if (corner) out.push({ x: cur.x, y: cur.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: false });
      else {
        /* Catmull-Rom style tangent, each handle ≤ 1/3 of the neighbouring span */
        let tx = next.x - prev.x, ty = next.y - prev.y; const lt = Math.hypot(tx, ty) || 1e-9; tx /= lt; ty /= lt;
        const hi = Math.min(la, lb) / 3 * (la / Math.max(la, lb) < .35 || lb / Math.max(la, lb) < .35 ? .8 : 1);
        out.push({ x: cur.x, y: cur.y, ix: -tx * Math.min(hi, la / 3), iy: -ty * Math.min(hi, la / 3), ox: tx * Math.min(hi, lb / 3), oy: ty * Math.min(hi, lb / 3), smooth: true });
      }
    }
    return out;
  }
  /** text object → [{shape, char, box}] — one editable compound path per connected glyph */
  function textToGlyphShapes(t, opts = {}) {
    const { loops } = textGeometryOf(t);
    if (!loops.length) return [];
    const tol = opts.tolerance ?? Math.max(0.12, (t.size || 24) / 400);
    const simp = loops.map(lp => simplifyClosed(lp, tol)).filter(lp => lp.length >= 3 && Math.abs(loopArea(lp)) > 0.05);
    const boxes = simp.map(loopBox);
    /* containment depth → glyph roots (depth 0) + their holes / islands */
    const depth = simp.map((lp, i) => { let d = 0; const p = lp[0]; for (let j = 0; j < simp.length; j++) { if (j === i) continue; const B = boxes[j]; if (p.x < B.x || p.x > B.x + B.w || p.y < B.y || p.y > B.y + B.h) continue; if (pip(simp[j], p.x, p.y)) d++; } return d; });
    const roots = simp.map((_, i) => i).filter(i => depth[i] === 0);
    const owner = i => { if (depth[i] === 0) return i; const p = simp[i][0]; let best = -1, bestA = 1e18; roots.forEach(r => { const B = boxes[r]; if (p.x < B.x || p.x > B.x + B.w || p.y < B.y || p.y > B.y + B.h) return; if (pip(simp[r], p.x, p.y)) { const a = Math.abs(loopArea(simp[r])); if (a < bestA) { bestA = a; best = r; } } }); return best; };
    const groups = new Map(); roots.forEach(r => groups.set(r, []));
    simp.forEach((lp, i) => { if (depth[i] === 0) return; const o = owner(i); if (o >= 0) groups.get(o).push(i); });
    const fill = typeof t.color === 'string' ? t.color : '#000000';
    const strokeOn = t.outline && t.outline.w > 0;
    /* map glyphs to characters when the layout is simple (no rotation / curve) */
    let charBoxes = null;
    if (!t.rot && !t.skewX && !(t.curved && t.curved.enabled) && (t.sx == null || t.sx === 1) && (t.sy == null || t.sy === 1)) { try { charBoxes = P.textCharBoxes(t); } catch (e) { charBoxes = null; } }
    const out = [];
    const sorted = [...groups.keys()].sort((a, b) => (boxes[a].y + boxes[a].h / 2 > boxes[b].y + boxes[b].h + 2) ? 1 : (boxes[b].y + boxes[b].h / 2 > boxes[a].y + boxes[a].h + 2) ? -1 : boxes[a].x - boxes[b].x);
    sorted.forEach(r => {
      const main = fitGlyphLoop(simp[r]); if (!main) return;
      const subs = groups.get(r).map(i => fitGlyphLoop(simp[i])).filter(Boolean);
      const shape = { kind: 'path', anchors: main, closed: true, fill, stroke: strokeOn ? (t.outline.color || '#000') : 'none', strokeWidth: strokeOn ? t.outline.w * 2 : 0 };
      if (subs.length) { shape.subs = subs; shape.fillRule = 'evenodd'; }
      const box = boxes[r]; let ch = null, best = null;
      if (charBoxes && charBoxes.length) {
        const cx = box.x + box.w / 2, cy = box.y + box.h / 2; let bd = 1e18;
        charBoxes.forEach(cb => { if (!cb.ch || !cb.ch.trim()) return; const d = Math.abs(cb.x + cb.w / 2 - cx) + (cy < cb.y - cb.h || cy > cb.y + cb.h * 1.6 ? 1e6 : 0); if (d < bd) { bd = d; best = cb; } });
        if (best && bd < Math.max(best.w, 4) * 1.2) ch = best.ch; else best = null;
      }
      out.push({ shape, char: ch, box, _cb: best || null, _area: Math.abs(loopArea(simp[r])) });
    });
    /* multi-contour glyphs (i j ! ? : ; é …): join the detached pieces into ONE compound path —
       by character box when known, else a small piece stacked right above/below a bigger one */
    const join = (host, piece) => {
      host.shape.subs = (host.shape.subs || []).concat([piece.shape.anchors], piece.shape.subs || []); host.shape.fillRule = 'evenodd';
      const bx = Math.min(host.box.x, piece.box.x), by = Math.min(host.box.y, piece.box.y);
      host.box = { x: bx, y: by, w: Math.max(host.box.x + host.box.w, piece.box.x + piece.box.w) - bx, h: Math.max(host.box.y + host.box.h, piece.box.y + piece.box.h) - by };
      host._area += piece._area;
    };
    const size = t.size || 24;
    for (let i = out.length - 1; i >= 0; i--) {
      const g = out[i]; let host = null;
      if (g._cb) host = out.find((h, j) => j !== i && h._cb === g._cb && h._area >= g._area && !(h._area === g._area && j > i));
      else if (!charBoxes) {
        const cands = out.filter((h, j) => j !== i && h._area > g._area * 4 && !(g.box.x + g.box.w < h.box.x - size * .05 || g.box.x > h.box.x + h.box.w + size * .05) && Math.min(Math.abs(g.box.y + g.box.h - h.box.y), Math.abs(h.box.y + h.box.h - g.box.y)) < size * .3);
        if (cands.length === 1 && g._area < 0.2 * cands[0]._area && !(g.box.x < cands[0].box.x + cands[0].box.w && g.box.x + g.box.w > cands[0].box.x && g.box.y < cands[0].box.y + cands[0].box.h && g.box.y + g.box.h > cands[0].box.y && g.box.w > cands[0].box.w * .9)) host = cands[0];
      }
      if (host) { join(host, g); out.splice(i, 1); }
    }
    out.forEach(g => { delete g._cb; delete g._area; });
    return out;
  }
  /** whole text as one compound path (legacy API, now vector-quality) */
  function textToShape(t) {
    const glyphs = textToGlyphShapes(t);
    if (!glyphs.length) return null;
    const first = glyphs[0].shape;
    const shape = { kind: 'path', anchors: first.anchors, closed: true, fill: first.fill, stroke: first.stroke, strokeWidth: first.strokeWidth, fillRule: 'evenodd', subs: [] };
    (first.subs || []).forEach(sb => shape.subs.push(sb));
    glyphs.slice(1).forEach(g => { shape.subs.push(g.shape.anchors); (g.shape.subs || []).forEach(sb => shape.subs.push(sb)); });
    if (!shape.subs.length) delete shape.subs;
    return shape;
  }

  /* ============================================================
     13 · SVG EXPORT
     ============================================================ */
  const BLEND_CSS = {
    'source-over': 'normal', multiply: 'multiply', screen: 'screen', overlay: 'overlay',
    darken: 'darken', lighten: 'lighten', 'color-dodge': 'color-dodge', 'color-burn': 'color-burn',
    hardLight: 'hard-light', softLight: 'soft-light', difference: 'difference', exclusion: 'exclusion',
    hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity'
  };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const n2 = v => Math.round(v * 100) / 100;

  function alphaBBox(canvas) {
    const g = P.ctx2d(canvas);
    const { width: w, height: h } = canvas;
    const d = g.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] > 2) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function layerImageHref(l) {
    /* embed a layer (with mask applied) as PNG data URL */
    let src = null;
    try { src = P.layerSource(l); } catch (e) { return null; }
    if (!src) return null;
    let c = src;
    if (l.mask && l.mask.enabled) {
      c = P.makeCanvas(src.width, src.height);
      const g = P.ctx2d(c);
      g.drawImage(src, 0, 0);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(l.mask.canvas, 0, 0);
    }
    const bb = l.type === 'raster' ? alphaBBox(c) : { x: 0, y: 0, w: c.width, h: c.height };
    if (!bb) return null;
    const t = P.makeCanvas(bb.w, bb.h);
    P.ctx2d(t).drawImage(c, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
    return { href: t.toDataURL('image/png'), x: bb.x, y: bb.y, w: bb.w, h: bb.h };
  }
  function fillAttr(sh, defs, idp) {
    const f = sh.fill;
    if (!f || f === 'none') return 'fill="none"';
    if (typeof f === 'string') return `fill="${esc(f)}"`;
    if ((f.type === 'linear' || f.type === 'radial') && f.stops && f.stops.length) {
      const id = `g${idp.i++}`;
      const b = P.shapeBounds(sh);
      let el;
      if (f.type === 'linear') {
        const a = (f.angle ?? 90) * Math.PI / 180;
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        const len = (Math.abs(Math.cos(a)) * b.w + Math.abs(Math.sin(a)) * b.h) / 2 || 1;
        el = `<linearGradient id="${id}" x1="${n2(cx - Math.cos(a) * len)}" y1="${n2(cy - Math.sin(a) * len)}" x2="${n2(cx + Math.cos(a) * len)}" y2="${n2(cy + Math.sin(a) * len)}" gradientUnits="userSpaceOnUse">`;
      } else {
        el = `<radialGradient id="${id}" cx="${n2(b.x + b.w / 2)}" cy="${n2(b.y + b.h / 2)}" r="${n2(Math.max(b.w, b.h) / 2)}" gradientUnits="userSpaceOnUse">`;
      }
      f.stops.forEach(s => { el += `<stop offset="${n2(clamp(s.t, 0, 1))}" stop-color="${esc(s.color || '#000')}" stop-opacity="${s.alpha ?? 1}"/>`; });
      el += `</linearGradient>`.replace('linear', f.type === 'radial' ? 'radial' : 'linear');
      defs.push(el);
      return `fill="url(#${id})"`;
    }
    /* freeform / pattern → raster fallback handled by caller */
    return null;
  }
  function pathD(sh) {
    const loops = flattenLoops(sh, 1.2);
    let d = '';
    loops.forEach(lp => {
      if (!lp.length) return;
      d += `M${n2(lp[0].x)} ${n2(lp[0].y)}`;
      for (let i = 1; i < lp.length; i++) d += `L${n2(lp[i].x)} ${n2(lp[i].y)}`;
      d += 'Z';
    });
    return d;
  }
  function shapeSVG(sh, defs, idp) {
    /* complex fills/strokes → raster fallback */
    const f = sh.fill;
    const complexFill = f && typeof f === 'object' && f.type !== 'linear' && f.type !== 'radial';
    const varW = sh.kind === 'path' && sh.anchors && sh.anchors.some(a => a.w != null);
    if (complexFill || varW || sh.persp) return null;
    const strokeAttr = (sh.stroke && sh.stroke !== 'none')
      ? `stroke="${esc(typeof sh.stroke === 'string' ? sh.stroke : '#000')}" stroke-width="${n2(sh.strokeWidth || 1)}" stroke-linejoin="round" stroke-linecap="round"`
      : 'stroke="none"';
    const dash = (sh.dash && sh.dash.length) ? ` stroke-dasharray="${sh.dash.join(' ')}"` : '';
    const fill = fillAttr(sh, defs, idp);
    if (fill === null) return null;
    switch (sh.kind) {
      case 'rect': return `<rect x="${n2(Math.min(sh.x, sh.x + sh.w))}" y="${n2(Math.min(sh.y, sh.y + sh.h))}" width="${n2(Math.abs(sh.w))}" height="${n2(Math.abs(sh.h))}" rx="${n2(sh.r || 0)}" ${fill} ${strokeAttr}${dash}/>`;
      case 'ellipse': return `<ellipse cx="${n2(sh.cx)}" cy="${n2(sh.cy)}" rx="${n2(Math.abs(sh.rx))}" ry="${n2(Math.abs(sh.ry))}" ${fill} ${strokeAttr}${dash}/>`;
      case 'line': return `<line x1="${n2(sh.x1)}" y1="${n2(sh.y1)}" x2="${n2(sh.x2)}" y2="${n2(sh.y2)}" ${strokeAttr} stroke-width="${n2(sh.strokeWidth || 1)}" stroke-linecap="round"${dash}/>`;
      case 'polygon': {
        let pts = '';
        for (let i = 0; i < sh.sides; i++) {
          const a = (sh.rot || 0) - Math.PI / 2 + i * Math.PI * 2 / sh.sides;
          pts += `${n2(sh.cx + Math.cos(a) * sh.r)},${n2(sh.cy + Math.sin(a) * sh.r)} `;
        }
        return `<polygon points="${pts.trim()}" ${fill} ${strokeAttr}${dash}/>`;
      }
      case 'star': {
        let pts = '';
        for (let i = 0; i < sh.points * 2; i++) {
          const r = i % 2 ? sh.r2 : sh.r1;
          const a = (sh.rot || 0) - Math.PI / 2 + i * Math.PI / sh.points;
          pts += `${n2(sh.cx + Math.cos(a) * r)},${n2(sh.cy + Math.sin(a) * r)} `;
        }
        return `<polygon points="${pts.trim()}" ${fill} ${strokeAttr}${dash}/>`;
      }
      case 'path': {
        /* bezier d from anchors (crisper than flattened) */
        let d = '';
        const A = sh.anchors;
        if (A && A.length) {
          d += `M${n2(A[0].x)} ${n2(A[0].y)}`;
          const n = A.length;
          const count = sh.closed ? n : n - 1;
          for (let i = 1; i <= count; i++) {
            const a = A[i - 1], b = A[i % n];
            if (a.ox || a.oy || b.ix || b.iy) d += `C${n2(a.x + (a.ox || 0))} ${n2(a.y + (a.oy || 0))},${n2(b.x + (b.ix || 0))} ${n2(b.y + (b.iy || 0))},${n2(b.x)} ${n2(b.y)}`;
            else d += `L${n2(b.x)} ${n2(b.y)}`;
          }
          if (sh.closed) d += 'Z';
        }
        (sh.subs || []).forEach(sub => {
          if (!sub.length) return;
          d += `M${n2(sub[0].x)} ${n2(sub[0].y)}`;
          for (let i = 1; i < sub.length; i++) {
            const a = sub[i - 1], b = sub[i];
            if (a.ox || a.oy || b.ix || b.iy) d += `C${n2(a.x + (a.ox || 0))} ${n2(a.y + (a.oy || 0))},${n2(b.x + (b.ix || 0))} ${n2(b.y + (b.iy || 0))},${n2(b.x)} ${n2(b.y)}`;
            else d += `L${n2(b.x)} ${n2(b.y)}`;
          }
          d += 'Z';
        });
        if (!d) return null;
        return `<path d="${d}" ${fill} ${strokeAttr}${dash}/>`;
      }
      default: return null; /* custom → raster */
    }
  }
  function textSVG(t, defs, idp) {
    const parts = [];
    const weight = t.weight || (t.bold ? 700 : 400);
    const style = t.italic ? 'italic' : 'normal';
    const anchor = t.align === 'center' ? 'middle' : t.align === 'right' ? 'end' : 'start';
    const fill = typeof t.color === 'string' ? t.color : '#fff';
    let xf = '';
    if (t.rot || (t.sx != null && t.sx !== 1) || (t.sy != null && t.sy !== 1) || t.skewX) {
      const sx = t.sx ?? 1, sy = t.sy ?? 1;
      const parts2 = [`translate(${n2(t.x)} ${n2(t.y)})`];
      if (t.rot) parts2.push(`rotate(${n2(t.rot * 180 / Math.PI)})`);
      if (sx !== 1 || sy !== 1) parts2.push(`scale(${n2(sx)} ${n2(sy)})`);
      if (t.skewX) parts2.push(`skewX(${n2(t.skewX * 180 / Math.PI)})`);
      parts2.push(`translate(${n2(-t.x)} ${n2(-t.y)})`);
      xf = ` transform="${parts2.join(' ')}"`;
    }
    const common = ` font-family="${esc(t.font || 'Arial')}" font-size="${n2(t.size)}" font-weight="${weight}" font-style="${style}" text-anchor="${anchor}" fill="${esc(fill)}"`;
    const deco = t.underline ? ' text-decoration="underline"' : '';
    const ls = t.charSpacing ? ` letter-spacing="${n2(t.charSpacing)}"` : '';
    let strokeA = '';
    if (t.outline && t.outline.w > 0) strokeA = ` stroke="${esc(t.outline.color || '#000')}" stroke-width="${n2(t.outline.w * 2)}" paint-order="stroke"`;
    let filter = '';
    if (t.shadow && (t.shadow.blur || t.shadow.x || t.shadow.y)) {
      const id = `f${idp.i++}`;
      defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${n2(t.shadow.x || 0)}" dy="${n2(t.shadow.y || 0)}" stdDeviation="${n2((t.shadow.blur || 0) / 2)}" flood-color="${esc(t.shadow.color || '#000')}"/></filter>`);
      filter = ` filter="url(#${id})"`;
    }
    if (t.curved && t.curved.enabled && t.curved.mode === 'path' && t.curved.anchors && t.curved.anchors.length > 1) {
      const id = `p${idp.i++}`;
      const tmp = { kind: 'path', anchors: t.curved.anchors, closed: !!t.curved.closed };
      defs.push(`<path id="${id}" d="${pathD(tmp)}" fill="none"/>`);
      parts.push(`<text${common}${deco}${ls}${strokeA}${filter}${xf}><textPath href="#${id}" startOffset="0">${esc(String(t.content ?? '').replace(/\n/g, ' '))}</textPath></text>`);
      return parts.join('');
    }
    let lines = String(t.content ?? '').split('\n');
    if (t.vertical) {
      const out = [];
      lines.forEach(ln => { if (!ln) out.push(''); else [...ln].forEach(c => out.push(c)); });
      lines = out;
    } else if (t.width && t.width > 4) {
      /* simple wrap approximation for export: keep original lines (canvas export is pixel-accurate) */
    }
    const lh = t.size * 1.22 * (t.lh ?? 1);
    if (lines.length === 1) {
      parts.push(`<text x="${n2(t.x)}" y="${n2(t.y)}"${common}${deco}${ls}${strokeA}${filter}${xf}>${esc(lines[0])}</text>`);
    } else {
      const spans = lines.map((ln, i) => `<tspan x="${n2(t.x)}" dy="${i === 0 ? 0 : n2(lh)}">${esc(ln)}</tspan>`).join('');
      parts.push(`<text x="${n2(t.x)}" y="${n2(t.y)}"${common}${deco}${ls}${strokeA}${filter}${xf}>${spans}</text>`);
    }
    return parts.join('');
  }
  function docToSVG(opts = {}) {
    if (!P.Doc) return '';
    const r = opts.rect || { x: 0, y: 0, w: P.Doc.width, h: P.Doc.height };
    const defs = [];
    const idp = { i: 1 };
    const body = [];
    P.Doc.layers.forEach(l => {
      if (!l.visible || l.opacity === 0) return;
      const op = l.opacity != null && l.opacity !== 1 ? ` opacity="${n2(l.opacity)}"` : '';
      const mix = l.blend && l.blend !== 'source-over' ? ` style="mix-blend-mode:${BLEND_CSS[l.blend] || 'normal'}"` : '';
      const gid = `L${l.id}`;
      const open = (op || mix || l.groupId) ? `<g id="${gid}"${op}${mix}>` : '';
      const close = open ? '</g>' : '';
      let inner = '';
      const rasterFallback = () => {
        const im = layerImageHref(l);
        if (im) inner += `<image x="${n2(im.x)}" y="${n2(im.y)}" width="${n2(im.w)}" height="${n2(im.h)}" href="${im.href}"/>`;
      };
      if (l.type === 'raster') rasterFallback();
      else if (l.type === 'vector' && l.shape) {
        const el = shapeSVG(l.shape, defs, idp);
        if (el) inner += el;
        else rasterFallback();
      } else if (l.type === 'text' && l.text) inner += textSVG(l.text, defs, idp);
      else if (l.type === 'blend' && l.blend) {
        /* emit interpolated paths */
        const steps = clamp(l.blend.steps || 8, 1, 60);
        const closed = !!(l.blend.a.closed && l.blend.b.closed);
        const N = 48;
        const pa = resamplePoly(flattenLoops(l.blend.a, 1.5)[0] || [], N, closed);
        const pb = resamplePoly(flattenLoops(l.blend.b, 1.5)[0] || [], N, closed);
        if (pa.length > 1 && pb.length > 1) {
          const fillA = typeof l.blend.a.fill === 'string' ? l.blend.a.fill : '#1473e6';
          const fillB = typeof l.blend.b.fill === 'string' ? l.blend.b.fill : '#1473e6';
          for (let k = 1; k <= steps; k++) {
            const t = k / (steps + 1);
            let d = '';
            pa.forEach((p, i) => {
              const x = p.x + (pb[i].x - p.x) * t, y = p.y + (pb[i].y - p.y) * t;
              d += (i ? 'L' : 'M') + n2(x) + ' ' + n2(y);
            });
            if (closed) d += 'Z';
            const fill = fillA === 'none' || fillB === 'none' ? (fillA === 'none' ? fillB : fillA) : lerpColor(fillA, fillB, t);
            inner += `<path d="${d}" fill="${fill && fill !== 'none' ? esc(fill) : 'none'}" stroke="none"/>`;
          }
        } else rasterFallback();
      } else rasterFallback(); /* graph / mesh / symbols */
      body.push(open + inner + close);
    });
    let out = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${n2(r.w)}" height="${n2(r.h)}" viewBox="${n2(r.x)} ${n2(r.y)} ${n2(r.w)} ${n2(r.h)}">`;
    if (defs.length) out += `<defs>${defs.join('')}</defs>`;
    out += body.join('');
    out += '</svg>';
    return out;
  }

  /* ============================================================
     14 · PDF EXPORT (real PDF 1.4, FlateDecode RGB + alpha SMask)
     ============================================================ */
  async function flate(u8) {
    const cs = new CompressionStream('deflate');
    const stream = new Blob([u8]).stream().pipeThrough(cs);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  async function docToPDF(opts = {}) {
    if (!P.Doc) throw new Error('No document');
    const c = P.flattenCanvas({ transparent: true, rect: opts.rect });
    const w = c.width, h = c.height;
    const img = P.ctx2d(c).getImageData(0, 0, w, h);
    const rgb = new Uint8Array(w * h * 3);
    const alp = new Uint8Array(w * h);
    const src = img.data;
    for (let i = 0, j = 0; i < w * h; i++, j += 4) {
      rgb[i * 3] = src[j]; rgb[i * 3 + 1] = src[j + 1]; rgb[i * 3 + 2] = src[j + 2];
      alp[i] = src[j + 3];
    }
    const [rgbC, alpC] = await Promise.all([flate(rgb), flate(alp)]);
    const content = `q\n${w} 0 0 ${h} 0 0 cm\n/Im1 Do\nQ\n`;
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let pos = 0;
    const push = data => {
      const u8 = typeof data === 'string' ? enc.encode(data) : data;
      chunks.push(u8); pos += u8.length;
    };
    const obj = (num, body, streamData) => {
      offsets[num] = pos;
      push(`${num} 0 obj\n${body}\n`);
      if (streamData) {
        push('stream\n');
        push(streamData);
        push('\nendstream\n');
      }
      push('endobj\n');
    };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>`);
    obj(4, `<< /Length ${content.length} >>`, enc.encode(content));
    obj(5, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask 6 0 R /Length ${rgbC.length} >>`, rgbC);
    obj(6, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${alpC.length} >>`, alpC);
    const xrefPos = pos;
    let xref = `xref\n0 7\n0000000000 65535 f \n`;
    for (let i = 1; i <= 6; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    push(xref);
    push(`trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
    const total = chunks.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    chunks.forEach(b => { out.set(b, off); off += b.length; });
    return new Blob([out], { type: 'application/pdf' });
  }

  /* ============================================================
     15 · PERSPECTIVE GRID GEOMETRY (screen aid)
     ============================================================ */
  function perspGridLines(cfg) {
    const { horizon, vpDist, size, planes } = cfg;
    const lines = [];
    const D = size || 3000;
    const vy = horizon;
    const vxL = -vpDist, vxR = vpDist;
    /* horizon */
    lines.push([{ x: -D, y: vy }, { x: D, y: vy }]);
    /* verticals converging to VPs (perspective floor lines) */
    for (let k = -14; k <= 14; k++) {
      const x0 = k * 160;
      if (planes !== 'right') lines.push([{ x: x0, y: vy }, { x: vxL, y: vy - D }]);
      if (planes !== 'left') lines.push([{ x: x0, y: vy }, { x: vxR, y: vy - D }]);
      if (planes !== 'right') lines.push([{ x: x0, y: vy }, { x: vxL, y: vy + D }]);
      if (planes !== 'left') lines.push([{ x: x0, y: vy }, { x: vxR, y: vy + D }]);
    }
    /* horizontals (depth lines) */
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const y = vy + D * t * t;
      const y2 = vy - D * t * t;
      lines.push([{ x: -D, y }, { x: D, y }]);
      lines.push([{ x: -D, y: y2 }, { x: D, y: y2 }]);
    }
    /* side walls verticals */
    for (let k = 1; k <= 8; k++) {
      const t = k / 8;
      lines.push([{ x: vxL + (0 - vxL) * t, y: vy }, { x: vxL + (0 - vxL) * t * t, y: vy + D }]);
      lines.push([{ x: vxR + (0 - vxR) * t, y: vy }, { x: vxR + (0 - vxR) * t * t, y: vy - D }]);
    }
    return lines;
  }

  /* ============================================================
     PUBLIC API
     ============================================================ */
  return {
    /* geometry */
    flattenShape, flattenLoops, anchorsToPoly, polyLength, pointAt, resamplePoly,
    simplifyDP, simplifyClosed, chaikin, polyToAnchors, boundsOfPoly, pathFromShape,
    applyPersp,
    /* raster / trace / boolean */
    traceMask, rasterizeShapes, maskFromShapes, labelComponents, componentsAlongPath,
    maskOfComponents, traceLoops, loopsToShape, shapeMinusLoops,
    /* transforms */
    matMul, matApply, matRot, matScale, matShear, homography, transformShape, perspDragMat,
    /* data layers */
    translateLayer, layerBounds,
    /* paint */
    drawFill, strokeVar, makeCanvasGradient, makePattern, defaultGradient, hexA, lerpColor, renderFlare,
    /* artboards / slices */
    ensureDoc, addArtboard, deleteArtboard, dupArtboard, hitArtboard, activeArtboard,
    addSlice, deleteSlice, hitSlice,
    /* symbols */
    newSymbolFromLayer, renderSymbols, symbolLayer, addInstance, instancesAt, findSymbol,
    /* graphs */
    newGraph, renderGraph, defaultGraphData, GRAPH_COLORS, roundRect, fmtNum,
    /* blend / mesh */
    newBlend, renderBlend, newMesh, renderMesh, hitMeshNode,
    /* text outlines */
    textToShape, textToGlyphShapes, textGeometryOf, fitGlyphLoop,
    /* export */
    docToSVG, docToPDF, alphaBBox, layerImageHref,
    /* perspective */
    perspGridLines
  };
})();
window.VEC = VEC;
