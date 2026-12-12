/* =====================================================================
   PHOTO ART STUDIO — live-paint.js
   Illustrator-style Live Paint Bucket (K) + Live Paint Selection (Shift+L)

   • A Live Paint group is an ordinary layer group (Doc.groups[gid]) whose
     members are vector layers and which carries `livePaint` data:
        { faces: [{k, nx, ny, fill}], edges: [{k, nx, ny, stroke}], gap: {mode, size}, n }
     The ORIGINAL paths are never modified or rasterised — they stay fully
     editable with the Selection / Direct Selection / Pen tools; the group
     is re-analysed whenever a member changes (move, scale, rotate, anchor
     edits, added / removed members, visibility).
   • Region detection re-uses the Shape Builder planar arrangement
     (js/shape-builder.js): exact Bézier geometry, intersections, compound
     paths / holes, open paths, gap detection by synthetic bridge edges.
     Faces = fillable regions, chains of half-edges between junctions =
     paintable edges.
   • Paint is stored per face / edge by a stable key (member-layer ids of
     the containing shapes / source segment) plus a position normalised to
     the group's bounding box, so it survives translation / scaling and most
     edits; unmatched paint falls back to the original artwork's style.
   • Rendering happens inside the engine's composite pass for the group:
     face fills (solid / gradient / pattern) then edge strokes (colour,
     width, dash, opacity) are drawn as vector paths — nothing is baked.
   • One History entry per paint gesture (click or drag) → undo / redo.
   ===================================================================== */
