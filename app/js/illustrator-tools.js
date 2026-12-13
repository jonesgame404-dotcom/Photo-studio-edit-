/* ============================================================
   PHOTO ART STUDIO — illustrator-tools.js  (v1.7.0)
   Illustrator-parity behaviours for the 87 classic tools, audited
   against "All 80+ Adobe Illustrator Tools Explained".
   · arrow keys while dragging shapes (sides / points / cycles / rows /
     cols / corner radius) and Ctrl-drag star arm length
   · Enter opens a Tool Options dialog for the active tool
   · Liquify tools (Warp, Twirl, Pucker, Bloat, Scallop, Crystallize,
     Wrinkle) deform VECTOR paths — click-and-hold keeps applying
   · Anchor Point tool: click removes handles, click-drag pulls them
     out, dragging a handle moves it independently
   · Curvature tool: click to place points of an automatically curved
     path (double-click = corner, click first point closes)
   · Type tool: click-drag creates a text box; Area Type: click a closed
     path to fill it with text
   · Eyedropper copies fill / stroke / text appearance onto the selected
     object (Shift = only the fill or only the stroke under the pointer)
   · Zoom tool: drag sideways scrubs the zoom
   · Magic Wand selects objects with a similar fill (vector mode)
   · Lasso selects anchor points inside the loop (vector mode)
   · Direct Selection: Shift-click / marquee anchor selection, drag moves
     every selected anchor, works on live shapes, Delete removes anchors
   · Paintbrush / Pencil / Eraser work as vector tools on vector layers
     (Pencil closes when you end near the start, Alt closes a brush path,
     Eraser cuts pieces out of the selected path)
   · Delete Anchor Point + Shift keeps the curve shape
   · Blob Brush strokes truly merge with the blob they touch
   · Perspective grid: 1/2/3/4 switch planes, shapes drawn while the grid
     is open are projected onto the active plane, Perspective Selection
     moves objects in perspective (auto scale toward the vanishing point)
   · Free Transform: Enter picks Free Transform / Perspective Distort /
     Free Distort
   · Gradient tool: drag on a gradient-filled object to set its angle
   ============================================================ */
