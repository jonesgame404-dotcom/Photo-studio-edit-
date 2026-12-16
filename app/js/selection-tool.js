/* =====================================================================
   PHOTO ART STUDIO — selection-tool.js
   Illustrator-style Selection Tool (V): object selection, bounding box
   with 8 scale handles + rotation control, move / scale / rotate / flip /
   duplicate, marquee + Shift-click multi-selection, groups, hover
   highlight, snapping & Smart Guides, keyboard nudges, multi-touch
   (two-finger move / scale / rotate), a live Properties panel and one
   History entry per gesture. Objects are transformed through XF.xfApply
   so vector paths stay Bézier paths, text stays editable text (rot / sx /
   sy are stored on the text object) and raster layers are re-sampled
   from the ORIGINAL pixels of the current gesture only (not accumulated
   per frame).
   ===================================================================== */
(function () {
  'use strict';
  const P = () => window.PAS, S = () => window.Studio, T = () => window.Tools, U = () => window.UI, V = () => window.VEC, X = () => window.XF;
  const doc = () => P() && P().Doc;
  const toast = (m, k) => U() && U().toast && U().toast(m, k);
  const TAU = Math.PI * 2;
  const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
  const ACC = '#4da3ff';

  const St = { hover: null, drag: null, gesture: null, cursor: '', ui: null, lastAngle: 0, marquee: null, info: null };
  const ts = () => (T() && T().ts ? T().ts('move') : {}) || {};
  const opt = (k, d) => { const o = ts(); return o[k] === undefined ? d : o[k]; };

  /* ---------------- geometry helpers ---------------- */
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  const matT = (x, y) => [1, 0, 0, 1, x, y];
  const matS = (sx, sy) => [sx, 0, 0, sy, 0, 0];
  const matR = a => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
  const about = (cx, cy, M) => mul(mul(matT(cx, cy), M), matT(-cx, -cy));
  const ap = (m, x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  /* raster layers: bounds of their opaque pixels (cached briefly) so images behave like placed objects */
  function rasterBounds(l) {
    const c = l.canvas; if (!c) return null;
    const now = Date.now();
    /* content bounds are cached by pixel revision (moving the layer only shifts them) — the full-canvas
       getImageData scan used to run every 400 ms during a drag */
    const off = b => b && { x: (l.x || 0) + b.x, y: (l.y || 0) + b.y, w: b.w, h: b.h };
    if (l._cb && l._cb.c === c && l._cb.rev === (l._rev | 0) && now - l._cb.t < 5000) return off(l._cb.b);
    const w = c.width, h = c.height, step = Math.max(1, Math.round(Math.sqrt(w * h / 250000)));
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    try {
      const d = c.getContext('2d').getImageData(0, 0, w, h).data;
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    } catch (e) { return { x: l.x || 0, y: l.y || 0, w, h }; }
    const b = x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + step, h: y1 - y0 + step };
    l._cb = { c, t: now, b, rev: l._rev | 0 };
    return off(b);
  }
  const B = l => { try { if (l.type === 'raster' && !isBg(l)) return rasterBounds(l); return U().objBounds(l); } catch (e) { return null; } };
  function union(ls) {
    let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12;
    ls.forEach(l => { const b = B(l); if (!b) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
    return x0 > x1 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  const zoom = () => (P().View && P().View.zoom) || 1;

  /* ---------------- selection model ---------------- */
  const isBg = l => { const d = doc(); return l && l.type === 'raster' && d.layers[0] === l && l.name === 'Background'; };
  const selectable = l => l && l.visible !== false && !l.locked && !isBg(l);
  const selIds = () => (doc() && doc().selIds) || [];
  const sel = () => { const ids = new Set(selIds()); return doc() ? doc().layers.filter(l => ids.has(l.id)) : []; };
  const selUnlocked = () => sel().filter(l => !l.locked);
  function setSel(ids, activeId) { if (S() && S().setSel) S().setSel(ids, activeId); else { doc().selIds = [...new Set(ids)]; if (activeId != null) doc().active = P().layerIndex(activeId); P().Bus.emit('layers'); P().requestRender(); } }
  function clearSel() { if (!doc()) return; doc().selIds = []; P().Bus.emit('sel-objects'); P().Bus.emit('layers'); P().requestRender(); }
  /* outermost group of an object (groups can be nested via Doc.groups[gid].parent) */
  const rootGroup = l => { const G = doc().groups || {}; let g = l && l.groupId, top = null; const seen = new Set(); while (g && G[g] && !seen.has(g)) { seen.add(g); top = g; g = G[g].parent; } return top; };
  const inGroupTree = (x, root) => { const G = doc().groups || {}; let g = x.groupId; const seen = new Set(); while (g && !seen.has(g)) { if (g === root) return true; seen.add(g); g = G[g] ? G[g].parent : null; } return false; };
  const groupOf = l => { const r = rootGroup(l); return r ? doc().layers.filter(x => inGroupTree(x, r) && selectable(x)) : [l]; };

  /* exact hit (fill / stroke / pixels) first, then bounds (easy touch targets) */
  function hitAt(x, y, tol) {
    const d = doc(); if (!d) return null; const ls = d.layers; tol = tol == null ? 5 / zoom() : tol;
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i]; if (!selectable(l)) continue;
      try {
        if (l.type === 'vector' && l.shape) { if (P().hitShape(l.shape, x, y, tol)) return l; continue; }
        if (l.type === 'raster') { const s = P().sampleLayerAt(l, x, y); if (s && s.a > 12) return l; continue; }
        const b = B(l); if (b && x >= b.x - tol && y >= b.y - tol && x <= b.x + b.w + tol && y <= b.y + b.h + tol) return l;
      } catch (e) { /* ignore */ }
    }
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i]; if (!selectable(l) || l.type === 'raster') continue;
      const b = B(l); if (b && x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) return l;
    }
    return null;
  }
  const rectsHit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  /* ---------------- bounding box & handles ---------------- */
  function bbox() { const ls = sel(); return ls.length ? union(ls) : null; }
  function handlePts(b) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    return { nw: { x: b.x, y: b.y }, n: { x: cx, y: b.y }, ne: { x: b.x + b.w, y: b.y }, e: { x: b.x + b.w, y: cy }, se: { x: b.x + b.w, y: b.y + b.h }, s: { x: cx, y: b.y + b.h }, sw: { x: b.x, y: b.y + b.h }, w: { x: b.x, y: cy } };
  }
  const rotHandle = b => ({ x: b.x + b.w / 2, y: b.y - 26 / zoom() });
  /** what is under the pointer on the bbox: {type:'scale',h} | {type:'rotate'} | null */
  function controlAt(x, y) {
    const b = bbox(); if (!b || opt('bbox', true) === false) return null;
    const z = zoom(), tol = 7 / z, hp = handlePts(b);
    for (const h of HANDLES) { const p = hp[h]; if (Math.abs(p.x - x) <= tol && Math.abs(p.y - y) <= tol) return { type: 'scale', h, b }; }
    const rh = rotHandle(b); if (Math.hypot(rh.x - x, rh.y - y) <= 9 / z) return { type: 'rotate', b };
    /* rotate zone just outside the corners (Illustrator) */
    const out = 18 / z;
    for (const h of ['nw', 'ne', 'se', 'sw']) {
      const p = hp[h]; const dx = x - p.x, dy = y - p.y;
      if (Math.abs(dx) <= out && Math.abs(dy) <= out && (x < b.x || x > b.x + b.w) && (y < b.y || y > b.y + b.h)) return { type: 'rotate', b };
    }
    return null;
  }

  /* ---------------- transforms ---------------- */
  function snapAll(ls) { return ls.map(l => ({ l, s: X().snapLayer(l), rot: l._rot || 0, sx: l._sx || 1, sy: l._sy || 1 })); }
  function applyFrom(snaps, M, opts = {}) {
    snaps.forEach(({ l, s }) => {
      if (opts.translateOnly && l.type === 'raster') { l.x = s.x + M[4]; l.y = s.y + M[5]; l._pix = true; P().invalidateLayer(l, { moved: true }); return; }
      X().restoreLayer(l, s);
      const pureT = M[0] === 1 && M[3] === 1 && !M[1] && !M[2];
      if (pureT) { if (M[4] || M[5]) { U().translateObj(l, M[4], M[5]); P().invalidateLayer(l); } return; } /* keeps rect / ellipse primitives */
      if (!X().xfApply(l, M)) U().translateObj(l, M[4], M[5]);
      P().invalidateLayer(l);
    });
    P().requestRender(); /* invalidateLayer() queued a dirty-rect update — no full recomposite per frame */
  }
  function finishXf(snaps, M, label) {
    const rot = Math.atan2(M[1], M[0]), sx = Math.hypot(M[0], M[1]), sy = Math.hypot(M[2], M[3]) * (M[0] * M[3] - M[1] * M[2] < 0 ? -1 : 1);
    snaps.forEach(({ l, rot: r0, sx: x0, sy: y0 }) => { l._rot = r0 + rot * 180 / Math.PI; l._sx = x0 * sx; l._sy = y0 * sy; l._pix = true; P().invalidateLayer(l); });
    P().History.pushFull(label); P().markDirty(); P().Bus.emit('props'); P().Bus.emit('sel-objects'); P().requestRender(); refreshUI();
  }
  /** public: transform the selection by matrix M (one history entry) */
  function transformSelection(M, label = 'Transform') {
    const ls = selUnlocked(); if (!ls.length) { toast('Nothing selected', 'err'); return false; }
    const snaps = snapAll(ls); applyFrom(snaps, M); finishXf(snaps, M, label); return true;
  }
  function moveSelection(dx, dy, label = 'Move') { return transformSelection(matT(dx, dy), label); }

  function duplicateSelection(quiet) {
    const ls = selUnlocked(); if (!ls.length) return [];
    const made = [];
    ls.forEach(l => { const nl = S().cloneLayer(l); if (!nl) return; nl.name = l.name + ' copy'; doc().layers.splice(P().layerIndex(l.id) + 1, 0, nl); P().invalidateLayer(nl); made.push(nl); });
    if (made.length) setSel(made.map(l => l.id), made[made.length - 1].id);
    if (!quiet) { P().History.pushFull('Duplicate'); P().markDirty(); }
    return made;
  }

  /* ---------------- snapping / smart guides for drags ---------------- */
  function snapDelta(b, dx, dy, exclude) {
    const Sg = P().Settings || {}; if (!(Sg.snapPoint || Sg.snapGrid || Sg.smartGuides)) return { dx, dy, lines: [] };
    const z = zoom(), tol = 5 / z; const lines = [];
    const xs = [b.x + dx, b.x + dx + b.w / 2, b.x + dx + b.w], ys = [b.y + dy, b.y + dy + b.h / 2, b.y + dy + b.h];
    const cx = [], cy = []; const d = doc();
    cx.push(0, d.width / 2, d.width); cy.push(0, d.height / 2, d.height);
    if (Sg.snapPoint || Sg.smartGuides) d.layers.forEach(l => { if (!l.visible || exclude.has(l.id) || isBg(l)) return; const ob = B(l); if (!ob) return; cx.push(ob.x, ob.x + ob.w / 2, ob.x + ob.w); cy.push(ob.y, ob.y + ob.h / 2, ob.y + ob.h); });
    if (Sg.snapGrid) { const gs = Math.max(2, Sg.gridSize || 32); xs.forEach(x => cx.push(Math.round(x / gs) * gs)); ys.forEach(y => cy.push(Math.round(y / gs) * gs)); }
    let bx = null, bdx = tol, by = null, bdy = tol;
    xs.forEach(x => cx.forEach(c => { const dd = Math.abs(c - x); if (dd < bdx) { bdx = dd; bx = c - x; } }));
    ys.forEach(y => cy.forEach(c => { const dd = Math.abs(c - y); if (dd < bdy) { bdy = dd; by = c - y; } }));
    if (bx != null) { dx += bx; }
    if (by != null) { dy += by; }
    if (Sg.smartGuides !== false) {
      const nx = [b.x + dx, b.x + dx + b.w / 2, b.x + dx + b.w], ny = [b.y + dy, b.y + dy + b.h / 2, b.y + dy + b.h];
      nx.forEach(x => { if (cx.some(c => Math.abs(c - x) < 1e-6)) lines.push({ x1: x, y1: -1e5, x2: x, y2: 1e5 }); });
      ny.forEach(y => { if (cy.some(c => Math.abs(c - y) < 1e-6)) lines.push({ x1: -1e5, y1: y, x2: 1e5, y2: y }); });
    }
    return { dx, dy, lines };
  }

  /* ---------------- pointer handler ---------------- */
  const screenDist = (a, b) => (a.sx != null && b.sx != null) ? Math.hypot(a.sx - b.sx, a.sy - b.sy) : Math.hypot(a.x - b.x, a.y - b.y) * zoom();
  const handler = {
    hover: true,
    down(pt, e) {
      const d = doc(); if (!d) return;
      e = e || {};
      St.info = null; St.lines = [];
      const start = { x: pt.x, y: pt.y, sx: pt.sx, sy: pt.sy };
      /* 1 · bbox controls */
      const c = controlAt(pt.x, pt.y);
      if (c && selUnlocked().length) {
        const ls = selUnlocked();
        if (c.type === 'scale') St.drag = { type: 'scale', h: c.h, b0: c.b, start, snaps: snapAll(ls), ls, moved: false, alt: !!e.altKey, shift: !!e.shiftKey };
        else { const cx = c.b.x + c.b.w / 2, cy = c.b.y + c.b.h / 2; St.drag = { type: 'rotate', b0: c.b, cx, cy, a0: Math.atan2(pt.y - cy, pt.x - cx), start, snaps: snapAll(ls), ls, moved: false, shift: !!e.shiftKey }; }
        return;
      }
      /* 2 · objects */
      const hit = hitAt(pt.x, pt.y);
      if (hit) {
        const inside = e.ctrlKey || e.metaKey; const ids = (inside ? [hit] : groupOf(hit)).map(l => l.id);
        const cur = selIds();
        if (e.shiftKey) {
          const all = ids.every(id => cur.includes(id));
          const next = all ? cur.filter(id => !ids.includes(id)) : [...cur, ...ids];
          setSel(next, all ? (next[next.length - 1] ?? null) : hit.id);
          if (all) { St.drag = null; return; }
        } else if (!ids.every(id => cur.includes(id)) || (inside && cur.length !== ids.length)) setSel(ids, hit.id);
        else if (d.active !== P().layerIndex(hit.id)) { d.active = P().layerIndex(hit.id); P().Bus.emit('layers'); }
        const ls = selUnlocked();
        St.drag = { type: 'move', start, ls, snaps: snapAll(ls), b0: union(ls), moved: false, dup: !!e.altKey, shift: !!e.shiftKey, hit };
        return;
      }
      /* 3 · empty canvas → marquee (Shift adds) */
      if (!e.shiftKey && selIds().length) clearSel();
      St.drag = { type: 'marquee', start, add: !!e.shiftKey, rect: null, moved: false, prev: e.shiftKey ? selIds().slice() : [] };
    },
    move(pt, e) {
      const d = doc(); if (!d) return; e = e || {};
      const g = St.drag;
      if (!g) { /* hover feedback */
        const c = controlAt(pt.x, pt.y);
        const h = c ? null : (opt('hover', true) !== false ? hitAt(pt.x, pt.y) : null);
        const nh = h && !selIds().includes(h.id) ? h : null;
        const cur = c ? (c.type === 'rotate' ? 'alias' : CURSORS[c.h]) : (h ? 'move' : 'default');
        if (nh !== St.hover || cur !== St.cursor) { St.hover = nh; setCursor(cur); P().requestRender(); }
        return;
      }
      if (!g.moved && screenDist(pt, g.start) < 3) return; /* prevents accidental movement */
      g.moved = true;
      const z = zoom();
      if (g.type === 'marquee') {
        const x0 = Math.min(g.start.x, pt.x), y0 = Math.min(g.start.y, pt.y);
        g.rect = { x: x0, y: y0, w: Math.abs(pt.x - g.start.x), h: Math.abs(pt.y - g.start.y) };
        P().requestRender(); return;
      }
      if (g.type === 'move') {
        if (g.dup && !g.dupDone) { g.dupDone = true; const made = duplicateSelection(true); if (made.length) { g.ls = made; g.snaps = snapAll(made); } }
        let dx = pt.x - g.start.x, dy = pt.y - g.start.y;
        if (e.shiftKey || g.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        const ex = new Set(g.ls.map(l => l.id)); const sn = snapDelta(g.b0, dx, dy, ex); dx = sn.dx; dy = sn.dy; St.lines = sn.lines;
        g.dx = dx; g.dy = dy;
        applyFrom(g.snaps, matT(dx, dy), { translateOnly: true });
        St.info = { x: pt.x, y: pt.y, text: `X ${fmt(g.b0.x + dx)}  Y ${fmt(g.b0.y + dy)}  (Δ ${fmt(dx)}, ${fmt(dy)})` };
        return;
      }
      if (g.type === 'scale') {
        const b = g.b0, h = g.h; const alt = e.altKey || g.alt; const lock = e.shiftKey || g.shift || !!opt('lockProp', false);
        let ax, ay; /* anchor (fixed point) */
        if (alt) { ax = b.x + b.w / 2; ay = b.y + b.h / 2; }
        else { ax = h.includes('w') ? b.x + b.w : h.includes('e') ? b.x : b.x + b.w / 2; ay = h.includes('n') ? b.y + b.h : h.includes('s') ? b.y : b.y + b.h / 2; }
        const hp = handlePts(b)[h];
        const ox = hp.x - ax, oy = hp.y - ay; /* handle offset from anchor */
        let sx = ox ? (pt.x - ax) / ox : 1, sy = oy ? (pt.y - ay) / oy : 1;
        if (!ox) sx = lock ? sy : 1; if (!oy) sy = lock ? sx : 1;
        if (lock && ox && oy) { const s = Math.abs(sx) > Math.abs(sy) ? sx : sy; sx = Math.sign(sx || 1) * Math.abs(s); sy = Math.sign(sy || 1) * Math.abs(s); }
        const lim = v => Math.abs(v) < 0.01 ? (v < 0 ? -0.01 : 0.01) : v; sx = lim(sx); sy = lim(sy);
        const M = about(ax, ay, matS(sx, sy)); g.M = M;
        applyFrom(g.snaps, M);
        St.info = { x: pt.x, y: pt.y, text: `W ${fmt(Math.abs(b.w * sx))}  H ${fmt(Math.abs(b.h * sy))}  (${Math.round(sx * 100)}% , ${Math.round(sy * 100)}%)` };
        return;
      }
      if (g.type === 'rotate') {
        let a = Math.atan2(pt.y - g.cy, pt.x - g.cx) - g.a0;
        if (e.shiftKey || g.shift) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
        const M = about(g.cx, g.cy, matR(a)); g.M = M; g.angle = a;
        applyFrom(g.snaps, M);
        St.info = { x: pt.x, y: pt.y, text: `${(a * 180 / Math.PI).toFixed(1)}°` };
      }
    },
    up(pt, e) {
      const g = St.drag; St.drag = null; St.info = null; St.lines = [];
      if (!g || !doc()) return;
      e = e || {};
      if (g.type === 'marquee') {
        if (!g.moved || !g.rect) { P().requestRender(); return; }
        const r = g.rect; const found = [];
        doc().layers.forEach(l => { if (!selectable(l)) return; const b = B(l); if (b && rectsHit(r, b)) found.push(l); });
        const ids = new Set(g.add ? g.prev : []);
        found.forEach(l => groupOf(l).forEach(x => ids.add(x.id)));
        if (ids.size) setSel([...ids], found.length ? found[found.length - 1].id : null); else clearSel();
        return;
      }
      if (!g.moved) { P().requestRender(); return; }
      if (g.type === 'move') { finishXf(g.snaps, matT(g.dx || 0, g.dy || 0), g.dupDone ? 'Duplicate' : 'Move'); return; }
      if (g.type === 'scale' && g.M) { finishXf(g.snaps, g.M, 'Scale'); return; }
      if (g.type === 'rotate' && g.M) { finishXf(g.snaps, g.M, 'Rotate'); return; }
      P().requestRender();
    },
    dblclick(pt, e) {
      const hit = hitAt(pt.x, pt.y); if (!hit) return;
      if (hit.type === 'text') { setSel([hit.id], hit.id); if (T().defs.text) T().setActive('text'); toast('Editing text — Esc to return to the Selection Tool'); return; }
      if (hit.groupId) { setSel([hit.id], hit.id); toast('Selected inside group (Ctrl/⌘-click also selects inside groups)'); }
    },
    cancel() {
      const g = St.drag; St.drag = null; St.info = null; St.lines = [];
      if (g && g.snaps && g.moved) { g.snaps.forEach(({ l, s }) => X().restoreLayer(l, s)); P().markDirty(); }
      if (St.gesture) { St.gesture.snaps.forEach(({ l, s }) => X().restoreLayer(l, s)); St.gesture = null; }
      P().requestRender();
    },
    key(e) {
      if (!doc()) return false;
      const step = (e.shiftKey ? 10 : 1) * (+opt('nudge', 1) || 1);
      const nud = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (nud && selUnlocked().length) { moveSelection(nud[0], nud[1], 'Nudge'); return true; }
      if (e.key === 'Escape') { if (St.drag) { handler.cancel(); return true; } if (selIds().length) { clearSel(); return true; } return false; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selIds().length && !(P().Sel && P().Sel.mask)) { S().Cmd.run('obj.delete'); return true; }
      return false;
    },
    /* two-finger gesture: move + pinch-scale + rotate the selection (Android) */
    gesture(phase, pts, e) {
      if (phase === 'start') {
        const ls = selUnlocked(); if (!ls.length || pts.length < 2) return false;
        const b = union(ls); if (!b) return false;
        const pad = 24 / zoom();
        const onSel = pts.some(q => q.x >= b.x - pad && q.x <= b.x + b.w + pad && q.y >= b.y - pad && q.y <= b.y + b.h + pad);
        if (!onSel) return false;
        if (St.drag && St.drag.snaps && St.drag.moved) St.drag.snaps.forEach(({ l, s }) => X().restoreLayer(l, s));
        St.drag = null;
        const [a, c] = pts;
        St.gesture = { ls, snaps: snapAll(ls), d0: Math.max(1, Math.hypot(a.x - c.x, a.y - c.y)), a0: Math.atan2(c.y - a.y, c.x - a.x), mid0: { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, M: null };
        return true;
      }
      const G = St.gesture; if (!G) return false;
      if (phase === 'move') {
        if (pts.length < 2) return true;
        const [a, c] = pts; const dd = Math.hypot(a.x - c.x, a.y - c.y), ang = Math.atan2(c.y - a.y, c.x - a.x), mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
        const s = Math.max(0.02, dd / G.d0); const rot = ang - G.a0;
        const M = mul(matT(mid.x - G.mid0.x, mid.y - G.mid0.y), about(G.mid0.x, G.mid0.y, mul(matR(rot), matS(s, s))));
        G.M = M; applyFrom(G.snaps, M);
        St.info = { x: mid.x, y: mid.y, text: `${Math.round(s * 100)}%  ${(rot * 180 / Math.PI).toFixed(0)}°` };
        return true;
      }
      if (phase === 'end') { St.gesture = null; St.info = null; if (G.M) finishXf(G.snaps, G.M, 'Transform'); return true; }
      return false;
    },
    overlay(g) {
      const d = doc(); if (!d) return;
      const z = zoom(); const ls = sel();
      g.save();
      /* hover highlight */
      if (St.hover && !St.drag && opt('hover', true) !== false) { g.strokeStyle = ACC; g.lineWidth = 1.5 / z; outline(g, St.hover, z); }
      /* smart guide lines */
      if (St.lines && St.lines.length) { g.strokeStyle = '#ff4fa3'; g.lineWidth = 1 / z; g.beginPath(); St.lines.forEach(L => { g.moveTo(L.x1, L.y1); g.lineTo(L.x2, L.y2); }); g.stroke(); }
      if (ls.length) {
        /* object outlines */
        g.strokeStyle = ACC; g.lineWidth = 1 / z;
        const LPc = window.LayersPanel && window.LayersPanel.colorOf;
        ls.forEach(l => { if (l.visible === false) return; g.strokeStyle = LPc ? (LPc(l) || ACC) : ACC; outline(g, l, z, ls.length === 1); });
        g.strokeStyle = ACC;
        /* bounding box */
        const b = union(ls);
        if (b && opt('bbox', true) !== false) {
          const rotG = St.drag && St.drag.type === 'rotate' && St.drag.M;
          if (rotG) {
            const M = St.drag.M, b0 = St.drag.b0; const c = [[b0.x, b0.y], [b0.x + b0.w, b0.y], [b0.x + b0.w, b0.y + b0.h], [b0.x, b0.y + b0.h]].map(q => ap(M, q[0], q[1]));
            g.strokeStyle = ACC; g.lineWidth = 1 / z; g.beginPath(); c.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)); g.closePath(); g.stroke();
          } else {
            g.strokeStyle = ACC; g.lineWidth = 1 / z; g.strokeRect(b.x, b.y, b.w, b.h);
            const hp = handlePts(b), hs = 7 / z;
            HANDLES.forEach(h => { const p = hp[h]; g.fillStyle = '#fff'; g.fillRect(p.x - hs / 2, p.y - hs / 2, hs, hs); g.strokeRect(p.x - hs / 2, p.y - hs / 2, hs, hs); });
            const rh = rotHandle(b); g.beginPath(); g.moveTo(hp.n.x, hp.n.y); g.lineTo(rh.x, rh.y + 6 / z); g.stroke();
            g.beginPath(); g.arc(rh.x, rh.y, 6 / z, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.stroke();
            g.beginPath(); g.arc(rh.x, rh.y, 3 / z, -Math.PI * .9, Math.PI * .6); g.stroke();
          }
          /* centre mark */
          const cx = b.x + b.w / 2, cy = b.y + b.h / 2, m = 4 / z; g.beginPath(); g.moveTo(cx - m, cy); g.lineTo(cx + m, cy); g.moveTo(cx, cy - m); g.lineTo(cx, cy + m); g.stroke();
        }
      }
      /* marquee */
      if (St.drag && St.drag.type === 'marquee' && St.drag.rect) {
        const r = St.drag.rect; g.fillStyle = 'rgba(77,163,255,.12)'; g.fillRect(r.x, r.y, r.w, r.h); g.strokeStyle = ACC; g.lineWidth = 1 / z; g.setLineDash([4 / z, 3 / z]); g.strokeRect(r.x, r.y, r.w, r.h); g.setLineDash([]);
        g.strokeStyle = 'rgba(77,163,255,.9)'; d.layers.forEach(l => { if (!selectable(l)) return; const b = B(l); if (b && rectsHit(r, b)) g.strokeRect(b.x, b.y, b.w, b.h); });
      }
      /* measurement label */
      if (St.info) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        const sp = P().docToScreen(St.info.x, St.info.y); const dpr = window.devicePixelRatio || 1; g.scale(dpr, dpr);
        g.font = '11px system-ui, sans-serif'; const w = g.measureText(St.info.text).width + 12;
        g.fillStyle = 'rgba(20,20,20,.9)'; g.fillRect(sp.x + 14, sp.y + 14, w, 20); g.fillStyle = '#fff'; g.fillText(St.info.text, sp.x + 20, sp.y + 28);
      }
      g.restore();
    }
  };
  const fmt = v => (Math.round(v * 10) / 10).toString();
  function outline(g, l, z, anchors) {
    try {
      if (l.type === 'vector' && l.shape) { const p = P().shapePath(l.shape); g.stroke(p); if (anchors && l.shape.kind === 'path' && l.shape.anchors && l.shape.anchors.length < 400) { const s = 4 / z; g.fillStyle = '#fff'; l.shape.anchors.forEach(a => { g.fillRect(a.x - s / 2, a.y - s / 2, s, s); g.strokeRect(a.x - s / 2, a.y - s / 2, s, s); }); } return; }
      const b = B(l); if (b) g.strokeRect(b.x, b.y, b.w, b.h);
    } catch (e) { /* ignore */ }
  }
  function setCursor(c) { St.cursor = c; const v = document.getElementById('view'); if (v) v.style.cursor = c === 'default' ? '' : c; }

  /* ---------------- selection commands ---------------- */
  const fillOf = l => l.type === 'vector' ? JSON.stringify(l.shape.fill ?? null) : l.type === 'text' ? JSON.stringify(l.text.color ?? null) : null;
  const strokeOf = l => l.type === 'vector' ? JSON.stringify(l.shape.stroke ?? null) : null;
  const swOf = l => l.type === 'vector' ? (l.shape.strokeWidth || 0) : 0;
  const kindOf = l => l.type === 'vector' ? 'vector:' + (l.shape.kind === 'roundrect' ? 'rect' : l.shape.kind) : l.type;
  const objLike = l => l && (l.type === 'vector' || l.type === 'text' || l.type === 'raster' || l.graph || l.mesh || l.instances || l.blend);
  function selectWhere(pred, label) {
    const ids = doc().layers.filter(l => objLike(l) && !l.locked && l.visible !== false && !isBg(l) && pred(l)).map(l => l.id);
    if (!ids.length) { toast('Nothing matched', 'err'); return false; }
    setSel(ids, ids[ids.length - 1]); toast(`${ids.length} object${ids.length > 1 ? 's' : ''} selected — ${label}`); return true;
  }
  const ref = () => { const ls = sel(); return ls.length ? doc().layers[doc().active] && ls.includes(doc().layers[doc().active]) ? doc().layers[doc().active] : ls[ls.length - 1] : P().activeLayer(); };
  const CMDS = {
    'sel.similar': ['Select Similar Objects', () => { const r = ref(); if (!r) return false; return selectWhere(l => kindOf(l) === kindOf(r) && fillOf(l) === fillOf(r), 'similar objects'); }],
    'sel.sameFillColor': ['Same Fill Colour', () => { const r = ref(); if (!r || fillOf(r) == null) { toast('Select an object with a fill', 'err'); return false; } return selectWhere(l => fillOf(l) === fillOf(r), 'same fill'); }],
    'sel.sameStrokeColor': ['Same Stroke Colour', () => { const r = ref(); if (!r || strokeOf(r) == null) { toast('Select a vector object', 'err'); return false; } return selectWhere(l => strokeOf(l) === strokeOf(r), 'same stroke colour'); }],
    'sel.sameAppearance': ['Same Appearance', () => { const r = ref(); if (!r) return false; return selectWhere(l => fillOf(l) === fillOf(r) && strokeOf(l) === strokeOf(r) && swOf(l) === swOf(r) && (l.opacity ?? 1) === (r.opacity ?? 1), 'same appearance'); }],
    'sel.sameShapeType': ['Same Shape Type', () => { const r = ref(); if (!r) return false; return selectWhere(l => kindOf(l) === kindOf(r), 'same shape type'); }],
    'sel.invert': ['Invert Selection', () => { const cur = new Set(selIds()); return selectWhere(l => !cur.has(l.id), 'inverted'); }],
    'obj.flipH': ['Flip Horizontal', () => { const b = bbox(); if (!b) { toast('Nothing selected', 'err'); return false; } return transformSelection(about(b.x + b.w / 2, b.y + b.h / 2, matS(-1, 1)), 'Flip Horizontal'); }],
    'obj.flipV': ['Flip Vertical', () => { const b = bbox(); if (!b) { toast('Nothing selected', 'err'); return false; } return transformSelection(about(b.x + b.w / 2, b.y + b.h / 2, matS(1, -1)), 'Flip Vertical'); }],
    'obj.rotate90': ['Rotate 90° CW', () => { const b = bbox(); if (!b) { toast('Nothing selected', 'err'); return false; } return transformSelection(about(b.x + b.w / 2, b.y + b.h / 2, matR(Math.PI / 2)), 'Rotate 90°'); }],
    'obj.unlockSel': ['Unlock Selected Objects', () => { let n = 0; sel().forEach(l => { if (l.locked) { l.locked = false; n++; } }); if (!n) { toast('Nothing locked in the selection', 'err'); return false; } P().History.pushFull('Unlock'); S().refresh(); return true; }],
    'sel.all': ['Select All Objects', () => selectWhere(() => true, 'all')],
    'sel.inside': ['Select Inside Group', () => { const r = ref(); if (!r) return false; setSel([r.id], r.id); return true; }],
    'sel.group': ['Select Whole Group', () => { const r = ref(); if (!r) return false; const ids = groupOf(r).map(l => l.id); setSel(ids, r.id); return true; }]
  };

  /* ---------------- properties panel ---------------- */
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  function numField(label, k, unit) {
    const w = el('label', 'fld inline st-num'); w.innerHTML = `<span>${label}</span><input type="number" step="any" data-k="${k}"><em>${unit || ''}</em>`; return w;
  }
  function renderPanel(wrap) {
    wrap.className = 'st-panel';
    const ui = St.ui = { wrap, inputs: {} };
    const sec = (title) => { const s = el('div', 'st-sec'); s.appendChild(el('div', 'st-h', title)); wrap.appendChild(s); return s; };
    /* --- transform --- */
    const tr = sec('Transform');
    const row1 = el('div', 'row st-row'); row1.append(numField('X', 'x', 'px'), numField('Y', 'y', 'px')); tr.appendChild(row1);
    const row2 = el('div', 'row st-row st-wh'); row2.append(numField('W', 'w', 'px'), el('button', 'btn sm st-lock', '🔗'), numField('H', 'h', 'px')); tr.appendChild(row2);
    const row3 = el('div', 'row st-row'); row3.append(numField('⟳', 'rot', '°'), numField('Opacity', 'op', '%')); tr.appendChild(row3);
    const row4 = el('div', 'row st-row'); row4.append(numField('Sc.H', 'sx', '%'), numField('Sc.V', 'sy', '%')); tr.appendChild(row4);
    const row5 = el('div', 'st-row st-btns'); [['⇋ Flip H', 'obj.flipH'], ['⇅ Flip V', 'obj.flipV'], ['↻ 90°', 'obj.rotate90'], ['⧉ Duplicate', 'obj.duplicate']].forEach(([t, id]) => { const b = el('button', 'btn sm', t); b.onclick = () => S().Cmd.run(id); row5.appendChild(b); }); tr.appendChild(row5);
    const lockBtn = wrap.querySelector('.st-lock'); ui.lock = lockBtn; lockBtn.title = 'Lock proportions'; lockBtn.onclick = () => { ts().lockProp = !opt('lockProp', false); T().saveTS(); refreshUI(); };
    /* --- appearance --- */
    const apr = sec('Appearance');
    const arow = el('div', 'row st-row');
    arow.innerHTML = `<label class="fld inline st-col"><span>Fill</span><input type="color" data-a="fill"><button class="btn sm" data-none="fill" title="No fill">⊘</button></label><label class="fld inline st-col"><span>Stroke</span><input type="color" data-a="stroke"><button class="btn sm" data-none="stroke" title="No stroke">⊘</button></label>`;
    apr.appendChild(arow);
    const srow = el('div', 'st-row'); srow.style.gridTemplateColumns = '1fr'; srow.appendChild(numField('Stroke width', 'sw', 'px')); apr.appendChild(srow);
    ui.fill = arow.querySelector('[data-a=fill]'); ui.stroke = arow.querySelector('[data-a=stroke]');
    wrap.querySelectorAll('input[data-k]').forEach(inp => { ui.inputs[inp.dataset.k] = inp; inp.onchange = () => commitField(inp.dataset.k, parseFloat(inp.value)); inp.onkeydown = ev => { if (ev.key === 'Enter') { inp.blur(); } }; });
    ui.fill.oninput = () => setStyle('fill', ui.fill.value); ui.stroke.oninput = () => setStyle('stroke', ui.stroke.value);
    ui.fill.onchange = () => P().History.pushFull('Fill Colour'); ui.stroke.onchange = () => P().History.pushFull('Stroke Colour');
    arow.querySelectorAll('[data-none]').forEach(b => { b.onclick = () => { setStyle(b.dataset.none, 'none'); P().History.pushFull('No ' + b.dataset.none); }; });
    /* --- align --- */
    const al = sec('Align');
    const seg = el('div', 'seg st-seg'); ['Selection', 'Canvas'].forEach(o => { const b = el('button', null, o); b.onclick = () => { ts().alignTo = o; T().saveTS(); refreshUI(); }; seg.appendChild(b); }); ui.alignSeg = seg; al.appendChild(seg);
    const arow1 = el('div', 'row st-row st-btns'); [['⫷', 'left', 'Align left'], ['⫿', 'hcenter', 'Align horizontal centre'], ['⫸', 'right', 'Align right'], ['⤒', 'top', 'Align top'], ['⫼', 'vcenter', 'Align vertical centre'], ['⤓', 'bottom', 'Align bottom']].forEach(([t, how, tip]) => { const b = el('button', 'btn sm', t); b.title = tip; b.onclick = () => align(how); arow1.appendChild(b); }); al.appendChild(arow1);
    const arow2 = el('div', 'row st-row st-btns'); [['⫴ Distribute H', 'h'], ['⫵ Distribute V', 'v']].forEach(([t, ax]) => { const b = el('button', 'btn sm', t); b.onclick = () => S().distribute(ax); arow2.appendChild(b); }); al.appendChild(arow2);
    /* --- select --- */
    const se = sec('Select');
    const srow1 = el('div', 'row st-row st-btns');
    [['All', 'sel.all'], ['None', 'sel.none'], ['Invert', 'sel.invert'], ['Similar', 'sel.similar'], ['Same Fill', 'sel.sameFillColor'], ['Same Stroke', 'sel.sameStrokeColor'], ['Same Appearance', 'sel.sameAppearance'], ['Same Shape Type', 'sel.sameShapeType']].forEach(([t, id]) => { const b = el('button', 'btn sm', t); b.onclick = () => S().Cmd.run(id); srow1.appendChild(b); });
    se.appendChild(srow1);
    const srow2 = el('div', 'row st-row st-btns');
    [['Group', 'obj.group'], ['Ungroup', 'obj.ungroup'], ['Lock', 'obj.lock'], ['Unlock All', 'obj.unlockAll'], ['Hide', 'obj.hide'], ['Show All', 'obj.showAll'], ['Delete', 'obj.delete']].forEach(([t, id]) => { const b = el('button', 'btn sm', t); b.onclick = () => S().Cmd.run(id); srow2.appendChild(b); });
    se.appendChild(srow2);
    /* --- options --- */
    const op = sec('Options');
    const chk = (label, k, def, after) => { const w = el('label', 'chk'); w.innerHTML = `<input type="checkbox"><span>${label}</span>`; const i = w.querySelector('input'); i.checked = !!opt(k, def); i.onchange = () => { ts()[k] = i.checked; T().saveTS(); after && after(i.checked); P().requestRender(); }; op.appendChild(w); return i; };
    chk('Lock proportions', 'lockProp', false, () => refreshUI());
    chk('Show bounding box', 'bbox', true); chk('Highlight objects under the pointer', 'hover', true);
    const setChk = (label, key) => { const w = el('label', 'chk'); w.innerHTML = `<input type="checkbox"><span>${label}</span>`; const i = w.querySelector('input'); i.checked = !!(P().Settings && P().Settings[key]); i.onchange = () => { P().Settings[key] = i.checked; P().saveSettings && P().saveSettings(); if (U().buildMenubar) U().buildMenubar(); }; op.appendChild(w); };
    setChk('Snap to objects & canvas', 'snapPoint'); setChk('Smart Guides', 'smartGuides'); setChk('Snap to grid', 'snapGrid');
    const nrow = el('div', 'row st-row'); nrow.appendChild(numField('Nudge step', 'nudge', 'px')); op.appendChild(nrow); const ni = nrow.querySelector('input'); ni.value = opt('nudge', 1); ni.onchange = () => { ts().nudge = Math.max(0.1, +ni.value || 1); T().saveTS(); };
    ui.status = el('p', 'hint st-status'); wrap.appendChild(ui.status);
    refreshUI();
  }
  function refreshUI() {
    const ui = St.ui; if (!ui || !ui.wrap.isConnected) return;
    const ls = sel(); const b = ls.length ? union(ls) : null; const r = ref();
    const set = (k, v) => { const i = ui.inputs[k]; if (!i || document.activeElement === i) return; i.value = v == null || isNaN(v) ? '' : Math.round(v * 10) / 10; i.disabled = v == null; };
    set('x', b && b.x); set('y', b && b.y); set('w', b && b.w); set('h', b && b.h);
    set('rot', r ? (r._rot || 0) : null); set('sx', r ? (r._sx || 1) * 100 : null); set('sy', r ? (r._sy || 1) * 100 : null);
    set('op', ls.length ? (r && r.opacity != null ? r.opacity : 1) * 100 : null);
    const vec = ls.filter(l => l.type === 'vector'); const v0 = vec[0] || (r && r.type === 'text' ? r : null);
    const col = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : (c && c.color) || '#000000';
    if (v0) { ui.fill.value = col(v0.type === 'text' ? v0.text.color : v0.shape.fill); ui.stroke.value = col(v0.type === 'text' ? '#000000' : v0.shape.stroke); set('sw', v0.type === 'text' ? null : (v0.shape.strokeWidth || 0)); }
    else set('sw', null);
    ui.lock.classList.toggle('on', !!opt('lockProp', false)); ui.lock.textContent = opt('lockProp', false) ? '🔒' : '🔗';
    [...ui.alignSeg.children].forEach(bt => bt.classList.toggle('on', bt.textContent === opt('alignTo', 'Selection')));
    ui.status.textContent = ls.length ? `${ls.length} object${ls.length > 1 ? 's' : ''} selected · ${ls.map(l => l.type).filter((t, i, a) => a.indexOf(t) === i).join(', ')}${ls.some(l => l.locked) ? ' · contains locked' : ''}` : 'Click an object · Shift-click adds · drag on empty canvas to marquee · Alt-drag duplicates · Ctrl/⌘-click selects inside a group.';
  }
  function commitField(k, v) {
    if (isNaN(v)) { refreshUI(); return; }
    const ls = selUnlocked(); const b = ls.length ? union(ls) : null; const r = ref();
    if (!b) { refreshUI(); return; }
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2; const lock = !!opt('lockProp', false);
    if (k === 'x') return void moveSelection(v - b.x, 0, 'Set X');
    if (k === 'y') return void moveSelection(0, v - b.y, 'Set Y');
    if (k === 'w' && b.w > 0 && v > 0) { const s = v / b.w; return void transformSelection(about(b.x, b.y, matS(s, lock ? s : 1)), 'Set Width'); }
    if (k === 'h' && b.h > 0 && v > 0) { const s = v / b.h; return void transformSelection(about(b.x, b.y, matS(lock ? s : 1, s)), 'Set Height'); }
    if (k === 'rot' && r) { const cur = r._rot || 0; const a = (v - cur) * Math.PI / 180; if (!a) return; return void transformSelection(about(cx, cy, matR(a)), 'Rotate'); }
    if (k === 'sx' && r) { const cur = (r._sx || 1) * 100; const s = v / cur; if (!s || s === 1) return; return void transformSelection(about(cx, cy, matS(s, lock ? s : 1)), 'Scale'); }
    if (k === 'sy' && r) { const cur = (r._sy || 1) * 100; const s = v / cur; if (!s || s === 1) return; return void transformSelection(about(cx, cy, matS(lock ? s : 1, s)), 'Scale'); }
    if (k === 'op') { ls.forEach(l => { l.opacity = Math.max(0, Math.min(1, v / 100)); P().invalidateLayer(l); }); P().History.pushFull('Opacity'); P().markDirty(); P().Bus.emit('layers'); P().requestRender(); return; }
    if (k === 'sw') { ls.forEach(l => { if (l.type === 'vector') { l.shape.strokeWidth = Math.max(0, v); if (v > 0 && (!l.shape.stroke || l.shape.stroke === 'none')) l.shape.stroke = '#000000'; l._vdirty = true; P().invalidateLayer(l); } }); P().History.pushFull('Stroke Width'); P().markDirty(); P().Bus.emit('props'); P().requestRender(); return; }
  }
  function setStyle(slot, color) {
    const ls = selUnlocked(); if (!ls.length) return;
    ls.forEach(l => {
      if (l.type === 'vector') { if (slot === 'fill') l.shape.fill = color; else { l.shape.stroke = color; if (color !== 'none' && !(l.shape.strokeWidth > 0)) l.shape.strokeWidth = 1; } l._vdirty = true; }
      else if (l.type === 'text' && slot === 'fill' && color !== 'none') l.text.color = color;
      P().invalidateLayer(l);
    });
    P().markDirty(); P().Bus.emit('props'); P().requestRender();
  }
  function align(how) {
    const to = opt('alignTo', 'Selection') === 'Canvas' ? 'artboard' : 'selection';
    const ls = selUnlocked(); if (!ls.length) { toast('Nothing selected', 'err'); return false; }
    const refB = (to === 'artboard' || ls.length === 1) ? { x: 0, y: 0, w: doc().width, h: doc().height } : union(ls);
    const snaps = snapAll(ls);
    ls.forEach(l => {
      const b = B(l); if (!b) return; let dx = 0, dy = 0;
      if (how === 'left') dx = refB.x - b.x; if (how === 'hcenter') dx = refB.x + refB.w / 2 - (b.x + b.w / 2); if (how === 'right') dx = refB.x + refB.w - (b.x + b.w);
      if (how === 'top') dy = refB.y - b.y; if (how === 'vcenter') dy = refB.y + refB.h / 2 - (b.y + b.h / 2); if (how === 'bottom') dy = refB.y + refB.h - (b.y + b.h);
      if (dx || dy) { U().translateObj(l, dx, dy); P().invalidateLayer(l); }
    });
    P().History.pushFull('Align ' + how); P().markDirty(); P().Bus.emit('sel-objects'); P().requestRender(); refreshUI(); return true;
  }

  /* ---------------- init ---------------- */
  function init() {
    if (!T() || !T().internals || !X()) return;
    const defs = T().internals.defs, handlers = T().internals.handlers;
    St.legacy = handlers.move;
    defs.move = Object.assign(defs.move || {}, {
      name: 'Selection Tool', key: 'V', icon: (defs.move && defs.move.icon) || 'i-move', grp: 'select', auto: true, cursor: false,
      hint: 'Click to select · Shift-click adds · drag empty canvas for a marquee · drag handles to scale (Shift = proportional, Alt = from centre) · drag just outside a corner or the top handle to rotate · Alt-drag duplicates · arrows nudge.',
      props: [{ k: 'stpanel', t: 'custom', render: renderPanel }]
    });
    handlers.move = handler;
    if (T().buildRail) { try { T().buildRail(); T().syncRail(); } catch (e) { /* ignore */ } }
    if (S() && S().Cmd) {
      Object.entries(CMDS).forEach(([id, [name, run]]) => { const prev = S().Cmd.map.get(id); if (!prev) S().Cmd.add(id, name, run, { group: id.startsWith('sel.') ? 'Select' : 'Object' }); else prev.run = run; });
      const mi = id => { const c = S().Cmd.map.get(id); return [c.name, c.key || '', () => S().Cmd.run(id), () => !doc()]; };
      if (U().addMenuItems) { U().addMenuItems('Select', [null, mi('sel.similar'), mi('sel.sameFillColor'), mi('sel.sameStrokeColor'), mi('sel.sameAppearance'), mi('sel.sameShapeType'), mi('sel.invert'), null, mi('sel.inside'), mi('sel.group')]); U().addMenuItems('Object', [null, mi('obj.flipH'), mi('obj.flipV'), mi('obj.rotate90'), mi('obj.unlockSel')]); if (U().buildMenubar) U().buildMenubar(); }
    }
    ['sel-objects', 'layers', 'history', 'props'].forEach(ev => P().Bus.on(ev, () => { if (T().active === 'move') refreshUI(); }));
    P().Bus.on('tool', () => { if (T().active !== 'move') { St.hover = null; setCursor('default'); } });
    const css = document.createElement('style');
    css.textContent = `.st-panel{display:flex;flex-direction:column;gap:6px}.st-sec{border-top:1px solid rgba(255,255,255,.08);padding-top:6px}.st-h{font-size:10px;letter-spacing:.08em;text-transform:uppercase;opacity:.7;margin-bottom:4px}.st-row{display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:center;margin-bottom:4px}.st-row.st-wh{grid-template-columns:1fr auto 1fr}.st-row.st-btns{display:flex;flex-wrap:wrap}.st-num{display:flex;align-items:center;gap:4px;min-width:0}.st-num span{flex:0 0 auto;min-width:14px;opacity:.8;font-size:11px;white-space:nowrap}.st-num input{width:0!important;min-width:52px;flex:1 1 52px;padding:3px 4px}.st-wh em{display:none}.st-num em{flex:0 0 auto;font-style:normal;opacity:.55;font-size:10px}.st-btns .btn{flex:0 0 auto}.st-lock{padding:2px 6px}.st-lock.on{background:#1473e6;color:#fff}.st-seg{display:flex;margin-bottom:4px}.st-seg button{flex:1}.st-seg button.on{background:#1473e6;color:#fff}.st-col{display:flex;align-items:center;gap:4px;min-width:0}.st-col span{font-size:11px;opacity:.8}.st-col input[type=color]{width:34px!important;height:24px;padding:0;border:0;background:none}.st-status{font-size:11px;opacity:.75}`;
    document.head.appendChild(css);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0)); else setTimeout(init, 0);

  window.SelectionTool = { state: St, hitAt, rootGroup, controlAt, bbox, union, transformSelection, moveSelection, duplicateSelection, align, setStyle, commitField, selectWhere, groupOf, selectable, handler, refreshUI, mat: { T: matT, S: matS, R: matR, about, mul } };
})();
