/* =====================================================================
   PHOTO ART STUDIO — shape-builder.js
   Illustrator-style Shape Builder Tool (Shift+M) on REAL vector geometry.

   Pipeline
     1. every candidate shape → loops of exact segments (lines / cubic
        Béziers; primitives such as ellipses and rounded rectangles are
        converted to cubics, not sampled)
     2. segments are flattened into small pieces that remember their
        source segment and parameter range [t0,t1]
     3. all piece/piece intersections are computed (incl. collinear
        overlaps and touching end points), pieces are split, vertices welded
        (optional gap detection welds vertices / snaps them onto edges that
        lie within the gap size)
     4. a planar graph (DCEL) is built; its bounded faces are the regions.
        Each region knows which original shapes contain it (winding test)
     5. merge / subtract / divide pick sets of faces; their boundaries are
        re-linked and converted back into Bézier paths: consecutive pieces
        of one source segment are replaced by the exact sub-curve (de
        Casteljau split), so curves stay curves and remain fully editable
   Nothing is rasterised; originals are untouched until the pointer is
   released; every apply is one History entry (undo / redo).
   ===================================================================== */
(function () {
  'use strict';
  const P = () => window.PAS, S = () => window.Studio, V = () => window.VEC, T = () => window.Tools, U = () => window.UI;
  const toast = (m, k) => U() && U().toast && U().toast(m, k);
  const doc = () => P() && P().Doc;
  const KAPPA = 0.5522847498307936;
  const OPEN_KINDS = new Set(['line', 'spiral', 'grid', 'polargrid']);

  /* ================================================================
     1 · shapes → exact segment loops
     ================================================================ */
  const seg = (x0, y0, x1, y1, x2, y2, x3, y3, line) => ({ x0, y0, x1, y1, x2, y2, x3, y3, line: !!line });
  const lineSeg = (a, b) => seg(a.x, a.y, a.x, a.y, b.x, b.y, b.x, b.y, true);
  /* closed: true = real closed path (closing segment may be curved); 'straight' = open path that is
     painted as filled — the canvas closes it with a STRAIGHT chord, so the region must too */
  function anchorsToSegs(A, closed) {
    const out = []; const n = A.length; if (n < 2) return out;
    const last = closed ? n : n - 1;
    for (let i = 1; i <= last; i++) {
      const a = A[i - 1], b = A[i % n];
      const chord = closed === 'straight' && i === n;
      if (!chord && (a.ox || a.oy || b.ix || b.iy)) out.push(seg(a.x, a.y, a.x + (a.ox || 0), a.y + (a.oy || 0), b.x + (b.ix || 0), b.y + (b.iy || 0), b.x, b.y, false));
      else out.push(lineSeg(a, b));
    }
    return out;
  }
  function ellipseSegs(cx, cy, rx, ry) {
    const kx = KAPPA * rx, ky = KAPPA * ry;
    return [
      seg(cx + rx, cy, cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
      seg(cx, cy + ry, cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
      seg(cx - rx, cy, cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
      seg(cx, cy - ry, cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy)
    ];
  }
  function rectSegs(x, y, w, h, r) {
    if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
    const rr = Math.max(0, Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2));
    if (!rr) { const p = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]; return p.map((a, i) => lineSeg(a, p[(i + 1) % 4])); }
    const k = KAPPA * rr, out = [];
    const X = x + w, Y = y + h;
    out.push(lineSeg({ x: x + rr, y }, { x: X - rr, y }));
    out.push(seg(X - rr, y, X - rr + k, y, X, y + rr - k, X, y + rr));
    out.push(lineSeg({ x: X, y: y + rr }, { x: X, y: Y - rr }));
    out.push(seg(X, Y - rr, X, Y - rr + k, X - rr + k, Y, X - rr, Y));
    out.push(lineSeg({ x: X - rr, y: Y }, { x: x + rr, y: Y }));
    out.push(seg(x + rr, Y, x + rr - k, Y, x, Y - rr + k, x, Y - rr));
    out.push(lineSeg({ x, y: Y - rr }, { x, y: y + rr }));
    out.push(seg(x, y + rr, x, y + rr - k, x + rr - k, y, x + rr, y));
    return out;
  }
  /** → { loops: [{segs, closed}], evenodd } */
  function shapeToLoops(sh) {
    const loops = [];
    const polyLoop = (pts, closed) => { if (pts.length >= 2) loops.push({ segs: pts.map((p, i) => lineSeg(p, pts[(i + 1) % pts.length])).slice(0, closed ? pts.length : pts.length - 1), closed }); };
    if (sh.persp) { V().flattenLoops(sh, .4).forEach(lp => polyLoop(lp, !OPEN_KINDS.has(sh.kind))); return { loops, evenodd: !!(sh.subs && sh.subs.length) }; }
    switch (sh.kind) {
      case 'rect': case 'roundrect': loops.push({ segs: rectSegs(sh.x, sh.y, sh.w, sh.h, sh.r), closed: true }); break;
      case 'ellipse': loops.push({ segs: ellipseSegs(sh.cx, sh.cy, Math.abs(sh.rx), Math.abs(sh.ry)), closed: true }); break;
      case 'line': loops.push({ segs: [lineSeg({ x: sh.x1, y: sh.y1 }, { x: sh.x2, y: sh.y2 })], closed: false }); break;
      case 'polygon': case 'star': V().flattenLoops(sh, .4).forEach(lp => polyLoop(lp, true)); break;
      case 'path': {
        /* an open path that has a fill is painted as if closed → treat it as a closed loop (Illustrator: "consider open filled path as closed") */
        const asClosed = !!sh.closed || (sh.fill && sh.fill !== 'none' && sh.anchors && sh.anchors.length >= 3);
        if (sh.anchors && sh.anchors.length >= 2) loops.push({ segs: anchorsToSegs(sh.anchors, sh.closed ? true : (asClosed ? 'straight' : false)), closed: asClosed });
        (sh.subs || []).forEach(sub => { if (sub && sub.length >= 2) loops.push({ segs: anchorsToSegs(sub, sh.subClosed !== false), closed: sh.subClosed !== false }); });
        break;
      }
      case 'arc': V().flattenLoops(sh, .4).forEach(lp => polyLoop(lp, sh.arcStyle === 'Pie')); break;
      default: V().flattenLoops(sh, .4).forEach(lp => polyLoop(lp, !OPEN_KINDS.has(sh.kind))); break;
    }
    return { loops: loops.filter(l => l.segs.length), evenodd: sh.fillRule === 'evenodd' || !!(sh.subs && sh.subs.length) };
  }

  /* ================================================================
     2 · Bézier helpers (exact splitting)
     ================================================================ */
  const lerp = (a, b, t) => a + (b - a) * t;
  function cubicAt(s, t) {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return { x: a * s.x0 + b * s.x1 + c * s.x2 + d * s.x3, y: a * s.y0 + b * s.y1 + c * s.y2 + d * s.y3 };
  }
  function cubicLeft(s, t) { /* [0,t] */
    const x01 = lerp(s.x0, s.x1, t), y01 = lerp(s.y0, s.y1, t), x12 = lerp(s.x1, s.x2, t), y12 = lerp(s.y1, s.y2, t), x23 = lerp(s.x2, s.x3, t), y23 = lerp(s.y2, s.y3, t);
    const x012 = lerp(x01, x12, t), y012 = lerp(y01, y12, t), x123 = lerp(x12, x23, t), y123 = lerp(y12, y23, t);
    const xm = lerp(x012, x123, t), ym = lerp(y012, y123, t);
    return seg(s.x0, s.y0, x01, y01, x012, y012, xm, ym, s.line);
  }
  function cubicRight(s, t) { /* [t,1] */
    const x01 = lerp(s.x0, s.x1, t), y01 = lerp(s.y0, s.y1, t), x12 = lerp(s.x1, s.x2, t), y12 = lerp(s.y1, s.y2, t), x23 = lerp(s.x2, s.x3, t), y23 = lerp(s.y2, s.y3, t);
    const x012 = lerp(x01, x12, t), y012 = lerp(y01, y12, t), x123 = lerp(x12, x23, t), y123 = lerp(y12, y23, t);
    const xm = lerp(x012, x123, t), ym = lerp(y012, y123, t);
    return seg(xm, ym, x123, y123, x23, y23, s.x3, s.y3, s.line);
  }
  function subCubic(s, t0, t1) {
    if (s.line) { const a = cubicAt(s, t0), b = cubicAt(s, t1); return lineSeg(a, b); }
    let r = s;
    if (t1 < 1 - 1e-12) r = cubicLeft(r, t1);
    if (t0 > 1e-12) r = cubicRight(r, t0 / (t1 < 1 - 1e-12 ? t1 : 1));
    return r;
  }
  const reverseSeg = s => seg(s.x3, s.y3, s.x2, s.y2, s.x1, s.y1, s.x0, s.y0, s.line);
  function flattenCount(s, scale) {
    if (s.line) return 1;
    const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0) + Math.hypot(s.x2 - s.x1, s.y2 - s.y1) + Math.hypot(s.x3 - s.x2, s.y3 - s.y2);
    return Math.max(6, Math.min(72, Math.ceil(len * scale / 3)));
  }

  /* ================================================================
     3 · arrangement (planar graph of all shapes)
     ================================================================ */
  function pointInPoly(pts, x, y) { /* even-odd, for region hit tests */
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  function windingOfLoop(pts, x, y) {
    let wn = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[j], b = pts[i];
      if (a.y <= y) { if (b.y > y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) > 0) wn++; }
      else if (b.y <= y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) < 0) wn--;
    }
    return wn;
  }
  const polyArea = pts => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x * pts[i].y - pts[i].x * pts[j].y); return a / 2; };

  /**
   * build(shapes, opts) → arrangement
   * shapes: [{shape, idx}] (idx = position in the candidate list, bottom→top)
   */
  function build(shapes, opts = {}) {
    const gap = opts.gapDetect ? Math.max(0.05, +opts.gapSize || 2) : 0;
    const weld = 1e-3;
    /* ---- 2 · flatten into pieces ---- */
    const pieces = [];   /* {ax,ay,bx,by, s:shapeIdx, l:loopIdx, k:segIdx, t0,t1, seg} */
    const shapeLoops = []; /* per shape: {loops:[{pts, closed}], evenodd} for winding tests */
    let totalLen = 0, segCount = 0;
    const parsed = shapes.map(({ shape }) => shapeToLoops(shape));
    parsed.forEach(ps => ps.loops.forEach(lp => lp.segs.forEach(s => { segCount++; totalLen += Math.hypot(s.x3 - s.x0, s.y3 - s.y0); })));
    const scale = segCount > 1500 ? 0.35 : segCount > 600 ? 0.6 : 1;
    parsed.forEach((ps, si) => {
      const info = { loops: [], evenodd: ps.evenodd };
      ps.loops.forEach((lp, li) => {
        const pts = [];
        lp.segs.forEach((s, ki) => {
          const n = flattenCount(s, scale);
          let prev = { x: s.x0, y: s.y0 };
          if (!pts.length) pts.push(prev);
          for (let i = 1; i <= n; i++) {
            const t = i / n; const q = i === n ? { x: s.x3, y: s.y3 } : cubicAt(s, t);
            if (!isFinite(q.x) || !isFinite(q.y)) continue;
            /* zero-length pieces (e.g. the straight run of a fully-rounded rect) would produce NaN
               parameters in the intersection pass and poison every vertex downstream */
            if (Math.abs(q.x - prev.x) < 1e-9 && Math.abs(q.y - prev.y) < 1e-9) continue;
            pieces.push({ ax: prev.x, ay: prev.y, bx: q.x, by: q.y, s: si, l: li, k: ki, t0: (i - 1) / n, t1: t, seg: s, splits: null });
            pts.push(q); prev = q;
          }
        });
        info.loops.push({ pts, closed: lp.closed });
      });
      shapeLoops.push(info);
    });
    /* ---- 3a · intersections (uniform grid) ---- */
    let minX = 1e18, minY = 1e18, maxX = -1e18, maxY = -1e18;
    pieces.forEach(p => { minX = Math.min(minX, p.ax, p.bx); maxX = Math.max(maxX, p.ax, p.bx); minY = Math.min(minY, p.ay, p.by); maxY = Math.max(maxY, p.ay, p.by); });
    const avgLen = pieces.length ? pieces.reduce((a, p) => a + Math.hypot(p.bx - p.ax, p.by - p.ay), 0) / pieces.length : 1;
    const cell = Math.max(avgLen * 2, 1e-3), gw = Math.max(1, Math.ceil((maxX - minX) / cell) + 1);
    const grid = new Map();
    const cellsOf = (x0, y0, x1, y1, pad = 0) => {
      const cx0 = Math.floor((Math.min(x0, x1) - pad - minX) / cell), cx1 = Math.floor((Math.max(x0, x1) + pad - minX) / cell);
      const cy0 = Math.floor((Math.min(y0, y1) - pad - minY) / cell), cy1 = Math.floor((Math.max(y0, y1) + pad - minY) / cell);
      const out = []; for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) out.push(cy * gw + cx); return out;
    };
    pieces.forEach((p, i) => cellsOf(p.ax, p.ay, p.bx, p.by).forEach(c => { let a = grid.get(c); if (!a) grid.set(c, a = []); a.push(i); }));
    const addSplit = (p, t, pt) => { if (!(t > 1e-9 && t < 1 - 1e-9) || !isFinite(pt.x) || !isFinite(pt.y)) return; (p.splits || (p.splits = [])).push({ t, pt }); };
    const EPS = 1e-9;
    const tested = new Set();
    pieces.forEach((p, i) => {
      const near = new Set(); cellsOf(p.ax, p.ay, p.bx, p.by).forEach(c => (grid.get(c) || []).forEach(j => { if (j > i) near.add(j); }));
      near.forEach(j => {
        const q = pieces[j];
        /* skip consecutive pieces of the same segment / adjacent segments (they share an end point) */
        const key = i * 1e7 + j; if (tested.has(key)) return; tested.add(key);
        const rx = p.bx - p.ax, ry = p.by - p.ay, sx = q.bx - q.ax, sy = q.by - q.ay;
        const qpx = q.ax - p.ax, qpy = q.ay - p.ay;
        const den = rx * sy - ry * sx;
        const lenP = Math.hypot(rx, ry), lenQ = Math.hypot(sx, sy);
        if (Math.abs(den) < 1e-9 * lenP * lenQ) {
          /* parallel — collinear overlap? */
          if (Math.abs(qpx * ry - qpy * rx) > 1e-6 * lenP) return;
          const rr = rx * rx + ry * ry; const ss0 = sx * sx + sy * sy;
          if (rr < 1e-18 || ss0 < 1e-18) return;
          const t0 = (qpx * rx + qpy * ry) / rr, t1 = ((q.bx - p.ax) * rx + (q.by - p.ay) * ry) / rr;
          addSplit(p, t0, { x: q.ax, y: q.ay }); addSplit(p, t1, { x: q.bx, y: q.by });
          const ss = sx * sx + sy * sy;
          const u0 = ((p.ax - q.ax) * sx + (p.ay - q.ay) * sy) / ss, u1 = ((p.bx - q.ax) * sx + (p.by - q.ay) * sy) / ss;
          addSplit(q, u0, { x: p.ax, y: p.ay }); addSplit(q, u1, { x: p.bx, y: p.by });
          return;
        }
        const t = (qpx * sy - qpy * sx) / den, u = (qpx * ry - qpy * rx) / den;
        const tolT = 1e-7, tolU = 1e-7;
        if (t < -tolT || t > 1 + tolT || u < -tolU || u > 1 + tolU) return;
        const tc = Math.max(0, Math.min(1, t)), uc = Math.max(0, Math.min(1, u));
        const endT = tc <= EPS || tc >= 1 - EPS, endU = uc <= EPS || uc >= 1 - EPS;
        if (endT && endU) return; /* shared end point — welded later */
        if (endT) { const pt = tc <= EPS ? { x: p.ax, y: p.ay } : { x: p.bx, y: p.by }; addSplit(q, uc, pt); return; }
        if (endU) { const pt = uc <= EPS ? { x: q.ax, y: q.ay } : { x: q.bx, y: q.by }; addSplit(p, tc, pt); return; }
        const pt = { x: p.ax + rx * tc, y: p.ay + ry * tc };
        addSplit(p, tc, pt); addSplit(q, uc, pt);
      });
    });
    /* ---- 3b · split pieces → edges, weld vertices ---- */
    const verts = []; const vkey = new Map();
    const q = 1 / weld;
    const vid = pt => {
      if (!isFinite(pt.x) || !isFinite(pt.y)) throw new Error('non-finite vertex');
      const kx = Math.round(pt.x * q), ky = Math.round(pt.y * q);
      /* look at neighbouring cells so points straddling a rounding boundary still weld */
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const id = vkey.get((kx + dx) + ',' + (ky + dy));
        if (id !== undefined && Math.hypot(verts[id].x - pt.x, verts[id].y - pt.y) <= weld) return id;
      }
      const id = verts.length; verts.push({ x: pt.x, y: pt.y, out: [] }); vkey.set(kx + ',' + ky, id); return id;
    };
    const edges = []; const ekey = new Map();
    const addEdge = (a, b, src) => {
      if (a === b) return;
      const k = a < b ? a + '_' + b : b + '_' + a;
      if (ekey.has(k)) return; ekey.set(k, edges.length);
      edges.push({ a, b, src });
    };
    pieces.forEach(p => {
      const pts = [{ t: 0, pt: { x: p.ax, y: p.ay } }];
      if (p.splits) { p.splits.sort((m, n) => m.t - n.t); p.splits.forEach(sp => pts.push(sp)); }
      pts.push({ t: 1, pt: { x: p.bx, y: p.by } });
      for (let i = 1; i < pts.length; i++) {
        const A = pts[i - 1], B = pts[i];
        const t0 = p.t0 + (p.t1 - p.t0) * A.t, t1 = p.t0 + (p.t1 - p.t0) * B.t;
        addEdge(vid(A.pt), vid(B.pt), { s: p.s, l: p.l, k: p.k, t0, t1, seg: p.seg });
      }
    });
    /* ---- 3c · gap detection: bridge small gaps with synthetic edges ----
       a vertex that lies within `gap` of a vertex / edge of ANOTHER shape (or an open
       end point of any path) is linked to it by a straight bridge edge; the enclosed
       empty faces this creates are reported as regions (unioned across bridges) */
    if (gap > 0) {
      const deg = new Map(); edges.forEach(e => { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); });
      const vshape = new Map(); edges.forEach(e => { [e.a, e.b].forEach(v => { let st = vshape.get(v); if (!st) vshape.set(v, st = new Set()); st.add(e.src.s); }); });
      const openEnd = v => (deg.get(v) || 0) === 1;
      const vg = new Map(); verts.forEach((v, i) => cellsOf(v.x, v.y, v.x, v.y, 0).forEach(c => { let a = vg.get(c); if (!a) vg.set(c, a = []); a.push(i); }));
      const eg = new Map();
      edges.forEach((e, i) => { const A = verts[e.a], B = verts[e.b]; cellsOf(A.x, A.y, B.x, B.y, gap).forEach(c => { let a = eg.get(c); if (!a) eg.set(c, a = []); a.push(i); }); });
      const bridges = []; let bk = 0;
      const otherShape = (va, vb) => { const sa = vshape.get(va) || new Set(), sb = vshape.get(vb) || new Set(); for (const x of sa) if (!sb.has(x)) return true; for (const x of sb) if (!sa.has(x)) return true; return false; };
      verts.forEach((v, vi) => {
        /* vertex → vertex */
        const cv = new Set(); cellsOf(v.x, v.y, v.x, v.y, gap).forEach(c => (vg.get(c) || []).forEach(j => { if (j > vi) cv.add(j); }));
        let n = 0;
        [...cv].map(j => ({ j, d: Math.hypot(verts[j].x - v.x, verts[j].y - v.y) })).filter(o => o.d <= gap && o.d > 1e-6).sort((a, b) => a.d - b.d).forEach(o => {
          if (n >= 2) return; if (ekey.has(vi < o.j ? vi + '_' + o.j : o.j + '_' + vi)) return;
          if (!(otherShape(vi, o.j) || openEnd(vi) || openEnd(o.j))) return;
          bridges.push({ a: vi, b: o.j }); n++;
        });
        /* vertex → edge of another shape */
        const ce = new Set(); cellsOf(v.x, v.y, v.x, v.y, gap).forEach(c => (eg.get(c) || []).forEach(i => ce.add(i)));
        let best = null;
        ce.forEach(i => {
          const e = edges[i]; if (e.a === vi || e.b === vi || e.dead) return;
          const vs = vshape.get(vi); if (vs && vs.has(e.src.s) && !openEnd(vi)) return;
          const A = verts[e.a], B = verts[e.b]; const dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy; if (L2 < 1e-12) return;
          const t = ((v.x - A.x) * dx + (v.y - A.y) * dy) / L2; if (t <= 1e-4 || t >= 1 - 1e-4) return;
          const px = A.x + dx * t, py = A.y + dy * t; const d = Math.hypot(px - v.x, py - v.y); if (d > gap || d < 1e-6) return;
          if (!best || d < best.d) best = { i, t, px, py, d };
        });
        if (best) {
          const e = edges[best.i]; const tm = e.src.t0 + (e.src.t1 - e.src.t0) * best.t;
          const mid = vid({ x: best.px, y: best.py });
          if (mid !== e.a && mid !== e.b && mid !== vi) { e.dead = true; addEdge(e.a, mid, { ...e.src, t1: tm }); addEdge(mid, e.b, { ...e.src, t0: tm }); bridges.push({ a: vi, b: mid }); }
        }
      });
      bridges.forEach(br => { const A = verts[br.a], B = verts[br.b]; addEdge(br.a, br.b, { s: -1, l: 0, k: bk++, t0: 0, t1: 1, seg: lineSeg(A, B), bridge: true }); });
    }
    const live = edges.filter(e => !e.dead && e.a !== e.b);
    /* ---- 3d · DCEL ---- */
    const H = []; /* half edges {v (origin), w (dest), twin, next, face, e, fwd} */
    live.forEach(e => {
      const h1 = { v: e.a, w: e.b, e, fwd: true, id: H.length }, h2 = { v: e.b, w: e.a, e, fwd: false, id: H.length + 1 };
      h1.twin = h2; h2.twin = h1; H.push(h1, h2);
      verts[e.a].out.push(h1); verts[e.b].out.push(h2);
    });
    verts.forEach(v => { v.out.forEach(h => { h.ang = Math.atan2(verts[h.w].y - v.y, verts[h.w].x - v.x); }); v.out.sort((a, b) => a.ang - b.ang); v.out.forEach((h, i) => { h.slot = i; }); });
    H.forEach(h => { const w = verts[h.w]; const n = w.out.length; const i = h.twin.slot; h.next = w.out[(i - 1 + n) % n]; });
    /* faces */
    const cycles = [];
    H.forEach(h => {
      if (h.cycle !== undefined) return;
      const cyc = { id: cycles.length, hs: [], area: 0 };
      let x = h, guard = 0;
      do { x.cycle = cyc.id; cyc.hs.push(x); x = x.next; } while (x !== h && ++guard < 1e6);
      const pts = cyc.hs.map(e => verts[e.v]); cyc.pts = pts; cyc.area = polyArea(pts);
      cyc.bbox = pts.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: 1e18, y0: 1e18, x1: -1e18, y1: -1e18 });
      cycles.push(cyc);
    });
    /* bounded faces vs. outer boundaries — decided PER CONNECTED COMPONENT: inside one component the
       largest-|area| cycle is always the boundary of the unbounded face and every bounded face has the
       opposite orientation. (Deciding this globally from the single largest cycle broke documents with
       several disjoint groups of shapes: when the biggest shape did not touch the others, every face of
       the other groups was mis-classified as a hole and those shapes "had no regions".) */
    const comp = verts.map((_, i) => i); const cfind = i => comp[i] === i ? i : (comp[i] = cfind(comp[i]));
    live.forEach(e => { const a = cfind(e.a), b = cfind(e.b); if (a !== b) comp[a] = b; });
    const compBig = new Map();
    cycles.forEach(c => { if (Math.abs(c.area) < 1e-9) return; const k = cfind(c.hs[0].v); const cur = compBig.get(k); if (!cur || Math.abs(c.area) > Math.abs(cur.area)) compBig.set(k, c); });
    let sign = 1; { const big = cycles.slice().sort((a, b) => Math.abs(b.area) - Math.abs(a.area))[0]; if (big && Math.abs(big.area) > 1e-9) sign = big.area > 0 ? -1 : 1; }
    const faces = []; const holes = [];
    cycles.forEach(c => {
      if (Math.abs(c.area) < 1e-9) return;
      const big = compBig.get(cfind(c.hs[0].v)); const csign = big ? (big.area > 0 ? -1 : 1) : sign;
      if (c === big) { holes.push(c); return; }
      if (c.area * csign > 0) { c.face = faces.length; faces.push(c); } else holes.push(c);
    });
    /* assign hole cycles to the smallest face containing them */
    holes.forEach(hc => {
      const tp = insidePoint(hc, verts, -1); if (!tp) return;
      let best = null;
      faces.forEach(f => { if (tp.x < f.bbox.x0 || tp.x > f.bbox.x1 || tp.y < f.bbox.y0 || tp.y > f.bbox.y1) return; if (pointInPoly(f.pts, tp.x, tp.y) && (!best || Math.abs(f.area) < Math.abs(best.area))) best = f; });
      if (best) { (best.holes || (best.holes = [])).push(hc); hc.hs.forEach(h => { h.faceOf = best.face; }); }
      else hc.hs.forEach(h => { h.faceOf = -1; });
    });
    faces.forEach(f => f.hs.forEach(h => { h.faceOf = f.face; }));
    /* containment of each face by the original shapes */
    faces.forEach(f => {
      const tp = insidePoint(f, verts, 1, f.holes) || f.pts[0];
      f.containers = [];
      shapeLoops.forEach((info, si) => {
        let wn = 0, cross = 0;
        info.loops.forEach(lp => { if (!lp.closed) return; const w = windingOfLoop(lp.pts, tp.x, tp.y); wn += w; cross += Math.abs(w); });
        const inside = info.evenodd ? (cross % 2 === 1) : wn !== 0;
        if (inside) f.containers.push(si);
      });
      f.top = f.containers.length ? Math.max(...f.containers) : -1;
      f.sample = tp;
    });
    const isEnclosed = f => f.hs.every(h => h.e.src.bridge || (h.twin.faceOf !== undefined && h.twin.faceOf >= 0)); /* no edge borders the outside (gap bridges count as closed) */
    /* regions: every face that lies in ≥1 shape; with gap detection also enclosed empty faces (unioned across bridge edges) */
    const parent = faces.map((_, i) => i); const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
    const sameSet = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    if (gap > 0) faces.forEach(f => { f.hs.forEach(h => { if (!h.e.src.bridge) return; const g = h.twin.faceOf; if (g >= 0 && sameSet(faces[g].containers, f.containers)) parent[find(f.face)] = find(g); }); });
    /* ---- sliver faces ----
       Two shapes that share an edge (a shape and its duplicate, a trimmed piece next to the shape it
       was cut from, snapped/aligned objects…) flatten to polylines that are equal up to ~1e-2 px, so the
       arrangement fills the seam with dozens of hair-thin faces. They are merged into the neighbouring
       face they share the longest edge with, so regions stay whole and the hover outline stays clean. */
    const perimOf = f => { let p = 0; for (let i = 0, j = f.pts.length - 1; i < f.pts.length; j = i++) p += Math.hypot(f.pts[i].x - f.pts[j].x, f.pts[i].y - f.pts[j].y); return p; };
    const SLIVER_W = 0.2, SLIVER_A = 0.75;
    faces.forEach(f => { const a = Math.abs(f.area); f.sliver = a < SLIVER_A || (2 * a / Math.max(1e-9, perimOf(f))) < SLIVER_W; });
    const mergeOrder = faces.filter(f => f.sliver).sort((a, b) => Math.abs(a.area) - Math.abs(b.area));
    mergeOrder.forEach(f => {
      const acc = new Map();
      f.hs.forEach(h => { const g = h.twin.faceOf; if (g == null || g < 0 || g === f.face) return; const A = verts[h.v], B = verts[h.w]; acc.set(g, (acc.get(g) || 0) + Math.hypot(B.x - A.x, B.y - A.y)); });
      let best = -1, bl = -1;
      acc.forEach((L, g) => { if (!faces[g].sliver && L > bl) { bl = L; best = g; } });
      if (best < 0) acc.forEach((L, g) => { if (L > bl) { bl = L; best = g; } });
      if (best >= 0 && find(best) !== find(f.face)) parent[find(f.face)] = find(best); else if (best < 0) f.dropped = true;
    });
    const groups = new Map();
    faces.forEach(f => {
      if (f.dropped) return;
      const root = find(f.face); const rf = faces[root].sliver && !f.sliver ? f : faces[root];
      /* every bounded face is an enclosed area — including areas fenced only by crossing open paths /
         lines (Illustrator counts those too). Faces that touch the unbounded face through a *bridge*
         only exist thanks to gap detection and are kept as well. */
      let r = groups.get(root); if (!r) groups.set(root, r = { faces: [], containers: rf.containers, top: rf.top, area: 0, bbox: { x0: 1e18, y0: 1e18, x1: -1e18, y1: -1e18 }, sample: rf.sample, face: rf.face });
      if (!f.sliver && faces[r.face].sliver) { r.face = f.face; r.containers = f.containers; r.top = f.top; r.sample = f.sample; }
      r.faces.push(f.face); r.area += Math.abs(f.area) - (f.holes || []).reduce((a, hc) => a + Math.abs(hc.area), 0);
      r.bbox.x0 = Math.min(r.bbox.x0, f.bbox.x0); r.bbox.y0 = Math.min(r.bbox.y0, f.bbox.y0); r.bbox.x1 = Math.max(r.bbox.x1, f.bbox.x1); r.bbox.y1 = Math.max(r.bbox.y1, f.bbox.y1);
    });
    const regions = [];
    groups.forEach(r => { r.enclosed = r.faces.filter(fi => !faces[fi].sliver).every(fi => isEnclosed(faces[fi])); r.rid = regions.length; regions.push(r); });
    const faceRegion = new Map(); regions.forEach(r => r.faces.forEach(fi => faceRegion.set(fi, r)));
    return { verts, H, faces, regions, faceRegion, shapes, shapeLoops, sign, cycles };
  }
  /* dir > 0: a point just INSIDE the cycle polygon (and outside the given holes)
     dir < 0: a point just OUTSIDE the cycle polygon (used for hole cycles: that point lies in the enclosing face) */
  function insidePoint(cyc, verts, dir = 1, holes) {
    const hs = cyc.hs.slice().sort((a, b) => { const la = Math.hypot(verts[a.w].x - verts[a.v].x, verts[a.w].y - verts[a.v].y), lb = Math.hypot(verts[b.w].x - verts[b.v].x, verts[b.w].y - verts[b.v].y); return lb - la; });
    for (const h of hs.slice(0, 6)) {
      const a = verts[h.v], b = verts[h.w]; const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1e-9) continue;
      const dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
      for (const d of [Math.min(0.02, L * .05), Math.min(0.002, L * .005), Math.min(0.3, L * .2)]) {
        for (const sgn of [1, -1]) {
          const px = (a.x + b.x) / 2 - dy * d * sgn, py = (a.y + b.y) / 2 + dx * d * sgn;
          const inn = pointInPoly(cyc.pts, px, py);
          if (dir > 0 && inn && !(holes || []).some(hc => pointInPoly(hc.pts, px, py))) return { x: px, y: py };
          if (dir < 0 && !inn) return { x: px, y: py };
        }
      }
    }
    return null;
  }

  /* ================================================================
     4 · face sets → Bézier paths
     ================================================================ */
  function boundaryCycles(arr, faceSet) {
    const kept = arr.H.filter(h => faceSet.has(h.faceOf) && !faceSet.has(h.twin.faceOf));
    const outMap = new Map();
    kept.forEach(h => { let a = outMap.get(h.v); if (!a) outMap.set(h.v, a = []); a.push(h); });
    const used = new Set(); const cycles = [];
    kept.forEach(h0 => {
      if (used.has(h0)) return;
      const cyc = []; let h = h0, guard = 0;
      while (h && !used.has(h) && guard++ < 1e6) {
        used.add(h); cyc.push(h);
        const cands = outMap.get(h.w) || [];
        if (!cands.length) break;
        if (cands.length === 1) { h = cands[0]; continue; }
        /* several continuations: take the one first clockwise from the reverse direction */
        const back = h.twin.ang; let best = null, bd = 1e9;
        cands.forEach(c => { if (used.has(c) && c !== h0) return; let d = back - c.ang; while (d <= 1e-12) d += Math.PI * 2; if (d < bd) { bd = d; best = c; } });
        h = best;
      }
      if (cyc.length >= 2 && cyc[cyc.length - 1].w === cyc[0].v) cycles.push(cyc);
    });
    return cycles;
  }
  function cycleToAnchors(arr, cyc, open) {
    /* merge consecutive half-edges of the same source segment into runs */
    const runs = [];
    cyc.forEach(h => {
      const s = h.e.src; const fwd = h.fwd;
      const t0 = fwd ? s.t0 : s.t1, t1 = fwd ? s.t1 : s.t0;
      const last = runs[runs.length - 1];
      if (last && last.s === s.s && last.l === s.l && last.k === s.k && last.fwd === fwd && Math.abs(last.t1 - t0) < 1e-9) { last.t1 = t1; last.end = h.w; return; }
      runs.push({ s: s.s, l: s.l, k: s.k, seg: s.seg, fwd, t0, t1, start: h.v, end: h.w });
    });
    /* wrap-around merge */
    if (!open && runs.length > 1) { const f = runs[0], l = runs[runs.length - 1]; if (f.s === l.s && f.l === l.l && f.k === l.k && f.fwd === l.fwd && Math.abs(l.t1 - f.t0) < 1e-9) { f.t0 = l.t0; f.start = l.start; runs.pop(); } }
    const curves = runs.map(r => {
      let c = r.fwd ? subCubic(r.seg, r.t0, r.t1) : reverseSeg(subCubic(r.seg, r.t1, r.t0));
      /* pin end points to the welded vertices so the loop closes exactly */
      const A = arr.verts[r.start], B = arr.verts[r.end];
      c = { ...c, x0: A.x, y0: A.y, x3: B.x, y3: B.y };
      if (c.line) { c.x1 = c.x0; c.y1 = c.y0; c.x2 = c.x3; c.y2 = c.y3; }
      return c;
    });
    const anchors = curves.map((c, i) => {
      const prev = (open && i === 0) ? null : curves[(i - 1 + curves.length) % curves.length];
      const ix = !prev || prev.line ? 0 : prev.x2 - c.x0, iy = !prev || prev.line ? 0 : prev.y2 - c.y0;
      const ox = c.line ? 0 : c.x1 - c.x0, oy = c.line ? 0 : c.y1 - c.y0;
      const smooth = !!(ix || iy) && !!(ox || oy) && Math.abs(ix * oy - iy * ox) < 1e-6 * (Math.hypot(ix, iy) * Math.hypot(ox, oy));
      return { x: c.x0, y: c.y0, ix, iy, ox, oy, smooth };
    });
    if (open && curves.length) { const c = curves[curves.length - 1]; anchors.push({ x: c.x3, y: c.y3, ix: c.line ? 0 : c.x2 - c.x3, iy: c.line ? 0 : c.y2 - c.y3, ox: 0, oy: 0, smooth: false }); }
    return anchors;
  }
  function facesToShape(arr, faceIdxs, style) {
    const set = new Set(faceIdxs);
    const cycles = boundaryCycles(arr, set).map(c => ({ anchors: cycleToAnchors(arr, c), area: polyArea(c.map(h => arr.verts[h.v])) }));
    if (!cycles.length) return null;
    cycles.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
    const sh = { kind: 'path', closed: true, anchors: cycles[0].anchors, fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth || 0 };
    if (cycles.length > 1) sh.subs = cycles.slice(1).map(c => c.anchors);
    if (style.fills) sh.fills = JSON.parse(JSON.stringify(style.fills));
    if (style.strokes) sh.strokes = JSON.parse(JSON.stringify(style.strokes));
    if (style.dash) sh.dash = style.dash;
    return sh;
  }
  /* connected components of a face set (adjacent through shared edges) */
  function components(arr, faceIdxs) {
    const set = new Set(faceIdxs), seen = new Set(), out = [];
    faceIdxs.forEach(f0 => {
      if (seen.has(f0)) return;
      const comp = []; const stack = [f0]; seen.add(f0);
      while (stack.length) { const f = stack.pop(); comp.push(f); arr.faces[f].hs.forEach(h => { const g = h.twin.faceOf; if (set.has(g) && !seen.has(g)) { seen.add(g); stack.push(g); } }); (arr.faces[f].holes || []).forEach(hc => hc.hs.forEach(h => { const g = h.twin.faceOf; if (set.has(g) && !seen.has(g)) { seen.add(g); stack.push(g); } })); }
      out.push(comp);
    });
    return out;
  }

  /* ================================================================
     5 · tool
     ================================================================ */
  const St = { arr: null, key: '', hover: null, sel: new Set(), dragging: false, mode: 'merge', path: [], last: null, cands: [] };
  const ts = () => (T() && T().ts ? T().ts('shapebuilder') : {}) || {};
  const styleOf = sh => ({ fill: sh.fill == null ? '#1473e6' : sh.fill, stroke: sh.stroke == null ? 'none' : sh.stroke, strokeWidth: sh.strokeWidth || 0, fills: sh.fills, strokes: sh.strokes, dash: sh.dash });
  /* ---------------- text support (v1.9) ----------------
     Text objects take part with their real glyph geometry: VEC.textToGlyphShapes traces the
     glyphs of the live text engine (any font / weight / rotation / curve / outline) into
     compound Bézier paths — one virtual entry per glyph (so every letter, counter and
     overlap is a region of its own). The text layer itself is left untouched until an
     operation actually trims / removes one of its glyphs; then it is converted into an
     editable "<name> outlines" group (original text kept as a hidden layer when the
     "Keep original text" option is on).                                                   */
  const isTextCand = l => l.type === 'text' && l.text && String(l.text.content ?? '').trim() && l.visible !== false && !l.locked;
  const glyphCache = new Map(); /* layerId → {key, glyphs} */
  function textKey(l) { return JSON.stringify(l.text) + '|' + (l.x || 0) + ',' + (l.y || 0); }
  function glyphsOf(l) {
    const key = textKey(l); const c = glyphCache.get(l.id);
    if (c && c.key === key) return c.glyphs;
    let gs = [];
    try { gs = V().textToGlyphShapes(l.text) || []; } catch (e) { console.error('text outlines', e); gs = []; }
    if (l.x || l.y) gs.forEach(g => V().translateShape ? V().translateShape(g.shape, l.x || 0, l.y || 0) : P().translateShape(g.shape, l.x || 0, l.y || 0));
    if (glyphCache.size > 24) glyphCache.delete(glyphCache.keys().next().value);
    glyphCache.set(l.id, { key, glyphs: gs });
    return gs;
  }
  /* candidate layer → arrangement entries (vector: itself · text: one entry per glyph) */
  function entriesOf(l) {
    if (l.type !== 'text') return [l];
    const gs = glyphsOf(l);
    return gs.map((g, k) => ({ id: l.id, name: (l.name || 'Text') + (g.char ? ' · ' + g.char : ' · glyph ' + (k + 1)), shape: g.shape, opacity: l.opacity, blend: l.blend, _text: l, _glyph: k, _char: g.char, type: 'glyph' }));
  }
  /** turn a text layer into an editable group of glyph paths (one compound path per letter).
      opts.keep → the original text stays as a hidden, locked layer under the outlines.
      Returns the new glyph layers (bottom → top) or null. */
  function outlineTextLayer(l, opts = {}) {
    const d = doc(); if (!d || !l || l.type !== 'text') return null;
    const gs = glyphsOf(l); if (!gs.length) return null;
    const idx = P().layerIndex(l.id); if (idx < 0) return null;
    const G = d.groups || (d.groups = {});
    const gid = 'g' + Math.random().toString(36).slice(2, 9);
    G[gid] = { id: gid, name: (l.name || 'Text') + ' outlines', opacity: 1, visible: true, parent: l.groupId || null, layerId: l.layerId || undefined };
    if (G[gid].layerId === undefined) delete G[gid].layerId;
    const made = gs.map((g, k) => {
      const nl = P().createLayer({ type: 'vector', name: g.char ? g.char : 'glyph ' + (k + 1), shape: JSON.parse(JSON.stringify(g.shape)) });
      nl.opacity = l.opacity; if (typeof l.blend === 'string') nl.blend = l.blend; nl.groupId = gid; nl.layerId = l.layerId || null; nl.effects = l.effects ? JSON.parse(JSON.stringify(l.effects)) : null;
      return nl;
    });
    if (opts.keep) { l.visible = false; l.locked = true; if (!/\(text\)$/.test(l.name || '')) l.name = (l.name || 'Text') + ' (text)'; d.layers.splice(idx + 1, 0, ...made); }
    else d.layers.splice(idx, 1, ...made);
    if (S() && S().state && S().state.expandedG) S().state.expandedG.add(gid);
    if (window.LayersPanel && window.LayersPanel.state) window.LayersPanel.state.expandedG.add(gid);
    made.forEach(nl => P().invalidateLayer(nl));
    return made;
  }
  /* before an operation: materialise every text whose glyphs are about to be trimmed */
  function materializeText(arr, sel, mode, keep) {
    const d = doc(); const touched = new Map(); /* textLayer → Set(glyph indices in arr.layers) */
    arr.layers.forEach((e, si) => { if (!e._text) return; const hit = arr.faces.some((f, fi) => sel.has(fi) && f.containers.includes(si)); if (!hit) return; if (!touched.has(e._text)) touched.set(e._text, []); touched.get(e._text).push(si); });
    if (!touched.size) return [];
    if (keep && mode !== 'subtract') return [...touched.keys()]; /* originals untouched: nothing to convert */
    const names = [];
    touched.forEach((sis, tl) => {
      const real = outlineTextLayer(tl, { keep: !!ts().keepText });
      if (!real) return;
      arr.layers.forEach((e, si) => { if (e._text === tl) arr.layers[si] = real[e._glyph] || e; });
      names.push(tl.name);
    });
    if (names.length) toast(`Text converted to editable outlines: ${names.join(', ')}${ts().keepText ? ' (original text kept hidden — undo to restore)' : ' (undo to restore the text)'}`);
    return [...touched.keys()];
  }
  function candidates() {
    const d = doc(); if (!d) return [];
    const isV = l => (l.type === 'vector' && l.shape && l.visible !== false && !l.locked) || isTextCand(l);
    let ls = S() && S().selLayers ? S().selLayers().filter(isV) : [];
    if (ls.length < 2) ls = d.layers.filter(isV);
    return ls.slice(0, 48);
  }
  function arrangement(force) {
    const d = doc(); if (!d) return null;
    const cands = candidates();
    const ls = cands.flatMap(entriesOf).slice(0, 160);
    const o = ts();
    const key = ls.map(l => l.id + (l._glyph != null ? '.' + l._glyph : '')).join(',') + '|' + cands.filter(l => l.type === 'text').map(textKey).join('#').length + '|' + (P().History.idx) + '|' + (P().History.entries ? P().History.entries.length : 0) + '|' + (o.gap ? 1 : 0) + '|' + (o.gapSize || 0) + '|' + ls.map(l => l.shape && (l.shape.x ?? l.shape.cx ?? (l.shape.anchors ? l.shape.anchors[0] && l.shape.anchors[0].x : 0))).join(',');
    if (!force && St.arr && St.key === key) return St.arr;
    if (ls.length < 1) { St.arr = null; St.key = key; return null; }
    try {
      St.arr = build(ls.map((l, i) => ({ shape: l.shape, idx: i })), { gapDetect: !!o.gap, gapSize: o.gapSize });
      St.arr.layers = ls; St.key = key; St.arr.maxStroke = Math.max(0, ...ls.map(l => (l.shape.stroke && l.shape.stroke !== 'none') ? (+l.shape.strokeWidth || 0) : 0));
    } catch (err) { console.error('shape builder', err); St.arr = null; }
    return St.arr;
  }
  function faceAt(arr, x, y) {
    let best = null;
    for (const f of arr.faces) {
      if (!arr.faceRegion.has(f.face)) continue;
      if (x < f.bbox.x0 || x > f.bbox.x1 || y < f.bbox.y0 || y > f.bbox.y1) continue;
      if (!pointInPoly(f.pts, x, y)) continue;
      if ((f.holes || []).some(hc => pointInPoly(hc.pts, x, y))) continue;
      if (!best || Math.abs(f.area) < Math.abs(best.area)) best = f;
    }
    return best;
  }
  /* distance from a point to a closed polyline */
  function distToPoly(pts, x, y) {
    let best = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[j], b = pts[i]; const dx = b.x - a.x, dy = b.y - a.y; const L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L2)) : 0;
      const d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y); if (d < best) best = d;
    }
    return best;
  }
  /** region (set of faces) under a document point, or null. `tol` (doc px) also accepts
      clicks on a stroke band / slightly outside a region — nearest region wins */
  function regionAt(arr, x, y, tol) {
    if (!arr) return null;
    const f = faceAt(arr, x, y); if (f) return arr.faceRegion.get(f.face);
    if (tol == null) tol = Math.max(8 / zoomOf(), (arr.maxStroke || 0) / 2 + 1);
    if (!(tol > 0)) return null;
    let best = null, bd = tol;
    for (const fc of arr.faces) {
      if (!arr.faceRegion.has(fc.face)) continue;
      if (x < fc.bbox.x0 - tol || x > fc.bbox.x1 + tol || y < fc.bbox.y0 - tol || y > fc.bbox.y1 + tol) continue;
      const d = distToPoly(fc.pts, x, y); if (d < bd) { bd = d; best = fc; }
    }
    return best ? arr.faceRegion.get(best.face) : null;
  }
  const zoomOf = () => (P() && P().View && P().View.zoom) || 1;
  function collectAlong(arr, a, b) {
    const L = Math.hypot(b.x - a.x, b.y - a.y); const step = Math.max(0.75, 2.5 / (P().View.zoom || 1)); const n = Math.max(1, Math.ceil(L / step));
    for (let i = 0; i <= n; i++) { const r = regionAt(arr, a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n, i === n ? undefined : 0); if (r) r.faces.forEach(f => St.sel.add(f)); }
  }
  function currentStyle(arr, firstFace) {
    const o = ts();
    if ((o.colorFrom || 'Artwork') === 'Tool') return { fill: o.fill || '#1473e6', stroke: o.stroke || 'none', strokeWidth: +o.strokeWidth || 0 };
    const f = arr.faces[firstFace]; const top = f && f.top >= 0 ? arr.layers[f.top] : (arr.layers[arr.layers.length - 1]);
    return top ? styleOf(top.shape) : { fill: o.fill || '#1473e6', stroke: 'none', strokeWidth: 0 };
  }
  /** apply an operation. mode: 'merge' | 'subtract' | 'divide' */
  function apply(arr, selFaces, mode, firstFace) {
    const d = doc(); if (!d || !arr || !selFaces.length) return false;
    const o = ts(); const keep = !!o.keep;
    const sel = new Set(selFaces);
    materializeText(arr, sel, mode, keep);
    const layers = arr.layers; const made = []; const removed = new Set(); const replaced = new Map(); /* layerId → [shapes] */
    const facesOf = li => arr.faces.map((f, i) => f.containers.includes(li) ? i : -1).filter(i => i >= 0);
    const label = mode === 'merge' ? 'Shape Builder: Merge' : mode === 'subtract' ? 'Shape Builder: Subtract' : 'Shape Builder: Divide';
    /* remainders of each involved original */
    if (!keep || mode === 'subtract') {
      layers.forEach((l, li) => {
        const all = facesOf(li); if (!all.length) return;
        const rem = all.filter(i => !sel.has(i));
        if (rem.length === all.length) return; /* untouched */
        const shapes = components(arr, rem).map(c => facesToShape(arr, c, styleOf(l.shape))).filter(Boolean);
        if (keep) { shapes.forEach(sh => made.push({ shape: sh, name: l.name, after: l.id })); }
        else if (!shapes.length) removed.add(l.id);
        else replaced.set(l.id, shapes);
      });
    }
    const topLayer = layers.reduce((a, l) => (!a || P().layerIndex(l.id) > P().layerIndex(a.id)) ? l : a, null);
    if (mode === 'merge') {
      const sh = facesToShape(arr, selFaces, currentStyle(arr, firstFace));
      if (!sh) { toast('Nothing to merge here', 'err'); return false; }
      made.push({ shape: sh, name: 'Merged Shape', after: topLayer && topLayer.id });
    } else if (mode === 'divide') {
      const seen = new Set(); let k = 0;
      selFaces.forEach(fi => { const r = arr.faceRegion.get(fi); const fs = r ? r.faces.filter(f => sel.has(f)) : [fi]; if (fs.some(f => seen.has(f))) return; fs.forEach(f => seen.add(f)); const sh = facesToShape(arr, fs, currentStyle(arr, fi)); if (sh) made.push({ shape: sh, name: 'Region ' + (++k), after: topLayer && topLayer.id }); });
    }
    if (!made.length && !replaced.size && !removed.size) { toast('Nothing changed', 'err'); return false; }
    /* ---- rebuild the layer list ---- */
    const newIds = [];
    let out = [];
    d.layers.forEach(l => {
      if (removed.has(l.id)) return;
      if (replaced.has(l.id)) {
        const shapes = replaced.get(l.id);
        l.shape = shapes[0]; l._vdirty = true; P().invalidateLayer(l); out.push(l);
        shapes.slice(1).forEach((sh, k) => { const nl = P().createLayer({ type: 'vector', name: l.name + ' ' + (k + 2), shape: sh }); nl.opacity = l.opacity; nl.blend = l.blend; out.push(nl); });
        return;
      }
      out.push(l);
      made.filter(m => m.after === l.id).forEach(m => { const nl = P().createLayer({ type: 'vector', name: m.name, shape: m.shape }); out.push(nl); newIds.push(nl.id); m.done = true; });
    });
    made.filter(m => !m.done).forEach(m => { const nl = P().createLayer({ type: 'vector', name: m.name, shape: m.shape }); out.push(nl); newIds.push(nl.id); });
    d.layers = out;
    d.layers.forEach(l => P().invalidateLayer(l));
    const focus = newIds.length ? newIds : [...replaced.keys()].filter(id => P().layerIndex(id) >= 0);
    if (focus.length) { d.active = Math.max(0, P().layerIndex(focus[focus.length - 1])); if (S() && S().setSel) S().setSel(focus, focus[focus.length - 1]); else d.selIds = focus; }
    P().History.pushFull(label);
    P().Bus.emit('layers'); P().Bus.emit('props'); P().markDirty();
    St.arr = null; St.key = '';
    toast(`${label.replace('Shape Builder: ', '')}: ${made.length ? made.length + ' new' : ''}${made.length && (replaced.size || removed.size) ? ', ' : ''}${replaced.size ? replaced.size + ' trimmed' : ''}${removed.size ? (replaced.size ? ', ' : '') + removed.size + ' removed' : ''}`, 'ok');
    return true;
  }
  function divideAll() {
    const arr = arrangement(true); if (!arr || !arr.regions.length) { toast('No regions to divide', 'err'); return false; }
    return apply(arr, arr.regions.flatMap(r => r.faces), 'divide', arr.regions[0].face);
  }

  const handler = {
    hover: true,
    down(pt, e) {
      const d = doc(); if (!d) { toast('Open or create a document first', 'err'); return; }
      const arr = arrangement();
      if (!arr || !arr.regions.length || (arr.layers.length < 2 && arr.regions.length < 2)) { toast('Shape Builder needs two or more overlapping shapes or text objects (select them, or all visible shapes are used)', 'err'); return; }
      const o = ts();
      const m = (o.mode || 'Merge').toLowerCase();
      St.mode = (e && e.altKey) ? 'subtract' : m;
      St.sel = new Set(); St.dragging = true; St.path = [{ x: pt.x, y: pt.y }]; St.last = { x: pt.x, y: pt.y }; St.first = null;
      const r = regionAt(arr, pt.x, pt.y);
      if (r) { r.faces.forEach(f => St.sel.add(f)); St.first = r.face; }
      St.hover = r;
      P().requestRender();
    },
    move(pt, e) {
      const arr = arrangement(); if (!arr) return;
      if (St.dragging) {
        if (e && e.altKey && St.mode !== 'subtract' && (ts().mode || 'Merge') !== 'Divide') St.mode = 'subtract';
        collectAlong(arr, St.last, pt); St.last = { x: pt.x, y: pt.y }; St.path.push(St.last);
        if (St.first == null && St.sel.size) St.first = [...St.sel][0];
      }
      St.hover = regionAt(arr, pt.x, pt.y);
      St.pt = { x: pt.x, y: pt.y };
      P().requestRender();
    },
    up(pt, e) {
      if (!St.dragging) return;
      St.dragging = false;
      const arr = arrangement(); if (!arr) return;
      if (St.sel.size === 0) { const r = regionAt(arr, pt.x, pt.y); if (r) { r.faces.forEach(f => St.sel.add(f)); St.first = r.face; } }
      if (St.sel.size === 0) { toast(arr.regions.length ? 'No region under the pointer — click inside a shape or where shapes overlap (regions are outlined while you hover)' : 'No regions found — the selected shapes must be closed (or filled) vector paths', 'err'); P().requestRender(); return; }
      apply(arr, [...St.sel], St.mode, St.first != null ? St.first : [...St.sel][0]);
      St.sel = new Set(); St.path = []; St.hover = null;
      P().requestRender();
    },
    key(e) {
      if (e.key === 'Escape' && (St.dragging || St.sel.size)) { St.dragging = false; St.sel = new Set(); St.path = []; P().requestRender(); return true; }
      return false;
    },
    cancel() { St.dragging = false; St.sel = new Set(); St.path = []; },
    overlay(g) {
      const arr = arrangement(); if (!arr) return;
      const o = ts(); const col = o.preview || '#ff4fa3'; const z = P().View.zoom || 1;
      g.save();
      /* faint outline of every detected region */
      g.lineWidth = 1 / z; g.strokeStyle = hexA(col, .55); g.setLineDash([3 / z, 3 / z]);
      arr.regions.forEach(r => r.faces.forEach(fi => { const f = arr.faces[fi]; if (f.sliver) return; tracePoly(g, f.pts); (f.holes || []).forEach(hc => { tracePoly(g, hc.pts); }); g.stroke(); }));
      g.setLineDash([]);
      /* selected regions */
      const paintFace = (f, a) => { const face = arr.faces[f]; if (!face) return; g.beginPath(); pathPoly(g, face.pts); (face.holes || []).forEach(hc => pathPoly(g, hc.pts)); g.fillStyle = hexA(col, a); g.fill('evenodd'); g.lineWidth = 1.5 / z; g.strokeStyle = col; g.stroke(); };
      St.sel.forEach(f => paintFace(f, St.mode === 'subtract' ? .28 : .5));
      if (St.hover && !St.sel.has(St.hover.face)) St.hover.faces.forEach(f => paintFace(f, .32));
      if (St.mode === 'subtract' && (St.dragging || St.sel.size)) { St.sel.forEach(f => { const face = arr.faces[f]; hatch(g, face, z); }); }
      /* drag path */
      if (St.dragging && St.path.length > 1) { g.beginPath(); St.path.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.lineWidth = 2 / z; g.strokeStyle = col; g.setLineDash([6 / z, 4 / z]); g.stroke(); g.setLineDash([]); }
      g.restore();
    }
  };
  const tracePoly = (g, pts) => { g.beginPath(); pathPoly(g, pts); g.closePath(); };
  const pathPoly = (g, pts) => { pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.closePath(); };
  function hatch(g, face, z) {
    g.save(); g.beginPath(); pathPoly(g, face.pts); (face.holes || []).forEach(hc => pathPoly(g, hc.pts)); g.clip('evenodd');
    const b = face.bbox; const step = 8 / z; g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1 / z; g.beginPath();
    for (let x = b.x0 - (b.y1 - b.y0); x < b.x1; x += step) { g.moveTo(x, b.y0); g.lineTo(x + (b.y1 - b.y0), b.y1); }
    g.stroke(); g.restore();
  }
  function hexA(hex, a) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return `rgba(255,79,163,${a})`; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

  function init() {
    if (!T() || !T().internals) return;
    const defs = T().internals.defs, handlers = T().internals.handlers;
    defs.shapebuilder = Object.assign(defs.shapebuilder || {}, {
      name: 'Shape Builder Tool', skey: 'Shift+M', icon: defs.shapebuilder ? defs.shapebuilder.icon : 'i-shapebuilder', grp: defs.shapebuilder ? defs.shapebuilder.grp : 'shape', cursor: false,
      hint: 'Hover to see regions · click or drag across regions to merge · Alt / Option (or Subtract mode) removes · Divide mode splits · Esc cancels.',
      props: [
        { k: 'mode', t: 'seg', label: 'Mode', opts: ['Merge', 'Subtract', 'Divide'], def: 'Merge' },
        { k: 'gap', t: 'check', label: 'Gap detection', def: false },
        { k: 'gapSize', t: 'range', label: 'Gap detection size', min: 0.5, max: 24, def: 3, unit: 'px', step: 0.5 },
        { k: 'colorFrom', t: 'seg', label: 'Colour from', opts: ['Artwork', 'Tool'], def: 'Artwork' },
        { k: 'fill', t: 'color', label: 'Fill colour', def: '#1473e6' },
        { k: 'stroke', t: 'color', label: 'Stroke colour', def: '#000000' },
        { k: 'strokeWidth', t: 'range', label: 'Stroke width', min: 0, max: 40, def: 0, unit: 'px' },
        { k: 'preview', t: 'color', label: 'Selection preview colour', def: '#ff4fa3' },
        { k: 'keep', t: 'check', label: 'Keep original shapes', def: false },
        { k: 'keepText', t: 'check', label: 'Keep original text (hidden layer) when text is outlined', def: true },
        { k: 'textnote', t: 'note', label: 'Text objects take part with their real glyph outlines (letters, counters and overlaps are separate regions). A text is converted to an editable “outlines” group only when one of its letters is actually cut.' },
        { k: 'undo', t: 'btn', label: 'History', btn: 'Undo', fn: () => P().History.undo() },
        { k: 'redo', t: 'btn', label: '', btn: 'Redo', fn: () => P().History.redo() },
        { k: 'divall', t: 'btn', label: 'Divide', btn: 'Divide All Regions', fn: divideAll },
        { k: 'sbnote', t: 'note', label: 'Works on the selected shapes (2 or more) — or on every visible shape when fewer are selected. Curves stay curves: results are editable Bézier paths.' }
      ]
    });
    handlers.shapebuilder = handler;
    if (T().buildRail) { try { T().buildRail(); T().syncRail(); } catch (e) { /* ignore */ } }
    ['layers', 'history', 'doc'].forEach(ev => P().Bus.on(ev, () => { St.arr = null; St.key = ''; }));
    if (S() && S().Cmd) S().Cmd.add('obj.shapeBuilderDivideAll', 'Shape Builder › Divide All Regions', divideAll, { group: 'Object' });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0)); else setTimeout(init, 0);

  window.ShapeBuilder = { outlineTextLayer, glyphsOf, entriesOf, build, shapeToLoops, facesToShape, boundaryCycles, components, regionAt, faceAt, distToPoly, cycleToAnchors, insidePoint, apply, divideAll, arrangement, subCubic, cubicAt, polyArea, pointInPoly, state: St };
})();
