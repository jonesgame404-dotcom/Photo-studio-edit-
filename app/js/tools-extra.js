/* ============================================================
   PHOTO ART STUDIO — tools-extra.js
   Advanced tool handlers: path editing, generators, transforms,
   shape build, symbols, graphs, artboards, slices, measure,
   perspective. Registers into Tools.internals.handlers.
   Loaded after tools.js, before ui.js.
   ============================================================ */
(function () {
  'use strict';
  const P = window.PAS;
  const PI = Math.PI, TAU = PI * 2;
  let I = null;
  let tiles = null;
  const ui = () => window.UI || {};
  const toast = (m, k) => { const u = ui(); if (u.toast) u.toast(m, k); };
  const hint = m => P.Bus.emit('hint', m);
  const V = () => window.VEC;
  const ts = id => I.ts(id);
  const doc = () => P.Doc;

  /* ================= helpers ================= */
  function guard() { if (!doc()) { toast('Open or create a document first', 'err'); return false; } return true; }
  function isVec(l) { return !!l && l.type === 'vector' && !!l.shape; }
  function vecLayers() { return (doc() ? doc().layers : []).filter(isVec); }
  function pushLayer(l) { doc().layers.push(l); doc().active = doc().layers.length - 1; P.Bus.emit('layers'); }
  function commitLayer(l, label) { pushLayer(l); P.markDirty(); P.History.pushFull(label); P.Bus.emit('props'); }
  function touch(l, label) {
    if (!l) return;
    l._vdirty = true; l._pix = true;
    P.invalidateLayer(l);
    if (label) P.History.pushFull(label);
    P.markDirty();
  }
  function requestRender() { if (P.requestRender) P.requestRender(); }
  function layerB(l) {
    if (!l) return null;
    if (l.type === 'vector') return P.shapeBounds(l.shape);
    if (l.type === 'text') return P.textBounds(l.text);
    if (l.type === 'graph') { const g = l.graph; return g ? { x: g.x, y: g.y, w: g.w, h: g.h } : null; }
    if (l.type === 'blend' || l.type === 'mesh') {
      try { return V().layerBounds ? V().layerBounds(l) : P.shapeBounds(l.blend ? l.blend.a : { kind: 'rect', x: 0, y: 0, w: 10, h: 10 }); } catch (e) { return { x: 0, y: 0, w: 100, h: 100 }; }
    }
    const w = l.width || (l.canvas ? l.canvas.width : 0), h = l.height || (l.canvas ? l.canvas.height : 0);
    return { x: l.x || 0, y: l.y || 0, w, h };
  }
  function fillOf(id) {
    const s = ts(id);
    if (s.fillMode === 'None') return 'none';
    if (s.fillMode === 'Gradient') return (s.fillGrad && typeof s.fillGrad === 'object') ? JSON.parse(JSON.stringify(s.fillGrad)) : (V() ? V().defaultGradient(P.Colors.fg, P.Colors.bg) : P.Colors.fg);
    if (s.fillMode === 'Pattern') return { type: 'pattern', preset: s.patternPreset || 'checker', color: P.Colors.fg, color2: P.Colors.bg };
    return s.fill || P.Colors.fg;
  }
  function strokeOf(id) {
    const s = ts(id);
    if (s.strokeMode === 'None') return 'none';
    if (s.strokeMode === 'Colour') return s.stroke || P.Colors.bg;
    return s.stroke || P.Colors.fg;
  }
  function swOf(id, d) { const s = ts(id); return s.sw ?? d ?? 4; }

  /* ---------- path geometry (relative handles!) ---------- */
  function shapeLoops(sh) { try { return V().flattenLoops(sh, 1.2); } catch (e) { return []; } }
  function ptSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = x1 + dx * t, y = y1 + dy * t;
    return { d: Math.hypot(px - x, py - y), t, x, y };
  }
  /* nearest point on shape stroke (all loops) */
  function pathHit(sh, x, y, tol) {
    const loops = shapeLoops(sh);
    let best = null;
    loops.forEach((lp, li) => {
      const n = lp.length;
      if (n < 2) return;
      for (let i = 0; i < n; i++) {
        const a = lp[i], b = lp[(i + 1) % n];
        const r = ptSeg(x, y, a.x, a.y, b.x, b.y);
        if (r.d < tol && (!best || r.d < best.d)) best = { d: r.d, li, i, t: r.t, x: r.x, y: r.y };
      }
    });
    return best;
  }
  function anchorArrays(sh) {
    const out = [{ a: sh.anchors || [], main: true }];
    (sh.subs || []).forEach(sub => { if (sub && sub.length) out.push({ a: sub, main: false }); });
    return out;
  }
  function hitAnchor(sh, x, y, tol) {
    let best = null;
    anchorArrays(sh).forEach(({ a, main }) => {
      a.forEach((an, i) => {
        const d = Math.hypot(an.x - x, an.y - y);
        if (d <= tol && (!best || d < best.d)) best = { d, arr: a, i, main, an };
      });
    });
    return best;
  }
  /* nearest segment of an anchor array → {i, t, d} (i = start vertex) */
  function nearestSeg(arr, x, y, closed) {
    const n = arr.length;
    let best = null;
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = arr[i], b = arr[(i + 1) % n];
      const ax = a.x, ay = a.y;
      const c1x = ax + (a.ox || 0), c1y = ay + (a.oy || 0);
      const c2x = b.x + (b.ix || 0), c2y = b.y + (b.iy || 0);
      const bx = b.x, by = b.y;
      for (let s = 0; s <= 12; s++) {
        const t = s / 12, u = 1 - t;
        const px = u * u * u * ax + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * bx;
        const py = u * u * u * ay + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * by;
        const d = Math.hypot(px - x, py - y);
        if (!best || d < best.d) best = { d, i, t };
      }
    }
    return best;
  }
  /* de Casteljau insert — handles stored RELATIVE to anchors */
  function insertAt(arr, i, t) {
    const n = arr.length;
    if (n < 2) return null;
    const a = arr[i], b = arr[(i + 1) % n];
    const P0 = { x: a.x, y: a.y };
    const P1 = { x: a.x + (a.ox || 0), y: a.y + (a.oy || 0) };
    const P2 = { x: b.x + (b.ix || 0), y: b.y + (b.iy || 0) };
    const P3 = { x: b.x, y: b.y };
    const L = (A, B, f) => ({ x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f });
    const Q0 = L(P0, P1, t), Q1 = L(P1, P2, t), Q2 = L(P2, P3, t);
    const R0 = L(Q0, Q1, t), R1 = L(Q1, Q2, t), S = L(R0, R1, t);
    a.ox = Q0.x - a.x; a.oy = Q0.y - a.y;
    b.ix = Q2.x - b.x; b.iy = Q2.y - b.y;
    const na = { x: S.x, y: S.y, ix: R0.x - S.x, iy: R0.y - S.y, ox: R1.x - S.x, oy: R1.y - S.y, smooth: true };
    arr.splice(i + 1, 0, na);
    return na;
  }
  function setSmooth(arr, i, on) {
    const n = arr.length;
    if (n < 2) return;
    const a = arr[i];
    if (on) {
      const prev = arr[(i - 1 + n) % n], next = arr[(i + 1) % n];
      const dx = (next.x - prev.x) / 6, dy = (next.y - prev.y) / 6;
      a.ix = -dx; a.iy = -dy; a.ox = dx; a.oy = dy; a.smooth = true;
    } else {
      a.ix = 0; a.iy = 0; a.ox = 0; a.oy = 0; a.smooth = false;
    }
  }
  function firstVecAt(x, y, tol) {
    const active = P.activeLayer();
    if (isVec(active) && P.hitShape(active.shape, x, y, tol)) return active;
    for (const l of vecLayers()) {
      if (l.locked || !l.visible) continue;
      if (P.hitShape(l.shape, x, y, tol)) return l;
    }
    return null;
  }

  /* ---------- snapshots / matrix application ---------- */
  function copyCanvas(c) {
    const t = P.makeCanvas(c.width, c.height);
    P.ctx2d(t).drawImage(c, 0, 0);
    return t;
  }
  function snapLayer(l) {
    return {
      shape: l.shape ? JSON.parse(JSON.stringify(l.shape)) : null,
      text: l.text ? JSON.parse(JSON.stringify(l.text)) : null,
      blend: l.blend ? JSON.parse(JSON.stringify(l.blend)) : null,
      mesh: l.mesh ? JSON.parse(JSON.stringify(l.mesh)) : null,
      instances: l.instances ? JSON.parse(JSON.stringify(l.instances)) : null,
      graph: l.graph ? JSON.parse(JSON.stringify(l.graph)) : null,
      canvas: l.canvas ? copyCanvas(l.canvas) : null,
      x: l.x || 0, y: l.y || 0
    };
  }
  function restoreLayer(l, s) {
    if (s.shape) l.shape = JSON.parse(JSON.stringify(s.shape));
    if (s.text) l.text = JSON.parse(JSON.stringify(s.text));
    if (s.blend) l.blend = JSON.parse(JSON.stringify(s.blend));
    if (s.mesh) l.mesh = JSON.parse(JSON.stringify(s.mesh));
    if (s.instances) l.instances = JSON.parse(JSON.stringify(s.instances));
    if (s.graph) l.graph = JSON.parse(JSON.stringify(s.graph));
    if (s.canvas && l.canvas) {
      const g = P.ctx2d(l.canvas);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, l.canvas.width, l.canvas.height);
      g.drawImage(s.canvas, 0, 0);
    }
    l.x = s.x; l.y = s.y;
    l._vdirty = true; l._pix = true;
    P.invalidateLayer(l);
  }
  function textXf(l, m) {
    if (m.length === 8) return false;
    const t = l.text;
    const sx = Math.hypot(m[0], m[1]), rot = Math.atan2(m[1], m[0]);
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const c2 = m[2] * cos + m[3] * sin, d2 = -m[2] * sin + m[3] * cos;
    const nx = m[0] * t.x + m[2] * t.y + m[4], ny = m[1] * t.x + m[3] * t.y + m[5];
    t.x = nx; t.y = ny;
    if (Math.abs(rot) > 1e-6) t.rot = (t.rot || 0) + rot;
    t.sx = (t.sx ?? 1) * sx; t.sy = (t.sy ?? 1) * (d2 || 1);
    if (Math.abs(c2) > 1e-6) t.skewX = (t.skewX || 0) + Math.atan(c2 / (d2 || 1));
    return true;
  }
  /* apply a matrix to ANY layer type (no history) */
  function xfApply(l, m) {
    if (!l || !m) return false;
    const VV = V();
    if (l.type === 'vector') {
      VV.transformShape(l.shape, m);
      l._vdirty = true; l._pix = true; P.invalidateLayer(l);
      return true;
    }
    if (l.type === 'text') {
      if (!textXf(l, m)) { return false; }
      l._vdirty = true; l._pix = true; P.invalidateLayer(l);
      return true;
    }
    if (l.type === 'raster') {
      if (m.length === 8) return false;
      const lx = l.x || 0, ly = l.y || 0;
      const Tm = [1, 0, 0, 1, -lx, -ly], Ti = [1, 0, 0, 1, lx, ly];
      /* local = Ti ∘ m ∘ Tm */
      const mul = (A, B) => [
        A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3],
        A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3],
        A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]
      ];
      const ml = mul(mul(Ti, m), Tm);
      const g = P.ctx2d(l.canvas);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, l.canvas.width, l.canvas.height);
      g.setTransform(ml[0], ml[1], ml[2], ml[3], ml[4], ml[5]);
      g.drawImage(st.rasterSnap || l.canvas, 0, 0);
      g.setTransform(1, 0, 0, 1, 0, 0);
      l._pix = true; P.invalidateLayer(l);
      return true;
    }
    if (l.type === 'blend' && l.blend) {
      VV.transformShape(l.blend.a, m);
      VV.transformShape(l.blend.b, m);
      l._vdirty = true; l._pix = true; P.invalidateLayer(l);
      return true;
    }
    if (l.type === 'mesh' && l.mesh) {
      const ap = (x, y) => m.length === 8
        ? (() => { const w = m[6] * x + m[7] * y + 1; return { x: (m[0] * x + m[2] * y + m[4]) / w, y: (m[1] * x + m[3] * y + m[5]) / w }; })()
        : VV.matApply(m, x, y);
      l.mesh.nodes.forEach(row => row.forEach(n => { const q = ap(n.x, n.y); n.x = q.x; n.y = q.y; }));
      l._vdirty = true; l._pix = true; P.invalidateLayer(l);
      return true;
    }
    if (l.type === 'symbols' && l.instances) {
      const ap = (x, y) => VV.matApply(m, x, y);
      const rot = Math.atan2(m[1], m[0]), sc = Math.hypot(m[0], m[1]);
      l.instances.forEach(inst => {
        const q = ap(inst.x, inst.y);
        inst.x = q.x; inst.y = q.y;
        inst.rot = (inst.rot || 0) + rot * 180 / PI;
        inst.s = (inst.s || 1) * sc;
      });
      l._vdirty = true; l._pix = true; P.invalidateLayer(l);
      return true;
    }
    if (l.type === 'graph' && l.graph) {
      const g0 = l.graph;
      const corners = [[g0.x, g0.y], [g0.x + g0.w, g0.y], [g0.x, g0.y + g0.h], [g0.x + g0.w, g0.y + g0.h]];
      const ap = (x, y) => VV.matApply(m, x, y);
      const out = corners.map(c => ap(c[0], c[1]));
      const xs = out.map(p => p.x), ys = out.map(p => p.y);
      g0.x = Math.min(...xs); g0.y = Math.min(...ys);
      g0.w = Math.max(8, Math.max(...xs) - g0.x); g0.h = Math.max(8, Math.max(...ys) - g0.y);
      l._vdirty = true; l._pix = true; P.invalidateLayer(l);
      return true;
    }
    return false;
  }
  /* transient raster snapshot used during xf drags */
  const st = {
    xf: null, rasterSnap: null, pen: null, ab: null, slice: -1, sliceDrag: null,
    m: null, blob: null, sym: { layer: null, symId: null, lastT: 0, last: null, snap: null },
    g: null, ff: null, lp: null, meshDrag: null, meshSnap: null, w: null, rs: null,
    bl: null, pp: undefined, erasing: false, joined: null
  };

  /* ================= transform helpers ================= */
  function matT(x, y) { return [1, 0, 0, 1, x, y]; }
  function matS(sx, sy) { return [sx, 0, 0, sy, 0, 0]; }
  function matR(a) { return [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]; }
  function mul(A, B) {
    return [
      A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3],
      A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3],
      A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]
    ];
  }
  /* mul(A,B) applies A first, then B — so move the origin to (0,0) first, transform, move back */
  function about(ox, oy, M) { return mul(mul(matT(-ox, -oy), M), matT(ox, oy)); }
  function reflectMat(x0, y0, x1, y1) {
    const ang = Math.atan2(y1 - y0, x1 - x0);
    /* T(p0) · R(a) · S(1,-1) · R(-a) · T(-p0) */
    return mul(mul(matT(-x0, -y0), matR(-ang)), mul(matS(1, -1), mul(matR(ang), matT(x0, y0))));
  }
  function startXF(mode, pt, e) {
    const l = P.activeLayer();
    if (!l || l.locked) { toast(l && l.locked ? 'Layer is locked' : 'Select a layer first', 'err'); return false; }
    if (!layerB(l)) { toast('This layer cannot be transformed', 'err'); return false; }
    st.xf = {
      mode, id: I.defs && I.defs[I] ? null : null, l, start: { x: pt.x, y: pt.y },
      b0: layerB(l), snap: snapLayer(l), alt: !!(e && e.altKey), moved: false
    };
    st.rasterSnap = st.xf.snap.canvas;
    return true;
  }
  function xfMatrix(pt, e) {
    const x = st.xf; if (!x) return null;
    const dx = pt.x - x.start.x, dy = pt.y - x.start.y;
    const b = x.b0;
    /* Illustrator-style reference point: click (no drag) with the tool sets it; defaults to the object centre */
    const ref = (st.ref && st.ref.lid === x.l.id) ? st.ref : null;
    const cx = ref ? ref.x : b.x + b.w / 2, cy = ref ? ref.y : b.y + b.h / 2;
    const alt = (e && e.altKey) || x.alt, shift = e && e.shiftKey;
    if (x.mode === 'move') return matT(dx, dy);
    if (x.mode === 'rotate') {
      let a = Math.atan2(pt.y - cy, pt.x - cx) - Math.atan2(x.start.y - cy, x.start.x - cx);
      if (shift) a = Math.round(a / (PI / 4)) * (PI / 4); /* Shift = 45° increments */
      return about(cx, cy, matR(a));
    }
    if (x.mode === 'scale') {
      let sx, sy;
      const rx0 = x.start.x - cx, ry0 = x.start.y - cy, d0 = Math.hypot(rx0, ry0);
      if (ref && d0 > 12) {
        /* distance-ratio scaling about the reference point (Illustrator) */
        const f = Math.hypot(pt.x - cx, pt.y - cy) / d0;
        sx = Math.abs(rx0) > 6 ? (pt.x - cx) / rx0 : f; sy = Math.abs(ry0) > 6 ? (pt.y - cy) / ry0 : f;
        if (shift) { if (Math.abs(dx) > 2 * Math.abs(dy)) sy = 1; else if (Math.abs(dy) > 2 * Math.abs(dx)) sx = 1; else sx = sy = f; }
      } else {
        sx = 1 + dx / 220; sy = 1 + dy / 220;
        if (shift) { if (Math.abs(dx) > 2 * Math.abs(dy)) sy = 1; else if (Math.abs(dy) > 2 * Math.abs(dx)) sx = 1; else { const u = (sx + sy) / 2; sx = sy = u; } }
      }
      sx = Math.max(0.02, sx); sy = Math.max(0.02, sy);
      const ox = ref ? cx : (alt ? cx : b.x), oy = ref ? cy : (alt ? cy : b.y);
      return about(ox, oy, matS(sx, sy));
    }
    if (x.mode === 'reflect') {
      /* axis runs through the reference point and the pointer; Shift snaps to 45° */
      let ax = pt.x - cx, ay = pt.y - cy;
      if (Math.hypot(ax, ay) < 2) return null;
      if (shift) { const a = Math.round(Math.atan2(ay, ax) / (PI / 4)) * (PI / 4); ax = Math.cos(a); ay = Math.sin(a); }
      return reflectMat(cx, cy, cx + ax, cy + ay);
    }
    if (x.mode === 'shear') {
      let kx = b.h ? dx / b.h : 0, ky = b.w ? dy / b.w : 0;
      if (shift) { if (Math.abs(dx) >= Math.abs(dy)) ky = 0; else kx = 0; } /* Shift locks to one axis */
      return about(cx, cy, [1, ky, kx, 1, 0, 0]);
    }
    return null;
  }
  function endXF(label) {
    const x = st.xf;
    st.xf = null; st.rasterSnap = null;
    if (!x || !x.moved) return false;
    P.History.pushFull(label || 'Transform');
    P.markDirty();
    P.Bus.emit('props');
    return true;
  }

  /* ---- free transform handle math ---- */
  function ftHandles(b) {
    const m = b.x + b.w / 2, y2 = b.y + b.h / 2;
    return [
      { k: 'nw', x: b.x, y: b.y }, { k: 'n', x: m, y: b.y }, { k: 'ne', x: b.x + b.w, y: b.y },
      { k: 'e', x: b.x + b.w, y: y2 }, { k: 'se', x: b.x + b.w, y: b.y + b.h },
      { k: 's', x: m, y: b.y + b.h }, { k: 'sw', x: b.x, y: b.y + b.h },
      { k: 'w', x: b.x, y: y2 }
    ];
  }
  function ftHit(b, x, y, tol) {
    for (const h of ftHandles(b)) if (Math.abs(h.x - x) <= tol && Math.abs(h.y - y) <= tol) return h.k;
    if (x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol) return 'move';
    return null;
  }
  function ftMatrix(pt, e) {
    const x = st.xf; if (!x) return null;
    const dx = pt.x - x.start.x, dy = pt.y - x.start.y;
    const b = x.b0, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const mode = x.ftMode;
    const alt = e && e.altKey, shift = e && e.shiftKey;
    if (mode === 'move') return matT(dx, dy);
    if (mode.startsWith('r')) {
      let a = Math.atan2(pt.y - cy, pt.x - cx) - Math.atan2(x.start.y - cy, x.start.x - cx);
      if (shift) a = Math.round(a / (PI / 12)) * (PI / 12);
      return about(cx, cy, matR(a));
    }
    let sx = 1, sy = 1;
    if (mode.includes('e')) sx = (b.w + dx) / Math.max(1, b.w);
    if (mode.includes('w')) sx = (b.w - dx) / Math.max(1, b.w);
    if (mode.includes('s')) sy = (b.h + dy) / Math.max(1, b.h);
    if (mode.includes('n')) sy = (b.h - dy) / Math.max(1, b.h);
    sx = Math.max(0.02, sx); sy = Math.max(0.02, sy);
    if (shift && mode.length === 2) { const u = Math.max(sx, sy); sx = sy = u; }
    let ox = cx, oy = cy;
    if (!alt) {
      if (mode.includes('w')) ox = b.x + b.w;
      else if (mode.includes('e')) ox = b.x;
      if (mode.includes('n')) oy = b.y + b.h;
      else if (mode.includes('s')) oy = b.y;
    }
    return about(ox, oy, matS(sx, sy));
  }

  /* ================= region helpers (live paint) ================= */
  function compositeImg(rect) {
    const c = P.flattenCanvas({ transparent: true, rect });
    return { img: P.ctx2d(c).getImageData(0, 0, c.width, c.height), rect };
  }
  function gapPixel(img, sx, sy) {
    const { width: w, height: h, data } = img;
    const al = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 255 : data[(y * w + x) * 4 + 3];
    if (al(sx, sy) < 128) return { x: sx, y: sy };
    for (let r = 1; r <= 32; r++) {
      for (let a = 0; a < 48; a++) {
        const x = Math.round(sx + Math.cos(a / 48 * TAU) * r);
        const y = Math.round(sy + Math.sin(a / 48 * TAU) * r);
        if (x >= 0 && y >= 0 && x < w && y < h && al(x, y) < 128) return { x, y };
      }
    }
    return null;
  }
  function regionMask(img, sx, sy) {
    const { width: w, height: h, data } = img;
    const al = (x, y) => data[(y * w + x) * 4 + 3];
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
    const startOpaque = al(sx, sy) >= 128;
    const seen = new Uint8Array(w * h), out = new Uint8Array(w * h);
    /* empty interior → flood transparent cells (stop at strokes);
       filled region → flood the opaque component (stop at background) */
    const seedOk = i => startOpaque ? data[i * 4 + 3] >= 128 : data[i * 4 + 3] < 128;
    const q = [sy * w + sx];
    if (!seedOk(q[0])) {
      /* clicked a thin edge — search a small radius for a valid seed */
      let found = -1;
      for (let r = 1; r <= 10 && found < 0; r++) {
        for (let a = 0; a < 24; a++) {
          const x = Math.round(sx + Math.cos(a / 24 * TAU) * r);
          const y = Math.round(sy + Math.sin(a / 24 * TAU) * r);
          if (x >= 0 && y >= 0 && x < w && y < h && seedOk(y * w + x)) { found = y * w + x; break; }
        }
      }
      if (found < 0) return null;
      q[0] = found;
    }
    seen[q[0]] = 1;
    while (q.length) {
      const i = q.pop();
      out[i] = 255;
      const x = i % w, y = (i / w) | 0;
      const nb = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
      for (let k = 0; k < 4; k++) {
        const nx = nb[k][0], ny = nb[k][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (seen[j]) continue;
        if (!seedOk(j)) continue;
        seen[j] = 1; q.push(j);
      }
    }
    return out;
  }
  function maskToLoops(mask, w, h, rect) {
    const id = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      if (mask[i]) { id.data[i * 4] = 255; id.data[i * 4 + 1] = 255; id.data[i * 4 + 2] = 255; id.data[i * 4 + 3] = 255; }
    }
    return V().traceLoops(id, rect, 1.4);
  }
  function regionLoops(pt) {
    const D = doc();
    const rect = { x: 0, y: 0, w: D.width, h: D.height };
    const { img } = compositeImg(rect);
    const sx = Math.round(pt.x - rect.x), sy = Math.round(pt.y - rect.y);
    const mask = regionMask(img, sx, sy);
    if (!mask) return null;
    return maskToLoops(mask, img.width, img.height, rect);
  }

  /* ================= text helpers ================= */
  function textFromTS(id, over) {
    /* reuse the canonical builder so field names match drawText/textBounds */
    const base = window.Tools.textFromProps(ts(id), null);
    return Object.assign(base, { x: 0, y: 0, vertical: false, width: 0, vh: 0, curved: null }, over || {});
  }
  function newTextLayer(id, over, name) {
    const t = textFromTS(id, over);
    const l = P.createLayer({ type: 'text', name: name || String(t.text || 'Text').slice(0, 18), text: t });
    commitLayer(l, 'Add Text');
    return l;
  }

  /* ============================================================
     HANDLERS
     ============================================================ */
  function register() {
    I = window.Tools && window.Tools.internals;
    if (!I) return false;
    const H = I.handlers;
    const D = I.drag;
    const defs = I.defs;

    /* ---------- path editing ---------- */
    H.addanchor = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 10 / P.View.zoom);
        if (!isVec(l)) { toast('Click on a path to add an anchor', 'err'); return; }
        const sh = l.shape;
        if (sh.kind !== 'path' || !sh.anchors || sh.anchors.length < 2) {
          /* convert parametric → path first */
          try { V().transformShape(sh, [1, 0, 0, 1, 0, 0]); } catch (e) { }
          if (sh.kind !== 'path') { toast('This shape has no editable path', 'err'); return; }
        }
        const tol = 10 / P.View.zoom;
        const ph = pathHit(sh, pt.x, pt.y, tol);
        if (!ph) { toast('Click on a path segment', 'err'); return; }
        /* which anchor array does this loop belong to? main loop = anchors */
        const arr = ph.li === 0 ? sh.anchors : (sh.subs && sh.subs[ph.li - 1]) || sh.anchors;
        const closed = ph.li === 0 ? !!sh.closed : sh.subClosed !== false;
        /* pathHit indexes the FLATTENED loop — map back to the real bezier segment */
        const ns = nearestSeg(arr, pt.x, pt.y, closed);
        if (!ns || ns.d > tol * 1.6) { toast('Click on a path segment', 'err'); return; }
        insertAt(arr, ns.i, Math.max(0.08, Math.min(0.92, ns.t)));
        touch(l, 'Add Anchor');
      },
      up() { },
      overlay(g) { anchorCursor(g); }
    };
    H.delanchor = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 14 / P.View.zoom);
        if (!isVec(l)) return;
        const sh = l.shape;
        if (sh.kind !== 'path') return;
        const h = hitAnchor(sh, pt.x, pt.y, 12 / P.View.zoom);
        if (!h) { toast('Click an anchor point to delete it', 'err'); return; }
        if (h.arr.length <= 2) { toast('A path needs at least 2 anchors', 'err'); return; }
        h.arr.splice(h.i, 1);
        touch(l, 'Delete Anchor');
      },
      up() { },
      overlay(g) { anchorCursor(g); }
    };
    H.anchorpoint = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 14 / P.View.zoom);
        if (!isVec(l)) return;
        const sh = l.shape;
        if (sh.kind !== 'path') return;
        const h = hitAnchor(sh, pt.x, pt.y, 12 / P.View.zoom);
        if (!h) { toast('Click an anchor point to convert it', 'err'); return; }
        const on = !(h.an.smooth && (h.an.ox || h.an.oy || h.an.ix || h.an.iy));
        setSmooth(h.arr, h.i, on);
        touch(l, on ? 'Smooth Point' : 'Corner Point');
      },
      up() { },
      overlay(g) { anchorCursor(g); }
    };
    H.curvature = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 12 / P.View.zoom);
        if (!isVec(l) || l.shape.kind !== 'path') { toast('Click on a path', 'err'); return; }
        st.rs = { l, snap: snapLayer(l), start: { x: pt.x, y: pt.y } };
      },
      move(pt, e) {
        const r = st.rs; if (!r) return;
        restoreLayer(r.l, r.snap);
        const sh = r.l.shape;
        const R = Math.max(4, ts('curvature').radius || 18);
        const ax = pt.x, ay = pt.y;
        anchorArrays(sh).forEach(({ a, main }) => {
          const closed = main ? !!sh.closed : sh.subClosed !== false;
          const n = a.length;
          a.forEach((an, i) => {
            const d = Math.hypot(an.x - ax, an.y - ay);
            if (d > R) return;
            if (!closed && (i === 0 || i === n - 1)) return;
            const f = 1 - d / R;
            const prev = a[(i - 1 + n) % n], next = a[(i + 1) % n];
            const tx = (prev.x + next.x) / 2, ty = (prev.y + next.y) / 2;
            an.x += (tx - an.x) * 0.35 * f;
            an.y += (ty - an.y) * 0.35 * f;
            setSmooth(a, i, true);
          });
        });
        touch(r.l, null);
      },
      up() { if (st.rs) { st.rs = null; P.History.pushFull('Curvature'); P.markDirty(); } },
      cancel() { st.rs = null; },
      overlay(g) { brushCursor(g, ts('curvature').radius || 18); }
    };
    H.smooth = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 14 / P.View.zoom);
        if (!isVec(l) || l.shape.kind !== 'path') { toast('Paint over a path to smooth it', 'err'); return; }
        st.rs = { l, snap: snapLayer(l) };
        this.move(pt, null);
      },
      move(pt) {
        const r = st.rs; if (!r) return;
        const sh = r.l.shape;
        const R = Math.max(4, ts('smooth').radius || 18);
        const last = r.last || pt; r.last = { x: pt.x, y: pt.y };
        r.touched = r.touched || new Set();
        let n0 = 0;
        anchorArrays(sh).forEach(({ a, main }) => {
          const closed = main ? !!sh.closed : sh.subClosed !== false;
          const n = a.length;
          a.forEach((an, i) => {
            /* distance from the anchor to the brush stroke segment (so a fast drag still catches anchors) */
            const d = ptSeg(an.x, an.y, last.x, last.y, pt.x, pt.y).d;
            if (d > R) return;
            if (!closed && (i === 0 || i === n - 1)) return;
            const f = 1 - d / R;
            const prev = a[(i - 1 + n) % n], next = a[(i + 1) % n];
            const tx = (prev.x + next.x) / 2, ty = (prev.y + next.y) / 2;
            an.x += (tx - an.x) * 0.35 * f;
            an.y += (ty - an.y) * 0.35 * f;
            const dx = (next.x - prev.x) / 6, dy = (next.y - prev.y) / 6;
            an.ox = dx; an.oy = dy; an.ix = -dx; an.iy = -dy; an.smooth = true;
            r.touched.add(an); n0++;
          });
        });
        if (n0 || r.dirty) { r.dirty = true; touch(r.l, null); }
      },
      up() {
        const r = st.rs; if (!r) return; st.rs = null;
        if (!r.dirty) return;
        /* Illustrator also reduces anchors: drop touched anchors that now sit almost on the chord of their neighbours */
        const sh = r.l.shape, R = Math.max(4, ts('smooth').radius || 18);
        anchorArrays(sh).forEach(({ a, main }) => {
          const closed = main ? !!sh.closed : sh.subClosed !== false;
          for (let i = a.length - 1; i >= 0 && a.length > (closed ? 3 : 2); i--) {
            const an = a[i]; if (!r.touched.has(an)) continue;
            if (!closed && (i === 0 || i === a.length - 1)) continue;
            const prev = a[(i - 1 + a.length) % a.length], next = a[(i + 1) % a.length];
            if (ptSeg(an.x, an.y, prev.x, prev.y, next.x, next.y).d < R * 0.12 && Math.hypot(next.x - prev.x, next.y - prev.y) < R * 2.5) a.splice(i, 1);
          }
        });
        touch(r.l, 'Smooth Path');
      },
      cancel() { st.rs = null; },
      overlay(g) { brushCursor(g, ts('smooth').radius || 18); }
    };
    /* Illustrator Path Eraser: drag along a path to erase the portion you drag over — the path is cut
       at both ends of the stroke (an open path becomes two pieces, a closed path opens up). */
    function eraseRange(sh, s0, s1) {
      const arr = sh.anchors; const n = arr.length; if (n < 2) return null;
      const closed = !!sh.closed;
      const cp = a => JSON.parse(JSON.stringify(a));
      let A = Object.assign({}, s0), B = Object.assign({}, s1);
      let work;
      if (closed) {
        /* open the loop at the start of A's segment so the erased span never wraps */
        work = arr.slice(A.i).concat(arr.slice(0, A.i)).map(cp); work.push(cp(work[0]));
        B.i = (B.i - A.i + n) % n; A.i = 0;
      } else work = arr.map(cp);
      if (B.i < A.i || (B.i === A.i && B.t < A.t)) { const t = A; A = B; B = t; }
      /* insert the later cut first so the earlier index stays valid */
      insertAt(work, B.i, Math.max(0.02, Math.min(0.98, B.t)));
      const tA = B.i === A.i ? A.t / Math.max(A.t + 1e-6, B.t) : A.t;
      insertAt(work, A.i, Math.max(0.02, Math.min(0.98, tA)));
      const ka = A.i + 1, kb = B.i + 2;
      const p1 = work.slice(0, ka + 1), p2 = work.slice(kb);
      if (p1.length) { const e = p1[p1.length - 1]; e.ox = 0; e.oy = 0; }
      if (p2.length) { const b = p2[0]; b.ix = 0; b.iy = 0; }
      if (closed) {
        /* p2 ends on a copy of p1's first anchor: splice them into one open path */
        const merged = p2.concat(p1.slice(1));
        if (p2.length && p1.length > 1) { const j = p2[p2.length - 1], f = p1[0]; j.ox = f.ox; j.oy = f.oy; }
        return [merged].filter(a => a.length >= 2);
      }
      return [p1, p2].filter(a => a.length >= 2);
    }
    H.patheraser = {
      down(pt) {
        if (!guard()) return;
        st.erasing = false;
        const tol = Math.max(6, ts('path').radius || 14) / P.View.zoom;
        const l = firstVecAt(pt.x, pt.y, tol);
        if (!isVec(l)) { toast('Drag along a path to erase part of it', 'err'); return; }
        if (l.shape.kind !== 'path') { try { V().transformShape(l.shape, [1, 0, 0, 1, 0, 0]); } catch (e) { } }
        if (l.shape.kind !== 'path' || !l.shape.anchors || l.shape.anchors.length < 2) return;
        const ns = nearestSeg(l.shape.anchors, pt.x, pt.y, !!l.shape.closed);
        if (!ns || ns.d > tol * 1.5) { toast('Start the stroke on the path', 'err'); return; }
        st.rs = { l, snap: snapLayer(l), s0: ns, s1: ns, pts: [{ x: pt.x, y: pt.y }], tol, moved: false };
        st.erasing = true;
      },
      move(pt) {
        const r = st.rs; if (!r) return;
        r.pts.push({ x: pt.x, y: pt.y }); r.moved = true;
        const ns = nearestSeg(r.l.shape.anchors, pt.x, pt.y, !!r.l.shape.closed);
        if (ns && ns.d <= r.tol * 1.5) r.s1 = ns;
        requestRender();
      },
      up() {
        const r = st.rs; st.rs = null; st.erasing = false;
        if (!r) return;
        const sh = r.l.shape;
        if (!r.moved || (r.s0.i === r.s1.i && Math.abs(r.s0.t - r.s1.t) < 0.02)) { /* a click: nibble a tiny piece around the point */
          r.s1 = { i: r.s0.i, t: Math.min(0.98, r.s0.t + 0.06) }; r.s0 = { i: r.s0.i, t: Math.max(0.02, r.s0.t - 0.06) };
        }
        const pieces = eraseRange(sh, r.s0, r.s1);
        if (!pieces) return;
        if (!pieces.length) { /* everything erased */
          doc().layers = doc().layers.filter(x => x !== r.l); doc().active = Math.max(0, doc().layers.length - 1);
          P.History.pushFull('Path Eraser'); P.markDirty(); P.Bus.emit('layers'); return;
        }
        sh.anchors = pieces[0]; sh.closed = false; delete sh.subs;
        r.l._vdirty = true; P.invalidateLayer(r.l);
        if (pieces[1]) {
          const sh2 = Object.assign(JSON.parse(JSON.stringify(sh)), { anchors: pieces[1], closed: false });
          const l2 = P.createLayer({ type: 'vector', name: r.l.name + ' 2', shape: sh2 });
          const at = P.layerIndex(r.l.id); doc().layers.splice(at + 1, 0, l2); doc().active = at + 1; P.Bus.emit('layers');
        }
        P.History.pushFull('Path Eraser'); P.markDirty(); requestRender();
      },
      cancel() { if (st.rs) { restoreLayer(st.rs.l, st.rs.snap); st.rs = null; } st.erasing = false; },
      overlay(g) {
        brushCursor(g, Math.max(8, ts('path').radius || 14));
        const r = st.rs; if (!r || r.pts.length < 2) return;
        g.save(); g.strokeStyle = 'rgba(255,90,90,.9)'; g.lineWidth = 2 * r.tol; g.lineCap = 'round'; g.lineJoin = 'round'; g.globalAlpha = .35;
        g.beginPath(); r.pts.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)); g.stroke(); g.restore();
      }
    };
    H.join = {
      down(pt) {
        if (!guard()) return;
        const active = P.activeLayer();
        let A = isVec(active) && active.shape.kind === 'path' && !active.shape.closed ? active : null;
        /* find partner */
        let B = null, bestD = Infinity;
        for (const l of vecLayers()) {
          if (l === A || l.locked || !l.visible) continue;
          if (l.shape.kind !== 'path' || l.shape.closed || !l.shape.anchors || l.shape.anchors.length < 2) continue;
          const d = P.hitShape(l.shape, pt.x, pt.y, 14 / P.View.zoom) ? 0 : pathHit(l.shape, pt.x, pt.y, 24 / P.View.zoom) ? 1 : 99;
          if (d < bestD) { bestD = d; B = l; }
        }
        if (!A) { /* pick nearest open path as A too */
          let bd = Infinity;
          for (const l of vecLayers()) {
            if (l === B || l.locked || !l.visible) continue;
            if (l.shape.kind !== 'path' || l.shape.closed || !l.shape.anchors || l.shape.anchors.length < 2) continue;
            const ph = pathHit(l.shape, pt.x, pt.y, 30 / P.View.zoom);
            if (ph && ph.d < bd) { bd = ph.d; A = l; }
          }
        }
        if (!A || !B || A === B) { toast('Click near two open paths to join them', 'err'); return; }
        const aA = A.shape.anchors, aB = B.shape.anchors;
        const rev = arr => arr.slice().reverse().map(a => Object.assign({}, a, { ix: a.ox, iy: a.oy, ox: a.ix, oy: a.iy }));
        const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
        const opts = [
          { g: d(aA[aA.length - 1], aB[0]), build: () => aA.concat(aB) },
          { g: d(aA[aA.length - 1], aB[aB.length - 1]), build: () => aA.concat(rev(aB)) },
          { g: d(aA[0], aB[0]), build: () => rev(aB).concat(aA) },
          { g: d(aA[0], aB[aB.length - 1]), build: () => aB.concat(aA) }
        ];
        opts.sort((p, q) => p.g - q.g);
        if (opts[0].g > 60) { toast('Bring the two path ends closer to join them', 'err'); return; }
        A.shape.anchors = opts[0].build();
        A.shape.closed = false;
        const bi = P.layerIndex(B.id);
        if (bi >= 0) doc().layers.splice(bi, 1);
        doc().active = P.layerIndex(A.id);
        touch(A, 'Join Paths');
        P.Bus.emit('layers');
      },
      up() { },
      overlay(g) { anchorCursor(g); }
    };

    /* ---------- blob brush ---------- */
    H.blobbrush = {
      down(pt) {
        if (!guard()) return;
        const s = ts('blobbrush');
        const c = P.makeCanvas(doc().width, doc().height);
        st.blob = { c, g: P.ctx2d(c), last: { x: pt.x, y: pt.y }, size: s.size || 46 };
        paintBlob(pt, pt, s);
      },
      move(pt, e, ev) {
        if (!st.blob) return;
        const s = ts('blobbrush');
        const last = st.blob.last;
        const spacing = Math.max(1, (s.size || 46) * 0.22);
        I.forEachStamp(last.x, last.y, pt.x, pt.y, spacing, (x, y) => paintBlob({ x: last.x, y: last.y }, { x, y }, s, true));
        st.blob.last = { x: pt.x, y: pt.y };
      },
      up() {
        const b = st.blob; st.blob = null;
        if (!b) return;
        const D = doc();
        const img = b.g.getImageData(0, 0, b.c.width, b.c.height);
        const loops = V().traceLoops(img, { x: 0, y: 0, w: D.width, h: D.height }, 1.7);
        const shp = V().loopsToShape(loops, { fill: P.Colors.fg, stroke: 'none', strokeWidth: 0 });
        if (!shp) { toast('Stroke too small', 'err'); return; }
        shp._blob = true;
        const active = P.activeLayer();
        if (isVec(active) && active.shape._blob && active.shape.fill === P.Colors.fg) {
          const tgt = active.shape;
          tgt.subs = tgt.subs || [];
          tgt.subs.push(shp.anchors);
          (shp.subs || []).forEach(s2 => tgt.subs.push(s2));
          touch(active, 'Blob Brush');
        } else {
          const l = P.createLayer({ type: 'vector', name: 'Blob', shape: shp });
          commitLayer(l, 'Blob Brush');
        }
      },
      cancel() { st.blob = null; },
      overlay(g) { if (st.blob) brushCursor(g, st.blob.size); }
    };
    function paintBlob(a, b2, s, seg) {
      const g = st.blob.g;
      const alpha = ((s.opacity ?? 100) / 100) * ((s.flow ?? 100) / 100);
      const size = s.size || 46;
      const spacing = Math.max(1, size * 0.22);
      const draw = (x, y) => I.stamp(g, x, y, size, s.hardness ?? 85, '#ffffff', alpha, s.btype || 'Round', s.angle ?? 45);
      if (seg) draw(b2.x, b2.y);
      else { const n = Math.max(1, Math.ceil(Math.hypot(b2.x - a.x, b2.y - a.y) / spacing)); for (let i = 1; i <= n; i++) draw(a.x + (b2.x - a.x) * i / n, a.y + (b2.y - a.y) * i / n); }
    }

    /* ---------- shape generators ---------- */
    function genHandler(id, makeShape, label) {
      return {
        down(pt) {
          if (!guard()) return;
          D.gen = { id, x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
        },
        move(pt) {
          if (!D.gen) return;
          D.gen.x1 = pt.x; D.gen.y1 = pt.y;
          requestRender();
        },
        up() {
          const g = D.gen; D.gen = null;
          if (!g) return;
          const w = g.x1 - g.x0, h = g.y1 - g.y0;
          if (Math.hypot(w, h) < 12) { requestRender(); return; }
          const shp = makeShape(g, ts(id));
          if (!shp) return;
          const l = P.createLayer({ type: 'vector', name: label, shape: shp });
          commitLayer(l, label);
        },
        cancel() { D.gen = null; },
        overlay(g2) {
          if (!D.gen) return;
          const s = makeShape(D.gen, ts(id));
          if (!s) return;
          g2.save();
          g2.strokeStyle = '#4da3ff';
          g2.lineWidth = 1 / P.View.zoom;
          g2.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
          try { g2.stroke(P.shapePath(s)); } catch (e) { }
          g2.restore();
        }
      };
    }
    H.flare = {
      down(pt) { if (guard()) D.gen = { id: 'flare', x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
      move(pt) { if (D.gen) { D.gen.x1 = pt.x; D.gen.y1 = pt.y; requestRender(); } },
      up() {
        const g = D.gen; D.gen = null;
        if (!g) return;
        const s = ts('flare');
        const size = Math.max(16, Math.hypot(g.x1 - g.x0, g.y1 - g.y0));
        const shp = { kind: 'flare', cx: g.x0, cy: g.y0, size, rays: s.rays || 8, halo: 0.5, fill: 'none', stroke: 'none', strokeWidth: 0, closed: false };
        const l = P.createLayer({ type: 'vector', name: 'Flare', shape: shp });
        commitLayer(l, 'Flare');
      },
      cancel() { D.gen = null; },
      overlay(g2) {
        if (!D.gen) return;
        const size = Math.max(16, Math.hypot(D.gen.x1 - D.gen.x0, D.gen.y1 - D.gen.y0));
        g2.save();
        g2.strokeStyle = '#ffd666';
        g2.lineWidth = 1 / P.View.zoom;
        g2.setLineDash([4 / P.View.zoom, 4 / P.View.zoom]);
        g2.beginPath(); g2.arc(D.gen.x0, D.gen.y0, size, 0, TAU); g2.stroke();
        g2.restore();
      }
    };
    H.arc = genHandler('arc', (g, s) => {
      const r = Math.max(6, Math.hypot(g.x1 - g.x0, g.y1 - g.y0));
      const sweep = parseFloat(s.sweep) || 180;
      return {
        kind: 'arc', cx: g.x0, cy: g.y0, r, sweep, arcStyle: s.arcStyle || 'Open',
        fill: s.arcStyle === 'Open' ? 'none' : fillOf('shape'),
        stroke: strokeOf('shape'), strokeWidth: swOf('shape', 4),
        closed: s.arcStyle !== 'Open'
      };
    }, 'Arc');
    H.spiral = genHandler('spiral', (g, s) => {
      const r = Math.max(8, Math.hypot(g.x1 - g.x0, g.y1 - g.y0));
      return {
        kind: 'spiral', cx: g.x0, cy: g.y0, r, turns: s.turns || 3, decay: (s.decay ?? 80) / 100,
        fill: 'none', stroke: strokeOf('shape') === 'none' ? P.Colors.fg : strokeOf('shape'),
        strokeWidth: swOf('shape', 3), closed: false
      };
    }, 'Spiral');
    H.grid = genHandler('grid', (g, s) => {
      const x = Math.min(g.x0, g.x1), y = Math.min(g.y0, g.y1);
      return {
        kind: 'grid', x, y, w: Math.abs(g.x1 - g.x0), h: Math.abs(g.y1 - g.y0),
        rows: s.rows || 4, cols: s.cols || 4,
        fill: 'none', stroke: strokeOf('shape') === 'none' ? P.Colors.fg : strokeOf('shape'),
        strokeWidth: swOf('shape', 2), closed: false
      };
    }, 'Grid');
    H.polargrid = genHandler('polargrid', (g, s) => {
      const r = Math.max(8, Math.hypot(g.x1 - g.x0, g.y1 - g.y0));
      return {
        kind: 'polargrid', cx: g.x0, cy: g.y0, r, circles: s.circles || 5, spokes: s.spokes || 12,
        fill: 'none', stroke: strokeOf('shape') === 'none' ? P.Colors.fg : strokeOf('shape'),
        strokeWidth: swOf('shape', 2), closed: true
      };
    }, 'Polar Grid');

    /* ---------- freeform gradient ---------- */
    H.freeformgrad = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 8);
        if (!isVec(l)) { toast('Click on a shape to paint gradient stops', 'err'); return; }
        const sh = l.shape;
        if (!sh.fill || typeof sh.fill !== 'object' || sh.fill.type !== 'freeform') {
          sh.fill = { type: 'freeform', points: [] };
        }
        const r = Math.max(20, ts('freeformgrad').size || 160);
        sh.fill.points.push({ x: pt.x, y: pt.y, color: P.Colors.fg, alpha: 1, r });
        st.ff = { l, last: { x: pt.x, y: pt.y }, n: 1 };
        touch(l, null);
      },
      move(pt) {
        const f = st.ff; if (!f) return;
        if (Math.hypot(pt.x - f.last.x, pt.y - f.last.y) < 28) return;
        const r = Math.max(20, ts('freeformgrad').size || 160);
        f.l.shape.fill.points.push({ x: pt.x, y: pt.y, color: P.Colors.fg, alpha: 1, r });
        f.last = { x: pt.x, y: pt.y };
        f.n++;
        touch(f.l, null);
      },
      up() { const f = st.ff; st.ff = null; if (f && f.n) { P.History.pushFull('Freeform Gradient'); P.markDirty(); } },
      cancel() { st.ff = null; },
      overlay(g) {
        const f = st.ff; if (!f) return;
        const r = Math.max(20, ts('freeformgrad').size || 160);
        g.save();
        g.strokeStyle = '#4da3ff'; g.lineWidth = 1 / P.View.zoom;
        g.beginPath(); g.arc(f.last.x, f.last.y, r, 0, TAU); g.stroke();
        g.restore();
      }
    };

    /* ---------- text tools ---------- */
    H.areatype = {
      down(pt) { if (guard()) D.gen = { id: 'at', x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
      move(pt) { if (D.gen) { D.gen.x1 = pt.x; D.gen.y1 = pt.y; requestRender(); } },
      up() {
        const g = D.gen; D.gen = null;
        if (!g) return;
        const w = Math.max(60, Math.abs(g.x1 - g.x0));
        const x = Math.min(g.x0, g.x1), y = Math.min(g.y0, g.y1);
        newTextLayer('areatype', { x, y, width: w, align: 'Left', vertical: false }, 'Area Type');
      },
      cancel() { D.gen = null; },
      overlay(g2) { rectPreview(g2, D.gen); }
    };
    H.varea = {
      down(pt) { if (guard()) D.gen = { id: 'va', x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
      move(pt) { if (D.gen) { D.gen.x1 = pt.x; D.gen.y1 = pt.y; requestRender(); } },
      up() {
        const g = D.gen; D.gen = null;
        if (!g) return;
        const w = Math.max(30, Math.abs(g.x1 - g.x0));
        const h = Math.max(30, Math.abs(g.y1 - g.y0));
        newTextLayer('varea', { x: Math.min(g.x0, g.x1), y: Math.min(g.y0, g.y1), width: w, vh: h, vertical: true, align: 'Left' }, 'Vertical Area');
      },
      cancel() { D.gen = null; },
      overlay(g2) { rectPreview(g2, D.gen); }
    };
    H.vertical = {
      down(pt) { if (guard()) D.gen = { id: 'vt', x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
      move(pt) { if (D.gen) { D.gen.x1 = pt.x; D.gen.y1 = pt.y; requestRender(); } },
      up() {
        const g = D.gen; D.gen = null;
        if (!g) return;
        const w = Math.abs(g.x1 - g.x0) > 30 ? Math.abs(g.x1 - g.x0) : 0;
        newTextLayer('vertical', { x: g.x0, y: g.y0, vertical: true, width: w, align: 'Left' }, 'Vertical Type');
      },
      cancel() { D.gen = null; },
      overlay(g2) { rectPreview(g2, D.gen); }
    };
    H.typepath = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 8);
        if (!isVec(l)) { toast('Click a vector path — draw one with the Pen tool first', 'err'); return; }
        const sh = l.shape;
        let anchors = null, closed = false;
        if (sh.kind === 'path' && sh.anchors && sh.anchors.length > 1) {
          anchors = JSON.parse(JSON.stringify(sh.anchors));
          closed = !!sh.closed;
        } else {
          const loops = shapeLoops(sh);
          if (!loops.length || loops[0].length < 2) { toast('This shape has no path to type on', 'err'); return; }
          anchors = V().polyToAnchors(loops[0], sh.kind !== 'line');
          closed = sh.kind !== 'line';
        }
        const s = ts('typepath');
        newTextLayer('typepath', {
          x: 0, y: 0, align: 'Left',
          curved: { enabled: true, mode: 'path', anchors, closed, flip: !!s.curveFlip, radius: 0 }
        }, 'Type on Path');
      },
      up() { },
      overlay(g) { anchorCursor(g); }
    };

    /* ---------- transforms ---------- */
    H.freetransform = {
      down(pt, e) {
        if (!guard()) return;
        const l = P.activeLayer();
        if (!l || l.locked) { toast('Select an unlocked layer first', 'err'); return; }
        const b = layerB(l);
        if (!b) return;
        const mode = ftHit(b, pt.x, pt.y, 11 / P.View.zoom);
        if (!mode) { toast('Click inside the object or on a handle', 'err'); return; }
        if (!startXF('ft', pt, e)) return;
        st.xf.ftMode = mode;
        st.xf.moved = false;
      },
      move(pt, e) {
        const x = st.xf; if (!x) return;
        const m = ftMatrix(pt, e);
        if (!m) return;
        restoreLayer(x.l, x.snap);
        if (!xfApply(x.l, m)) return;
        x.moved = true;
        requestRender();
      },
      up() { endXF('Free Transform'); },
      cancel() { if (st.xf) { restoreLayer(st.xf.l, st.xf.snap); st.xf = null; P.markDirty(); } },
      overlay(g) {
        const x = st.xf;
        const l = P.activeLayer();
        const b = x ? x.b0 : (l ? layerB(l) : null);
        if (!b) return;
        g.save();
        g.strokeStyle = '#4da3ff';
        g.lineWidth = 1 / P.View.zoom;
        g.setLineDash(x ? [] : [5 / P.View.zoom, 4 / P.View.zoom]);
        g.strokeRect(b.x, b.y, b.w, b.h);
        const hs = ftHandles(b);
        const s = 7 / P.View.zoom;
        g.setLineDash([]);
        hs.forEach(h => {
          const active = x && x.ftMode === h.k;
          g.fillStyle = active ? '#ffd666' : '#fff';
          g.strokeStyle = '#1b1d22';
          g.lineWidth = 1 / P.View.zoom;
          g.fillRect(h.x - s / 2, h.y - s / 2, s, s);
          g.strokeRect(h.x - s / 2, h.y - s / 2, s, s);
        });
        g.restore();
      }
    };
    H.rotate = dragXF('rotate', 'Rotate');
    H.scale = dragXF('scale', 'Scale');
    H.reflect = dragXF('reflect', 'Reflect');
    H.shear = dragXF('shear', 'Shear');
    function dragXF(mode, label) {
      return {
        down(pt, e) {
          if (!guard()) return;
          if (!startXF(mode, pt, e)) return;
          st.xf.moved = false;
        },
        move(pt, e) {
          const x = st.xf; if (!x) return;
          const m = xfMatrix(pt, e);
          if (!m) return;
          restoreLayer(x.l, x.snap);
          if (!xfApply(x.l, m)) return;
          x.moved = true;
          requestRender();
        },
        up() {
          const x = st.xf;
          if (x && !x.moved) {
            /* click without dragging = set the reference point (Illustrator) */
            st.ref = { x: x.start.x, y: x.start.y, lid: x.l.id };
            st.xf = null; st.rasterSnap = null;
            hint(label + ' · reference point set — drag to ' + label.toLowerCase() + ' around it (Shift constrains)');
            P.markDirty(); return;
          }
          endXF(label);
        },
        cancel() { if (st.xf) { restoreLayer(st.xf.l, st.xf.snap); st.xf = null; P.markDirty(); } },
        overlay(g) {
          const x = st.xf;
          const l = x ? x.l : P.activeLayer();
          const b = x ? x.b0 : (l ? layerB(l) : null);
          if (!b) return;
          g.save();
          /* reference point marker */
          { const ref = (st.ref && l && st.ref.lid === l.id) ? st.ref : { x: b.x + b.w / 2, y: b.y + b.h / 2 };
            const z = P.View.zoom, r = 6 / z;
            g.strokeStyle = '#ffd666'; g.lineWidth = 1.5 / z; g.setLineDash([]);
            g.beginPath(); g.arc(ref.x, ref.y, r, 0, TAU); g.stroke();
            g.beginPath(); g.moveTo(ref.x - r * 1.8, ref.y); g.lineTo(ref.x + r * 1.8, ref.y); g.moveTo(ref.x, ref.y - r * 1.8); g.lineTo(ref.x, ref.y + r * 1.8); g.stroke(); }
          g.strokeStyle = x ? '#ffd666' : '#4da3ff';
          g.lineWidth = 1 / P.View.zoom;
          g.setLineDash(x ? [] : [5 / P.View.zoom, 4 / P.View.zoom]);
          g.strokeRect(b.x, b.y, b.w, b.h);
          if (x && (x.mode === 'rotate' || x.mode === 'reflect')) {
            const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
            g.beginPath(); g.arc(cx, cy, Math.max(b.w, b.h) * 0.6, 0, TAU); g.stroke();
            if (x.mode === 'reflect') {
              g.setLineDash([6 / P.View.zoom, 5 / P.View.zoom]);
              g.beginPath();
              const rf = (st.ref && st.ref.lid === x.l.id) ? st.ref : { x: cx, y: cy };
              const pp = window.Tools && window.Tools.pointer ? window.Tools.pointer : null;
              const ang = pp ? Math.atan2(pp.y - rf.y, pp.x - rf.x) : PI / 4, L = b.w + b.h;
              g.moveTo(rf.x - Math.cos(ang) * L, rf.y - Math.sin(ang) * L);
              g.lineTo(rf.x + Math.cos(ang) * L, rf.y + Math.sin(ang) * L);
              g.stroke();
            }
          }
          g.restore();
        }
      };
    }
    H.reshape = {
      down(pt, e) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 14 / P.View.zoom);
        if (!isVec(l) || l.shape.kind !== 'path') { toast('Click near a vector path to reshape it', 'err'); return; }
        st.rs = { l, snap: snapLayer(l), start: { x: pt.x, y: pt.y } };
      },
      move(pt, e) {
        const r = st.rs; if (!r) return;
        restoreLayer(r.l, r.snap);
        const sh = r.l.shape;
        const R = Math.max(6, ts('reshape').radius || 80);
        const dx = pt.x - r.start.x, dy = pt.y - r.start.y;
        anchorArrays(sh).forEach(({ a }) => {
          a.forEach(an => {
            const d0 = Math.hypot(an.x - r.start.x, an.y - r.start.y);
            if (d0 > R) return;
            const f = Math.pow(1 - d0 / R, 1.5);
            an.x += dx * f; an.y += dy * f;
          });
        });
        touch(r.l, null);
      },
      up() { if (st.rs) { st.rs = null; P.History.pushFull('Reshape'); P.markDirty(); } },
      cancel() { if (st.rs) { restoreLayer(st.rs.l, st.rs.snap); st.rs = null; P.markDirty(); } },
      overlay(g) { brushCursor(g, ts('reshape').radius || 80); }
    };
    H.width = {
      down(pt, e) {
        if (!guard()) return;
        let best = null;
        for (const l of vecLayers()) {
          if (l.locked || !l.visible) continue;
          const ph = pathHit(l.shape, pt.x, pt.y, 12 / P.View.zoom);
          if (ph && (!best || ph.d < best.ph.d)) best = { l, ph };
        }
        if (!best) { toast('Click on a stroke to adjust its width', 'err'); return; }
        st.w = {
          l: best.l, snap: snapLayer(best.l), start: { x: pt.x, y: pt.y },
          w0: best.l.shape.strokeWidth || 4, moved: false
        };
      },
      move(pt, e) {
        const w = st.w; if (!w) return;
        restoreLayer(w.l, w.snap);
        const dx = pt.x - w.start.x, dy = pt.y - w.start.y;
        /* perp component relative to local tangent: approximate with dominant drag axis */
        const b = P.shapeBounds(w.l.shape);
        const add = Math.abs(dx) > Math.abs(dy) ? dy : dx;
        const nw = Math.max(0.25, Math.min(300, w.w0 + add));
        w.l.shape.strokeWidth = nw;
        w.moved = true;
        touch(w.l, null);
      },
      up() { const w = st.w; st.w = null; if (w && w.moved) { P.History.pushFull('Width Tool'); P.markDirty(); P.Bus.emit('props'); } },
      cancel() { if (st.w) { restoreLayer(st.w.l, st.w.snap); st.w = null; P.markDirty(); } },
      overlay(g) {
        const w = st.w;
        if (w) {
          g.save();
          g.fillStyle = 'rgba(255,214,102,.9)';
          g.font = `${Math.max(10, 12 / P.View.zoom)}px ui-monospace, monospace`;
          const nw = w.l.shape.strokeWidth || 4;
          g.fillText(nw.toFixed(1) + ' px', w.start.x + 14 / P.View.zoom, w.start.y - 10 / P.View.zoom);
          g.restore();
        }
        anchorCursor(g);
      }
    };

    /* ---------- shape builder / live paint ---------- */
    H.shapebuilder = {
      down(pt, e) {
        if (!guard()) return;
        const alt = e && e.altKey;
        const cands = vecLayers().filter(l => !l.locked && l.visible && P.hitShape(l.shape, pt.x, pt.y, 6));
        if (cands.length < 2) { toast('Click two or more overlapping shapes (Alt = subtract)', 'err'); return; }
        const VV = V();
        /* union bounds */
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        cands.forEach(l => {
          const b = P.shapeBounds(l.shape);
          x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
          x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
        });
        const rect = { x: Math.floor(x0) - 4, y: Math.floor(y0) - 4, w: Math.ceil(x1 - x0) + 8, h: Math.ceil(y1 - y0) + 8 };
        const first = cands[0];
        try {
          if (alt) {
            const baseC = VV.rasterizeShapes([first.shape], rect, { forceFill: '#fff' });
            const out = P.makeCanvas(rect.w, rect.h);
            const og = P.ctx2d(out);
            og.drawImage(baseC.canvas, 0, 0);
            og.globalCompositeOperation = 'destination-out';
            cands.slice(1).forEach(l => {
              const hc = VV.rasterizeShapes([l.shape], rect, { forceFill: '#fff' });
              og.drawImage(hc.canvas, 0, 0);
            });
            og.globalCompositeOperation = 'source-over';
            const img = og.getImageData(0, 0, out.width, out.height);
            const loops = VV.traceLoops(img, rect, 1.5);
            const shp = VV.loopsToShape(loops, { fill: first.shape.fill, stroke: first.shape.stroke, strokeWidth: first.shape.strokeWidth || 0 });
            if (!shp) { toast('No resulting shape', 'err'); return; }
            first.shape = shp;
            cands.slice(1).forEach(l => { const i = P.layerIndex(l.id); if (i >= 0) doc().layers.splice(i, 1); });
            doc().active = P.layerIndex(first.id);
            touch(first, 'Shape Builder Subtract');
            P.Bus.emit('layers');
          } else {
            const all = cands.map(l => l.shape);
            const m = VV.rasterizeShapes(all, rect, { forceFill: '#fff' });
            const img = P.ctx2d(m.canvas).getImageData(0, 0, m.canvas.width, m.canvas.height);
            const loops = VV.traceLoops(img, rect, 1.5);
            const shp = VV.loopsToShape(loops, { fill: all[0].fill, stroke: all[0].stroke, strokeWidth: all[0].strokeWidth || 0 });
            if (!shp) { toast('Could not unite these shapes', 'err'); return; }
            first.shape = shp;
            cands.slice(1).forEach(l => { const i = P.layerIndex(l.id); if (i >= 0) doc().layers.splice(i, 1); });
            doc().active = P.layerIndex(first.id);
            touch(first, 'Shape Builder Union');
            P.Bus.emit('layers');
          }
        } catch (err) {
          console.error(err);
          toast('Shape builder failed: ' + err.message, 'err');
        }
      },
      up() { },
      overlay(g) {
        const pt = D._pt;
        g.save();
        g.strokeStyle = '#ffd666';
        g.lineWidth = 1.5 / P.View.zoom;
        g.restore();
      }
    };
    H.livepaint = {
      down(pt) {
        if (!guard()) return;
        try {
          const loops = regionLoops(pt);
          if (!loops || !loops.length) { toast('No enclosed region found here', 'err'); return; }
          const fill = ts('livepaint').fill || P.Colors.fg;
          const active = P.activeLayer();
          if (isVec(active) && active.shape._lp && active.shape.fill === fill) {
            const tgt = active.shape;
            tgt.subs = tgt.subs || [];
            loops.forEach(lp => { if (lp.length >= 3) tgt.subs.push(V().polyToAnchors(lp, true)); });
            touch(active, 'Live Paint');
          } else {
            const shp = V().loopsToShape(loops, { fill, stroke: 'none', strokeWidth: 0 });
            if (!shp) return;
            shp._lp = true;
            const l = P.createLayer({ type: 'vector', name: 'Live Paint', shape: shp });
            commitLayer(l, 'Live Paint');
          }
        } catch (err) {
          console.error(err);
          toast('Live paint failed: ' + err.message, 'err');
        }
      },
      up() { },
      overlay(g) { brushCursor(g, 12); }
    };
    H.liveselect = {
      down(pt) {
        if (!guard()) return;
        try {
          const loops = regionLoops(pt);
          if (!loops || !loops.length) { toast('No enclosed region found here', 'err'); return; }
          const p2 = new Path2D();
          loops.forEach(lp => {
            if (lp.length < 3) return;
            p2.moveTo(lp[0].x, lp[0].y);
            for (let i = 1; i < lp.length; i++) p2.lineTo(lp[i].x, lp[i].y);
            p2.closePath();
          });
          const s = ts('liveselect');
          const modeMap = { New: 'new', Add: 'add', Subtract: 'sub', Intersect: 'intersect' };
          P.Sel.applyPath(p2, modeMap[s.selmode] || 'new', s.feather || 0);
          toast('Region selected', 'ok');
        } catch (err) {
          console.error(err);
          toast('Selection failed: ' + err.message, 'err');
        }
      },
      up() { },
      overlay(g) { brushCursor(g, 12); }
    };

    /* ---------- mesh ---------- */
    H.mesh = {
      down(pt, e) {
        if (!guard()) return;
        let l = P.activeLayer();
        if (!isVec(l)) l = firstVecAt(pt.x, pt.y, 8);
        if (!isVec(l)) { toast('Select a vector shape for the mesh', 'err'); return; }
        const VV = V();
        if (!l.mesh) {
          const b = P.shapeBounds(l.shape);
          if (b.w < 8 || b.h < 8) { toast('Shape is too small for a mesh', 'err'); return; }
          const n = Math.max(2, Math.min(12, parseInt(ts('mesh').count, 10) || 4));
          l.mesh = VV.newMesh(b, n, n, (x, y) => P.pickColorAt(x, y) || '#888888');
          l._vdirty = true; l._pix = true;
          P.invalidateLayer(l);
          P.History.pushFull('Add Mesh');
          P.Bus.emit('props');
        }
        const hit = VV.hitMeshNode(l.mesh, pt.x, pt.y, 13 / P.View.zoom);
        if (!hit) { toast('Click a mesh node', 'err'); return; }
        l._selNode = hit;
        st.meshDrag = { l, r: hit.r, c: hit.c };
        st.meshSnap = snapLayer(l);
        P.Bus.emit('props');
        requestRender();
      },
      move(pt, e) {
        const d = st.meshDrag; if (!d) return;
        restoreLayer(d.l, st.meshSnap);
        const n = d.l.mesh.nodes[d.r][d.c];
        n.x = pt.x; n.y = pt.y;
        if (e && e.shiftKey) {
          /* snap to original grid row/col */
          const m = d.l.mesh;
          if (d.c > 0 && d.c < m.cols) n.x = m.nodes[d.r][d.c - 1].x + (m.nodes[d.r][d.c + 1].x - m.nodes[d.r][d.c - 1].x) / 2;
          if (d.r > 0 && d.r < m.rows) n.y = m.nodes[d.r - 1][d.c].y + (m.nodes[d.r + 1][d.c].y - m.nodes[d.r - 1][d.c].y) / 2;
        }
        warpMesh(d.l, st.meshSnap);
        touch(d.l, null);
      },
      up() { if (st.meshDrag) { st.meshDrag = null; P.History.pushFull('Mesh Edit'); P.markDirty(); P.Bus.emit('props'); } },
      cancel() { if (st.meshDrag && st.meshSnap) { restoreLayer(st.meshDrag.l, st.meshSnap); } st.meshDrag = null; },
      dblclick(pt) {
        const l = P.activeLayer();
        if (l && l.mesh) { P.Bus.emit('props'); toast('Edit node colours in the panel — click a node first', 'ok'); }
      },
      overlay(g) {
        const l = P.activeLayer();
        if (!l || !l.mesh) return;
        const m = l.mesh;
        g.save();
        g.strokeStyle = 'rgba(255,255,255,.55)';
        g.lineWidth = 1 / P.View.zoom;
        for (let r = 0; r <= m.rows; r++) {
          g.beginPath();
          for (let c = 0; c <= m.cols; c++) { const n = m.nodes[r][c]; c ? g.lineTo(n.x, n.y) : g.moveTo(n.x, n.y); }
          g.stroke();
        }
        for (let c = 0; c <= m.cols; c++) {
          g.beginPath();
          for (let r = 0; r <= m.rows; r++) { const n = m.nodes[r][n0(r, c)]; r ? g.lineTo(n.x, n.y) : g.moveTo(n.x, n.y); }
          g.stroke();
        }
        for (let r = 0; r <= m.rows; r++) for (let c = 0; c <= m.cols; c++) {
          const n = m.nodes[r][c];
          const sel = l._selNode && l._selNode.r === r && l._selNode.c === c;
          g.beginPath(); g.arc(n.x, n.y, (sel ? 6 : 4) / 1, 0, TAU);
          g.fillStyle = sel ? '#ffd666' : '#fff';
          g.fill();
          g.strokeStyle = '#1b1d22'; g.lineWidth = 1 / P.View.zoom; g.stroke();
        }
        g.restore();
        function n0(r, c) { return c; }
      }
    };
    /* bilinear warp of shape from original rect → current nodes */
    function warpMesh(l, snap) {
      const m = l.mesh;
      const o = snap.shape ? P.shapeBounds(snap.shape) : null;
      if (!o || o.w < 1 || o.h < 1) return;
      /* restore already applied — shape is at ORIGINAL positions */
      const sh = l.shape;
      const u0 = Math.max(0, Math.min(0.9999, 0)), v0 = 0;
      const cell = (px, py) => {
        const u = Math.max(0, Math.min(0.9999, (px - o.x) / o.w));
        const v = Math.max(0, Math.min(0.9999, (py - o.y) / o.h));
        const cc = u * m.cols, rr = v * m.rows;
        const ci = Math.min(m.cols - 1, Math.floor(cc)), ri = Math.min(m.rows - 1, Math.floor(rr));
        const fu = cc - ci, fv = rr - ri;
        const n00 = m.nodes[ri][ci], n10 = m.nodes[ri][ci + 1];
        const n01 = m.nodes[ri + 1][ci], n11 = m.nodes[ri + 1][ci + 1];
        const bx = (n00.x * (1 - fu) + n10.x * fu) * (1 - fv) + (n01.x * (1 - fu) + n11.x * fu) * fv;
        const by = (n00.y * (1 - fu) + n10.y * fu) * (1 - fv) + (n01.y * (1 - fu) + n11.y * fu) * fv;
        return { x: bx, y: by };
      };
      const mapPt = p => { const q = cell(p.x, p.y); p.x = q.x; p.y = q.y; };
      const mapAnchor = a => {
        const wx = a.x + (a.ox || 0), wy = a.y + (a.oy || 0);
        const ix = a.x + (a.ix || 0), iy = a.y + (a.iy || 0);
        const q0 = cell(a.x, a.y), q1 = cell(wx, wy), q2 = cell(ix, iy);
        a.x = q0.x; a.y = q0.y;
        a.ox = q1.x - q0.x; a.oy = q1.y - q0.y;
        a.ix = q2.x - q0.x; a.iy = q2.y - q0.y;
      };
      const walk = s => {
        if (s.kind === 'path') {
          (s.anchors || []).forEach(mapAnchor);
          (s.subs || []).forEach(sub => sub.forEach(mapAnchor));
        } else {
          const loops = V().flattenLoops(s, 1.2);
          if (!loops.length) return;
          const main = loops[0].map(p => { const q = cell(p.x, p.y); return q; });
          const ns = V().polyToAnchors(main, s.kind !== 'line');
          const keys = Object.keys(s);
          keys.forEach(k => delete s[k]);
          Object.assign(s, { kind: 'path', anchors: ns, closed: true, fill: snap.shape.fill, stroke: snap.shape.stroke, strokeWidth: snap.shape.strokeWidth });
        }
      };
      walk(sh);
    }

    /* ---------- blend ---------- */
    H.blend = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 8);
        if (!isVec(l)) { toast('Drag from one object to another', 'err'); return; }
        st.bl = { a: l, from: { x: pt.x, y: pt.y } };
      },
      move(pt) { if (st.bl) { st.bl.to = { x: pt.x, y: pt.y }; requestRender(); } },
      up(pt) {
        const b = st.bl; st.bl = null;
        if (!b || !b.to) return;
        const l2 = firstVecAt(pt.x, pt.y, 10);
        if (!l2 || l2 === b.a) { toast('Release over a different object to blend', 'err'); requestRender(); return; }
        const steps = Math.max(2, Math.min(40, ts('blend').steps || 8));
        const bl = V().newBlend(b.a.shape, l2.shape, steps);
        const l = P.createLayer({ type: 'blend', name: 'Blend', blend: bl });
        commitLayer(l, 'Blend');
      },
      cancel() { st.bl = null; },
      overlay(g) {
        const b = st.bl; if (!b || !b.to) return;
        g.save();
        g.strokeStyle = '#4da3ff';
        g.lineWidth = 1 / P.View.zoom;
        g.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
        g.beginPath(); g.moveTo(b.from.x, b.from.y); g.lineTo(b.to.x, b.to.y); g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#ffd666';
        g.beginPath(); g.arc(b.from.x, b.from.y, 4 / P.View.zoom, 0, TAU); g.fill();
        g.beginPath(); g.arc(b.to.x, b.to.y, 4 / P.View.zoom, 0, TAU); g.fill();
        g.restore();
      }
    };

    /* ---------- symbols ---------- */
    const SYM_IDS = ['symbolsprayer', 'symbolshifter', 'symbolscruncher', 'symbolsizer', 'symbolspinner', 'symbolstainer', 'symbolscreener', 'symbolstyler'];
    function symInit(id) {
      const S = st.sym;
      if (S.layer && doc().layers.indexOf(S.layer) < 0) { S.layer = null; S.symId = null; }
      if (!S.symId) {
        let src = P.activeLayer();
        if (!src || src.type === 'symbols' || !['vector', 'raster', 'text'].includes(src.type)) src = null;
        if (!src) {
          /* fall back to layer under cursor */
          const hit = P.activeLayer && I.pickLayerAt(st.sym.lastX || 0, st.sym.lastY || 0);
          if (hit && ['vector', 'raster', 'text'].includes(hit.type)) src = hit;
        }
        if (!src) { toast('Select a vector, text or image layer as the symbol source', 'err'); return false; }
        const sym = V().newSymbolFromLayer(src);
        if (!sym) { toast('Cannot create a symbol from this layer', 'err'); return false; }
        S.symId = sym.id;
      }
      S.layer = V().symbolLayer(true);
      return !!S.layer;
    }
    function symAdd(id, x, y) {
      const S = st.sym;
      const s = ts(id);
      const opts = { symId: S.symId };
      const j = s.jitter || 0;
      if (j && id !== 'symbolshifter') { x += (Math.random() * 2 - 1) * j; y += (Math.random() * 2 - 1) * j; }
      if (id === 'symbolspinner') { S.rot = (S.rot || 0) + 12; opts.rot = S.rot; }
      else if (s.angle) opts.rot = (Math.random() * 2 - 1) * s.angle;
      if (id === 'symbolsizer') opts.s = Math.max(0.1, 1 + (Math.random() * 2 - 1) * ((s.sizeScale || 0) / 100));
      if (id === 'symbolstainer' || id === 'symbolstyler') { opts.tint = s.fill || P.Colors.fg; opts.tintAmt = 0.65; }
      if (id === 'symbolscreener' || id === 'symbolstyler') opts.alpha = Math.max(0.05, Math.min(1, (s.opacity ?? 100) / 100 + (id === 'symbolscreener' ? (Math.random() * 2 - 1) * 0.3 : 0)));
      V().addInstance(S.layer, x, y, opts);
      S.layer._vdirty = true; S.layer._pix = true;
      P.invalidateLayer(S.layer);
      S.last = { x, y };
      S.lastT = performance.now();
    }
    function symMutate(id, pt) {
      const S = st.sym;
      if (!S.snap || !S.layer) return;
      S.layer.instances = JSON.parse(JSON.stringify(S.snap));
      const s = ts(id);
      const R = 80;
      const dx = pt.x - S.start.x, dy = pt.y - S.start.y;
      const dist = Math.hypot(dx, dy);
      S.layer.instances.forEach(inst => {
        const d = Math.hypot(inst.x - S.start.x, inst.y - S.start.y);
        if (d > R * 2) return;
        const f = Math.max(0, 1 - d / (R * 2));
        if (id === 'symbolshifter') { inst.x += dx * 0.5 * f; inst.y += dy * 0.5 * f; }
        else if (id === 'symbolscruncher') {
          const ux = (S.start.x - inst.x), uy = (S.start.y - inst.y);
          const dd = Math.hypot(ux, uy) || 1;
          inst.x += (ux / dd) * Math.min(dd, 10) * f;
          inst.y += (uy / dd) * Math.min(dd, 10) * f;
        } else if (id === 'symbolsizer') {
          inst.s = Math.max(0.05, (inst.s || 1) * (1 + dy * 0.004 * f));
        } else if (id === 'symbolspinner') {
          inst.rot = (inst.rot || 0) + dx * 0.4 * f;
        } else if (id === 'symbolstainer') {
          inst.tint = s.fill || P.Colors.fg; inst.tintAmt = 0.65;
        } else if (id === 'symbolscreener') {
          inst.alpha = Math.max(0.05, (inst.alpha ?? 1) * (1 - Math.min(0.9, dist / 240) * f));
        } else if (id === 'symbolstyler') {
          inst.tint = s.fill || P.Colors.fg; inst.tintAmt = 0.65;
          inst.alpha = Math.max(0.05, (s.opacity ?? 100) / 100);
        }
      });
      S.layer._vdirty = true; S.layer._pix = true;
      P.invalidateLayer(S.layer);
    }
    SYM_IDS.forEach(id => {
      H[id] = {
        down(pt, e) {
          if (!guard()) return;
          st.sym.lastX = pt.x; st.sym.lastY = pt.y;
          if (!symInit(id)) return;
          const s = ts(id);
          st.sym.start = { x: pt.x, y: pt.y };
          st.sym.down = true;
          if (id === 'symbolsprayer') { symAdd(id, pt.x, pt.y); }
          else {
            st.sym.snap = JSON.parse(JSON.stringify(st.sym.layer.instances || []));
            symMutate(id, pt);
          }
        },
        move(pt, e) {
          const S = st.sym;
          if (!S.layer || !S.down) return;
          const s = ts(id);
          if (id === 'symbolsprayer') {
            const iv = Math.max(10, s.interval || 120);
            if (performance.now() - S.lastT >= iv) symAdd(id, pt.x, pt.y);
          } else if (S.snap) {
            symMutate(id, pt);
          }
        },
        up() {
          const S = st.sym;
          S.down = false;
          if (!S.layer) return;
          if (S.snap || id === 'symbolsprayer') {
            P.History.pushFull(defs[id] ? defs[id].name : 'Symbol');
            P.markDirty();
            P.Bus.emit('layers');
          }
          S.snap = null;
        },
        cancel() {
          st.sym.down = false;
          if (st.sym.snap && st.sym.layer) { st.sym.layer.instances = st.sym.snap; P.invalidateLayer(st.sym.layer); }
          st.sym.snap = null;
        },
        overlay(g) {
          const S = st.sym;
          if (!S.layer || !S.start) return;
          if (id !== 'symbolsprayer') {
            g.save();
            g.strokeStyle = '#ffd666';
            g.lineWidth = 1.5 / P.View.zoom;
            g.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
            g.beginPath(); g.arc(S.start.x, S.start.y, 80, 0, TAU); g.stroke();
            g.restore();
          }
        }
      };
    });

    /* ---------- graphs ---------- */
    ['graphcolumn', 'graphbar', 'graphstacked', 'graphstackedbar', 'graphline', 'grapharea', 'graphpie', 'graphscatter', 'graphradar'].forEach(id => {
      H[id] = {
        down(pt) { if (guard()) D.gen = { id, x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
        move(pt) { if (D.gen) { D.gen.x1 = pt.x; D.gen.y1 = pt.y; requestRender(); } },
        up() {
          const g = D.gen; D.gen = null;
          if (!g) return;
          const x = Math.min(g.x0, g.x1), y = Math.min(g.y0, g.y1);
          const w = Math.abs(g.x1 - g.x0), h = Math.abs(g.y1 - g.y0);
          if (w < 60 || h < 50) { toast('Drag a box at least 60×50 px for the chart', 'err'); return; }
          const kind = id.replace('graph', '');
          const graph = V().newGraph(kind, { x, y, w, h });
          const l = P.createLayer({ type: 'graph', name: (defs[id] ? defs[id].name : 'Graph'), graph });
          commitLayer(l, 'Add Graph');
        },
        cancel() { D.gen = null; },
        dblclick() {
          const l = P.activeLayer();
          if (l && l.type === 'graph') { P.Bus.emit('props'); toast('Edit data in the Graph Data panel', 'ok'); }
        },
        overlay(g2) {
          if (!D.gen) return;
          g2.save();
          g2.strokeStyle = '#4da3ff';
          g2.lineWidth = 1 / P.View.zoom;
          g2.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
          g2.strokeRect(Math.min(D.gen.x0, D.gen.x1), Math.min(D.gen.y0, D.gen.y1), Math.abs(D.gen.x1 - D.gen.x0), Math.abs(D.gen.y1 - D.gen.y0));
          g2.restore();
        }
      };
    });

    /* ---------- artboards ---------- */
    H.artboard = {
      down(pt, e) {
        if (!guard()) return;
        const VV = V();
        VV.ensureDoc();
        const D2 = doc();
        /* Shift+drag (or Alt) always draws a NEW artboard, even over an existing one — like Illustrator */
        const hi = (e && (e.shiftKey || e.altKey)) ? -1 : VV.hitArtboard(pt.x, pt.y);
        const tol = 10 / P.View.zoom;
        if (hi >= 0) {
          D2.activeAB = hi;
          P.markDirty();
          P.Bus.emit('props');
          const ab = D2.artboards[hi];
          const edges = {
            l: Math.abs(pt.x - ab.x) <= tol, r: Math.abs(pt.x - (ab.x + ab.w)) <= tol,
            t: Math.abs(pt.y - ab.y) <= tol, b: Math.abs(pt.y - (ab.y + ab.h)) <= tol
          };
          const resizing = edges.l || edges.r || edges.t || edges.b;
          st.ab = {
            mode: resizing ? 'resize' : 'move', i: hi,
            start: { x: pt.x, y: pt.y }, snap: Object.assign({}, ab), edges, moved: false
          };
        } else {
          st.ab = { mode: 'create', x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y, moved: false };
        }
      },
      move(pt) {
        const a = st.ab; if (!a) return;
        if (a.mode === 'create') { a.x1 = pt.x; a.y1 = pt.y; a.moved = true; requestRender(); return; }
        const ab = doc().artboards[a.i];
        if (!ab) return;
        const dx = pt.x - a.start.x, dy = pt.y - a.start.y;
        if (Math.abs(dx) + Math.abs(dy) < 1) return;
        a.moved = true;
        if (a.mode === 'move') {
          ab.x = Math.round(a.snap.x + dx);
          ab.y = Math.round(a.snap.y + dy);
        } else {
          if (a.edges.l) { const nx = a.snap.x + dx; ab.w = Math.max(20, a.snap.w + (a.snap.x - nx)); ab.x = Math.min(nx, a.snap.x + a.snap.w - 20); }
          if (a.edges.r) ab.w = Math.max(20, a.snap.w + dx);
          if (a.edges.t) { const ny = a.snap.y + dy; ab.h = Math.max(20, a.snap.h + (a.snap.y - ny)); ab.y = Math.min(ny, a.snap.y + a.snap.h - 20); }
          if (a.edges.b) ab.h = Math.max(20, a.snap.h + dy);
        }
        P.markDirty();
        requestRender();
      },
      up() {
        const a = st.ab; st.ab = null;
        if (!a) return;
        if (a.mode === 'create') {
          const x = Math.min(a.x0, a.x1), y = Math.min(a.y0, a.y1);
          const w = Math.abs(a.x1 - a.x0), h = Math.abs(a.y1 - a.y0);
          if (w < 24 || h < 24) { requestRender(); return; }
          const s = ts('artboard');
          const ab = V().addArtboard(x, y, w, h);
          if (ab && s.abbg) ab.bg = s.abbg;
          doc().activeAB = doc().artboards.length - 1;
          P.History.pushFull('Add Artboard');
          P.markDirty();
          P.Bus.emit('props');
          return;
        }
        if (a.moved) {
          P.History.pushFull(a.mode === 'move' ? 'Move Artboard' : 'Resize Artboard');
          P.markDirty();
          P.Bus.emit('props');
        }
      },
      cancel() {
        const a = st.ab;
        if (a && a.mode !== 'create' && a.snap) Object.assign(doc().artboards[a.i], a.snap);
        st.ab = null;
        P.markDirty();
      },
      dblclick(pt) {
        const i = V().hitArtboard(pt.x, pt.y);
        if (i < 0) return;
        const ab = doc().artboards[i];
        ui().promptDialog('Rename Artboard', 'Name', ab.name, v => {
          ab.name = v || ab.name;
          P.History.pushFull('Rename Artboard');
          P.Bus.emit('props');
        });
      },
      overlay(g) {
        if (!doc() || !doc().artboards) return;
        const z = P.View.zoom;
        doc().artboards.forEach((ab, i) => {
          const act = i === doc().activeAB;
          if (ab.bg && ab.bg !== 'transparent') {
            g.save();
            g.globalAlpha = 0.12;
            g.fillStyle = ab.bg;
            g.fillRect(ab.x, ab.y, ab.w, ab.h);
            g.restore();
          }
          g.save();
          g.strokeStyle = act ? '#4da3ff' : 'rgba(255,255,255,.45)';
          g.lineWidth = (act ? 2 : 1) / z;
          if (st.ab && st.ab.mode === 'create' && i === doc().artboards.length - 1) { }
          g.strokeRect(ab.x, ab.y, ab.w, ab.h);
          g.fillStyle = act ? '#4da3ff' : 'rgba(255,255,255,.55)';
          g.font = `${11 / z}px Inter, system-ui, sans-serif`;
          g.fillText(ab.name, ab.x + 4 / z, ab.y - 5 / z);
          if (act) {
            const hs = 7 / z;
            [[ab.x, ab.y], [ab.x + ab.w, ab.y], [ab.x, ab.y + ab.h], [ab.x + ab.w, ab.y + ab.h]].forEach(p => {
              g.fillStyle = '#fff'; g.strokeStyle = '#4da3ff'; g.lineWidth = 1 / z;
              g.fillRect(p[0] - hs / 2, p[1] - hs / 2, hs, hs);
              g.strokeRect(p[0] - hs / 2, p[1] - hs / 2, hs, hs);
            });
          }
          g.restore();
        });
        const a = st.ab;
        if (a && a.mode === 'create') {
          g.save();
          g.strokeStyle = '#4da3ff';
          g.lineWidth = 1 / z;
          g.setLineDash([5 / z, 4 / z]);
          g.strokeRect(Math.min(a.x0, a.x1), Math.min(a.y0, a.y1), Math.abs(a.x1 - a.x0), Math.abs(a.y1 - a.y0));
          g.restore();
        }
      }
    };

    /* ---------- slices ---------- */
    H.slice = {
      down(pt) { if (guard()) D.gen = { id: 'sl', x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
      move(pt) { if (D.gen) { D.gen.x1 = pt.x; D.gen.y1 = pt.y; requestRender(); } },
      up() {
        const g = D.gen; D.gen = null;
        if (!g) return;
        const x = Math.min(g.x0, g.x1), y = Math.min(g.y0, g.y1);
        const w = Math.abs(g.x1 - g.x0), h = Math.abs(g.y1 - g.y0);
        if (w < 8 || h < 8) return;
        V().addSlice(x, y, w, h);
        P.History.pushFull('Add Slice');
        P.markDirty();
        P.Bus.emit('props');
      },
      cancel() { D.gen = null; },
      overlay(g2) {
        const D2 = doc();
        if (D2 && D2.slices) drawSlices(g2, -1);
        if (D2 && D2.artboards) { }
        if (D.gen) {
          g2.save();
          g2.strokeStyle = '#ffd666';
          g2.lineWidth = 1 / P.View.zoom;
          g2.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
          g2.strokeRect(Math.min(D.gen.x0, D.gen.x1), Math.min(D.gen.y0, D.gen.y1), Math.abs(D.gen.x1 - D.gen.x0), Math.abs(D.gen.y1 - D.gen.y0));
          g2.restore();
        }
      }
    };
    function drawSlices(g, sel) {
      const D2 = doc();
      if (!D2 || !D2.slices) return;
      const z = P.View.zoom;
      D2.slices.forEach((s, i) => {
        const on = i === sel;
        g.save();
        g.strokeStyle = on ? '#ffd666' : 'rgba(255,214,102,.7)';
        g.lineWidth = (on ? 2 : 1) / z;
        g.setLineDash([6 / z, 3 / z]);
        g.strokeRect(s.x, s.y, s.w, s.h);
        g.setLineDash([]);
        g.fillStyle = on ? '#ffd666' : 'rgba(255,214,102,.85)';
        g.font = `${10 / z}px Inter, system-ui, sans-serif`;
        g.fillText(s.name, s.x + 3 / z, s.y - 4 / z);
        if (on) {
          const hs = 6 / z;
          [[s.x, s.y], [s.x + s.w, s.y], [s.x, s.y + s.h], [s.x + s.w, s.y + s.h]].forEach(p => {
            g.fillStyle = '#fff'; g.strokeStyle = '#ffd666'; g.lineWidth = 1 / z;
            g.fillRect(p[0] - hs / 2, p[1] - hs / 2, hs, hs);
            g.strokeRect(p[0] - hs / 2, p[1] - hs / 2, hs, hs);
          });
        }
        g.restore();
      });
    }
    H.sliceselect = {
      down(pt, e) {
        if (!guard()) return;
        const VV = V();
        VV.ensureDoc();
        const tol = 9 / P.View.zoom;
        let i = VV.hitSlice(pt.x, pt.y);
        if (i >= 0) {
          const s = doc().slices[i];
          const edges = {
            l: Math.abs(pt.x - s.x) <= tol, r: Math.abs(pt.x - (s.x + s.w)) <= tol,
            t: Math.abs(pt.y - s.y) <= tol, b: Math.abs(pt.y - (s.y + s.h)) <= tol
          };
          st.slice = i;
          st.sliceDrag = {
            mode: (edges.l || edges.r || edges.t || edges.b) ? 'resize' : 'move',
            start: { x: pt.x, y: pt.y }, snap: Object.assign({}, s), edges, moved: false
          };
        } else {
          st.slice = -1;
          st.sliceDrag = null;
        }
        P.Bus.emit('props');
        requestRender();
      },
      move(pt) {
        const d = st.sliceDrag; if (!d || st.slice < 0) return;
        const s = doc().slices[st.slice];
        if (!s) return;
        const dx = pt.x - d.start.x, dy = pt.y - d.start.y;
        if (Math.abs(dx) + Math.abs(dy) < 1) return;
        d.moved = true;
        if (d.mode === 'move') { s.x = Math.round(d.snap.x + dx); s.y = Math.round(d.snap.y + dy); }
        else {
          if (d.edges.l) { const nx = d.snap.x + dx; s.w = Math.max(8, d.snap.w + (d.snap.x - nx)); s.x = Math.min(nx, d.snap.x + d.snap.w - 8); }
          if (d.edges.r) s.w = Math.max(8, d.snap.w + dx);
          if (d.edges.t) { const ny = d.snap.y + dy; s.h = Math.max(8, d.snap.h + (d.snap.y - ny)); s.y = Math.min(ny, d.snap.y + d.snap.h - 8); }
          if (d.edges.b) s.h = Math.max(8, d.snap.h + dy);
        }
        P.markDirty();
        requestRender();
      },
      up() {
        const d = st.sliceDrag; st.sliceDrag = null;
        if (d && d.moved) { P.History.pushFull('Edit Slice'); P.markDirty(); P.Bus.emit('props'); }
      },
      dblclick(pt) {
        const i = V().hitSlice(pt.x, pt.y);
        if (i < 0) return;
        const s = doc().slices[i];
        ui().promptDialog('Rename Slice', 'Name', s.name, v => {
          s.name = v || s.name;
          P.History.pushFull('Rename Slice');
          P.Bus.emit('props');
        });
      },
      key(e) {
        if ((e.key === 'Delete' || e.key === 'Backspace') && st.slice >= 0) {
          V().deleteSlice(st.slice);
          st.slice = -1;
          P.History.pushFull('Delete Slice');
          P.markDirty();
          P.Bus.emit('props');
          return true;
        }
        return false;
      },
      cancel() {
        const d = st.sliceDrag;
        if (d && d.snap && st.slice >= 0) Object.assign(doc().slices[st.slice], d.snap);
        st.sliceDrag = null;
        P.markDirty();
      },
      overlay(g) { drawSlices(g, st.slice); }
    };

    /* ---------- measure ---------- */
    H.measure = {
      down(pt) { if (guard()) st.m = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y, live: true }; },
      move(pt) { if (st.m && st.m.live) { st.m.x1 = pt.x; st.m.y1 = pt.y; requestRender(); } },
      up() { if (st.m) st.m.live = false; requestRender(); },
      overlay(g) {
        const m = st.m; if (!m) return;
        const z = P.View.zoom;
        const dx = m.x1 - m.x0, dy = m.y1 - m.y0;
        const dist = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx) * 180 / PI;
        const units = (ts('measure').units) || 'px';
        let dstr;
        if (units === 'in') dstr = (dist / 96).toFixed(2) + ' in';
        else if (units === 'cm') dstr = (dist / 96 * 2.54).toFixed(2) + ' cm';
        else dstr = dist.toFixed(1) + ' px';
        g.save();
        g.strokeStyle = '#ffd666';
        g.fillStyle = '#ffd666';
        g.lineWidth = 1.5 / z;
        g.beginPath(); g.moveTo(m.x0, m.y0); g.lineTo(m.x1, m.y1); g.stroke();
        /* end ticks perpendicular */
        const a = Math.atan2(dy, dx), tx = Math.cos(a + PI / 2) * 7 / z, ty = Math.sin(a + PI / 2) * 7 / z;
        g.beginPath();
        g.moveTo(m.x0 - tx, m.y0 - ty); g.lineTo(m.x0 + tx, m.y0 + ty);
        g.moveTo(m.x1 - tx, m.y1 - ty); g.lineTo(m.x1 + tx, m.y1 + ty);
        g.stroke();
        g.beginPath(); g.arc(m.x0, m.y0, 3 / z, 0, TAU); g.fill();
        g.beginPath(); g.arc(m.x1, m.y1, 3 / z, 0, TAU); g.fill();
        const label = `${dstr}  ·  ${ang.toFixed(1)}°  ·  Δ${dx.toFixed(0)}, ${dy.toFixed(0)}`;
        g.font = `${12 / z}px ui-monospace, monospace`;
        const tw = g.measureText(label).width;
        const lx = (m.x0 + m.x1) / 2 + 12 / z, ly = (m.y0 + m.y1) / 2 - 14 / z;
        g.fillStyle = 'rgba(20,22,26,.9)';
        g.fillRect(lx - 4 / z, ly - 13 / z, tw + 8 / z, 18 / z);
        g.fillStyle = '#ffd666';
        g.fillText(label, lx, ly);
        g.restore();
      }
    };

    /* ---------- perspective ---------- */
    function persp() {
      const D2 = doc();
      if (!D2) return null;
      if (!D2.persp) D2.persp = { horizonY: Math.round(D2.height / 2), vpDist: Math.max(220, Math.round(D2.width * 0.45)), planes: 'both' };
      return D2.persp;
    }
    function perspOverlay(g) {
      const ps = persp(); if (!ps) return;
      const z = P.View.zoom;
      const D2 = doc();
      const cfg = {
        horizon: ps.horizonY,
        vpDist: ps.vpDist,
        size: Math.max(D2.width, D2.height) * 2.5,
        planes: ps.planes || 'both'
      };
      let lines = [];
      try { lines = V().perspGridLines(cfg) || []; } catch (e) { }
      g.save();
      g.strokeStyle = 'rgba(0,210,255,.55)';
      g.lineWidth = 1 / z;
      lines.forEach(lp => {
        if (!lp || lp.length < 2) return;
        g.beginPath();
        g.moveTo(lp[0].x, lp[0].y);
        for (let i = 1; i < lp.length; i++) g.lineTo(lp[i].x, lp[i].y);
        g.stroke();
      });
      /* horizon */
      g.strokeStyle = 'rgba(255,214,102,.95)';
      g.lineWidth = 1.5 / z;
      g.beginPath(); g.moveTo(-cfg.size, ps.horizonY); g.lineTo(cfg.size, ps.horizonY); g.stroke();
      /* vanishing point markers */
      g.fillStyle = '#ffd666';
      [[ps.vpDist, ps.horizonY], [-ps.vpDist, ps.horizonY]].forEach(p => {
        g.beginPath(); g.arc(p[0], p[1], 5 / z, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(20,22,26,.9)'; g.lineWidth = 1.5 / z; g.stroke();
      });
      g.fillStyle = 'rgba(255,214,102,.95)';
      g.font = `${11 / z}px Inter, system-ui, sans-serif`;
      g.fillText('horizon', 16 / z, ps.horizonY - 6 / z);
      g.restore();
    }
    H.perspective = {
      down(pt) {
        if (!guard()) return;
        const ps = persp();
        if (!st.pp) st.pp = { phase: 0 };
        st.pp.start = { x: pt.x, y: pt.y };
        st.pp.snap = Object.assign({}, ps);
        if (st.pp.phase === 0) st.pp.phase = 1; /* first drag = horizon */
        st.pp.dragging = true;
      },
      move(pt) {
        const pp = st.pp; if (!pp || !pp.dragging) return;
        const ps = persp();
        if (pp.phase === 1) {
          ps.horizonY = Math.round(Math.max(0, Math.min(doc().height, pt.y)));
          const s = ts('perspective');
          s.horizon = Math.round(ps.horizonY / Math.max(1, doc().height) * 100);
          I.saveTS();
        } else {
          ps.vpDist = Math.round(Math.max(80, Math.abs(pt.x)));
        }
        P.markDirty();
        requestRender();
      },
      up() {
        const pp = st.pp; if (!pp) return;
        pp.dragging = false;
        if (pp.phase === 1) pp.phase = 2;
        P.History.pushFull('Perspective Grid');
        P.markDirty();
      },
      dblclick() { st.pp = undefined; requestRender(); hint('Perspective · drag to set horizon, drag again for vanishing point · double-click restarts'); },
      cancel() {
        const pp = st.pp;
        if (pp && pp.snap) Object.assign(persp() || {}, pp.snap);
        st.pp = undefined;
        P.markDirty();
      },
      overlay(g) { perspOverlay(g); }
    };
    H.perspectivesel = {
      down(pt) {
        if (!guard()) return;
        const ps = persp();
        const nearHorizon = Math.abs(pt.y - ps.horizonY) < 14 / P.View.zoom;
        st.pps = { mode: nearHorizon ? 'horizon' : 'vp', snap: Object.assign({}, ps), dragging: true };
      },
      move(pt) {
        const pp = st.pps; if (!pp || !pp.dragging) return;
        const ps = persp();
        if (pp.mode === 'horizon') ps.horizonY = Math.round(Math.max(0, Math.min(doc().height, pt.y)));
        else ps.vpDist = Math.round(Math.max(80, Math.abs(pt.x)));
        P.markDirty();
        requestRender();
      },
      up() { if (st.pps) { st.pps = null; P.History.pushFull('Perspective Grid'); P.markDirty(); } },
      cancel() { if (st.pps && st.pps.snap) Object.assign(persp() || {}, st.pps.snap); st.pps = null; P.markDirty(); },
      overlay(g) { perspOverlay(g); }
    };

    /* ---------- shared overlay helpers ---------- */
    function rectPreview(g, gen) {
      if (!gen) return;
      g.save();
      g.strokeStyle = '#4da3ff';
      g.lineWidth = 1 / P.View.zoom;
      g.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
      g.strokeRect(Math.min(gen.x0, gen.x1), Math.min(gen.y0, gen.y1), Math.abs(gen.x1 - gen.x0), Math.abs(gen.y1 - gen.y0));
      g.restore();
    }
    function brushCursor(g, r) {
      const p = D._pt;
      if (!p) return;
      g.save();
      g.strokeStyle = 'rgba(255,255,255,.85)';
      g.lineWidth = 1 / P.View.zoom;
      g.setLineDash([4 / P.View.zoom, 3 / P.View.zoom]);
      g.beginPath(); g.arc(p.x, p.y, Math.max(3, r), 0, TAU); g.stroke();
      g.restore();
    }
    function anchorCursor(g) {
      const p = D._pt;
      if (!p) return;
      const z = P.View.zoom;
      g.save();
      g.strokeStyle = '#ffd666';
      g.lineWidth = 1.5 / z;
      g.beginPath();
      g.moveTo(p.x - 8 / z, p.y); g.lineTo(p.x + 8 / z, p.y);
      g.moveTo(p.x, p.y - 8 / z); g.lineTo(p.x, p.y + 8 / z);
      g.stroke();
      g.restore();
    }

    /* ============================================================
       ILLUSTRATOR CHART ADDITIONS
       group selection · smooth · reshape · liquify family ·
       scissors · knife · print tiling · vertical type on path
       ============================================================ */

    /* ---------- group selection ---------- */
    H.groupselect = {
      down(pt) {
        if (!guard()) return;
        const hit = I.pickLayerAt(pt.x, pt.y);
        let members = [];
        if (hit) {
          members = hit.groupId
            ? doc().layers.filter(l => l.groupId === hit.groupId)
            : [hit];
        }
        D.gsel = {
          x: pt.x, y: pt.y, moved: false, members,
          prevDx: 0, prevDy: 0,
          orig: members.map(l => ({ l, x: l.x, y: l.y, gx: l.graph && l.graph.x, gy: l.graph && l.graph.y }))
        };
      },
      move(pt) {
        const d = D.gsel; if (!d || !d.members.length) return;
        const dx = pt.x - d.x, dy = pt.y - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 3) return;
        d.moved = true;
        const stepX = dx - d.prevDx, stepY = dy - d.prevDy;
        d.prevDx = dx; d.prevDy = dy;
        d.orig.forEach(o => {
          const l = o.l;
          if (l.locked || !l.visible) return;
          if (l.type === 'raster') { l.x = o.x + dx; l.y = o.y + dy; }
          else if (l.type === 'vector') P.translateShape(l.shape, stepX, stepY);
          else if (l.type === 'text') P.translateText(l.text, stepX, stepY);
          else if (l.type === 'graph' && l.graph) { l.graph.x = o.gx + dx; l.graph.y = o.gy + dy; }
          else if (l.type === 'mesh' && l.mesh && l.mesh.nodes) l.mesh.nodes.forEach(row => row.forEach(n => { n.x += stepX; n.y += stepY; }));
          else if (l.type === 'blend' && l.blend) { try { P.translateShape(l.blend.a, stepX, stepY); P.translateShape(l.blend.b, stepX, stepY); } catch (e) { } }
        });
        P.markDirty(); requestRender();
      },
      up() {
        const d = D.gsel; D.gsel = null; if (!d) return;
        if (!d.moved) {
          if (d.members.length) {
            let top = d.members[0];
            d.members.forEach(l => { if (P.layerIndex(l.id) > P.layerIndex(top.id)) top = l; });
            P.Doc.active = P.layerIndex(top.id);
            P.Bus.emit('layers');
            toast(d.members.length > 1
              ? `Group selected — ${d.members.length} layers`
              : `Selected “${top.name}”`, 'ok');
          }
          P.markDirty(); return;
        }
        if (d.members.length) P.History.pushFull('Move Group');
      },
      cancel() { D.gsel = null; P.markDirty(); },
      overlay(g) {
        const d = D.gsel; if (!d || !d.moved || !d.members.length) return;
        let b = null;
        d.members.forEach(l => {
          const lb = layerB(l); if (!lb) return;
          if (!b) b = { ...lb };
          else {
            const x2 = Math.max(b.x + b.w, lb.x + lb.w), y2 = Math.max(b.y + b.h, lb.y + lb.h);
            b.x = Math.min(b.x, lb.x); b.y = Math.min(b.y, lb.y);
            b.w = x2 - b.x; b.h = y2 - b.y;
          }
        });
        if (!b) return;
        g.save();
        g.strokeStyle = '#4da3ff'; g.lineWidth = 1 / P.View.zoom;
        g.setLineDash([6 / P.View.zoom, 4 / P.View.zoom]);
        g.strokeRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6);
        g.restore();
      }
    };

    /* (legacy smooth handler removed — Illustrator-style one defined above) */

    /* ---------- reshape segment ---------- */
    H.reshape = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 12 / P.View.zoom);
        if (!isVec(l)) { toast('Click a path segment to reshape it', 'err'); return; }
        const sh = l.shape;
        if (sh.kind !== 'path' || !sh.anchors || sh.anchors.length < 2) {
          try { V().transformShape(sh, [1, 0, 0, 1, 0, 0]); } catch (e) { }
          if (sh.kind !== 'path') { toast('This shape has no editable path', 'err'); return; }
        }
        const arr = sh.anchors;
        const ns = nearestSeg(arr, pt.x, pt.y, !!sh.closed);
        const tol = 14 / P.View.zoom;
        if (!ns || ns.d > tol) { toast('Click a path segment to reshape it', 'err'); return; }
        const segs = sh.closed ? arr.length : arr.length - 1;
        if (ns.i >= segs) { toast('Click a path segment to reshape it', 'err'); return; }
        const A = arr[ns.i], B = arr[(ns.i + 1) % arr.length];
        D.rsh = {
          l, A, B, sx: pt.x, sy: pt.y, changed: false,
          o: { Aox: A.ox || 0, Aoy: A.oy || 0, Bix: B.ix || 0, Biy: B.iy || 0 }
        };
      },
      move(pt) {
        const d = D.rsh; if (!d) return;
        const dx = pt.x - d.sx, dy = pt.y - d.sy;
        if (Math.hypot(dx, dy) < 1) return;
        d.changed = true;
        const { A, B } = d;
        const chx = B.x - A.x, chy = B.y - A.y;
        A.ox = chx / 3 + dx; A.oy = chy / 3 + dy;
        B.ix = -chx / 3 + dx; B.iy = -chy / 3 + dy;
        d.l._vdirty = true; d.l._pix = true;
        P.invalidateLayer(d.l); P.markDirty(); requestRender();
      },
      up() {
        const d = D.rsh; D.rsh = null;
        if (d && d.changed) P.History.pushFull('Reshape Segment');
      },
      cancel() {
        const d = D.rsh; D.rsh = null;
        if (d) { const { A, B } = d; A.ox = d.o.Aox; A.oy = d.o.Aoy; B.ix = d.o.Bix; B.iy = d.o.Biy; P.invalidateLayer(d.l); P.markDirty(); }
      },
      overlay(g) { anchorCursor(g); }
    };

    /* ---------- liquify family (warp/twirl/pucker/bloat/scallop/crystallize/wrinkle) ---------- */
    function liqApply(id, cx, cy, R, k, wx, wy) {
      const l = P.activeLayer();
      if (!l || l.type !== 'raster' || !l.canvas || !l.ctx) return false;
      const cw = l.canvas.width, ch = l.canvas.height;
      let x0 = Math.floor(cx - R), y0 = Math.floor(cy - R);
      let x1 = Math.ceil(cx + R), y1 = Math.ceil(cy + R);
      x0 = Math.max(0, x0); y0 = Math.max(0, y0);
      x1 = Math.min(cw, x1); y1 = Math.min(ch, y1);
      if (x1 <= x0 || y1 <= y0) return false;
      const w = x1 - x0, h = y1 - y0;
      const img = l.ctx.getImageData(x0, y0, w, h);
      const src = img.data;
      const out = new Uint8ClampedArray(src);
      const R2 = R * R;
      const hash = a => { const v = Math.sin(a * 127.1) * 43758.5453; return v - Math.floor(v); };
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          const X = x0 + px, Y = y0 + py;
          const dx = X - cx, dy = Y - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 >= R2) continue;
          const d = Math.sqrt(d2) || 1e-6;
          const t = d / R;
          const f = (1 - t) * (1 - t);
          const a = Math.atan2(dy, dx);
          let sx = X, sy = Y;
          if (id === 'twirl') {
            const th = k * f * 0.5;
            const c = Math.cos(th), sn = Math.sin(th);
            sx = cx + dx * c + dy * sn;
            sy = cy - dx * sn + dy * c;
          } else if (id === 'pucker') {
            sx = X + dx * k * f * 0.7; sy = Y + dy * k * f * 0.7;
          } else if (id === 'bloat') {
            sx = X - dx * k * f * 0.7; sy = Y - dy * k * f * 0.7;
          } else if (id === 'warp') {
            sx = X - wx * k * f * 3.2; sy = Y - wy * k * f * 3.2;
          } else if (id === 'scallop') {
            const m = k * f * (0.2 + 0.8 * Math.abs(Math.sin(a * 6)));
            sx = X + dx * m; sy = Y + dy * m;
          } else if (id === 'crystallize') {
            const m = k * f * (0.25 + 1.2 * hash(Math.round(a * 40)));
            sx = X - dx * m; sy = Y - dy * m;
          } else if (id === 'wrinkle') {
            const n = Math.sin(a * 14 + d * 0.11) * 0.6 + Math.sin(a * 23 - d * 0.07) * 0.4;
            const m = k * f * n * 3.4;
            sx = X + (-dy / d) * m; sy = Y + (dx / d) * m;
          }
          let ix = Math.round(sx), iy = Math.round(sy);
          if (ix < 0) ix = 0; else if (ix >= cw) ix = cw - 1;
          if (iy < 0) iy = 0; else if (iy >= ch) iy = ch - 1;
          const si = (iy * cw + ix) * 4, di = (py * w + px) * 4;
          out[di] = src[si]; out[di + 1] = src[si + 1];
          out[di + 2] = src[si + 2]; out[di + 3] = src[si + 3];
        }
      }
      img.data.set(out);
      l.ctx.putImageData(img, x0, y0);
      P.invalidateLayer(l);
      P.markDirty();
      return true;
    }
    function liquid(id) {
      return {
        down(pt) {
          if (!guard()) return;
          const l = P.activeLayer();
          if (!l || l.type !== 'raster' || !l.canvas) { toast('Liquify works on a pixel layer — select one first', 'err'); return; }
          if (l.locked) { toast('Layer is locked', 'err'); return; }
          const s = ts(id);
          D.liq = {
            id, x: pt.x, y: pt.y,
            R: Math.max(6, (s.size ?? 60) / 2),
            k: Math.max(0.05, Math.min(1, (s.flow ?? 70) / 100)),
            wx: 0, wy: 0, any: false
          };
          if (liqApply(id, pt.x, pt.y, D.liq.R, D.liq.k, 0, 0)) D.liq.any = true;
          requestRender();
        },
        move(pt) {
          const d = D.liq; if (!d) return;
          const dx = pt.x - d.x, dy = pt.y - d.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 1) return;
          const nx = dx / dist, ny = dy / dist;
          d.wx = nx; d.wy = ny;
          const step = Math.max(1.5, d.R * 0.22);
          const n = Math.max(1, Math.ceil(dist / step));
          for (let i = 1; i <= n; i++) {
            if (liqApply(d.id, d.x + dx * i / n, d.y + dy * i / n, d.R, d.k, nx, ny)) d.any = true;
          }
          d.x = pt.x; d.y = pt.y;
          requestRender();
        },
        up() { const d = D.liq; D.liq = null; if (d && d.any) P.History.pushFull(defs[id] ? defs[id].name : 'Liquify'); },
        cancel() { D.liq = null; },
        overlay(g) {
          const d = D.liq; if (!d) return;
          g.save();
          g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1 / P.View.zoom;
          g.beginPath(); g.arc(d.x, d.y, d.R, 0, TAU); g.stroke();
          g.restore();
        }
      };
    }
    ['warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystallize', 'wrinkle'].forEach(id => { H[id] = liquid(id); });

    /* ---------- scissors ---------- */
    H.scissors = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 12 / P.View.zoom);
        if (!isVec(l)) { toast('Click on a path to cut it', 'err'); return; }
        const sh = l.shape;
        if (sh.kind !== 'path' || !sh.anchors || sh.anchors.length < 3) {
          try { V().transformShape(sh, [1, 0, 0, 1, 0, 0]); } catch (e) { }
          if (sh.kind !== 'path' || !sh.anchors || sh.anchors.length < 3) { toast('Scissors needs a path with 3+ anchors', 'err'); return; }
        }
        const arr = sh.anchors;
        const tol = 14 / P.View.zoom;
        const cp = a => JSON.parse(JSON.stringify(a));
        /* clicking ON an anchor cuts exactly there (Illustrator); a closed path simply opens */
        const ah = hitAnchor({ anchors: arr }, pt.x, pt.y, 10 / P.View.zoom);
        let k;
        if (ah && (sh.closed || (ah.i > 0 && ah.i < arr.length - 1))) k = ah.i;
        else {
          const ns = nearestSeg(arr, pt.x, pt.y, !!sh.closed);
          if (!ns || ns.d > tol) { toast('Click on a path segment to cut it', 'err'); return; }
          const segs = sh.closed ? arr.length : arr.length - 1;
          if (ns.i >= segs) { toast('Click on a path segment to cut it', 'err'); return; }
          const t = Math.max(0.08, Math.min(0.92, ns.t));
          insertAt(arr, ns.i, t);
          k = ns.i + 1;
        }
        if (sh.closed) {
          /* open the loop at k: one open path starting and ending at the cut */
          const rot = arr.slice(k).concat(arr.slice(0, k)); rot.push(cp(rot[0]));
          const first = rot[0], last = rot[rot.length - 1];
          first.ix = 0; first.iy = 0; last.ox = 0; last.oy = 0;
          sh.anchors = rot; sh.closed = false;
          l._vdirty = true; P.invalidateLayer(l); P.History.pushFull('Scissors'); P.markDirty();
          toast('Path opened at the cut point', 'ok'); return;
        }
        const a1 = arr.slice(0, k + 1).map(cp), a2 = arr.slice(k).map(cp);
        { const e1 = a1[a1.length - 1], s2 = a2[0]; e1.ox = 0; e1.oy = 0; s2.ix = 0; s2.iy = 0; }
        if (a1.length < 2 || a2.length < 2) { toast('Too close to the path end', 'err'); return; }
        const mkShape = anchors => ({
          kind: 'path', anchors, closed: false, fill: 'none',
          stroke: sh.stroke || '#000000', strokeWidth: sh.strokeWidth ?? 2, subs: []
        });
        sh.anchors = a1; sh.closed = false;
        l._vdirty = true; P.invalidateLayer(l);
        const l2 = P.createLayer({ type: 'vector', name: l.name + ' cut', shape: mkShape(a2) });
        commitLayer(l2, 'Scissors');
        toast('Path cut into two', 'ok');
      },
      up() { },
      overlay(g) { anchorCursor(g); }
    };

    /* ---------- knife ---------- */
    function segInter(a, b, c, d) {
      const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) return null;
      const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
      const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) return null;
      return { t, x: a.x + t * rx, y: a.y + t * ry };
    }
    function splitPolyByLine(arr, closed, a, b) {
      const n = arr.length;
      const segCount = closed ? n : n - 1;
      if (segCount < 2 || n < 3) return null;
      const bySeg = new Map();
      let total = 0;
      for (let i = 0; i < segCount; i++) {
        const p1 = arr[i], p2 = arr[(i + 1) % n];
        const h = segInter(p1, p2, a, b);
        if (h) { total++; if (!bySeg.has(i)) bySeg.set(i, []); bySeg.get(i).push(h); }
      }
      if (total < 1) return null;
      const chains = [];
      let cur = [];
      if (closed) {
        let startSeg = Infinity;
        bySeg.forEach((_, i) => { if (i < startSeg) startSeg = i; });
        const first = bySeg.get(startSeg).slice().sort((m, q) => m.t - q.t)[0];
        cur.push({ x: first.x, y: first.y });
        for (let step = 0; step < segCount; step++) {
          const i = (startSeg + step) % segCount;
          const p2 = arr[(i + 1) % n];
          const xs = (bySeg.get(i) || []).slice().sort((m, q) => m.t - q.t);
          let fromT = 0;
          for (const h of xs) {
            if (step === 0 && h === first) { fromT = h.t; continue; }
            if (h.t <= fromT + 1e-9) continue;
            cur.push({ x: h.x, y: h.y });
            chains.push(cur); cur = [{ x: h.x, y: h.y }];
            fromT = h.t;
          }
          if (step < segCount - 1) cur.push({ x: p2.x, y: p2.y });
        }
        cur.push({ x: first.x, y: first.y });
        chains.push(cur);
      } else {
        cur.push({ x: arr[0].x, y: arr[0].y });
        for (let i = 0; i < segCount; i++) {
          const p2 = arr[i + 1];
          const xs = (bySeg.get(i) || []).slice().sort((m, q) => m.t - q.t);
          let fromT = 0;
          for (const h of xs) {
            if (h.t <= fromT + 1e-9) continue;
            cur.push({ x: h.x, y: h.y });
            chains.push(cur); cur = [{ x: h.x, y: h.y }];
            fromT = h.t;
          }
          cur.push({ x: p2.x, y: p2.y });
        }
        chains.push(cur);
      }
      const out = chains.filter(c => c.length >= 2);
      return out.length >= 2 ? out : null;
    }
    H.knife = {
      down(pt) { if (!guard()) return; D.knife = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
      move(pt) { const k = D.knife; if (!k) return; k.x1 = pt.x; k.y1 = pt.y; requestRender(); },
      up() {
        const k = D.knife; D.knife = null; if (!k) return;
        if (Math.hypot(k.x1 - k.x0, k.y1 - k.y0) < 14) { toast('Drag a line through the artwork', 'err'); return; }
        let cut = 0;
        const ls = doc().layers.slice();
        ls.forEach(l => {
          if (l.type !== 'vector' || !l.shape || l.locked || !l.visible) return;
          const sh = l.shape;
          if (sh.kind !== 'path' || !sh.anchors || sh.anchors.length < 3) {
            try { V().transformShape(sh, [1, 0, 0, 1, 0, 0]); } catch (e) { }
            if (sh.kind !== 'path' || !sh.anchors || sh.anchors.length < 3) return;
          }
          const chains = splitPolyByLine(sh.anchors, !!sh.closed, { x: k.x0, y: k.y0 }, { x: k.x1, y: k.y1 });
          if (!chains) return;
          sh.anchors = chains[0]; sh.closed = false;
          l._vdirty = true; P.invalidateLayer(l);
          for (let i = 1; i < chains.length; i++) {
            if (chains[i].length < 2) continue;
            const l2 = P.createLayer({
              type: 'vector', name: l.name + ' cut',
              shape: {
                kind: 'path', anchors: chains[i], closed: false,
                fill: sh.fill === undefined ? 'none' : sh.fill,
                stroke: sh.stroke || '#000000', strokeWidth: sh.strokeWidth ?? 2, subs: []
              }
            });
            pushLayer(l2); cut++;
          }
        });
        if (cut) {
          P.History.pushFull('Knife Cut');
          P.Bus.emit('layers'); requestRender();
          toast(`Sliced through ${cut} path${cut > 1 ? 's' : ''}`, 'ok');
        } else toast('Drag a line across a path to slice it', 'err');
      },
      cancel() { D.knife = null; },
      overlay(g) {
        const k = D.knife; if (!k) return;
        g.save();
        g.strokeStyle = '#ffd666'; g.lineWidth = 1.4 / P.View.zoom;
        g.setLineDash([7 / P.View.zoom, 5 / P.View.zoom]);
        g.beginPath(); g.moveTo(k.x0, k.y0); g.lineTo(k.x1, k.y1); g.stroke();
        g.restore();
      }
    };

    /* ---------- print tiling ---------- */
    const PAGE_MM = { A4: [210, 297], A3: [297, 420], A5: [148, 210], Letter: [216, 279] };
    function tileSize(page) {
      const mm = PAGE_MM[page] || PAGE_MM.A4;
      return { w: Math.round(mm[0] * 4), h: Math.round(mm[1] * 4) };
    }
    function ensureTiles() {
      const s = ts('printtiling');
      const page = (s && s.page) || 'A4';
      const t0 = tileSize(page);
      if (!tiles) tiles = { page, ox: Math.round((doc().width - t0.w) / 2), oy: Math.round((doc().height - t0.h) / 2), show: true };
      else if (tiles.page !== page) tiles.page = page;
      tiles.show = !(s && s.tilegrid === false);
      return tiles;
    }
    H.printtiling = {
      down(pt) {
        if (!guard()) return;
        const t = ensureTiles();
        D.tile = { ox: t.ox, oy: t.oy, x: pt.x, y: pt.y, moved: false };
      },
      move(pt) {
        const d = D.tile; if (!d) return;
        const t = ensureTiles();
        t.ox = Math.round(d.ox + (pt.x - d.x));
        t.oy = Math.round(d.oy + (pt.y - d.y));
        d.moved = true;
        P.markDirty(); requestRender();
      },
      up() { const d = D.tile; D.tile = null; if (d && d.moved) P.History.pushFull('Move Print Tiles'); },
      cancel() { D.tile = null; },
      overlay(g) {
        if (!doc()) return;
        const t = ensureTiles();
        if (!t.show) return;
        const { w, h } = tileSize(t.page);
        const DW = doc().width, DH = doc().height;
        const z = P.View.zoom;
        g.save();
        g.strokeStyle = 'rgba(77,163,255,.8)'; g.lineWidth = 1 / z;
        g.setLineDash([8 / z, 5 / z]);
        let x = t.ox + Math.ceil((0 - t.ox) / w) * w;
        for (; x <= DW; x += w) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, DH); g.stroke(); }
        let y = t.oy + Math.ceil((0 - t.oy) / h) * h;
        for (; y <= DH; y += h) { g.beginPath(); g.moveTo(0, y); g.lineTo(DW, y); g.stroke(); }
        g.setLineDash([]);
        g.strokeStyle = '#4da3ff'; g.lineWidth = 1.6 / z;
        g.strokeRect(t.ox, t.oy, w, h);
        g.fillStyle = '#4da3ff';
        g.beginPath(); g.arc(t.ox, t.oy, 3.5 / z, 0, TAU); g.fill();
        g.restore();
      }
    };

    /* ---------- vertical type on path ---------- */
    H.vtypepath = {
      down(pt) {
        if (!guard()) return;
        const l = firstVecAt(pt.x, pt.y, 8);
        if (!isVec(l)) { toast('Click a vector path — draw one with the Pen tool first', 'err'); return; }
        const sh = l.shape;
        let anchors = null, closed = false;
        if (sh.kind === 'path' && sh.anchors && sh.anchors.length > 1) {
          anchors = JSON.parse(JSON.stringify(sh.anchors));
          closed = !!sh.closed;
        } else {
          const loops = shapeLoops(sh);
          if (!loops.length || loops[0].length < 2) { toast('This shape has no path to type on', 'err'); return; }
          anchors = V().polyToAnchors(loops[0], sh.kind !== 'line');
          closed = sh.kind !== 'line';
        }
        const s = ts('vtypepath');
        newTextLayer('vtypepath', {
          x: 0, y: 0, align: 'Left', vertical: true,
          curved: { enabled: true, mode: 'path', anchors, closed, flip: !!s.curveFlip, radius: 0 }
        }, 'Vertical Type on Path');
      },
      up() { },
      overlay(g) { anchorCursor(g); }
    };

    /* keep D._pt updated for overlays; enable hover previews for new tools */
    const MY_IDS = new Set([
      'addanchor', 'delanchor', 'anchorpoint', 'curvature', 'smooth', 'patheraser', 'join',
      'blobbrush', 'flare', 'arc', 'spiral', 'grid', 'polargrid', 'freeformgrad',
      'areatype', 'varea', 'vertical', 'typepath', 'vtypepath',
      'groupselect', 'scissors', 'knife', 'printtiling',
      'warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystallize', 'wrinkle',
      'freetransform', 'rotate', 'scale', 'reflect', 'shear', 'reshape', 'width',
      'shapebuilder', 'livepaint', 'liveselect', 'mesh', 'blend',
      'symbolsprayer', 'symbolshifter', 'symbolscruncher', 'symbolsizer', 'symbolspinner',
      'symbolstainer', 'symbolscreener', 'symbolstyler',
      'graphcolumn', 'graphbar', 'graphstacked', 'graphstackedbar', 'graphline', 'grapharea', 'graphpie',
      'graphscatter', 'graphradar',
      'artboard', 'slice', 'sliceselect', 'measure', 'perspective', 'perspectivesel'
    ]);
    Object.keys(H).forEach(k => {
      const h = H[k];
      if (!h) return;
      if (MY_IDS.has(k)) h.hover = true;
      if (typeof h.move === 'function') {
        const raw = h.move;
        h.move = function (pt, e) {
          if (pt) D._pt = pt;
          return raw.call(this, pt, e);
        };
      }
      if (typeof h.down === 'function') {
        const raw = h.down;
        h.down = function (pt, e) {
          if (pt) D._pt = pt;
          return raw.call(this, pt, e);
        };
      }
    });

    /* ---------- property-panel transforms ---------- */
    function applyPropTransform() {
      const toolId = currentTool();
      const s = ts(toolId);
      const l = P.activeLayer();
      if (!l || l.locked) { toast('Select an unlocked layer first', 'err'); return; }
      const b = layerB(l);
      if (!b) { toast('Nothing to transform', 'err'); return; }
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      let m = null, label = 'Transform';
      if (toolId === 'rotate') {
        const a = (s.rotAngle || 0) * PI / 180;
        if (!a) return;
        m = about(cx, cy, matR(a)); label = 'Rotate';
      } else if (toolId === 'scale') {
        const sx = (s.scaleX ?? 100) / 100, sy = (s.scaleY ?? 100) / 100;
        if (sx === 1 && sy === 1) return;
        m = about(cx, cy, matS(sx, sy)); label = 'Scale';
      } else if (toolId === 'shear') {
        const kx = Math.tan((s.shearX || 0) * PI / 180);
        const ky = Math.tan((s.shearY || 0) * PI / 180);
        if (!kx && !ky) return;
        m = about(cx, cy, [1, ky, kx, 1, 0, 0]); label = 'Shear';
      } else if (toolId === 'reflect') {
        const a = (s.reflectAngle ?? 90) * PI / 180;
        const x0 = cx - Math.cos(a) * 1000, y0 = cy - Math.sin(a) * 1000;
        const x1 = cx + Math.cos(a) * 1000, y1 = cy + Math.sin(a) * 1000;
        m = reflectMat(x0, y0, x1, y1); label = 'Reflect';
      }
      if (!m) return;
      if (xfApply(l, m)) {
        P.History.pushFull(label);
        P.markDirty();
        P.Bus.emit('props');
        toast(label + ' applied', 'ok');
      } else toast('This layer cannot be transformed', 'err');
    }
    function currentTool() {
      return window.Tools ? window.Tools.active : null;
    }

    window.XF = { applyPropTransform, xfApply, layerB, snapLayer, restoreLayer, reflectMat, about, matT, matS, matR };

    /* live horizon sync when the perspective slider changes */
    P.Bus.on('props', () => {
      const act = window.Tools && window.Tools.active;
      if (act === 'printtiling' && doc()) { ensureTiles(); P.markDirty(); requestRender(); }
      if (act === 'perspective') {
        const ps = persp();
        const s = ts('perspective');
        if (ps && s) {
          ps.horizonY = Math.round((s.horizon ?? 50) / 100 * doc().height);
          ps.planes = (s.planes || 'Both').toLowerCase();
          P.markDirty();
          requestRender();
        }
      }
    });

    /* extension surface for illustrator-tools.js */
    I.extra = { st, layerB, snapLayer, restoreLayer, xfApply, startXF, endXF, anchorArrays, hitAnchor, firstVecAt, setSmooth, touch, commitLayer, isVec, persp, liqApply, vecLayers };
    return true;
  }

  /* boot: tools.js is loaded before this file, so register immediately */
  if (!register()) window.addEventListener('load', register);
})();