(function () {
  'use strict';
  const P = () => window.PAS, S = () => window.Studio, SB = () => window.ShapeBuilder, T = () => window.Tools, U = () => window.UI, V = () => window.VEC;
  const doc = () => P() && P().Doc;
  const toast = (m, k) => U() && U().toast && U().toast(m, k);
  const ts = (id) => T().ts(id || 'livepaint');
  const zoomOf = () => (P() && P().View && P().View.zoom) || 1;
  const GAP = { Off: 0, Small: 3, Medium: 6, Large: 12 };

  const St = {
    hover: null,          /* {gid, kind:'face'|'edge', region?, chain?, c} */
    pt: null,
    dragging: false, dragGid: null, painted: null, changed: false,
    sel: [],              /* live paint selection: [{gid, kind, key(rid|chain idx)}] */
    marquee: null,
    lastGid: null,
    swatches: null, swatchIdx: 0,
    cache: new Map(),      /* gid → {sig, arr, chains, bbox, faceShapes, facePaint, edgePaint, ...} */
    gapKey: ''
  };

  /* ================================================================
     helpers
     ================================================================ */
  const isVec = l => l && l.type === 'vector' && l.shape && !l._lpHidden;
  const lpGroups = () => { const d = doc(); if (!d || !d.groups) return []; return Object.keys(d.groups).filter(g => d.groups[g] && d.groups[g].livePaint); };
  const grpOf = gid => doc() && doc().groups ? doc().groups[gid] : null;
  const members = gid => doc() ? doc().layers.filter(l => l.groupId === gid) : [];
  const geomMembers = gid => members(gid).filter(l => isVec(l) && l.visible !== false);
  const clone = o => o == null ? o : JSON.parse(JSON.stringify(o));
  const hexA = (hex, a) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return `rgba(255,59,48,${a})`; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  const groupGap = grp => { const g = grp && grp.livePaint && grp.livePaint.gap; if (!g) return 0; return g.mode === 'Custom' ? Math.max(0.5, +g.size || 4) : (GAP[g.mode] || 0); };
  const toolGap = () => { const o = ts(); const m = o.gapMode || 'Off'; return { mode: m, size: m === 'Custom' ? (+o.gapSize || 4) : (GAP[m] || 0) }; };

  /* distance from point to an OPEN polyline */
  function distToPolyline(pts, x, y) {
    let best = 1e18;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i]; const dx = b.x - a.x, dy = b.y - a.y; const L2 = dx * dx + dy * dy;
      let t = L2 > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y); if (d < best) best = d;
    }
    return best;
  }

  /* ================================================================
     arrangement per group (cached, re-built when members change)
     ================================================================ */
  function sigOf(gid) {
    const grp = grpOf(gid); const ms = members(gid);
    return ms.map(l => l.id + ':' + (l.visible === false ? 0 : 1) + ':' + (isVec(l) ? JSON.stringify(l.shape) : '-')).join('|') + '#' + groupGap(grp);
  }
  function ensure(gid, force) {
    const grp = grpOf(gid); if (!grp || !grp.livePaint) { St.cache.delete(gid); return null; }
    let c = St.cache.get(gid);
    const sig = sigOf(gid);
    if (!force && c && c.sig === sig) { if (c.paintSig !== JSON.stringify(grp.livePaint)) resolvePaint(c, grp); return c; }
    c = { gid, sig, arr: null, chains: [], bbox: null, faceShapes: new Map(), err: null, canvas: null, renderKey: '' };
    St.cache.set(gid, c);
    const ms = geomMembers(gid); c.layers = ms;
    if (!ms.length || !SB()) { c.paintSig = JSON.stringify(grp.livePaint); return c; }
    try {
      const gap = groupGap(grp);
      const arr = SB().build(ms.map((shape, idx) => ({ shape: shape.shape, idx })), { gapDetect: gap > 0, gapSize: gap });
      arr.layers = ms; arr.maxStroke = Math.max(0, ...ms.map(l => (l.shape.stroke && l.shape.stroke !== 'none') ? (+l.shape.strokeWidth || 0) : 0));
      c.arr = arr;
      /* geometric bbox of all faces (for normalised paint positions) */
      let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
      arr.faces.forEach(f => { x0 = Math.min(x0, f.bbox.x0); y0 = Math.min(y0, f.bbox.y0); x1 = Math.max(x1, f.bbox.x1); y1 = Math.max(y1, f.bbox.y1); });
      arr.verts.forEach(v => { x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y); x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y); });
      if (x0 > x1) { x0 = y0 = 0; x1 = y1 = 1; }
      c.bbox = { x0, y0, w: Math.max(1e-6, x1 - x0), h: Math.max(1e-6, y1 - y0) };
      arr.regions.forEach(r => { r.key = keyOfRegion(arr, r); });
      c.chains = buildChains(arr);
    } catch (err) { console.error('live paint', err); c.err = err; c.arr = null; }
    resolvePaint(c, grp);
    return c;
  }
  const keyOfRegion = (arr, r) => r.containers.length ? r.containers.map(i => arr.layers[i].id).sort().join('+') : '∅';

  /* edges: chains of half-edges between junction vertices (degree ≠ 2) */
  function buildChains(arr) {
    const real = h => !(h.e.src && h.e.src.bridge);
    const deg = arr.verts.map(v => v.out.filter(real).length);
    const used = new Set(); const chains = [];
    const walk = h0 => {
      const hs = [h0]; used.add(h0.e); let h = h0, guard = 0;
      while (deg[h.w] === 2 && guard++ < 1e6) {
        const nxt = arr.verts[h.w].out.find(x => real(x) && x.e !== h.e); if (!nxt || used.has(nxt.e)) break;
        used.add(nxt.e); hs.push(nxt); h = nxt;
      }
      return hs;
    };
    const mk = (hs, closed) => {
      const pts = hs.map(h => arr.verts[h.v]); pts.push(arr.verts[hs[hs.length - 1].w]);
      const mid = hs[Math.floor(hs.length / 2)]; const src = mid.e.src;
      const lay = arr.layers[src.s];
      let anchors = null;
      try { anchors = SB().cycleToAnchors(arr, hs, !closed); } catch (e) { anchors = pts.map(p => ({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0 })); }
      let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      const bb = pts.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: 1e18, y0: 1e18, x1: -1e18, y1: -1e18 });
      const m = pts[Math.floor(pts.length / 2)];
      return { idx: chains.length, hs, pts, closed, anchors, key: (lay ? lay.id : 'x') + ':' + src.l + ':' + src.k, srcIdx: src.s, mid: { x: m.x, y: m.y }, len, bbox: bb, faces: [mid.faceOf, mid.twin.faceOf] };
    };
    arr.verts.forEach((v, i) => { if (deg[i] === 2 || deg[i] === 0) return; v.out.forEach(h => { if (!real(h) || used.has(h.e)) return; const hs = walk(h); chains.push(mk(hs, false)); }); });
    arr.H.forEach(h => { if (!h.fwd || !real(h) || used.has(h.e)) return; const hs = walk(h); const closed = hs[hs.length - 1].w === hs[0].v; chains.push(mk(hs, closed)); });
    return chains;
  }

  /* default (artwork) paint */
  function artFill(c, r) {
    if (!c.arr || r.top < 0) return null;
    const sh = c.arr.layers[r.top].shape; const f = sh.fill;
    if (!f || f === 'none') { /* a filled lower shape may show through */
      for (let i = r.containers.length - 1; i >= 0; i--) { const s2 = c.arr.layers[r.containers[i]].shape; if (s2.fill && s2.fill !== 'none') return clone(s2.fill); }
      return null;
    }
    return clone(f);
  }
  function artStroke(c, ch) {
    const lay = c.arr && c.arr.layers[ch.srcIdx]; if (!lay) return null; const sh = lay.shape;
    if (sh.strokes && sh.strokes.length) { const s = sh.strokes.find(x => x && x.color !== 'none' && x.width > 0); if (s) return { color: s.color, width: s.width, dash: s.dash ? s.dash.slice() : null, opacity: s.opacity ?? 1 }; }
    if (sh.stroke && sh.stroke !== 'none' && sh.strokeWidth > 0) return { color: sh.stroke, width: sh.strokeWidth, dash: sh.dash ? sh.dash.slice() : null, opacity: 1 };
    return null;
  }

  /* map stored paint entries onto the current faces / edges */
  function resolvePaint(c, grp) {
    const lp = grp.livePaint; c.paintSig = JSON.stringify(lp);
    c.facePaint = new Map(); c.faceEntry = new Map(); c.edgePaint = new Map(); c.edgeEntry = new Map();
    if (!c.arr) return;
    const arr = c.arr, B = c.bbox; const abs = e => ({ x: B.x0 + e.nx * B.w, y: B.y0 + e.ny * B.h });
    const maxDim = Math.max(B.w, B.h);
    const setF = (r, e) => { c.facePaint.set(r.rid, e.fill); c.faceEntry.set(r.rid, e); e._done = true; };
    const fe = (lp.faces || []); fe.forEach(e => { e._done = false; });
    fe.forEach(e => { const p = abs(e); const r = SB().regionAt(arr, p.x, p.y, 0); if (r && !c.facePaint.has(r.rid) && r.key === e.k) setF(r, e); });
    fe.forEach(e => { if (e._done) return; const p = abs(e); const r = SB().regionAt(arr, p.x, p.y, Math.max(1, maxDim * 0.01)); if (r && !c.facePaint.has(r.rid)) setF(r, e); });
    fe.forEach(e => {
      if (e._done) return; let best = null, bd = 0.25;
      arr.regions.forEach(r => { if (c.facePaint.has(r.rid) || r.key !== e.k) return; const d = Math.hypot((r.sample.x - B.x0) / B.w - e.nx, (r.sample.y - B.y0) / B.h - e.ny); if (d < bd) { bd = d; best = r; } });
      if (best) setF(best, e);
    });
    fe.forEach(e => { delete e._done; });
    const ee = (lp.edges || []); const setE = (ch, e) => { c.edgePaint.set(ch.idx, e.stroke); c.edgeEntry.set(ch.idx, e); e._done = true; };
    const tol = Math.max(1.5, maxDim * 0.01);
    ee.forEach(e => { e._done = false; });
    ee.forEach(e => { const p = abs(e); let best = null, bd = tol; c.chains.forEach(ch => { if (c.edgePaint.has(ch.idx) || ch.key !== e.k) return; if (p.x < ch.bbox.x0 - tol || p.x > ch.bbox.x1 + tol || p.y < ch.bbox.y0 - tol || p.y > ch.bbox.y1 + tol) return; const d = distToPolyline(ch.pts, p.x, p.y); if (d < bd) { bd = d; best = ch; } }); if (best) setE(best, e); });
    ee.forEach(e => { if (e._done) return; const p = abs(e); let best = null, bd = tol; c.chains.forEach(ch => { if (c.edgePaint.has(ch.idx)) return; if (p.x < ch.bbox.x0 - tol || p.x > ch.bbox.x1 + tol || p.y < ch.bbox.y0 - tol || p.y > ch.bbox.y1 + tol) return; const d = distToPolyline(ch.pts, p.x, p.y); if (d < bd) { bd = d; best = ch; } }); if (best) setE(best, e); });
    ee.forEach(e => { if (e._done) return; let best = null, bd = 0.25; c.chains.forEach(ch => { if (c.edgePaint.has(ch.idx) || ch.key !== e.k) return; const d = Math.hypot((ch.mid.x - B.x0) / B.w - e.nx, (ch.mid.y - B.y0) / B.h - e.ny); if (d < bd) { bd = d; best = ch; } }); if (best) setE(best, e); });
    ee.forEach(e => { delete e._done; });
  }
  const faceFill = (c, r) => c.facePaint.has(r.rid) ? c.facePaint.get(r.rid) : artFill(c, r);
  const edgeStroke = (c, ch) => c.edgePaint.has(ch.idx) ? c.edgePaint.get(ch.idx) : artStroke(c, ch);

  /* write paint */
  function setFacePaint(c, r, fill) {
    const grp = grpOf(c.gid); const lp = grp.livePaint; lp.faces = lp.faces || [];
    const old = c.faceEntry.get(r.rid); if (old) lp.faces = lp.faces.filter(e => e !== old);
    const B = c.bbox; lp.faces.push({ k: r.key, nx: (r.sample.x - B.x0) / B.w, ny: (r.sample.y - B.y0) / B.h, fill: clone(fill) });
    resolvePaint(c, grp); c.renderKey = ''; P().markDirty();
  }
  function setEdgePaint(c, ch, stroke) {
    const grp = grpOf(c.gid); const lp = grp.livePaint; lp.edges = lp.edges || [];
    const old = c.edgeEntry.get(ch.idx); if (old) lp.edges = lp.edges.filter(e => e !== old);
    const B = c.bbox; lp.edges.push({ k: ch.key, nx: (ch.mid.x - B.x0) / B.w, ny: (ch.mid.y - B.y0) / B.h, stroke: clone(stroke) });
    resolvePaint(c, grp); c.renderKey = ''; P().markDirty();
  }
  function pruneOrphans(c) {
    const grp = grpOf(c.gid); if (!grp || !c.arr) return; const lp = grp.livePaint;
    const keepF = new Set(c.faceEntry.values()), keepE = new Set(c.edgeEntry.values());
    lp.faces = (lp.faces || []).filter(e => keepF.has(e)); lp.edges = (lp.edges || []).filter(e => keepE.has(e));
  }

  /* ================================================================
     region shapes & rendering (called from the engine composite pass)
     ================================================================ */
  function faceShape(c, r) {
    let sh = c.faceShapes.get(r.rid);
    if (!sh) {
      try { sh = SB().facesToShape(c.arr, r.faces, { fill: '#000', stroke: 'none', strokeWidth: 0 }); } catch (e) { sh = null; }
      if (!sh) { const f = c.arr.faces[r.face]; sh = { kind: 'path', closed: true, anchors: f.pts.map(p => ({ x: p.x, y: p.y })), fill: '#000', stroke: 'none', strokeWidth: 0 }; if (f.holes) sh.subs = f.holes.map(hc => hc.pts.map(p => ({ x: p.x, y: p.y }))); }
      c.faceShapes.set(r.rid, sh);
    }
    return sh;
  }
  function chainShape(ch, st) {
    return { kind: 'path', closed: ch.closed, anchors: ch.anchors, fill: 'none', stroke: st.color, strokeWidth: st.width, dash: st.dash && st.dash.length ? st.dash : null };
  }
  function renderGroup(g, gid, layers, drawLayer) {
    const c = ensure(gid);
    const grp = grpOf(gid);
    if (!c || !c.arr || !c.arr.faces.length) { layers.forEach(l => drawLayer(g, l)); return; }
    /* non-vector members (text, images…) are drawn as usual underneath */
    layers.forEach(l => { if (!isVec(l)) drawLayer(g, l); });
    const d = doc(); const key = c.sig + '§' + c.paintSig + '§' + d.width + 'x' + d.height;
    if (!c.canvas || c.canvas.width !== d.width || c.canvas.height !== d.height) { c.canvas = P().makeCanvas(d.width, d.height); c.renderKey = ''; }
    if (c.renderKey !== key) {
      const cg = P().ctx2d(c.canvas); P().clearCtx(cg);
      drawPaint(cg, c);
      c.renderKey = key;
    }
    g.drawImage(c.canvas, 0, 0);
  }
  function drawPaint(g, c) {
    const arr = c.arr;
    /* faces: larger first so nested islands paint on top */
    const regs = arr.regions.slice().sort((a, b) => b.area - a.area);
    regs.forEach(r => {
      const fill = faceFill(c, r); if (fill == null || fill === 'none') return;
      const sh = faceShape(c, r); sh.fill = fill;
      P().drawShape(g, sh);
      /* hide anti-aliasing seams between neighbouring faces */
      if (typeof fill === 'string') { g.save(); g.strokeStyle = fill; g.lineWidth = 0.8; g.lineJoin = 'round'; g.stroke(P().shapePath(sh)); g.restore(); }
    });
    c.chains.forEach(ch => {
      const st = edgeStroke(c, ch); if (!st || !st.color || st.color === 'none' || !(st.width > 0)) return;
      P().drawShape(g, chainShape(ch, st), st.opacity ?? 1);
    });
  }

  /* ================================================================
     make / release / expand / merge
     ================================================================ */
  let seq = 0;
  function makeGroup(layers, opts = {}) {
    const d = doc(); if (!d) return null;
    const ls = layers.filter(l => isVec(l) && !l.locked);
    if (!ls.length) { if (!opts.quiet) toast('Select one or more vector paths to make a Live Paint group', 'err'); return null; }
    /* merging into an existing live paint group */
    const existing = [...new Set(ls.map(l => l.groupId).filter(g => g && grpOf(g) && grpOf(g).livePaint))];
    let gid, grp;
    if (existing.length === 1) { gid = existing[0]; grp = grpOf(gid); }
    else {
      gid = 'lp' + Math.random().toString(36).slice(2, 8); seq++;
      const n = lpGroups().length + 1;
      d.groups = d.groups || {};
      grp = d.groups[gid] = { id: gid, name: 'Live Paint Group' + (n > 1 ? ' ' + n : ''), visible: true, opacity: 1, livePaint: { faces: [], edges: [], gap: clone(toolGap()), n } };
    }
    /* members become contiguous at the position of the top-most member (engine groups are contiguous runs) */
    const ids = new Set(ls.map(l => l.id)); members(gid).forEach(l => ids.add(l.id));
    const all = d.layers.filter(l => ids.has(l.id)); const topIdx = Math.max(...all.map(l => d.layers.indexOf(l)));
    const rest = d.layers.filter(l => !ids.has(l.id));
    let insertAt = 0; for (let i = 0; i <= topIdx && i < d.layers.length; i++) if (!ids.has(d.layers[i].id)) insertAt++;
    all.forEach(l => { l.groupId = gid; P().invalidateLayer(l); });
    d.layers = [...rest.slice(0, insertAt), ...all, ...rest.slice(insertAt)];
    St.cache.delete(gid); St.lastGid = gid;
    const c = ensure(gid, true);
    if (!opts.silent) {
      const nR = c && c.arr ? c.arr.regions.length : 0;
      if (!opts.noHistory) P().History.pushFull(existing.length === 1 ? 'Merge Live Paint' : 'Make Live Paint');
      if (S() && S().setSel) S().setSel(all.map(l => l.id), all[all.length - 1].id);
      P().Bus.emit('layers'); P().Bus.emit('props'); P().markDirty();
      if (!opts.quiet) toast(`${grp.name}: ${all.length} path${all.length > 1 ? 's' : ''}, ${nR} region${nR === 1 ? '' : 's'}, ${c ? c.chains.length : 0} edges`);
    }
    return gid;
  }
  function targetGroups() {
    const sel = S() && S().selLayers ? S().selLayers({ locked: true }) : [];
    const g = [...new Set(sel.map(l => l.groupId).filter(x => x && grpOf(x) && grpOf(x).livePaint))];
    if (g.length) return g;
    return St.lastGid && grpOf(St.lastGid) && grpOf(St.lastGid).livePaint ? [St.lastGid] : [];
  }
  function release(gids) {
    const d = doc(); if (!d) return false;
    gids = gids || targetGroups(); if (!gids.length) { toast('Select a Live Paint group first', 'err'); return false; }
    gids.forEach(gid => { const grp = grpOf(gid); if (!grp) return; delete grp.livePaint; grp.name = grp.name.replace(/^Live Paint Group/, 'Group').replace(/^Live Paint/, 'Group'); members(gid).forEach(l => P().invalidateLayer(l)); St.cache.delete(gid); });
    St.sel = []; St.hover = null;
    P().History.pushFull('Release Live Paint'); P().Bus.emit('layers'); P().Bus.emit('props'); P().markDirty();
    toast('Live Paint released — original paths restored');
    return true;
  }
  function expand(gids) {
    const d = doc(); if (!d) return false;
    gids = gids || targetGroups(); if (!gids.length) { toast('Select a Live Paint group first', 'err'); return false; }
    let made = 0; const newIds = [];
    gids.forEach(gid => {
      const c = ensure(gid, true); const grp = grpOf(gid); if (!grp) return;
      const ms = members(gid); const idx = Math.min(...ms.map(l => d.layers.indexOf(l)));
      const ngid = 'g' + Math.random().toString(36).slice(2, 8);
      d.groups[ngid] = { id: ngid, name: (grp.name || 'Live Paint') + ' (expanded)', visible: grp.visible !== false, opacity: grp.opacity ?? 1 };
      const out = [];
      if (c && c.arr) {
        c.arr.regions.slice().sort((a, b) => b.area - a.area).forEach((r, i) => {
          const fill = faceFill(c, r); if (fill == null || fill === 'none') return;
          const sh = clone(faceShape(c, r)); sh.fill = clone(fill); sh.stroke = 'none'; sh.strokeWidth = 0;
          const nl = P().createLayer({ type: 'vector', name: 'Face ' + (i + 1), shape: sh }); nl.groupId = ngid; out.push(nl);
        });
        c.chains.forEach((ch, i) => {
          const st = edgeStroke(c, ch); if (!st || !st.color || st.color === 'none' || !(st.width > 0)) return;
          const sh = chainShape(ch, st); sh.anchors = clone(sh.anchors); sh.opacity = st.opacity;
          const nl = P().createLayer({ type: 'vector', name: 'Edge ' + (i + 1), shape: sh }); nl.groupId = ngid; if (st.opacity != null && st.opacity < 1) nl.opacity = st.opacity; out.push(nl);
        });
      }
      ms.filter(l => !isVec(l)).forEach(l => { l.groupId = ngid; out.unshift(l); });
      const ids = new Set(ms.map(l => l.id));
      d.layers = d.layers.filter(l => !ids.has(l.id) || !isVec(l));
      d.layers = d.layers.filter(l => !out.includes(l));
      d.layers.splice(Math.min(idx, d.layers.length), 0, ...out);
      delete d.groups[gid]; St.cache.delete(gid); made += out.length; out.forEach(l => newIds.push(l.id));
    });
    St.sel = []; St.hover = null;
    d.layers.forEach(l => P().invalidateLayer(l));
    if (newIds.length) { d.active = Math.max(0, P().layerIndex(newIds[newIds.length - 1])); if (S() && S().setSel) S().setSel(newIds, newIds[newIds.length - 1]); }
    P().History.pushFull('Expand Live Paint'); P().Bus.emit('layers'); P().Bus.emit('props'); P().markDirty();
    toast(`Live Paint expanded into ${made} editable path${made === 1 ? '' : 's'}`);
    return true;
  }
  /* turn gap-detection bridges into real paths */
  function closeGaps(gids, size) {
    const d = doc(); if (!d) return false;
    gids = gids || targetGroups(); if (!gids.length) { toast('Select a Live Paint group first', 'err'); return false; }
    let n = 0;
    gids.forEach(gid => {
      let c;
      if (size > 0) { /* analyse with the requested gap size regardless of the group's own setting */
        const ms = geomMembers(gid); if (!ms.length) return;
        try { const arr = SB().build(ms.map((l, idx) => ({ shape: l.shape, idx })), { gapDetect: true, gapSize: size }); c = { arr }; } catch (e) { return; }
      } else c = ensure(gid, true);
      if (!c || !c.arr) return;
      const seen = new Set(); const ms = members(gid); const at = Math.max(...ms.map(l => d.layers.indexOf(l))) + 1;
      const add = [];
      c.arr.H.forEach(h => { if (!h.fwd || !h.e.src || !h.e.src.bridge || seen.has(h.e)) return; seen.add(h.e); const A = c.arr.verts[h.v], B = c.arr.verts[h.w]; if (Math.hypot(B.x - A.x, B.y - A.y) < 1e-6) return; const nl = P().createLayer({ type: 'vector', name: 'Gap ' + (++n), shape: { kind: 'line', x1: A.x, y1: A.y, x2: B.x, y2: B.y, fill: 'none', stroke: 'none', strokeWidth: 0, _lpGap: true } }); nl.groupId = gid; add.push(nl); });
      d.layers.splice(at, 0, ...add); St.cache.delete(gid);
    });
    if (!n) { toast(size > 0 ? `No gaps up to ${size} px found — the paths already meet` : 'No gaps to close (enable gap detection, or the paths already meet)'); return false; }
    P().History.pushFull('Close Live Paint Gaps'); P().Bus.emit('layers'); P().markDirty();
    toast(`${n} gap${n === 1 ? '' : 's'} closed with invisible paths`);
    return true;
  }
  function applyGapToGroups() {
    const g = toolGap(); const key = g.mode + ':' + g.size;
    if (key === St.gapKey) return; St.gapKey = key;
    const gids = targetGroups(); if (!gids.length) return;
    let changed = false;
    gids.forEach(gid => { const grp = grpOf(gid); const cur = grp.livePaint.gap || {}; if (cur.mode === g.mode && (+cur.size || 0) === (+g.size || 0)) return; grp.livePaint.gap = clone(g); St.cache.delete(gid); changed = true; });
    if (changed) { P().History.pushFull('Live Paint Gap Options'); P().markDirty(); P().requestRender(); }
  }

  /* ================================================================
     current paint (fill / stroke to apply)
     ================================================================ */
  function swatch() { try { if (window.IllustratorUI && IllustratorUI.paint) return IllustratorUI.paint(); } catch (e) { } const C = P().Colors; return { fill: C.fg, stroke: C.bg, width: 0 }; }
  function currentFill() {
    const o = ts(); const m = o.fillMode || 'Swatch';
    if (m === 'None') return null;
    if (m === 'Colour') return o.fill || '#1473e6';
    if (m === 'Gradient') return (o.fillGrad && typeof o.fillGrad === 'object') ? clone(o.fillGrad) : (V() ? V().defaultGradient(P().Colors.fg, P().Colors.bg) : P().Colors.fg);
    if (m === 'Pattern') return { type: 'pattern', preset: o.patternPreset || 'checker', color: P().Colors.fg, color2: P().Colors.bg };
    const f = swatch().fill; return f == null ? P().Colors.fg : (f === 'none' ? null : clone(f));
  }
  function dashFor(style, w) {
    w = Math.max(1, w || 1);
    if (style === 'Dashed') return [w * 4, w * 2];
    if (style === 'Dotted') return [Math.max(0.1, w * 0.01), w * 2];
    if (style === 'Dash-dot') return [w * 4, w * 2, w, w * 2];
    return null;
  }
  function currentStroke() {
    const o = ts(); const m = o.strokeMode || 'Swatch';
    if (m === 'None') return null;
    let color = m === 'Colour' ? (o.stroke || '#000000') : (swatch().stroke || P().Colors.bg);
    if (!color || color === 'none') return null;
    if (typeof color === 'object') color = color.color || '#000';
    const width = +o.strokeWidth || 1;
    return { color, width, dash: dashFor(o.strokeStyle || 'Solid', width), opacity: Math.max(0, Math.min(1, (o.strokeOpacity ?? 100) / 100)) };
  }

  /* ================================================================
     hit testing
     ================================================================ */
  function orderedGroups() {
    const d = doc(); const order = new Map(); d.layers.forEach((l, i) => { if (l.groupId) order.set(l.groupId, i); });
    return lpGroups().sort((a, b) => (order.get(b) || 0) - (order.get(a) || 0));
  }
  function edgeAt(c, x, y, tol) {
    let best = null, bd = tol;
    c.chains.forEach(ch => {
      const st = edgeStroke(c, ch); const pad = Math.max(tol, st && st.width ? st.width / 2 + 1 : 0);
      if (x < ch.bbox.x0 - pad || x > ch.bbox.x1 + pad || y < ch.bbox.y0 - pad || y > ch.bbox.y1 + pad) return;
      const d = distToPolyline(ch.pts, x, y); const lim = Math.max(tol, st && st.width ? st.width / 2 + 1 : 0);
      if (d < lim && d < bd + (lim - tol)) { bd = d; best = ch; }
    });
    return best;
  }
  /* kinds: {faces:bool, edges:bool} */
  function hitAt(x, y, kinds) {
    const z = zoomOf(); const tol = 5 / z;
    for (const gid of orderedGroups()) {
      const c = ensure(gid); if (!c || !c.arr) continue;
      if (kinds.edges) { const ch = edgeAt(c, x, y, tol); if (ch) return { gid, c, kind: 'edge', chain: ch }; }
      if (kinds.faces) { const r = SB().regionAt(c.arr, x, y, kinds.edges ? 0 : undefined); if (r) return { gid, c, kind: 'face', region: r }; }
    }
    return null;
  }
  function kindsFor(e, forSelect) {
    const o = ts(); let faces = o.paintFills !== false, edges = !!o.paintStrokes;
    if (forSelect) return { faces: true, edges: true };
    if (e && e.shiftKey) { const t = faces; faces = edges; edges = t; if (!faces && !edges) faces = true; }
    if (!faces && !edges) faces = true;
    return { faces, edges };
  }

  /* make a group on the fly: selection → else the shape under the pointer + everything overlapping it */
  function autoMake(x, y) {
    const sel = S() && S().selLayers ? S().selLayers().filter(isVec) : [];
    const inLP = l => l.groupId && grpOf(l.groupId) && grpOf(l.groupId).livePaint;
    if (sel.length && sel.some(l => !inLP(l))) return makeGroup(sel, { quiet: false });
    if (sel.length) return null; /* only live paint members selected and nothing under the pointer */
    const l = T().internals && T().internals.pickLayerAt ? T().internals.pickLayerAt(x, y) : null;
    const d = doc();
    let base = l && isVec(l) && !l.locked ? l : null;
    if (!base) { for (let i = d.layers.length - 1; i >= 0; i--) { const L = d.layers[i]; if (isVec(L) && L.visible !== false && !L.locked && P().hitShape && P().hitShape(L.shape, x, y)) { base = L; break; } } }
    if (!base) return null;
    const bb = P().shapeBounds(base.shape);
    const ov = d.layers.filter(L => isVec(L) && L.visible !== false && !L.locked && !L.groupId && (L === base || (() => { const b = P().shapeBounds(L.shape); return b.x < bb.x + bb.w && b.x + b.w > bb.x && b.y < bb.y + bb.h && b.y + b.h > bb.y; })()));
    return makeGroup(ov.length ? ov : [base]);
  }

  /* ================================================================
     Live Paint Bucket handler
     ================================================================ */
  function applyHit(hit) {
    const id = hit.kind === 'face' ? 'f' + hit.gid + ':' + hit.region.rid : 'e' + hit.gid + ':' + hit.chain.idx;
    if (St.painted.has(id)) return; St.painted.add(id);
    if (hit.kind === 'face') setFacePaint(hit.c, hit.region, currentFill());
    else setEdgePaint(hit.c, hit.chain, currentStroke());
    St.changed = true; St.lastGid = hit.gid;
  }
  function eyedrop(hit) {
    if (hit.kind === 'face') {
      const f = faceFill(hit.c, hit.region);
      const o = ts();
      if (f == null || f === 'none') { o.fillMode = 'None'; }
      else if (typeof f === 'string') { o.fillMode = 'Swatch'; P().setFg(f); }
      else if (f.type === 'pattern') { o.fillMode = 'Pattern'; o.patternPreset = f.preset || 'checker'; }
      else { o.fillMode = 'Gradient'; o.fillGrad = clone(f); }
      T().saveTS(); P().Bus.emit('props'); toast('Fill sampled from region');
    } else {
      const st = edgeStroke(hit.c, hit.chain); const o = ts();
      if (!st) { o.strokeMode = 'None'; }
      else { o.strokeMode = 'Swatch'; P().setBg(st.color); o.strokeWidth = st.width; o.strokeOpacity = Math.round((st.opacity ?? 1) * 100); o.strokeStyle = !st.dash ? 'Solid' : st.dash.length === 4 ? 'Dash-dot' : st.dash[0] < 0.5 ? 'Dotted' : 'Dashed'; }
      T().saveTS(); P().Bus.emit('props'); toast('Stroke sampled from edge');
    }
  }
  const bucket = {
    hover: true,
    down(pt, e) {
      const d = doc(); if (!d) { toast('Open or create a document first', 'err'); return; }
      St.touch = !!(e && e.pointerType === 'touch');
      const kinds = kindsFor(e);
      let hit = hitAt(pt.x, pt.y, kinds);
      if (!hit && !(e && e.altKey)) {
        const gid = autoMake(pt.x, pt.y);
        if (!gid) { toast(lpGroups().length ? 'No Live Paint region under the pointer — click inside a face (highlighted while you hover)' : 'Select vector paths (or click a shape) to create a Live Paint group', 'err'); return; }
        hit = hitAt(pt.x, pt.y, kinds);
        if (!hit) { toast('Live Paint group created — click inside a region to paint it'); P().requestRender(); return; }
      }
      if (!hit) { toast('Nothing to sample here', 'err'); return; }
      if (e && e.altKey) { eyedrop(hit); return; }
      St.dragging = true; St.dragGid = hit.gid; St.painted = new Set(); St.changed = false; St.kinds = kinds;
      applyHit(hit); St.hover = hit; St.pt = { x: pt.x, y: pt.y };
      P().requestRender();
    },
    move(pt, e) {
      St.pt = { x: pt.x, y: pt.y }; if (e && e.pointerType) St.touch = e.pointerType === 'touch';
      if (St.dragging) {
        const kinds = St.kinds; const last = St.last || pt; const L = Math.hypot(pt.x - last.x, pt.y - last.y); const step = Math.max(1, 3 / zoomOf()); const n = Math.max(1, Math.ceil(L / step));
        for (let i = 1; i <= n; i++) { const x = last.x + (pt.x - last.x) * i / n, y = last.y + (pt.y - last.y) * i / n; const h = hitAt(x, y, kinds); if (h && h.gid === St.dragGid) applyHit(h); }
        St.last = { x: pt.x, y: pt.y };
        St.hover = hitAt(pt.x, pt.y, kinds);
      } else St.hover = hitAt(pt.x, pt.y, kindsFor(e));
      P().requestRender();
    },
    up() {
      if (!St.dragging) return;
      St.dragging = false; St.last = null;
      if (St.changed) { const c = St.cache.get(St.dragGid); if (c) pruneOrphans(c); P().History.pushFull('Live Paint Bucket'); P().Bus.emit('props'); P().markDirty(); }
      St.changed = false; P().requestRender();
    },
    key(e) {
      if (e.key === 'Escape' && St.dragging) { St.dragging = false; if (St.changed) { P().History.pushFull('Live Paint Bucket'); St.changed = false; } P().requestRender(); return true; }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ts().swatchPreview !== false && (ts().fillMode || 'Swatch') === 'Swatch') {
        const list = swatchList(); if (!list.length) return false;
        St.swatchIdx = (St.swatchIdx + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
        P().setFg(list[St.swatchIdx]); P().requestRender(); return true;
      }
      return false;
    },
    cancel() { St.dragging = false; St.last = null; },
    overlay(g) { drawOverlay(g, 'livepaint'); }
  };
  function swatchList() { if (!St.swatches) { St.swatches = (P().Colors.recent || []).slice(0, 12); St.swatchIdx = Math.max(0, St.swatches.indexOf(P().Colors.fg)); } return St.swatches; }

  /* ================================================================
     Live Paint Selection handler (Shift+L)
     ================================================================ */
  const selKey = s => s.kind + ':' + s.gid + ':' + (s.kind === 'face' ? s.region.rid : s.chain.idx);
  function selectionItems() {
    /* re-resolve selection against the current arrangement (geometry may have changed) */
    return St.sel.map(s => { const c = ensure(s.gid); if (!c || !c.arr) return null; if (s.kind === 'face') { const r = c.arr.regions[s.rid]; return r ? { gid: s.gid, c, kind: 'face', region: r } : null; } const ch = c.chains[s.cidx]; return ch ? { gid: s.gid, c, kind: 'edge', chain: ch } : null; }).filter(Boolean);
  }
  const toSel = h => ({ gid: h.gid, kind: h.kind, rid: h.region ? h.region.rid : undefined, cidx: h.chain ? h.chain.idx : undefined, key: selKey(h) });
  function applyToSelection(what, value, label) {
    const items = selectionItems(); if (!items.length) { toast('Select faces or edges with the Live Paint Selection tool first', 'err'); return false; }
    let n = 0;
    items.forEach(it => { if (what === 'fill' && it.kind === 'face') { setFacePaint(it.c, it.region, value); n++; } if (what === 'stroke' && it.kind === 'edge') { setEdgePaint(it.c, it.chain, value); n++; } });
    if (!n) { toast(what === 'fill' ? 'No faces selected' : 'No edges selected', 'err'); return false; }
    P().History.pushFull(label || 'Live Paint ' + what); P().Bus.emit('props'); P().markDirty(); P().requestRender();
    return true;
  }
  const lpSelect = {
    hover: true,
    down(pt, e) {
      const d = doc(); if (!d) return;
      const hit = hitAt(pt.x, pt.y, { faces: true, edges: true });
      St.mq = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y, moved: false, add: !!(e && e.shiftKey), hit };
      if (hit && hit.kind === 'face' && e && e.altKey) { eyedrop(hit); St.mq = null; return; }
    },
    move(pt, e) {
      St.pt = { x: pt.x, y: pt.y };
      if (St.mq) { St.mq.x1 = pt.x; St.mq.y1 = pt.y; if (Math.hypot(pt.x - St.mq.x0, pt.y - St.mq.y0) > 3 / zoomOf()) St.mq.moved = true; }
      else St.hover = hitAt(pt.x, pt.y, { faces: true, edges: true });
      P().requestRender();
    },
    up(pt, e) {
      const mq = St.mq; St.mq = null; if (!mq) return;
      if (!mq.add) St.sel = [];
      if (mq.moved) {
        const x0 = Math.min(mq.x0, mq.x1), x1 = Math.max(mq.x0, mq.x1), y0 = Math.min(mq.y0, mq.y1), y1 = Math.max(mq.y0, mq.y1);
        orderedGroups().forEach(gid => { const c = ensure(gid); if (!c || !c.arr) return; c.arr.regions.forEach(r => { if (r.sample.x >= x0 && r.sample.x <= x1 && r.sample.y >= y0 && r.sample.y <= y1) toggle({ gid, c, kind: 'face', region: r }, true); }); c.chains.forEach(ch => { if (ch.mid.x >= x0 && ch.mid.x <= x1 && ch.mid.y >= y0 && ch.mid.y <= y1) toggle({ gid, c, kind: 'edge', chain: ch }, true); }); });
      } else if (mq.hit) toggle(mq.hit, !mq.add);
      else if (!mq.add) St.sel = [];
      P().Bus.emit('props'); P().requestRender();
      const nf = St.sel.filter(s => s.kind === 'face').length, ne = St.sel.length - nf;
      if (St.sel.length) U() && U().updateStatus && U().updateStatus(`Live Paint: ${nf} face${nf === 1 ? '' : 's'}, ${ne} edge${ne === 1 ? '' : 's'} selected`);
    },
    key(e) {
      if ((e.key === 'Delete' || e.key === 'Backspace') && St.sel.length) {
        const items = selectionItems(); items.forEach(it => { if (it.kind === 'face') setFacePaint(it.c, it.region, null); else setEdgePaint(it.c, it.chain, null); });
        P().History.pushFull('Clear Live Paint'); P().markDirty(); P().requestRender(); toast('Paint removed from selection'); return true;
      }
      if (e.key === 'Escape') { St.sel = []; P().requestRender(); return true; }
      return false;
    },
    cancel() { St.mq = null; },
    overlay(g) { drawOverlay(g, 'liveselect'); }
  };
  function toggle(hit, force) { const k = selKey(hit); const i = St.sel.findIndex(s => s.key === k); if (i >= 0 && !force) St.sel.splice(i, 1); else if (i < 0) St.sel.push(toSel(hit)); }

  /* ================================================================
     overlay (hover highlight, selection, cursor swatches)
     ================================================================ */
  function facePath(g, c, r) {
    g.beginPath();
    r.faces.forEach(fi => { const f = c.arr.faces[fi]; if (f.sliver && r.faces.length > 1) return; f.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.closePath(); (f.holes || []).forEach(hc => { hc.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.closePath(); }); });
  }
  function chainPath(g, ch) { g.beginPath(); ch.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); if (ch.closed) g.closePath(); }
  function drawOverlay(g, tool) {
    const o = ts(); const z = zoomOf(); const col = o.highlightColor || '#ff3b30'; const hw = (+o.highlightWidth || 3) / z;
    g.save();
    if (tool === 'liveselect') {
      selectionItems().forEach(it => {
        if (it.kind === 'face') { facePath(g, it.c, it.region); g.fillStyle = hexA(col, .22); g.fill('evenodd'); g.lineWidth = Math.max(1, hw * .6); g.strokeStyle = col; g.stroke(); }
        else { chainPath(g, it.chain); g.lineWidth = hw + 2 / z; g.strokeStyle = col; g.lineCap = 'round'; g.stroke(); }
      });
      if (St.mq && St.mq.moved) { g.setLineDash([4 / z, 3 / z]); g.strokeStyle = col; g.lineWidth = 1 / z; g.strokeRect(Math.min(St.mq.x0, St.mq.x1), Math.min(St.mq.y0, St.mq.y1), Math.abs(St.mq.x1 - St.mq.x0), Math.abs(St.mq.y1 - St.mq.y0)); g.setLineDash([]); }
    }
    const h = St.hover;
    if (h && o.highlight !== false && (h.c === St.cache.get(h.gid))) {
      if (h.kind === 'face' && h.c.arr && h.c.arr.regions[h.region.rid] === h.region) { facePath(g, h.c, h.region); g.fillStyle = hexA(col, .12); g.fill('evenodd'); g.lineWidth = hw; g.lineJoin = 'round'; g.strokeStyle = col; g.stroke(); }
      else if (h.kind === 'edge' && h.c.chains[h.chain.idx] === h.chain) { chainPath(g, h.chain); g.lineWidth = hw + 1.5 / z; g.lineCap = 'round'; g.strokeStyle = col; g.stroke(); }
    }
    /* hint bubble next to the pointer (“Click to fill this region”) */
    if (h && St.pt && !St.dragging && !St.touch && o.hints !== false && (tool === 'livepaint' || tool === 'liveselect')) {
      const txt = tool === 'liveselect' ? (h.kind === 'face' ? 'Click to select this region' : 'Click to select this edge') : (h.kind === 'face' ? 'Click to fill this region' : 'Click to paint this edge');
      const fs = 12 / z, padX = 10 / z, padY = 7 / z; g.font = `600 ${fs}px system-ui, Segoe UI, Roboto, sans-serif`;
      const w = g.measureText(txt).width + padX * 2, hh = fs + padY * 2, r = 6 / z;
      const d = doc(); let bx = St.pt.x + 26 / z, by = St.pt.y - hh - 14 / z; let flip = false;
      if (d && bx + w > d.width + 40 / z) { bx = St.pt.x - w - 26 / z; flip = true; } if (by < -20 / z) by = St.pt.y + 18 / z;
      g.beginPath(); g.moveTo(bx + r, by); g.lineTo(bx + w - r, by); g.quadraticCurveTo(bx + w, by, bx + w, by + r); g.lineTo(bx + w, by + hh - r); g.quadraticCurveTo(bx + w, by + hh, bx + w - r, by + hh); g.lineTo(bx + r, by + hh); g.quadraticCurveTo(bx, by + hh, bx, by + hh - r); g.lineTo(bx, by + r); g.quadraticCurveTo(bx, by, bx + r, by); g.closePath();
      g.fillStyle = '#1473e6'; g.fill();
      /* tail pointing at the cursor */
      g.beginPath(); if (!flip) { g.moveTo(bx + 2 / z, by + hh - 2 / z); g.lineTo(bx + 14 / z, by + hh); g.lineTo(St.pt.x + 12 / z, St.pt.y - 4 / z); } else { g.moveTo(bx + w - 2 / z, by + hh - 2 / z); g.lineTo(bx + w - 14 / z, by + hh); g.lineTo(St.pt.x - 12 / z, St.pt.y - 4 / z); } g.closePath(); g.fill();
      g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(txt, bx + padX, by + hh / 2 + 0.5 / z);
    }
    /* cursor swatch preview: previous / current / next recent colours */
    if (tool === 'livepaint' && St.pt && !St.touch && o.swatchPreview !== false && (o.fillMode || 'Swatch') === 'Swatch') {
      const list = swatchList(); if (list.length) {
        const i = St.swatchIdx % list.length; const s = 9 / z, gap = 2 / z; const x = St.pt.x + 16 / z, y = St.pt.y + 16 / z;
        [list[(i - 1 + list.length) % list.length], P().Colors.fg, list[(i + 1) % list.length]].forEach((cc, k) => {
          const big = k === 1; const sz = big ? s * 1.4 : s; const yy = big ? y - s * .2 : y;
          g.fillStyle = cc; g.fillRect(x + k * (s + gap) + (big ? -s * .2 : 0), yy, sz, sz); g.lineWidth = 1 / z; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeRect(x + k * (s + gap) + (big ? -s * .2 : 0), yy, sz, sz); g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeRect(x + k * (s + gap) + (big ? -s * .2 : 0) - 1 / z, yy - 1 / z, sz + 2 / z, sz + 2 / z);
        });
      }
    }
    g.restore();
  }

  /* ================================================================
     floating “Live Paint” panel (Window › Live Paint / opens with the tool)
     ================================================================ */
  const Panel = {
    el: null, closedByUser: false,
    swatchCss(v) { if (v == null || v === 'none') return 'repeating-linear-gradient(45deg,#fff 0 4px,#eee 4px 8px),linear-gradient(135deg,transparent 46%,#e02020 46% 54%,transparent 54%)'; if (typeof v === 'string') return v; if (v.type === 'pattern') return 'repeating-conic-gradient(#888 0 25%,#ddd 0 50%) 0 0/8px 8px'; const st = (v.stops || []).map(x => `${x.color} ${Math.round((x.t ?? 0) * 100)}%`).join(','); return v.type === 'radial' ? `radial-gradient(circle,${st})` : `linear-gradient(90deg,${st})`; },
    build(host, floating) {
      const o = ts(); const g = toolGap();
      let body = host; if (!floating) { host.innerHTML = ''; body = document.createElement('div'); body.className = 'lp-dock'; host.appendChild(body); }
      body.innerHTML = `
        <label class="lp-row"><span>Gap Detection:</span><select class="lp-gap"><option>Off</option><option>Small</option><option>Medium</option><option>Large</option><option>Custom</option></select></label>
        <label class="lp-row"><span>Gap Tolerance:</span><span class="lp-num"><input class="lp-tol" type="number" min="0.5" max="40" step="0.5"><em>px</em></span></label>
        <div class="lp-stack"><button class="lp-btn on lp-close-s">Close Small Gaps</button><button class="lp-btn lp-close-m">Close Medium Gaps</button><button class="lp-btn lp-close-l">Close Large Gaps</button></div>
        <hr>
        <div class="lp-row"><span>Fill:</span><span class="lp-swwrap"><button class="lp-sw lp-fill" title="Pick the fill colour"></button><select class="lp-fillmode"><option>Swatch</option><option>Colour</option><option>Gradient</option><option>Pattern</option><option>None</option></select></span></div>
        <div class="lp-row"><span>Stroke:</span><span class="lp-swwrap"><button class="lp-sw lp-stroke" title="Pick the stroke colour"></button><select class="lp-strokemode"><option>Swatch</option><option>Colour</option><option>None</option></select><span class="lp-num"><input class="lp-sww" type="number" min="0.5" max="40" step="0.5" title="Stroke width"><em>px</em></span></span></div>
        <label class="lp-chk"><input type="checkbox" class="lp-hl"><span>Highlight Regions</span></label>
        <div class="lp-btns"><button class="lp-btn lp-create">Create</button><button class="lp-btn lp-edit">Edit</button><button class="lp-btn lp-release">Release</button></div>
        <button class="lp-btn wide lp-expand">Expand</button>`;
      const q = sel => body.querySelector(sel);
      q('.lp-gap').value = o.gapMode || 'Off'; q('.lp-tol').value = g.size || (GAP[o.gapMode] ?? 0) || 0;
      q('.lp-fillmode').value = o.fillMode || 'Swatch'; q('.lp-strokemode').value = o.strokeMode || 'Swatch'; q('.lp-sww').value = +o.strokeWidth || 1;
      q('.lp-hl').checked = o.highlight !== false;
      const f = currentFill(), st = currentStroke();
      q('.lp-fill').style.background = this.swatchCss(f); q('.lp-stroke').style.background = this.swatchCss(st ? st.color : null);
      const commit = () => { T().saveTS(); P().Bus.emit('props'); if (U().renderProps && T().active === 'livepaint') U().renderProps(); P().requestRender(); };
      q('.lp-gap').onchange = e => { o.gapMode = e.target.value; q('.lp-tol').value = toolGap().size || 0; commit(); };
      q('.lp-tol').onchange = e => { const v = Math.max(0.5, Math.min(40, +e.target.value || 0.5)); o.gapMode = 'Custom'; o.gapSize = v; q('.lp-gap').value = 'Custom'; e.target.value = v; commit(); };
      q('.lp-close-s').onclick = () => closeGaps(null, GAP.Small); q('.lp-close-m').onclick = () => closeGaps(null, GAP.Medium); q('.lp-close-l').onclick = () => closeGaps(null, GAP.Large);
      q('.lp-fill').onclick = () => { if ((o.fillMode || 'Swatch') !== 'Swatch') { o.fillMode = 'Swatch'; commit(); } U().openColorPicker('fg'); };
      q('.lp-stroke').onclick = () => { if (o.strokeMode === 'None') { o.strokeMode = 'Swatch'; commit(); } U().openColorPicker('bg'); };
      q('.lp-fillmode').onchange = e => { o.fillMode = e.target.value; commit(); };
      q('.lp-strokemode').onchange = e => { o.strokeMode = e.target.value; commit(); };
      q('.lp-sww').onchange = e => { o.strokeWidth = Math.max(0.5, +e.target.value || 1); commit(); };
      q('.lp-hl').onchange = e => { o.highlight = e.target.checked; commit(); };
      q('.lp-create').onclick = () => { const v = selVecs(); if (!v.length) return toast('Select the paths that should form the Live Paint group, then press Create', 'err'); makeGroup(v); };
      q('.lp-edit').onclick = () => { const gids = targetGroups(); if (!gids.length) return toast('Select a Live Paint group to edit', 'err'); const ms = gids.flatMap(members); if (S() && S().setSel) S().setSel(ms.map(l => l.id), ms[ms.length - 1].id); T().setActive('liveselect'); toast('Live Paint Selection: click faces or edges, then pick a colour — Shift+L / K switch tools'); };
      q('.lp-release').onclick = () => release(); q('.lp-expand').onclick = () => expand();
    },
    open(force) {
      if (!force && (this.closedByUser || window.innerWidth < 900)) return; /* phones / tablets use the tool options panel unless asked */
      if (force) this.closedByUser = false;
      if (this.el) { this.el.style.display = ''; this.refresh(); return; }
      const host = document.getElementById('workspace') || document.body;
      const el = this.el = document.createElement('div'); el.id = 'lp-panel'; el.className = 'lp-panel';
      el.innerHTML = `<header><span>Live Paint</span><span class="lp-hbtns"><button class="lp-dockbtn" title="Show in the dock panel">▢</button><button class="lp-x" title="Close">✕</button></span></header><div class="lp-body"></div>`;
      host.appendChild(el);
      this.build(el.querySelector('.lp-body'), true);
      el.querySelector('.lp-x').onclick = () => this.close(true);
      el.querySelector('.lp-dockbtn').onclick = () => { this.close(true); if (S() && S().showPanel) S().showPanel('livepaint'); };
      /* position: remembered, else top-right of the stage */
      let pos = null; try { pos = JSON.parse(localStorage.getItem('pas.lpPanel') || 'null'); } catch (e) { }
      const hr = host.getBoundingClientRect();
      const w = Math.min(330, hr.width - 16);
      el.style.width = w + 'px';
      const stg = document.getElementById('stage'); const sr = stg ? stg.getBoundingClientRect() : hr;
      const defLeft = Math.max(8, Math.min(hr.width - w - 8, sr.right - hr.left - w - 14)), defTop = Math.max(8, sr.top - hr.top + 10);
      const left = pos && pos.left != null ? Math.min(Math.max(0, pos.left), hr.width - 60) : defLeft, top = pos && pos.top != null ? Math.min(Math.max(0, pos.top), hr.height - 40) : defTop;
      el.style.left = left + 'px'; el.style.top = top + 'px';
      /* drag by the header */
      const hd = el.querySelector('header'); let drag = null;
      hd.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = { x: e.clientX - el.offsetLeft, y: e.clientY - el.offsetTop }; hd.setPointerCapture(e.pointerId); e.preventDefault(); });
      hd.addEventListener('pointermove', e => { if (!drag) return; const r = host.getBoundingClientRect(); el.style.left = Math.min(Math.max(0, e.clientX - drag.x), r.width - 60) + 'px'; el.style.top = Math.min(Math.max(0, e.clientY - drag.y), r.height - 40) + 'px'; });
      const end = () => { if (!drag) return; drag = null; try { localStorage.setItem('pas.lpPanel', JSON.stringify({ left: el.offsetLeft, top: el.offsetTop })); } catch (e) { } };
      hd.addEventListener('pointerup', end); hd.addEventListener('pointercancel', end);
    },
    close(byUser) { if (this.el) this.el.style.display = 'none'; if (byUser) this.closedByUser = true; },
    isOpen() { return !!this.el && this.el.style.display !== 'none'; },
    refresh() { if (!this.isOpen() || this._busy) return; this._busy = true; try { if (document.activeElement && this.el.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return; this.build(this.el.querySelector('.lp-body'), true); } finally { this._busy = false; } }
  };
  /* dockable version (Window › Live Paint) — registered before Studio.init() reads the list */
  (window.__studioPanels = window.__studioPanels || []).push(['livepaint', 'Live Paint', body => Panel.build(body, false), 'Object']);

  /* ================================================================
     tool registration
     ================================================================ */
  const selVecs = () => S() && S().selLayers ? S().selLayers().filter(isVec) : [];
  function init() {
    if (!T() || !T().internals) return;
    const defs = T().internals.defs, handlers = T().internals.handlers;
    const prev = defs.livepaint || {}, prevS = defs.liveselect || {};
    defs.livepaint = Object.assign({}, prev, {
      name: 'Live Paint Bucket Tool', key: 'K', icon: prev.icon || 'i-livepaint', grp: prev.grp || 'shape', cursor: false,
      hint: 'Click a face to fill it with the current Fill · drag to paint several · Shift paints edges (strokes) · Alt / Option samples a face · ← → cycle swatches · selected paths become a Live Paint group on first click.',
      props: [
        { k: 'paintFills', t: 'check', label: 'Paint fills (faces)', def: true },
        { k: 'paintStrokes', t: 'check', label: 'Paint strokes (edges)', def: false },
        { k: 'fillMode', t: 'seg', label: 'Fill', opts: ['Swatch', 'Colour', 'Gradient', 'Pattern', 'None'], def: 'Swatch' },
        { k: 'fill', t: 'color', label: 'Fill colour', def: '#1473e6', onlyIfVal: { k: 'fillMode', v: 'Colour' } },
        { k: 'fillGrad', t: 'gradient', label: 'Gradient', onlyIfVal: { k: 'fillMode', v: 'Gradient' } },
        { k: 'patternPreset', t: 'select', label: 'Pattern', opts: ['checker', 'dots', 'stripes', 'grid', 'noise'], def: 'checker', onlyIfVal: { k: 'fillMode', v: 'Pattern' } },
        { k: 'strokeMode', t: 'seg', label: 'Stroke', opts: ['Swatch', 'Colour', 'None'], def: 'Swatch' },
        { k: 'stroke', t: 'color', label: 'Stroke colour', def: '#000000', onlyIfVal: { k: 'strokeMode', v: 'Colour' } },
        { k: 'strokeWidth', t: 'range', label: 'Stroke width', min: 0.5, max: 40, step: 0.5, def: 1, unit: 'px' },
        { k: 'strokeStyle', t: 'select', label: 'Stroke style', opts: ['Solid', 'Dashed', 'Dotted', 'Dash-dot'], def: 'Solid' },
        { k: 'strokeOpacity', t: 'range', label: 'Stroke opacity', min: 0, max: 100, def: 100, unit: '%' },
        { k: 'gapMode', t: 'seg', label: 'Gap detection', opts: ['Off', 'Small', 'Medium', 'Large', 'Custom'], def: 'Off' },
        { k: 'gapSize', t: 'range', label: 'Custom gap', min: 0.5, max: 40, step: 0.5, def: 4, unit: 'px', onlyIfVal: { k: 'gapMode', v: 'Custom' } },
        { k: 'closegaps', t: 'btn', label: 'Gaps', btn: 'Close Gaps with Paths', fn: () => closeGaps() },
        { k: 'highlight', t: 'check', label: 'Highlight region under pointer', def: true },
        { k: 'highlightColor', t: 'color', label: 'Highlight colour', def: '#ff3b30' },
        { k: 'highlightWidth', t: 'range', label: 'Highlight width', min: 1, max: 8, def: 3, unit: 'px' },
        { k: 'swatchPreview', t: 'check', label: 'Cursor swatch preview', def: true },
        { k: 'hints', t: 'check', label: 'Show “Click to fill” hint', def: true },
        { k: 'panel', t: 'btn', label: 'Panel', btn: 'Live Paint Panel', fn: () => Panel.open(true) },
        { k: 'make', t: 'btn', label: 'Group', btn: 'Make Live Paint', fn: () => makeGroup(selVecs()) },
        { k: 'rel', t: 'btn', label: '', btn: 'Release', fn: () => release() },
        { k: 'exp', t: 'btn', label: '', btn: 'Expand', fn: () => expand() },
        { k: 'undo', t: 'btn', label: 'History', btn: 'Undo', fn: () => P().History.undo() },
        { k: 'redo', t: 'btn', label: '', btn: 'Redo', fn: () => P().History.redo() },
        { k: 'lpnote', t: 'note', label: 'Swatch = the Fill / Stroke squares in the toolbar (HEX, RGB, HSL or CMYK from the colour picker, swatches panel or eyedropper). Original paths stay editable; regions update as you move or reshape them.' }
      ]
    });
    defs.liveselect = Object.assign({}, prevS, {
      name: 'Live Paint Selection Tool', skey: 'Shift+L', icon: prevS.icon || 'i-liveselect', grp: prevS.grp || 'shape', cursor: false,
      hint: 'Click a face or edge of a Live Paint group to select it · Shift adds · drag a marquee · Delete removes its paint · changing the Fill / Stroke swatch recolours the selection.',
      props: [
        { k: 'apfill', t: 'btn', label: 'Selection', btn: 'Apply Fill', fn: () => applyToSelection('fill', currentFill(), 'Live Paint Fill') },
        { k: 'apstroke', t: 'btn', label: '', btn: 'Apply Stroke', fn: () => applyToSelection('stroke', currentStroke(), 'Live Paint Stroke') },
        { k: 'clear', t: 'btn', label: '', btn: 'Remove Paint', fn: () => { const items = selectionItems(); if (!items.length) return toast('Nothing selected', 'err'); items.forEach(it => it.kind === 'face' ? setFacePaint(it.c, it.region, null) : setEdgePaint(it.c, it.chain, null)); P().History.pushFull('Clear Live Paint'); P().markDirty(); P().requestRender(); } },
        { k: 'same', t: 'btn', label: 'Select', btn: 'Same Fill', fn: () => { const items = selectionItems().filter(i => i.kind === 'face'); if (!items.length) return toast('Select a face first', 'err'); const want = JSON.stringify(faceFill(items[0].c, items[0].region)); orderedGroups().forEach(gid => { const c = ensure(gid); if (!c || !c.arr) return; c.arr.regions.forEach(r => { if (JSON.stringify(faceFill(c, r)) === want) toggle({ gid, c, kind: 'face', region: r }, true); }); }); P().requestRender(); } },
        { k: 'allf', t: 'btn', label: '', btn: 'All Faces', fn: () => { St.sel = []; orderedGroups().forEach(gid => { const c = ensure(gid); if (!c || !c.arr) return; c.arr.regions.forEach(r => toggle({ gid, c, kind: 'face', region: r }, true)); }); P().requestRender(); } },
        { k: 'alle', t: 'btn', label: '', btn: 'All Edges', fn: () => { St.sel = []; orderedGroups().forEach(gid => { const c = ensure(gid); if (!c) return; c.chains.forEach(ch => toggle({ gid, c, kind: 'edge', chain: ch }, true)); }); P().requestRender(); } },
        { k: 'lsnote', t: 'note', label: 'Uses the Live Paint Bucket fill / stroke settings. Pick a colour in the toolbar while faces or edges are selected to recolour them instantly.' }
      ]
    });
    handlers.livepaint = bucket; handlers.liveselect = lpSelect;
    if (T().buildRail) { try { T().buildRail(); T().syncRail(); } catch (e) { /* ignore */ } }
    const Bus = P().Bus;
    ['layers', 'history', 'doc'].forEach(ev => Bus.on(ev, () => { St.cache.forEach(c => { c.renderKey = ''; }); if (ev === 'doc') { St.cache.clear(); St.sel = []; St.hover = null; } }));
    Bus.on('props', () => { if (T().active === 'livepaint' || T().active === 'liveselect') applyGapToGroups(); });
    Bus.on('tool', () => { St.hover = null; St.pt = null; St.swatches = null; if (T().active === 'livepaint') { const g = toolGap(); St.gapKey = g.mode + ':' + g.size; Panel.open(false); } else if (T().active !== 'liveselect' && Panel.isOpen() && !Panel.el.matches(':hover')) { /* keep it: Illustrator panels stay where you put them */ } });
    ['props', 'colors', 'layers', 'history'].forEach(ev => Bus.on(ev, () => Panel.refresh()));
    /* recolour the live paint selection when the Fill / Stroke swatch changes */
    Bus.on('colors', () => {
      if (T().active !== 'liveselect' || !St.sel.length || St._applying) return;
      St._applying = true;
      try {
        const fp = window.IllustratorUI ? IllustratorUI.focusPaint : 'fill';
        if (fp === 'stroke' && St.sel.some(s => s.kind === 'edge')) applyToSelection('stroke', currentStroke(), 'Live Paint Stroke');
        else if (St.sel.some(s => s.kind === 'face')) applyToSelection('fill', currentFill(), 'Live Paint Fill');
      } finally { St._applying = false; }
    });
    if (S() && S().Cmd) {
      S().Cmd.add('obj.livePaintMake', 'Live Paint › Make', () => makeGroup(selVecs()), { key: 'Ctrl+Alt+X', group: 'Object' });
      S().Cmd.add('obj.livePaintMerge', 'Live Paint › Merge (add paths to group)', () => makeGroup(selVecs()), { group: 'Object' });
      S().Cmd.add('obj.livePaintRelease', 'Live Paint › Release', () => release(), { group: 'Object' });
      S().Cmd.add('obj.livePaintExpand', 'Live Paint › Expand', () => expand(), { group: 'Object' });
      S().Cmd.add('obj.livePaintGaps', 'Live Paint › Gap Options…', () => { T().setActive('livepaint'); if (U().renderProps) U().renderProps(); toast('Gap detection: choose Off / Small / Medium / Large / Custom in the tool options'); return true; }, { group: 'Object' });
      S().Cmd.add('obj.livePaintCloseGaps', 'Live Paint › Close Gaps with Paths', () => closeGaps(), { group: 'Object' });
      S().Cmd.add('win.livePaintFloat', 'Live Paint Panel (floating)', () => { Panel.open(true); return true; }, { group: 'Window', needsDoc: false, noRecord: true });
      if (U().addMenuItems) { try { U().addMenuItems('Window', [['Live Paint Panel (floating)', '', () => Panel.open(true)]]); if (U().buildMenubar) U().buildMenubar(); } catch (e) { } }
    }
    if (window.rebuildKeyMap) window.rebuildKeyMap();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0)); else setTimeout(init, 0);

  window.LivePaint = {
    render: renderGroup, ensure, make: makeGroup, release, expand, closeGaps, hitAt, faceFill, edgeStroke, currentFill, currentStroke,
    setFacePaint, setEdgePaint, groups: lpGroups, groupOf: grpOf, members, state: St, distToPolyline, buildChains, panel: Panel
  };
})();