(function () {
  'use strict';
  const P = () => window.PAS, T = () => window.Tools, U = () => window.UI, S = () => window.Studio, V = () => window.VEC;
  let I = null, X = null, H = null, defs = null, D = null;
  const doc = () => P().Doc;
  const toast = (m, k) => { const u = U(); if (u && u.toast) u.toast(m, k); };
  const hint = m => P().Bus.emit('hint', m);
  const ts = id => T().ts(id);
  const z = () => P().View.zoom;
  const isVec = l => !!l && l.type === 'vector' && !!l.shape;
  const clone = o => JSON.parse(JSON.stringify(o));
  const st = { ap: null, cv: null, tx: null, zm: null, dm: null, vb: null, er: null, pm: null, liq: null, grad: null };

  /* wrap selected methods of an existing handler; fn receives the original as first arg */
  function wrap(id, fns) {
    const h = H[id]; if (!h) return;
    Object.keys(fns).forEach(k => {
      const orig = h[k];
      h[k] = function (...a) { return fns[k].call(h, orig ? orig.bind(h) : (() => { }), ...a); };
    });
  }
  function pointInPoly(pts, x, y) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function distToPoly(pts, x, y, closed) {
    let best = Infinity;
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1e-9;
      let t = ((x - a.x) * dx + (y - a.y) * dy) / L2; t = Math.max(0, Math.min(1, t));
      best = Math.min(best, Math.hypot(a.x + dx * t - x, a.y + dy * t - y));
    }
    return best;
  }
  /* Catmull-Rom style smooth handles for an anchor array */
  function smoothAnchors(A, closed, keepCorners) {
    const n = A.length; if (n < 2) return A;
    for (let i = 0; i < n; i++) {
      const a = A[i];
      if (keepCorners && a.corner) { a.ix = a.iy = a.ox = a.oy = 0; a.smooth = false; continue; }
      const hasPrev = closed || i > 0, hasNext = closed || i < n - 1;
      const prev = A[(i - 1 + n) % n], next = A[(i + 1) % n];
      let tx, ty;
      if (hasPrev && hasNext) { tx = (next.x - prev.x) / 6; ty = (next.y - prev.y) / 6; }
      else if (hasNext) { tx = (next.x - a.x) / 3; ty = (next.y - a.y) / 3; }
      else { tx = (a.x - prev.x) / 3; ty = (a.y - prev.y) / 3; }
      a.ox = hasNext ? tx : 0; a.oy = hasNext ? ty : 0; a.ix = hasPrev ? -tx : 0; a.iy = hasPrev ? -ty : 0; a.smooth = true;
    }
    return A;
  }
  function toPath(sh) { return window.StudioWarp && StudioWarp.toPathShape ? StudioWarp.toPathShape(sh) : null; }
  function ensurePath(l) { if (!isVec(l)) return false; if (l.shape.kind === 'path') return true; const ps = toPath(l.shape); if (!ps) return false; l.shape = ps; return true; }
  function dirty(l) { l._vdirty = true; l._pix = true; P().invalidateLayer(l); P().markDirty(); }
  function addLayer(l, label) { doc().layers.push(l); doc().active = doc().layers.length - 1; P().History.pushFull(label); P().Bus.emit('layers'); P().markDirty(); if (S() && S().setSel) S().setSel([l.id], l.id); }
  function pathStyle(id) {
    const s = ts(id); const C = P().Colors;
    return {
      fill: s.fillMode === 'None' ? 'none' : (s.fill || C.fg),
      stroke: s.strokeMode === 'None' ? 'none' : (s.stroke || C.fg),
      strokeWidth: s.sw ?? 4
    };
  }
  /* ---------- 1. arrow keys while dragging shapes ---------- */
  function shapeKeys() {
    const upd = (id, k, delta, min, max) => {
      const s = ts(id); s[k] = Math.max(min, Math.min(max, (s[k] ?? min) + delta));
      T().saveTS(); P().Bus.emit('props'); P().markDirty(); P().requestRender();
      hint(`${defs[id].name} · ${k} ${s[k]}`);
    };
    const arrowKey = (id, map) => e => {
      if (!(D.shape || D.gen)) return false;
      const m = map[e.key]; if (!m) return false;
      upd(id, ...m); return true;
    };
    const chain = (id, fn) => { const prev = H[id].key; H[id].key = e => (fn(e) || (prev ? prev(e) : false)); };
    chain('polygon', arrowKey('polygon', { ArrowUp: ['sides', 1, 3, 24], ArrowDown: ['sides', -1, 3, 24] }));
    chain('star', arrowKey('star', { ArrowUp: ['points', 1, 3, 30], ArrowDown: ['points', -1, 3, 30] }));
    chain('roundrect', arrowKey('roundrect', { ArrowUp: ['radius', 4, 0, 160], ArrowDown: ['radius', -4, 0, 160] }));
    chain('spiral', arrowKey('spiral', { ArrowUp: ['turns', 1, 1, 12], ArrowDown: ['turns', -1, 1, 12] }));
    chain('grid', arrowKey('grid', { ArrowUp: ['rows', 1, 1, 30], ArrowDown: ['rows', -1, 1, 30], ArrowRight: ['cols', 1, 1, 30], ArrowLeft: ['cols', -1, 1, 30] }));
    chain('polargrid', arrowKey('polargrid', { ArrowUp: ['circles', 1, 1, 24], ArrowDown: ['circles', -1, 1, 24], ArrowRight: ['spokes', 1, 4, 48], ArrowLeft: ['spokes', -1, 4, 48] }));
    /* Ctrl while dragging a star changes the arm length (inner radius) */
    wrap('star', {
      move(orig, pt, e) {
        const d = D.shape;
        if (d && e && (e.ctrlKey || e.metaKey)) {
          if (d.lockR1 == null) d.lockR1 = Math.max(4, Math.hypot(d.x1 - d.x0, d.y1 - d.y0));
          const r = Math.hypot(pt.x - d.x0, pt.y - d.y0);
          const s = ts('star'); s.inner = Math.max(10, Math.min(90, Math.round(r / d.lockR1 * 100)));
          T().saveTS(); P().markDirty(); return;
        }
        if (d) d.lockR1 = null;
        return orig(pt, e);
      },
      up(orig, pt, e) { const r = orig(pt, e); P().Bus.emit('props'); return r; }
    });
    ['rect', 'roundrect', 'ellipse', 'polygon', 'star', 'custom', 'line'].forEach(id => defs[id] && (defs[id].hint += ' · ↑/↓ while dragging adjusts the shape · Enter = options'));
    if (defs.star) defs.star.hint = 'Drag from centre to draw a star · ↑/↓ changes points · Ctrl-drag changes arm length · Enter = options';
    if (defs.spiral) defs.spiral.hint = 'Drag from the centre outward to draw a spiral · ↑/↓ changes the number of cycles.';
    if (defs.grid) defs.grid.hint = 'Drag to draw a rectangular grid · ↑/↓ rows · ←/→ columns.';
    if (defs.polargrid) defs.polargrid.hint = 'Drag from the centre to draw a polar grid · ↑/↓ circles · ←/→ spokes.';
    if (defs.roundrect) defs.roundrect.hint = 'Drag to draw a rounded rectangle (Shift = square) · ↑/↓ changes the corner roundness.';
  }

  /* ---------- 2. Enter → Tool Options dialog ---------- */
  function openToolOptions(id) {
    const d = defs[id]; if (!d) return false;
    const u = U(); if (!u || !u.openDialog) return false;
    const props = T().propsOf(id).filter(p => p.t !== 'note' && p.t !== 'custom');
    if (!props.length) { toast(d.name + ' has no options'); return false; }
    u.openDialog({
      title: d.name + ' Options', cls: 'tool-options',
      body: b => {
        const h = document.createElement('p'); h.className = 'hint'; h.textContent = d.hint || ''; b.appendChild(h);
        props.forEach(p => { try { if (u.fieldFor) b.appendChild(u.fieldFor(p, id)); } catch (e) { } });
      },
      buttons: [
        { label: 'Reset', onClick: close => { T().resetTS(id); if (typeof close === 'function') close(); openToolOptions(id); } },
        { label: 'OK', primary: true, onClick: close => { if (typeof close === 'function') close(); T().saveTS(); P().Bus.emit('props'); } }
      ]
    });
    return true;
  }
  function toolOptions() {
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target; if (t && t !== document.body && (/INPUT|TEXTAREA|SELECT|BUTTON/.test(t.tagName) || t.isContentEditable)) return;
      if (!doc() || document.querySelector('#modal-root .overlay')) return;
      if (T().editingText && T().editingText()) return;
      if (T().strokeActive) return;
      if (D.shape || D.gen || st.cv) return;
      /* let the tool's own Enter handling (pen/polygon-lasso commit, crop apply…) run first — it preventDefault()s */
      setTimeout(() => { if (e.defaultPrevented || document.querySelector('#modal-root .overlay')) return; if (T().strokeActive || D.shape || D.gen || st.cv) return; openToolOptions(T().active); }, 0);
    });
  }

  /* ---------- 3. Liquify on vector paths ---------- */
  function densify(l, step) {
    const sh = l.shape;
    if (sh.kind === 'path' && sh._dense) return true;
    const loops = V().flattenLoops(sh, 0.4).filter(lp => lp.length >= 2);
    if (!loops.length) return false;
    const closed = sh.kind === 'path' ? !!sh.closed : !(sh.kind === 'line' || sh.kind === 'arc' || sh.kind === 'spiral');
    const mk = lp => {
      const L = V().polyLength(lp, closed);
      const n = Math.max(8, Math.min(600, Math.round(L / step)));
      const pts = V().resamplePoly(lp, n, closed);
      return smoothAnchors(pts.map(p => ({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: true })), closed);
    };
    const keep = { fill: sh.fill, stroke: sh.stroke, strokeWidth: sh.strokeWidth, opacity: sh.opacity, fills: sh.fills, strokes: sh.strokes, dash: sh.dash, effects: sh.effects, live: sh.live };
    const out = { kind: 'path', closed, anchors: mk(loops[0]), _dense: true };
    Object.keys(keep).forEach(k => { if (keep[k] !== undefined) out[k] = keep[k]; });
    if (loops.length > 1) { out.subs = loops.slice(1).map(mk); out.compound = true; }
    l.shape = out; return true;
  }
  function liqVector(id, l, cx, cy, R, k, wx, wy, seed) {
    const rnd = a => { const v = Math.sin(a * 127.1 + seed) * 43758.5453; return v - Math.floor(v); };
    let any = false;
    X.anchorArrays(l.shape).forEach(({ a }) => {
      a.forEach((an, i) => {
        const dx = an.x - cx, dy = an.y - cy, d = Math.hypot(dx, dy);
        if (d >= R) return;
        const t = d / R, f = (1 - t) * (1 - t) * k;
        let mx = 0, my = 0;
        switch (id) {
          case 'warp': mx = wx * f * R * 0.22; my = wy * f * R * 0.22; break;
          case 'twirl': { const th = f * 0.28; const c = Math.cos(th), s = Math.sin(th); mx = cx + dx * c - dy * s - an.x; my = cy + dx * s + dy * c - an.y; break; }
          case 'pucker': mx = -dx * f * 0.22; my = -dy * f * 0.22; break;
          case 'bloat': mx = dx * f * 0.22; my = dy * f * 0.22; break;
          case 'scallop': { const w = 0.5 + 0.5 * Math.cos(i * 1.9); mx = -dx * f * 0.3 * w; my = -dy * f * 0.3 * w; break; }
          case 'crystallize': { const w = (i % 2) ? 1 : 0.08; mx = dx * f * 0.3 * w; my = dy * f * 0.3 * w; break; }
          case 'wrinkle': { mx = (rnd(i * 3.1 + 1) * 2 - 1) * f * R * 0.14; my = (rnd(i * 7.7 + 2) * 2 - 1) * f * R * 0.14; break; }
        }
        if (mx || my) { an.x += mx; an.y += my; any = true; }
      });
    });
    return any;
  }
  function liquifyVector() {
    const ids = ['warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystallize', 'wrinkle'];
    ids.forEach(id => {
      wrap(id, {
        down(orig, pt, e) {
          const l = P().activeLayer();
          if (!isVec(l)) return orig(pt, e);
          if (l.locked) { toast('Layer is locked', 'err'); return; }
          const s = ts(id);
          const R = Math.max(6, (s.size ?? 60) / 2), k = Math.max(0.05, Math.min(1, (s.flow ?? 70) / 100));
          densify(l, Math.max(2, R / 4));
          st.liq = { id, l, x: pt.x, y: pt.y, R, k, any: false, seed: Math.random() * 100, timer: null };
          const once = () => { if (liqVector(id, l, st.liq.x, st.liq.y, R, k, st.liq.wx || 0, st.liq.wy || 0, st.liq.seed += 0.37)) { st.liq.any = true; dirty(l); } };
          once();
          if (id !== 'warp') st.liq.timer = setInterval(once, 50); /* click-and-hold keeps deforming */
        },
        move(orig, pt, e) {
          const q = st.liq; if (!q) return orig(pt, e);
          const dx = pt.x - q.x, dy = pt.y - q.y, dist = Math.hypot(dx, dy);
          if (dist < 0.5) return;
          q.wx = dx / dist; q.wy = dy / dist;
          if (q.id === 'warp') {
            const n = Math.max(1, Math.ceil(dist / Math.max(1.5, q.R * 0.2)));
            for (let i = 1; i <= n; i++) if (liqVector('warp', q.l, q.x + dx * i / n, q.y + dy * i / n, q.R, q.k, q.wx, q.wy, 0)) q.any = true;
            dirty(q.l);
          }
          q.x = pt.x; q.y = pt.y;
        },
        up(orig, pt, e) {
          const q = st.liq; if (!q) return orig(pt, e);
          st.liq = null; if (q.timer) clearInterval(q.timer);
          if (q.any) { P().History.pushFull(defs[id].name); P().Bus.emit('props'); }
        },
        cancel(orig) { if (st.liq) { if (st.liq.timer) clearInterval(st.liq.timer); st.liq = null; } return orig(); },
        overlay(orig, g) {
          orig(g);
          const q = st.liq; if (!q) return;
          g.save(); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1 / z(); g.beginPath(); g.arc(q.x, q.y, q.R, 0, Math.PI * 2); g.stroke(); g.restore();
        }
      });
      if (defs[id]) defs[id].hint = defs[id].hint.replace('pixels', 'the path or pixels') + ' Works on vector paths too — click and hold to keep deforming.';
    });
  }

  /* ---------- 4. Anchor Point tool ---------- */
  function anchorPointTool() {
    const orig = H.anchorpoint;
    H.anchorpoint = {
      down(pt, e) {
        if (!doc()) return;
        const tol = 10 / z();
        const handleHit = l => {
          if (!isVec(l) || l.shape.kind !== 'path') return null;
          let hh = null;
          X.anchorArrays(l.shape).forEach(({ a }) => a.forEach(an => {
            if (hh) return;
            if ((an.ox || an.oy) && Math.hypot(an.x + an.ox - pt.x, an.y + an.oy - pt.y) < tol) hh = { an, k: 'o' };
            else if ((an.ix || an.iy) && Math.hypot(an.x + an.ix - pt.x, an.y + an.iy - pt.y) < tol) hh = { an, k: 'i' };
          }));
          return hh;
        };
        const act = P().activeLayer();
        const ah = handleHit(act);
        if (ah) { st.ap = { l: act, mode: 'handle', an: ah.an, k: ah.k, moved: false }; return; }
        const l = X.firstVecAt(pt.x, pt.y, 14 / z());
        if (!isVec(l)) { toast('Click an anchor point to convert it', 'err'); return; }
        if (!ensurePath(l)) return;
        const sh = l.shape;
        const hh = handleHit(l);
        if (hh) { st.ap = { l, mode: 'handle', an: hh.an, k: hh.k, moved: false }; return; }
        const h = X.hitAnchor(sh, pt.x, pt.y, 12 / z());
        if (!h) { toast('Click an anchor point to convert it', 'err'); return; }
        st.ap = { l, mode: 'anchor', an: h.an, arr: h.arr, i: h.i, moved: false };
      },
      move(pt) {
        const s = st.ap; if (!s) return;
        const an = s.an;
        if (s.mode === 'handle') {
          if (s.k === 'o') { an.ox = pt.x - an.x; an.oy = pt.y - an.y; } else { an.ix = pt.x - an.x; an.iy = pt.y - an.y; }
          an.smooth = false; /* handles now move independently */
        } else {
          const dx = pt.x - an.x, dy = pt.y - an.y;
          if (!s.moved && Math.hypot(dx, dy) < 3 / z()) return;
          an.ox = dx; an.oy = dy; an.ix = -dx; an.iy = -dy; an.smooth = true;
        }
        s.moved = true; dirty(s.l);
      },
      up() {
        const s = st.ap; st.ap = null; if (!s) return;
        if (!s.moved && s.mode === 'anchor') {
          const an = s.an, has = !!(an.ox || an.oy || an.ix || an.iy);
          X.setSmooth(s.arr, s.i, !has);
          X.touch(s.l, has ? 'Corner Point' : 'Smooth Point');
          return;
        }
        if (s.moved) X.touch(s.l, 'Anchor Point');
      },
      cancel() { st.ap = null; },
      overlay(g) { if (orig && orig.overlay) orig.overlay(g); }
    };
    defs.anchorpoint.hint = 'Click a curved anchor to remove its handles · click-drag a corner anchor to pull handles out · drag a handle to move it on its own.';
  }

  /* ---------- 5. Curvature tool (Illustrator-style) ---------- */
  function curvatureTool() {
    const legacy = H.curvature;
    function buildShape(c) {
      const A = c.pts.map(p => ({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: !p.corner, corner: !!p.corner }));
      smoothAnchors(A, c.closed, true);
      A.forEach(a => delete a.corner);
      return Object.assign({ kind: 'path', anchors: A, closed: c.closed }, pathStyle('curvature'));
    }
    function commit() {
      const c = st.cv; st.cv = null; hint('');
      if (!c || c.pts.length < 2) { P().markDirty(); return; }
      const sh = buildShape(c);
      if (!c.closed) sh.fill = 'none';
      const l = P().createLayer({ type: 'vector', name: 'Curve', shape: sh });
      addLayer(l, 'Curvature Path');
    }
    H.curvature = {
      down(pt, e) {
        if (!doc()) return;
        const tol = 9 / z();
        if (!st.cv) {
          /* no path in progress: drag an anchor of an existing path, re-smoothing around it */
          const l = X.firstVecAt(pt.x, pt.y, 12 / z());
          if (isVec(l) && l.shape.kind === 'path') {
            const h = X.hitAnchor(l.shape, pt.x, pt.y, 10 / z());
            if (h) { st.cvEdit = { l, h, moved: false }; return; }
          }
          st.cv = { pts: [], closed: false };
          hint('Curvature · click to add points (path curves automatically) · double-click a point = corner · click the first point to close · Enter commits');
        }
        const c = st.cv;
        if (c.pts.length > 2 && Math.hypot(pt.x - c.pts[0].x, pt.y - c.pts[0].y) < tol) { c.closed = true; commit(); return; }
        const hitI = c.pts.findIndex(p => Math.hypot(p.x - pt.x, p.y - pt.y) < tol);
        if (hitI >= 0) { c.drag = hitI; if (e && e.altKey) c.pts[hitI].corner = !c.pts[hitI].corner; P().markDirty(); return; }
        c.pts.push({ x: pt.x, y: pt.y, corner: !!(e && e.altKey) });
        c.drag = c.pts.length - 1;
        P().markDirty();
      },
      move(pt) {
        if (st.cvEdit) {
          const ed = st.cvEdit, an = ed.h.an; an.x = pt.x; an.y = pt.y; ed.moved = true;
          const arr = ed.h.arr, n = arr.length, closed = !!ed.l.shape.closed;
          [ed.h.i - 1, ed.h.i, ed.h.i + 1].forEach(j => {
            if (!closed && (j < 0 || j >= n)) return;
            const k = (j + n) % n, a = arr[k];
            if (!a.smooth && k !== ed.h.i) return;
            const prev = arr[(k - 1 + n) % n], next = arr[(k + 1) % n];
            const hp = closed || k > 0, hn = closed || k < n - 1;
            const tx = hp && hn ? (next.x - prev.x) / 6 : hn ? (next.x - a.x) / 3 : (a.x - prev.x) / 3;
            const ty = hp && hn ? (next.y - prev.y) / 6 : hn ? (next.y - a.y) / 3 : (a.y - prev.y) / 3;
            a.ox = hn ? tx : 0; a.oy = hn ? ty : 0; a.ix = hp ? -tx : 0; a.iy = hp ? -ty : 0; a.smooth = true;
          });
          dirty(ed.l); return;
        }
        const c = st.cv; if (!c) return;
        if (c.drag != null) { c.pts[c.drag].x = pt.x; c.pts[c.drag].y = pt.y; }
        c.hover = pt; P().markDirty();
      },
      up() {
        if (st.cvEdit) { const ed = st.cvEdit; st.cvEdit = null; if (ed.moved) X.touch(ed.l, 'Curvature'); return; }
        if (st.cv) st.cv.drag = null;
      },
      dblclick(pt) {
        const c = st.cv; if (!c) return;
        const i = c.pts.findIndex(p => Math.hypot(p.x - pt.x, p.y - pt.y) < 9 / z());
        if (i >= 0 && c.pts.length > 1) { c.pts[i].corner = !c.pts[i].corner; P().markDirty(); return; }
        commit();
      },
      key(e) {
        const c = st.cv; if (!c) return false;
        if (e.key === 'Enter') { commit(); return true; }
        if (e.key === 'Escape') { st.cv = null; hint(''); P().markDirty(); return true; }
        if (e.key === 'Backspace' || e.key === 'Delete') { c.pts.pop(); if (!c.pts.length) st.cv = null; P().markDirty(); return true; }
        return false;
      },
      cancel() { st.cv = null; st.cvEdit = null; hint(''); P().markDirty(); },
      overlay(g) {
        const c = st.cv; if (!c || !c.pts.length) return;
        const zz = z();
        g.save();
        if (c.pts.length >= 2) {
          const sh = buildShape(c); sh.fill = 'none'; sh.stroke = '#ffffff'; sh.strokeWidth = 1.5 / zz;
          try { g.strokeStyle = '#fff'; g.lineWidth = 1.5 / zz; g.stroke(P().shapePath(sh)); } catch (e) { }
        }
        if (c.hover && c.drag == null) {
          const last = c.pts[c.pts.length - 1];
          g.strokeStyle = 'rgba(255,255,255,.5)'; g.setLineDash([4 / zz, 4 / zz]); g.lineWidth = 1 / zz;
          g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(c.hover.x, c.hover.y); g.stroke(); g.setLineDash([]);
        }
        c.pts.forEach((p, i) => {
          g.fillStyle = i === 0 ? '#ffd666' : p.corner ? '#ff8a65' : '#fff'; g.strokeStyle = '#1473e6'; g.lineWidth = 1.4 / zz;
          g.beginPath(); g.arc(p.x, p.y, 4.5 / zz, 0, Math.PI * 2); g.fill(); g.stroke();
        });
        g.restore();
      }
    };
    defs.curvature.hint = 'Click to place points — the path curves through them automatically. Double-click a point for a corner, click the first point to close, Enter commits. Drag anchors of an existing path to reshape it.';
    defs.curvature.cursor = false;
    void legacy;
  }

  /* ---------- 6. Type tool drag = text box · Area Type click-on-path ---------- */
  function typeTools() {
    const textDown = H.text.down.bind(H.text);
    wrap('text', {
      down(orig, pt, e) { st.tx = { pt, e, x1: pt.x, y1: pt.y, moved: false }; },
      move(orig, pt) { const t = st.tx; if (!t) return; t.x1 = pt.x; t.y1 = pt.y; if (Math.hypot(pt.x - t.pt.x, pt.y - t.pt.y) > 10 / z()) t.moved = true; P().markDirty(); },
      up(orig, pt, e) {
        const t = st.tx; st.tx = null; if (!t) return;
        if (t.moved && H.areatype) {
          /* click-drag creates a text box (area type) */
          H.areatype.down(t.pt, t.e); H.areatype.move({ x: t.x1, y: t.y1 }); H.areatype.up({ x: t.x1, y: t.y1 });
          const l = P().activeLayer(); if (l && l.type === 'text' && T().setEditingText) { T().setEditingText(l); P().Bus.emit('props'); setTimeout(() => P().Bus.emit('focus-text'), 30); }
          return;
        }
        textDown(t.pt, t.e);
        return orig(pt, e);
      },
      cancel(orig) { st.tx = null; return orig(); },
      overlay(orig, g) {
        orig(g);
        const t = st.tx; if (!t || !t.moved) return;
        g.save(); g.strokeStyle = '#4da3ff'; g.lineWidth = 1 / z(); g.setLineDash([5 / z(), 4 / z()]);
        g.strokeRect(Math.min(t.pt.x, t.x1), Math.min(t.pt.y, t.y1), Math.abs(t.x1 - t.pt.x), Math.abs(t.y1 - t.pt.y)); g.restore();
      }
    });
    defs.text.hint = 'Click to add point text · click-drag to create a text box · click existing text to edit it.';
    /* Area Type: a plain click on a closed path turns that path into a text container */
    ['areatype', 'varea'].forEach(id => wrap(id, {
      down(orig, pt, e) { st.at = { pt, moved: false }; return orig(pt, e); },
      move(orig, pt, e) { if (st.at && Math.hypot(pt.x - st.at.pt.x, pt.y - st.at.pt.y) > 6 / z()) st.at.moved = true; return orig(pt, e); },
      up(orig, pt, e) {
        const a = st.at; st.at = null;
        if (a && !a.moved) {
          const l = X.firstVecAt(a.pt.x, a.pt.y, 6 / z());
          const closed = isVec(l) && (l.shape.kind !== 'path' || l.shape.closed) && l.shape.kind !== 'line';
          if (closed) {
            const b = P().shapeBounds(l.shape);
            /* create the text box over the path and hide the path's paint so it acts as the container */
            D.gen = { id: id === 'varea' ? 'va' : 'at', x0: b.x + 4, y0: b.y + 4, x1: b.x + b.w - 4, y1: b.y + b.h - 4 };
            orig({ x: b.x + b.w - 4, y: b.y + b.h - 4 }, e);
            l.shape.fill = 'none'; l.shape.stroke = 'none'; l.shape._textContainer = true; dirty(l);
            const tl = P().activeLayer(); if (tl && tl.type === 'text') { tl.name = (id === 'varea' ? 'Vertical ' : '') + 'Area Type (in path)'; tl.text.container = l.id; }
            P().History.pushFull('Area Type in Path');
            toast('Text placed inside the path', 'ok');
            return;
          }
        }
        return orig(pt, e);
      }
    }));
    if (defs.areatype) defs.areatype.hint = 'Drag a box — text wraps inside the area · or click a closed path to flow text inside it.';
  }

  /* ---------- 7. Eyedropper copies appearance ---------- */
  function styleOfLayer(l) {
    if (l.type === 'vector') return { fill: l.shape.fill, stroke: l.shape.stroke, strokeWidth: l.shape.strokeWidth, opacity: l.opacity };
    if (l.type === 'text') return { fill: l.text.color, stroke: (l.text.outline && l.text.outline.w) ? l.text.outline.color : 'none', strokeWidth: l.text.outline ? l.text.outline.w : 0, opacity: l.opacity, text: l.text };
    return null;
  }
  function eyedropperTool() {
    wrap('eyedropper', {
      down(orig, pt, e) {
        const tgt = P().activeLayer();
        const hit = I.pickLayerAt(pt.x, pt.y);
        if (!hit || hit === tgt || !tgt || tgt.locked || !(tgt.type === 'vector' || tgt.type === 'text') || !(hit.type === 'vector' || hit.type === 'text')) return orig(pt, e);
        const src = styleOfLayer(hit); if (!src) return orig(pt, e);
        let part = 'all';
        if (e && e.shiftKey) {
          /* Shift: only the fill OR the stroke, depending on where you click */
          let onStroke = false;
          if (hit.type === 'vector') { const loops = V().flattenLoops(hit.shape, 1); const sw = Math.max(3, (hit.shape.strokeWidth || 0) / 2 + 3 / z()); onStroke = loops.some(lp => distToPoly(lp, pt.x, pt.y, true) <= sw) && hit.shape.stroke && hit.shape.stroke !== 'none'; }
          part = onStroke ? 'stroke' : 'fill';
        }
        const applyFill = part !== 'stroke', applyStroke = part !== 'fill';
        if (tgt.type === 'vector') {
          if (applyFill && src.fill !== undefined) tgt.shape.fill = typeof src.fill === 'object' ? clone(src.fill) : src.fill;
          if (applyStroke) { tgt.shape.stroke = src.stroke; if (src.strokeWidth != null) tgt.shape.strokeWidth = src.strokeWidth; }
        } else {
          if (applyFill && typeof src.fill === 'string' && src.fill !== 'none') tgt.text.color = src.fill;
          if (applyStroke) { tgt.text.outline = tgt.text.outline || { w: 0, color: '#000000' }; tgt.text.outline.w = src.stroke && src.stroke !== 'none' ? (src.strokeWidth || 1) : 0; if (src.stroke && src.stroke !== 'none') tgt.text.outline.color = src.stroke; }
          if (part === 'all' && src.text) { ['font', 'size', 'bold', 'italic', 'weight', 'underline', 'charSpacing', 'lh'].forEach(k => { if (src.text[k] !== undefined) tgt.text[k] = src.text[k]; }); }
        }
        if (part === 'all' && hit.opacity != null) tgt.opacity = hit.opacity; /* transparency is copied too */
        if (typeof src.fill === 'string' && src.fill !== 'none' && applyFill) { P().Colors.fg = P().normalizeHex ? P().normalizeHex(src.fill) : src.fill; P().Bus.emit('colors'); }
        dirty(tgt); P().History.pushFull('Eyedropper'); P().Bus.emit('layers'); P().Bus.emit('props');
        toast(part === 'all' ? 'Appearance copied to the selected object' : (part === 'fill' ? 'Fill copied' : 'Stroke copied'), 'ok');
      }
    });
    defs.eyedropper.hint = 'Click to pick a colour (Alt = background). With an object selected, click another object to copy its fill, stroke and transparency — Shift copies only the fill or only the stroke you click on.';
  }

  /* ---------- 8. Zoom scrub ---------- */
  function zoomTool() {
    const zoomDown = H.zoom.down.bind(H.zoom);
    wrap('zoom', {
      down(orig, pt, e) { st.zm = { sx: pt.sx, sy: pt.sy, z0: z(), moved: false, e: { altKey: e.altKey, shiftKey: e.shiftKey }, pt }; },
      move(orig, pt) {
        const q = st.zm; if (!q) return;
        const dx = pt.sx - q.sx;
        if (!q.moved && Math.abs(dx) < 5) return;
        q.moved = true;
        P().setZoom(Math.max(0.02, Math.min(64, q.z0 * Math.pow(2, dx / 160))), q.sx, q.sy); /* drag right = in, left = out */
      },
      up(orig) { const q = st.zm; st.zm = null; if (!q) return; if (!q.moved) zoomDown(q.pt, q.e); },
      cancel() { st.zm = null; }
    });
    defs.zoom.hint = 'Click to zoom in · Alt-click to zoom out · drag sideways to scrub the zoom smoothly.';
  }

  /* ---------- 9. Magic wand: similar fill (vector) ---------- */
  function colorDist(a, b) {
    const h = c => { c = String(c || '').replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join(''); const n = parseInt(c, 16); return isNaN(n) ? null : [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const A = h(a), B = h(b); if (!A || !B) return a === b ? 0 : 999;
    return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
  }
  function magicWand() {
    wrap('magic', {
      down(orig, pt, e) {
        const s = ts('magic');
        const hit = I.pickLayerAt(pt.x, pt.y);
        const objLike = l => l && (l.type === 'vector' || l.type === 'text');
        if (objLike(hit)) {
          const style = styleOfLayer(hit);
          const fillKey = l => { const f = styleOfLayer(l); return f ? f.fill : null; };
          const tol = (s.tol ?? 40) * 1.2;
          const same = l => {
            const f = fillKey(l); if (f == null) return false;
            if (typeof style.fill === 'object' || typeof f === 'object') return JSON.stringify(f) === JSON.stringify(style.fill);
            if (style.fill === 'none' || f === 'none') return f === style.fill;
            return colorDist(f, style.fill) <= tol;
          };
          const ids = doc().layers.filter(l => objLike(l) && l.visible !== false && !l.locked && same(l)).map(l => l.id);
          const cur = (e && e.shiftKey && doc().selIds) ? doc().selIds : [];
          const all = [...new Set([...cur, ...ids])];
          if (S() && S().setSel) S().setSel(all, hit.id); else { doc().active = P().layerIndex(hit.id); }
          P().Bus.emit('layers'); P().markDirty();
          toast(`${all.length} object${all.length === 1 ? '' : 's'} with a similar fill selected`, 'ok');
          return;
        }
        /* raster mode — never rasterise a vector/text layer to sample it */
        const l = P().activeLayer();
        if (l && l.type !== 'raster' && s.sample !== 'Composite') { const keep = s.sample; s.sample = 'Composite'; try { return orig(pt, e); } finally { s.sample = keep; } }
        return orig(pt, e);
      }
    });
    defs.magic.hint = 'Click an object to select every object with a similar fill (Shift adds) · on pixels, selects a contiguous area of similar colour.';
  }

  /* ---------- 10. Lasso selects anchor points (vector) ---------- */
  function lassoTool() {
    wrap('lasso', {
      up(orig, pt, e) {
        const d = D.lasso;
        const act = P().activeLayer();
        if (!d || d.pts.length < 3 || !isVec(act)) return orig(pt, e);
        const poly = d.pts;
        const cand = doc().layers.filter(l => isVec(l) && l.visible !== false && !l.locked);
        const hits = [];
        cand.forEach(l => {
          const probe = l.shape.kind === 'path' ? l.shape : toPath(l.shape);
          if (!probe) return;
          const inside = []; X.anchorArrays(probe).forEach(({ a }) => a.forEach((an, i) => { if (pointInPoly(poly, an.x, an.y)) inside.push(an); }));
          if (inside.length) hits.push({ l, probe, inside });
        });
        if (!hits.length) return orig(pt, e);
        D.lasso = null;
        const add = e && e.shiftKey;
        hits.forEach(h => {
          if (h.l.shape !== h.probe) h.l.shape = h.probe; /* live shape → editable path */
          X.anchorArrays(h.l.shape).forEach(({ a }) => a.forEach(an => { if (!add) an.sel = false; }));
          h.inside.forEach(an => { an.sel = true; });
          dirty(h.l);
        });
        doc().layers.forEach(l => { if (isVec(l) && !hits.some(h => h.l === l) && !add) X.anchorArrays(l.shape).forEach(({ a }) => a.forEach(an => { an.sel = false; })); });
        const first = hits.find(h => h.l === act) || hits[0];
        doc().active = P().layerIndex(first.l.id);
        if (S() && S().setSel) S().setSel(hits.map(h => h.l.id), first.l.id);
        const n = hits.reduce((s, h) => s + h.inside.length, 0);
        toast(`${n} anchor point${n === 1 ? '' : 's'} selected — switch to Direct Selection (A) to move them`, 'ok');
        P().Bus.emit('layers'); P().markDirty();
      }
    });
    defs.lasso.hint = 'Draw a loop. On pixels it becomes a selection; around a vector path it selects the anchor points inside the loop.';
  }

  /* ---------- 11. Direct Selection upgrades ---------- */
  function directTool() {
    const sel = sh => { const out = []; X.anchorArrays(sh).forEach(({ a }) => a.forEach(an => { if (an.sel) out.push(an); })); return out; };
    wrap('direct', {
      down(orig, pt, e) {
        const l = P().activeLayer();
        const tol = 8 / z();
        if (isVec(l) && l.shape.kind !== 'path') {
          /* allow anchor editing on live shapes: convert when an anchor is grabbed */
          const probe = toPath(l.shape);
          if (probe && probe.anchors.some(a => Math.hypot(a.x - pt.x, a.y - pt.y) < tol)) { l.shape = probe; dirty(l); }
        }
        if (isVec(l) && l.shape.kind === 'path') {
          const A = l.shape.anchors;
          const i = A.findIndex(a => Math.hypot(a.x - pt.x, a.y - pt.y) < tol);
          if (i >= 0) {
            if (e && e.shiftKey) A[i].sel = !A[i].sel;
            else if (!A[i].sel) { X.anchorArrays(l.shape).forEach(({ a }) => a.forEach(an => { an.sel = false; })); A[i].sel = true; }
            st.dsel = { l, i, last: { x: pt.x, y: pt.y } };
            return orig(pt, e);
          }
          const onHandle = A.some(a => ((a.ox || a.oy) && Math.hypot(a.x + a.ox - pt.x, a.y + a.oy - pt.y) < tol) || ((a.ix || a.iy) && Math.hypot(a.x + a.ix - pt.x, a.y + a.iy - pt.y) < tol));
          if (!onHandle && !I.pickLayerAt(pt.x, pt.y)) {
            /* marquee over empty canvas selects anchors */
            st.dm = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y, add: !!(e && e.shiftKey) };
            return;
          }
        }
        return orig(pt, e);
      },
      move(orig, pt, e) {
        if (st.dm) { st.dm.x1 = pt.x; st.dm.y1 = pt.y; P().markDirty(); return; }
        const ds = st.dsel;
        if (ds && D.direct && D.direct.mode === 'anchor') {
          const dx = pt.x - ds.last.x, dy = pt.y - ds.last.y; ds.last = { x: pt.x, y: pt.y };
          const A = ds.l.shape.anchors;
          orig(pt, e);
          X.anchorArrays(ds.l.shape).forEach(({ a }) => a.forEach((an, j) => { if (an.sel && !(a === A && j === ds.i)) { an.x += dx; an.y += dy; } }));
          return;
        }
        return orig(pt, e);
      },
      up(orig, pt, e) {
        if (st.dm) {
          const m = st.dm; st.dm = null;
          const x0 = Math.min(m.x0, m.x1), x1 = Math.max(m.x0, m.x1), y0 = Math.min(m.y0, m.y1), y1 = Math.max(m.y0, m.y1);
          const l = P().activeLayer(); if (!isVec(l)) return;
          let n = 0;
          X.anchorArrays(l.shape).forEach(({ a }) => a.forEach(an => { const inside = an.x >= x0 && an.x <= x1 && an.y >= y0 && an.y <= y1; if (!m.add) an.sel = inside; else if (inside) an.sel = true; if (an.sel) n++; }));
          if (n) hint(`${n} anchor point${n === 1 ? '' : 's'} selected · drag to move · Delete removes`);
          P().markDirty(); return;
        }
        st.dsel = null;
        return orig(pt, e);
      },
      key(orig, e) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          const l = P().activeLayer();
          if (isVec(l) && l.shape.kind === 'path' && sel(l.shape).length) {
            X.anchorArrays(l.shape).forEach(({ a }) => { for (let i = a.length - 1; i >= 0 && a.length > 2; i--) if (a[i].sel) a.splice(i, 1); });
            X.touch(l, 'Delete Anchor Points'); return true;
          }
        }
        return orig ? orig(e) : false;
      },
      overlay(orig, g) {
        orig(g);
        const m = st.dm; if (!m) return;
        g.save(); g.strokeStyle = '#fff'; g.lineWidth = 1 / z(); g.setLineDash([4 / z(), 3 / z()]);
        g.strokeRect(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1), Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0)); g.restore();
      }
    });
    defs.direct.hint = 'Click an anchor or handle and drag · Shift-click adds anchors · drag on empty canvas for an anchor marquee · Delete removes selected anchors · works on rectangles and ellipses too.';
  }

  /* ---------- 12. Brush / Pencil / Eraser as vector tools ---------- */
  function vectorDrawTools() {
    const schema = I.SCHEMAS.brush;
    if (!schema.some(p => p.k === 'drawAs')) schema.unshift({ k: 'drawAs', t: 'select', label: 'Draw as', opts: ['Auto', 'Pixels', 'Vector path'], def: 'Auto', only: ['brush', 'pencil', 'eraser'] });
    const wantVector = id => {
      const s = ts(id); const mode = s.drawAs || 'Auto';
      if (mode === 'Vector path') return true;
      if (mode === 'Pixels') return false;
      const l = P().activeLayer();
      return !!l && (l.type === 'vector' || l.type === 'text');
    };
    const makeStroke = (id, pts, closed) => {
      const s = ts(id);
      const pt2 = I.simplify(pts, 1.5 + (id === 'pencil' ? 1.5 : 3));
      if (pt2.length < 2) return null;
      const A = smoothAnchors(pt2.map(p => ({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: true })), closed);
      return { kind: 'path', anchors: A, closed, fill: closed ? P().Colors.fg : 'none', stroke: P().Colors.fg, strokeWidth: Math.max(1, Math.round((s.size || 46) / 6)), opacity: (s.opacity ?? 100) / 100 };
    };
    ['brush', 'pencil'].forEach(id => wrap(id, {
      down(orig, pt, e) {
        if (!wantVector(id)) return orig(pt, e);
        st.vb = { id, pts: [{ x: pt.x, y: pt.y }], alt: !!(e && e.altKey) };
      },
      move(orig, pt, e) {
        const b = st.vb; if (!b) return orig(pt, e);
        const last = b.pts[b.pts.length - 1];
        if (Math.hypot(pt.x - last.x, pt.y - last.y) > 1.5 / z()) b.pts.push({ x: pt.x, y: pt.y });
        if (e && e.altKey) b.alt = true;
        P().markDirty();
      },
      up(orig, pt, e) {
        const b = st.vb; if (!b) return orig(pt, e);
        st.vb = null;
        if (b.pts.length < 3) { P().markDirty(); return; }
        const first = b.pts[0], last = b.pts[b.pts.length - 1];
        const near = Math.hypot(first.x - last.x, first.y - last.y) < 14 / z();
        const closed = id === 'pencil' ? near : (b.alt || (e && e.altKey) || near);
        const sh = makeStroke(id, b.pts, closed); if (!sh) return;
        const l = P().createLayer({ type: 'vector', name: id === 'pencil' ? 'Pencil Path' : 'Brush Path', shape: sh });
        addLayer(l, defs[id].name);
        hint(closed ? 'Closed path created' : (id === 'brush' ? 'Hold Alt before releasing to close the path' : 'End near the start to close the path'));
      },
      cancel(orig) { st.vb = null; return orig(); },
      overlay(orig, g) {
        orig(g);
        const b = st.vb; if (!b || b.pts.length < 2) return;
        const s = ts(b.id);
        g.save(); g.strokeStyle = P().Colors.fg; g.lineWidth = Math.max(1, (s.size || 46) / 6); g.lineJoin = g.lineCap = 'round';
        g.beginPath(); g.moveTo(b.pts[0].x, b.pts[0].y); b.pts.forEach(p => g.lineTo(p.x, p.y)); g.stroke(); g.restore();
      }
    }));
    defs.brush.name = 'Paintbrush Tool';
    defs.brush.hint = 'Paint with the foreground colour. On a vector layer it draws a smooth vector path (hold Alt to close it) · [ ] change the size · Enter = options.';
    defs.pencil.hint = 'Draw freehand. On a vector layer it draws a vector path — end near the start to close it · [ ] change the size.';
    /* eraser on a vector layer cuts the erased area out of the selected path */
    wrap('eraser', {
      down(orig, pt, e) {
        const l = P().activeLayer();
        if (!wantVector('eraser') || !isVec(l)) return orig(pt, e);
        if (l.locked) { toast('Layer is locked', 'err'); return; }
        const s = ts('eraser'); const Dd = doc();
        const c = P().makeCanvas(Dd.width, Dd.height), g = P().ctx2d(c);
        st.er = { l, c, g, size: s.size || 46, last: { x: pt.x, y: pt.y }, pts: [{ x: pt.x, y: pt.y }] };
        I.stamp(g, pt.x, pt.y, st.er.size, 100, '#ffffff', 1, 'Round', 0);
      },
      move(orig, pt, e) {
        const r = st.er; if (!r) return orig(pt, e);
        I.forEachStamp(r.last.x, r.last.y, pt.x, pt.y, Math.max(1, r.size * 0.2), (x, y) => I.stamp(r.g, x, y, r.size, 100, '#ffffff', 1, 'Round', 0));
        r.last = { x: pt.x, y: pt.y }; r.pts.push(r.last); P().markDirty();
      },
      up(orig, pt, e) {
        const r = st.er; if (!r) return orig(pt, e);
        st.er = null;
        const l = r.l, Dd = doc();
        const cov = P().makeCanvas(Dd.width, Dd.height), cg = P().ctx2d(cov);
        const cl = clone(l.shape); cl.fill = '#ffffff'; cl.stroke = 'none'; delete cl.fills; delete cl.strokes; delete cl.effects; delete cl.live;
        if (cl.kind === 'line' || (cl.kind === 'path' && !cl.closed)) { cl.stroke = '#ffffff'; cl.strokeWidth = Math.max(1, l.shape.strokeWidth || 1); cl.fill = 'none'; }
        try { P().drawShape(cg, cl); } catch (err) { return; }
        cg.globalCompositeOperation = 'destination-out'; cg.drawImage(r.c, 0, 0);
        const img = cg.getImageData(0, 0, Dd.width, Dd.height);
        const loops = V().traceLoops(img, { x: 0, y: 0, w: Dd.width, h: Dd.height }, 1.2);
        const shp = V().loopsToShape(loops, { fill: l.shape.fill, stroke: l.shape.stroke, strokeWidth: l.shape.strokeWidth });
        if (!shp) { doc().layers.splice(P().layerIndex(l.id), 1); doc().active = Math.max(0, doc().layers.length - 1); P().History.pushFull('Eraser'); P().Bus.emit('layers'); P().markDirty(); toast('Object erased'); return; }
        ['opacity', 'fills', 'strokes', 'dash', 'effects'].forEach(k => { if (l.shape[k] !== undefined) shp[k] = l.shape[k]; });
        l.shape = shp; X.touch(l, 'Eraser'); P().Bus.emit('props');
      },
      cancel(orig) { st.er = null; return orig(); },
      overlay(orig, g) {
        orig(g);
        const r = st.er; if (!r) return;
        g.save(); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = r.size; g.lineJoin = g.lineCap = 'round'; g.globalAlpha = .45;
        g.beginPath(); g.moveTo(r.pts[0].x, r.pts[0].y); r.pts.forEach(p => g.lineTo(p.x, p.y)); g.stroke(); g.restore();
      }
    });
    defs.eraser.hint = 'Erase pixels — or, on a selected vector object, drag to cut the erased area out of the path · [ ] change the size.';
  }

  /* ---------- 13. Delete Anchor Point + Shift keeps the shape ---------- */
  function bez(p0, p1, p2, p3, t) { const u = 1 - t; return { x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x, y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y }; }
  function fitSegment(a, b, samples) {
    /* fit handle lengths along fixed tangent directions (Schneider) */
    let t1 = { x: a.ox || 0, y: a.oy || 0 }, t2 = { x: b.ix || 0, y: b.iy || 0 };
    const n1 = Math.hypot(t1.x, t1.y), n2 = Math.hypot(t2.x, t2.y);
    if (n1 < 1e-6) { const d = { x: samples[1].x - a.x, y: samples[1].y - a.y }; const n = Math.hypot(d.x, d.y) || 1; t1 = { x: d.x / n, y: d.y / n }; } else t1 = { x: t1.x / n1, y: t1.y / n1 };
    if (n2 < 1e-6) { const d = { x: samples[samples.length - 2].x - b.x, y: samples[samples.length - 2].y - b.y }; const n = Math.hypot(d.x, d.y) || 1; t2 = { x: d.x / n, y: d.y / n }; } else t2 = { x: t2.x / n2, y: t2.y / n2 };
    const u = [0]; for (let i = 1; i < samples.length; i++) u.push(u[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y));
    const L = u[u.length - 1] || 1; for (let i = 0; i < u.length; i++) u[i] /= L;
    let c11 = 0, c12 = 0, c22 = 0, x1 = 0, x2 = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = u[i], w = 1 - t;
      const b1 = 3 * w * w * t, b2 = 3 * w * t * t;
      const A1 = { x: t1.x * b1, y: t1.y * b1 }, A2 = { x: t2.x * b2, y: t2.y * b2 };
      c11 += A1.x * A1.x + A1.y * A1.y; c12 += A1.x * A2.x + A1.y * A2.y; c22 += A2.x * A2.x + A2.y * A2.y;
      const base = bez(a, a, b, b, t);
      const tmp = { x: samples[i].x - base.x, y: samples[i].y - base.y };
      x1 += A1.x * tmp.x + A1.y * tmp.y; x2 += A2.x * tmp.x + A2.y * tmp.y;
    }
    const det = c11 * c22 - c12 * c12;
    let al1, al2;
    if (Math.abs(det) > 1e-9) { al1 = (x1 * c22 - x2 * c12) / det; al2 = (c11 * x2 - c12 * x1) / det; }
    if (!(al1 > 0) || !(al2 > 0) || !isFinite(al1) || !isFinite(al2)) { al1 = al2 = L / 3; }
    a.ox = t1.x * al1; a.oy = t1.y * al1; b.ix = t2.x * al2; b.iy = t2.y * al2;
    if (a.ix || a.iy) a.smooth = a.smooth && true;
  }
  function deleteAnchorShift() {
    wrap('delanchor', {
      down(orig, pt, e) {
        if (!(e && e.shiftKey)) return orig(pt, e);
        const l = X.firstVecAt(pt.x, pt.y, 14 / z());
        if (!isVec(l) || l.shape.kind !== 'path') return orig(pt, e);
        const h = X.hitAnchor(l.shape, pt.x, pt.y, 12 / z()); if (!h) return orig(pt, e);
        const arr = h.arr, n = arr.length, closed = h.main ? !!l.shape.closed : l.shape.subClosed !== false;
        if (n <= 2) return orig(pt, e);
        const i = h.i, pi = (i - 1 + n) % n, ni = (i + 1) % n;
        if (!closed && (i === 0 || i === n - 1)) return orig(pt, e);
        const a = arr[pi], m = arr[i], b = arr[ni];
        const samples = [];
        const seg = (p, q) => { const c1 = { x: p.x + (p.ox || 0), y: p.y + (p.oy || 0) }, c2 = { x: q.x + (q.ix || 0), y: q.y + (q.iy || 0) }; for (let k = 0; k <= 12; k++) samples.push(bez(p, c1, c2, q, k / 12)); };
        seg(a, m); samples.pop(); seg(m, b);
        arr.splice(i, 1);
        fitSegment(a, b, samples);
        X.touch(l, 'Delete Anchor (keep shape)');
        hint('Anchor removed — the curve was recalculated to keep its shape');
      }
    });
    defs.delanchor.hint = 'Click an anchor to remove it · hold Shift to recalculate the path so the shape stays the same.';
  }

  /* ---------- 14. Blob Brush true merge ---------- */
  function blobMerge() {
    wrap('blobbrush', {
      up(orig, pt, e) {
        const b = X.st.blob;
        const active = P().activeLayer();
        if (!b || !isVec(active) || !active.shape._blob || active.shape.fill !== P().Colors.fg) return orig(pt, e);
        /* union: paint the existing blob into the stroke mask, trace the whole thing, replace */
        X.st.blob = null;
        const Dd = doc();
        const cl = clone(active.shape); cl.fill = '#ffffff'; cl.stroke = 'none';
        try { P().drawShape(b.g, cl); } catch (err) { }
        const img = b.g.getImageData(0, 0, b.c.width, b.c.height);
        const loops = V().traceLoops(img, { x: 0, y: 0, w: Dd.width, h: Dd.height }, 1.7);
        const shp = V().loopsToShape(loops, { fill: P().Colors.fg, stroke: 'none', strokeWidth: 0 });
        if (!shp) return;
        shp._blob = true;
        active.shape = shp;
        X.touch(active, 'Blob Brush');
      }
    });
    defs.blobbrush.hint = 'Paint solid vector shapes — strokes that touch a blob of the same colour merge into it · [ ] change the size.';
  }

  /* ---------- 15. Perspective grid: planes, projection, perspective selection ---------- */
  const PLANES = ['left', 'right', 'floor', 'none'];
  function perspTools() {
    const ps = () => X.persp();
    const grid = () => { const p = ps(); if (!p) return null; if (p.cx == null) p.cx = Math.round(doc().width / 2); if (!p.plane) p.plane = 'left'; return p; };
    const setPlane = pl => { const p = grid(); if (!p) return; p.plane = pl; ts('perspective').ppplane = pl.charAt(0).toUpperCase() + pl.slice(1); T().saveTS(); P().Bus.emit('props'); hint(`Perspective · active plane: ${pl === 'floor' ? 'horizontal (3)' : pl === 'none' ? 'none (4) — draw flat' : pl + ' (' + (PLANES.indexOf(pl) + 1) + ')'}`); P().markDirty(); P().requestRender(); };
    const planeKey = e => { const p = ps(); if (!p || !p.active) return false; const i = ['1', '2', '3', '4'].indexOf(e.key); if (i < 0) return false; setPlane(PLANES[i]); return true; };
    function project(sh, plane) {
      const p = grid(); if (!p || plane === 'none') return false;
      const b = P().shapeBounds(sh); if (!b || b.w < 2 || b.h < 2) return false;
      const hy = p.horizonY, vxL = p.cx - p.vpDist, vxR = p.cx + p.vpDist;
      let f;
      if (plane === 'right') { const x0 = b.x; if (vxR - x0 < 20) return false; f = q => ({ x: q.x, y: hy + (q.y - hy) * (vxR - q.x) / (vxR - x0) }); }
      else if (plane === 'left') { const x0 = b.x + b.w; if (x0 - vxL < 20) return false; f = q => ({ x: q.x, y: hy + (q.y - hy) * (q.x - vxL) / (x0 - vxL) }); }
      else { const y0 = b.y + b.h; if (Math.abs(y0 - hy) < 20) return false; f = q => ({ x: p.cx + (q.x - p.cx) * (q.y - hy) / (y0 - hy), y: q.y }); }
      const src = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
      const dst = src.map(f);
      const Hm = homog(src, dst); if (!Hm) return false;
      V().transformShape(sh, Hm);
      sh._plane = plane;
      return true;
    }
    /* VEC.homography returns row-major [h0..h7] (u = (h0x+h1y+h2)/(h6x+h7y+1)); transformShape wants [a,b,c,d,e,f,g,h] with x' = (ax+cy+e)/w */
    function homog(src, dst) { const h = V().homography(src, dst); if (!h || h.some(v => !isFinite(v))) return null; return [h[0], h[3], h[1], h[4], h[2], h[5], h[6], h[7]]; }
    /* shapes drawn while the grid is open land on the active plane */
    ['rect', 'roundrect', 'ellipse', 'polygon', 'star', 'custom', 'line', 'arc', 'spiral', 'grid', 'polargrid', 'flare'].forEach(id => {
      if (!H[id]) return;
      wrap(id, {
        up(orig, pt, e) {
          const p = ps(); const before = doc() ? doc().layers.length : 0;
          const r = orig(pt, e);
          if (!p || !p.active || !p.plane || p.plane === 'none' || !doc() || doc().layers.length === before) return r;
          const l = doc().layers[doc().layers.length - 1];
          if (isVec(l) && project(l.shape, p.plane)) { dirty(l); P().History.pushFull('Shape in Perspective'); }
          return r;
        }
      });
      const prevKey = H[id].key; H[id].key = e => planeKey(e) || (prevKey ? prevKey(e) : false);
    });
    /* grid tool: opens the grid; Esc / double-click the widget closes it */
    wrap('perspective', {
      key(orig, e) { if (e.key === 'Escape') { const p = ps(); if (p && p.active) { p.active = false; toast('Perspective grid closed'); P().markDirty(); return true; } } return planeKey(e) || (orig ? orig(e) : false); }
    });
    P().Bus.on('tool', () => { const p = ps(); if (!p) return; if (T().active === 'perspective' || T().active === 'perspectivesel') { if (!p.active) { p.active = true; grid(); hint('Perspective grid open · 1 left · 2 right · 3 horizontal · 4 no plane · Esc closes the grid'); } P().markDirty(); } });
    P().Bus.on('doc', () => { st.pm = null; });
    /* perspective selection: drag an object along its plane */
    wrap('perspectivesel', {
      key(orig, e) { return planeKey(e) || (orig ? orig(e) : false); },
      down(orig, pt, e) {
        const p = grid(); if (!p) return;
        const hit = I.pickLayerAt(pt.x, pt.y);
        if (!hit || !(hit.type === 'vector' || hit.type === 'text') || hit.locked) return orig(pt, e);
        const b = X.layerB(hit); if (!b) return orig(pt, e);
        doc().active = P().layerIndex(hit.id); if (S() && S().setSel) S().setSel([hit.id], hit.id);
        st.pm = { l: hit, snap: X.snapLayer(hit), b, start: { x: pt.x, y: pt.y }, plane: (hit.shape && hit.shape._plane) || p.plane || 'none', moved: false };
      },
      move(orig, pt, e) {
        const m = st.pm; if (!m) return orig(pt, e);
        const p = grid(); const dx = pt.x - m.start.x, dy = pt.y - m.start.y;
        if (!m.moved && Math.hypot(dx, dy) < 2) return;
        m.moved = true;
        X.restoreLayer(m.l, m.snap);
        const hy = p.horizonY, vxL = p.cx - p.vpDist, vxR = p.cx + p.vpDist, b = m.b;
        let mat;
        const scaleAbout = (k, ox, oy) => [k, 0, 0, k, ox - ox * k, oy - oy * k];
        if (m.plane === 'right') { const x0 = b.x; const k = Math.max(0.05, (vxR - (x0 + dx)) / Math.max(1, vxR - x0)); mat = scaleAbout(k, vxR, hy); mat[5] += dy; }
        else if (m.plane === 'left') { const x0 = b.x + b.w; const k = Math.max(0.05, ((x0 + dx) - vxL) / Math.max(1, x0 - vxL)); mat = scaleAbout(k, vxL, hy); mat[5] += dy; }
        else if (m.plane === 'floor') { const y0 = b.y + b.h; const k = Math.max(0.05, ((y0 + dy) - hy) / Math.max(1, y0 - hy)); mat = scaleAbout(k, p.cx, hy); mat[4] += dx; }
        else mat = [1, 0, 0, 1, dx, dy];
        if (m.l.shape && m.l.shape.kind !== 'path') { try { V().transformShape(m.l.shape, [1, 0, 0, 1, 0, 0]); } catch (e) { } }
        X.xfApply(m.l, mat); P().markDirty(); P().requestRender();
      },
      up(orig, pt, e) {
        const m = st.pm; if (!m) return orig(pt, e);
        st.pm = null;
        if (m.moved) { P().History.pushFull('Perspective Move'); P().Bus.emit('props'); }
      },
      cancel(orig) { if (st.pm) { X.restoreLayer(st.pm.l, st.pm.snap); st.pm = null; P().markDirty(); } return orig(); }
    });
    /* proper two-point grid overlay (also visible with other tools while the grid is open) + plane widget */
    function drawGrid(g) {
      const p = grid(); if (!p) return;
      const Dd = doc(), zz = z();
      const hy = p.horizonY, vxL = p.cx - p.vpDist, vxR = p.cx + p.vpDist;
      const ext = Math.max(Dd.width, Dd.height) * 2;
      g.save(); g.lineWidth = 1 / zz;
      const col = pl => (p.plane === pl ? 'rgba(0,210,255,.75)' : 'rgba(0,210,255,.28)');
      /* walls: lines from each VP through the station line */
      for (let k = -12; k <= 12; k++) {
        const y = hy + k * 60;
        g.strokeStyle = col('left'); g.beginPath(); g.moveTo(vxL, hy); g.lineTo(p.cx + (p.cx - vxL) * 0.001, y); g.lineTo(p.cx - (vxL - p.cx) * 2 + (p.cx - vxL) * 0, y + (y - hy) * 1.0); g.stroke();
        g.strokeStyle = col('right'); g.beginPath(); g.moveTo(vxR, hy); g.lineTo(p.cx, y); g.lineTo(p.cx - (vxR - p.cx) * 1.0, y + (y - hy) * 1.0); g.stroke();
      }
      /* floor: lines converging to both VPs from the bottom edge */
      g.strokeStyle = col('floor');
      for (let k = -10; k <= 10; k++) { const x = p.cx + k * 90; g.beginPath(); g.moveTo(vxL, hy); g.lineTo(x, hy + ext); g.stroke(); g.beginPath(); g.moveTo(vxR, hy); g.lineTo(x, hy + ext); g.stroke(); }
      /* station line + horizon + VPs */
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.moveTo(p.cx, hy - ext); g.lineTo(p.cx, hy + ext); g.stroke();
      g.strokeStyle = 'rgba(255,214,102,.95)'; g.lineWidth = 1.5 / zz; g.beginPath(); g.moveTo(-ext, hy); g.lineTo(ext, hy); g.stroke();
      g.fillStyle = '#ffd666'; [vxL, vxR].forEach(x => { g.beginPath(); g.arc(x, hy, 5 / zz, 0, Math.PI * 2); g.fill(); });
      g.font = `${11 / zz}px Inter, system-ui, sans-serif`; g.fillText('horizon', 16 / zz, hy - 6 / zz);
      g.restore();
    }
    H.perspective.overlay = drawGrid; H.perspectivesel.overlay = g => { drawGrid(g); };
    const origOverlay = T().drawOverlay;
    T().drawOverlay = function (g) { origOverlay.call(this, g); const p = ps(); if (p && p.active && T().active !== 'perspective' && T().active !== 'perspectivesel') drawGrid(g); };
    const origScreen = T().drawScreenOverlay;
    T().drawScreenOverlay = function (g, dpr, vw, vh) {
      if (origScreen) origScreen.call(this, g, dpr, vw, vh);
      const p = ps(); if (!p || !p.active) return;
      /* plane widget (top-left): cube with the active plane highlighted */
      g.save(); g.setTransform(dpr || 1, 0, 0, dpr || 1, 0, 0);
      const x = 14, y = 14, s = 22;
      g.fillStyle = 'rgba(20,22,26,.85)'; g.fillRect(x - 6, y - 6, s * 2 + 60, s * 2 + 12);
      const face = (pts, on) => { g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath(); g.fillStyle = on ? 'rgba(0,210,255,.9)' : 'rgba(255,255,255,.18)'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke(); };
      face([[x, y + s * 0.5], [x + s, y + s], [x + s, y + s * 2], [x, y + s * 1.5]], p.plane === 'left');
      face([[x + s, y + s], [x + s * 2, y + s * 0.5], [x + s * 2, y + s * 1.5], [x + s, y + s * 2]], p.plane === 'right');
      face([[x, y + s * 0.5], [x + s, y], [x + s * 2, y + s * 0.5], [x + s, y + s]], p.plane === 'floor');
      g.fillStyle = '#fff'; g.font = '11px Inter, system-ui, sans-serif';
      g.fillText(p.plane === 'none' ? 'no plane (4)' : p.plane === 'floor' ? 'horizontal (3)' : p.plane + (p.plane === 'left' ? ' (1)' : ' (2)'), x + s * 2 + 8, y + s + 4);
      g.fillText('Esc closes', x + s * 2 + 8, y + s + 18);
      g.restore();
    };
    defs.perspective.hint = 'Opens the perspective grid. Drag to set the horizon, drag again for the vanishing points · 1/2/3/4 choose the plane shapes are drawn on · Esc closes the grid.';
    defs.perspectivesel.hint = 'Drag an object to move it along the active plane — it scales toward the vanishing point automatically · 1/2/3 switch planes · drag the horizon to edit the grid.';
    const closeGrid = () => { const p = ps(); if (p) { p.active = false; P().markDirty(); toast('Perspective grid closed'); } };
    defs.perspective.props = (defs.perspective.props || []).concat([{ k: 'ppclose', t: 'btn', label: 'Grid', btn: 'Close grid (Esc)', fn: closeGrid }]);
    defs.perspective.props.push({ k: 'ppplane', t: 'seg', label: 'Plane', opts: ['Left', 'Right', 'Floor', 'None'], def: 'Left' });
    P().Bus.on('props', () => { const p = ps(); if (!p || (T().active !== 'perspective' && T().active !== 'perspectivesel')) return; const want = String(ts('perspective').ppplane || 'Left').toLowerCase(); if (p.plane !== want && PLANES.includes(want)) { p.plane = want; P().markDirty(); } });
  }

  /* ---------- 16. Free Transform: Enter chooses the mode ---------- */
  function freeTransformModes() {
    const prevKey = H.freetransform.key;
    H.freetransform.key = e => {
      if (e.key === 'Enter' && !document.querySelector('#modal-root .overlay')) {
        const u = U(); if (!u || !u.openDialog) return false;
        u.openDialog({
          title: 'Free Transform', cls: 'tool-options',
          body: b => {
            b.innerHTML = '<p class="hint">Choose how to transform the selected object.</p>';
            const mk = (label, desc, fn) => { const btn = document.createElement('button'); btn.className = 'btn'; btn.style.cssText = 'display:block;width:100%;text-align:left;margin:6px 0'; btn.innerHTML = `<b>${label}</b><br><small>${desc}</small>`; btn.onclick = () => { const x = b.closest('.dialog').querySelector('header .x'); x ? x.click() : b.closest('.overlay').remove(); fn(); }; b.appendChild(btn); };
            mk('Free Transform', 'Scale, rotate and shear with the 8 handles', () => T().setActive('freetransform'));
            mk('Perspective Distort', 'Drag a corner — the opposite corner on that side mirrors it', () => { ts('freedistort').perspMode = true; T().saveTS(); T().setActive('freedistort'); hint('Perspective Distort · drag a corner'); });
            mk('Free Distort', 'Drag any corner independently', () => { ts('freedistort').perspMode = false; T().saveTS(); T().setActive('freedistort'); hint('Free Distort · drag any corner'); });
          },
          buttons: [{ label: 'Cancel', cancel: true, onClick: c => { if (typeof c === 'function') c(); } }]
        });
        return true;
      }
      return prevKey ? prevKey(e) : false;
    };
    if (H.freedistort) wrap('freedistort', { move(orig, pt, e) { if (ts('freedistort').perspMode && !(e && e.shiftKey)) e = Object.assign({}, { altKey: e && e.altKey, ctrlKey: e && e.ctrlKey }, { shiftKey: true }); return orig(pt, e); } });
    P().Bus.on('tool', () => { if (T().active !== 'freedistort') { const s = ts('freedistort'); if (s.perspMode) { s.perspMode = false; T().saveTS(); } } });
    defs.freetransform.hint = 'Drag the 8 handles to move, scale or rotate. Shift = constrain, Alt = from centre · press Enter to choose Free Transform / Perspective Distort / Free Distort.';
  }

  /* ---------- 17. Gradient tool on gradient-filled objects ---------- */
  function gradientTool() {
    wrap('gradient', {
      down(orig, pt, e) {
        const hit = I.pickLayerAt(pt.x, pt.y);
        const l = (isVec(hit) && hit.shape.fill && typeof hit.shape.fill === 'object' && hit.shape.fill.stops) ? hit : (() => { const a = P().activeLayer(); return isVec(a) && a.shape.fill && typeof a.shape.fill === 'object' && a.shape.fill.stops && P().hitShape(a.shape, pt.x, pt.y, 4 / z()) ? a : null; })();
        if (!l) return orig(pt, e);
        doc().active = P().layerIndex(l.id);
        st.grad = { l, start: { x: pt.x, y: pt.y }, snap: clone(l.shape.fill), moved: false };
      },
      move(orig, pt, e) {
        const q = st.grad; if (!q) return orig(pt, e);
        const dx = pt.x - q.start.x, dy = pt.y - q.start.y;
        if (Math.hypot(dx, dy) < 3 / z()) return;
        q.moved = true;
        const f = q.l.shape.fill;
        let a = Math.atan2(dy, dx) * 180 / Math.PI; if (e && e.shiftKey) a = Math.round(a / 45) * 45;
        f.angle = Math.round(((a % 360) + 360) % 360);
        if (f.type === 'radial') f.type = 'radial';
        dirty(q.l);
      },
      up(orig, pt, e) {
        const q = st.grad; if (!q) return orig(pt, e);
        st.grad = null;
        if (q.moved) { P().History.pushFull('Gradient Angle'); P().Bus.emit('props'); hint(`Gradient angle ${q.l.shape.fill.angle}°`); }
        else { /* click toggles linear/radial */ q.l.shape.fill.type = q.l.shape.fill.type === 'radial' ? 'linear' : 'radial'; dirty(q.l); P().History.pushFull('Gradient Type'); P().Bus.emit('props'); }
      },
      cancel(orig) { if (st.grad) { st.grad.l.shape.fill = st.grad.snap; dirty(st.grad.l); st.grad = null; } return orig(); },
      overlay(orig, g) {
        orig(g);
        const q = st.grad; if (!q || !q.moved) return;
        const b = P().shapeBounds(q.l.shape), cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (q.l.shape.fill.angle || 0) * Math.PI / 180, L = Math.max(b.w, b.h) / 2;
        g.save(); g.strokeStyle = '#fff'; g.lineWidth = 2 / z(); g.beginPath(); g.moveTo(cx - Math.cos(a) * L, cy - Math.sin(a) * L); g.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L); g.stroke();
        g.fillStyle = '#1473e6'; [[cx - Math.cos(a) * L, cy - Math.sin(a) * L], [cx + Math.cos(a) * L, cy + Math.sin(a) * L]].forEach(p => { g.beginPath(); g.arc(p[0], p[1], 5 / z(), 0, Math.PI * 2); g.fill(); });
        g.restore();
      }
    });
    defs.gradient.hint = 'Drag to draw a pixel gradient — or drag across a gradient-filled object to set its angle (click toggles linear/radial).';
  }

  /* ---------- 18a. Measure → Info panel (Illustrator shows X/Y/W/H/D/angle in the Info panel) ---------- */
  function measureInfo() {
    if (!H.measure) return;
    const info = { x: 0, y: 0, w: 0, h: 0, d: 0, a: 0, has: false };
    (window.IllustratorTools || (window.IllustratorTools = {})).info = info;
    const fmt = v => (Math.round(v * 10) / 10).toString();
    const render = b => {
      const row = (k, v) => `<div style="display:flex;justify-content:space-between;padding:2px 0;border-bottom:1px solid rgba(255,255,255,.06)"><span style="opacity:.65">${k}</span><b class="mono">${v}</b></div>`;
      const sel = S() && S().unionBounds ? (() => { try { return S().unionBounds(S().selLayers()); } catch (e) { return null; } })() : null;
      b.innerHTML = `<div class="st-hint">Measure tool: drag to measure. Shift constrains to 45°.</div>
        <div style="padding:4px 2px">${row('X', fmt(info.x))}${row('Y', fmt(info.y))}${row('W', fmt(info.w))}${row('H', fmt(info.h))}${row('D (distance)', fmt(info.d))}${row('Angle', fmt(info.a) + '°')}</div>
        ${sel ? `<div class="st-hint" style="margin-top:6px">Selection: ${fmt(sel.w)} × ${fmt(sel.h)} at ${fmt(sel.x)}, ${fmt(sel.y)}</div>` : ''}`;
    };
    if (S() && S().registerPanel) S().registerPanel('info', 'Info', render);
    /* floating read-out on the canvas (visible even on phones where the panel is hidden) */
    let tag = null;
    const stage = () => document.getElementById('stage');
    function showTag() {
      if (!tag) { tag = document.createElement('div'); tag.id = 'measure-info'; tag.style.cssText = 'position:absolute;left:12px;bottom:12px;z-index:30;background:rgba(20,22,26,.92);color:#ffd666;font:12px ui-monospace,monospace;padding:6px 10px;border-radius:8px;border:1px solid rgba(255,214,102,.35);pointer-events:none;white-space:pre'; }
      if (!tag.parentNode && stage()) stage().appendChild(tag);
      tag.textContent = `X ${fmt(info.x)}  Y ${fmt(info.y)}\nW ${fmt(info.w)}  H ${fmt(info.h)}\nD ${fmt(info.d)}  angle ${fmt(info.a)}°`;
    }
    const hideTag = () => { if (tag && tag.parentNode) tag.parentNode.removeChild(tag); };
    const update = () => {
      const m = X.st.m; if (!m) return;
      let dx = m.x1 - m.x0, dy = m.y1 - m.y0;
      info.x = m.x0; info.y = m.y0; info.w = Math.abs(dx); info.h = Math.abs(dy); info.d = Math.hypot(dx, dy); info.a = Math.atan2(-dy, dx) * 180 / Math.PI; info.has = true;
      showTag();
      if (S() && S().renderDock && document.querySelector('#dock-tabs .on[data-id="info"], #dock-tabs .active[data-id="info"]')) S().renderDock();
    };
    wrap('measure', {
      move(orig, pt, e) {
        const m = X.st.m;
        if (m && m.live && e && e.shiftKey) { /* constrain to 45° */
          const dx = pt.x - m.x0, dy = pt.y - m.y0, a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(dx, dy);
          pt = Object.assign({}, pt, { x: m.x0 + Math.cos(a) * L, y: m.y0 + Math.sin(a) * L });
        }
        const r = orig(pt, e); update(); return r;
      },
      up(orig, pt, e) { const r = orig(pt, e); update(); if (S() && S().showPanel && window.innerWidth >= 900) { try { S().showPanel('info'); } catch (x) { } } return r; }
    });
    P().Bus.on('tool', () => { if (T().active !== 'measure') hideTag(); });
    defs.measure.hint = 'Drag between two points — distance, angle, ΔX/ΔY appear on the canvas and in the Info panel. Shift constrains to 45°.';
  }

  /* ---------- 18b. Group Selection: click = object inside the group, click again = whole group ---------- */
  function groupSelectTool() {
    const ST = window.SelectionTool; if (!ST || !H.move) return;
    const legacy = H.groupselect;
    let last = null;
    H.groupselect = {
      down(pt, e) {
        if (!doc()) return;
        const hit = ST.hitAt(pt.x, pt.y) || I.pickLayerAt(pt.x, pt.y);
        const now = Date.now();
        if (hit && hit.groupId && last && last.id === hit.id && now - last.t < 1800 && !(e && e.shiftKey)) {
          /* second click on the same object: select its whole group */
          const ids = ST.groupOf(hit).map(l => l.id);
          S().setSel(ids, hit.id); last = null;
          hint('Group selected · click again to drag it');
          H.move.down(pt, e); return;
        }
        last = hit ? { id: hit.id, t: now } : null;
        /* first click: just the object inside the group (Ctrl semantics of the selection tool) */
        const e2 = { shiftKey: !!(e && e.shiftKey), altKey: !!(e && e.altKey), ctrlKey: true, metaKey: false, pointerType: e && e.pointerType, preventDefault() { }, stopPropagation() { } };
        H.move.down(pt, e2);
      },
      move(pt, e) { H.move.move(pt, e); },
      up(pt, e) { H.move.up(pt, e); },
      cancel() { H.move.cancel && H.move.cancel(); },
      key(e) { return H.move.key ? H.move.key(e) : false; },
      overlay(g) { if (H.move.overlay) H.move.overlay(g); },
      hover: true
    };
    defs.groupselect.hint = 'Click an object inside a group to select just that object · click it again to select the whole group · drag to move.';
    void legacy;
  }

  /* ---------- 18. Illustrator shortcut labels in hints ---------- */
  function aiNames() {
    const map = { move: 'Selection Tool', object: 'Object Selection', scissors: 'Scissors Tool', knife: 'Knife Tool', rotate: 'Rotate Tool', scale: 'Scale Tool', reflect: 'Reflect Tool', shear: 'Shear Tool', reshape: 'Reshape Tool', livepaint: 'Live Paint Bucket', liveselect: 'Live Paint Selection', mesh: 'Mesh Tool', artboard: 'Artboard Tool', slice: 'Slice Tool', sliceselect: 'Slice Selection', perspective: 'Perspective Grid', perspectivesel: 'Perspective Selection', polygon: 'Polygon Tool', star: 'Star Tool', rect: 'Rectangle Tool', ellipse: 'Ellipse Tool', line: 'Line Segment Tool', roundrect: 'Rounded Rectangle Tool', join: 'Join Tool', smooth: 'Smooth Tool', patheraser: 'Path Eraser Tool', text: 'Type Tool', areatype: 'Area Type Tool', typepath: 'Type on a Path Tool', vertical: 'Vertical Type Tool', varea: 'Vertical Area Type Tool', vtypepath: 'Vertical Type on a Path Tool', anchorpoint: 'Anchor Point Tool', curvature: 'Curvature Tool', pen: 'Pen Tool', shapebuilder: 'Shape Builder Tool', blend: 'Blend Tool', eyedropper: 'Eyedropper Tool', measure: 'Measure Tool', hand: 'Hand Tool', zoom: 'Zoom Tool', printtiling: 'Print Tiling Tool', freetransform: 'Free Transform Tool', width: 'Width Tool', warp: 'Warp Tool', twirl: 'Twirl Tool', pucker: 'Pucker Tool', bloat: 'Bloat Tool', scallop: 'Scallop Tool', crystallize: 'Crystallize Tool', wrinkle: 'Wrinkle Tool', magic: 'Magic Wand Tool', lasso: 'Lasso Tool', direct: 'Direct Selection Tool', groupselect: 'Group Selection Tool', pencil: 'Pencil Tool', eraser: 'Eraser Tool', blobbrush: 'Blob Brush Tool', flare: 'Flare Tool', arc: 'Arc Tool', spiral: 'Spiral Tool', grid: 'Rectangular Grid Tool', polargrid: 'Polar Grid Tool', gradient: 'Gradient Tool', symbolsprayer: 'Symbol Sprayer Tool', graphcolumn: 'Column Graph Tool' };
    Object.entries(map).forEach(([id, name]) => { if (defs[id] && !/Tool$|Selection$|Bucket$|Grid$/.test(defs[id].name)) defs[id].name = name; });
  }

  /* ---------- init ---------- */
  function init() {
    if (!T() || !T().internals || !T().internals.extra) return false;
    I = T().internals; X = I.extra; H = I.handlers; defs = I.defs; D = I.drag;
    /* every handler gets the full pointer interface (some legacy ones only define down) */
    Object.values(H).forEach(h => { ['move', 'up', 'cancel'].forEach(k => { if (typeof h[k] !== 'function') h[k] = () => { }; }); });
    try { shapeKeys(); } catch (e) { console.error('ai-tools shapeKeys', e); }
    try { toolOptions(); } catch (e) { console.error('ai-tools options', e); }
    try { liquifyVector(); } catch (e) { console.error('ai-tools liquify', e); }
    try { anchorPointTool(); } catch (e) { console.error('ai-tools anchorpoint', e); }
    try { curvatureTool(); } catch (e) { console.error('ai-tools curvature', e); }
    try { typeTools(); } catch (e) { console.error('ai-tools type', e); }
    try { eyedropperTool(); } catch (e) { console.error('ai-tools eyedropper', e); }
    try { zoomTool(); } catch (e) { console.error('ai-tools zoom', e); }
    try { magicWand(); } catch (e) { console.error('ai-tools magic', e); }
    try { lassoTool(); } catch (e) { console.error('ai-tools lasso', e); }
    try { directTool(); } catch (e) { console.error('ai-tools direct', e); }
    try { vectorDrawTools(); } catch (e) { console.error('ai-tools draw', e); }
    try { deleteAnchorShift(); } catch (e) { console.error('ai-tools delanchor', e); }
    try { blobMerge(); } catch (e) { console.error('ai-tools blob', e); }
    try { perspTools(); } catch (e) { console.error('ai-tools persp', e); }
    try { freeTransformModes(); } catch (e) { console.error('ai-tools ft', e); }
    try { gradientTool(); } catch (e) { console.error('ai-tools gradient', e); }
    try { groupSelectTool(); } catch (e) { console.error('ai-tools groupselect', e); }
    try { measureInfo(); } catch (e) { console.error('ai-tools measure', e); }
    try { aiNames(); } catch (e) { console.error('ai-tools names', e); }
    if (T().buildRail) { try { T().buildRail(); T().syncRail(); } catch (e) { } }
    if (U() && U().renderProps) { try { U().renderProps(); } catch (e) { } }
    window.IllustratorTools = Object.assign(window.IllustratorTools || {}, { openToolOptions, smoothAnchors, densify, project: null, state: st, PLANES, version: '1.7.0' });
    return true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 10)); else setTimeout(init, 10);
})();
