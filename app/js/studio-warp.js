/* ============================================================
   PHOTO ART STUDIO — studio-warp.js
   Puppet Warp tool (pin-based similarity moving-least-squares deformation:
   vectors stay vectors, rasters are re-meshed) · Touch Type tool
   (per-character move / scale / rotate) · Print Preview (paper, scale,
   bleed, marks, ink coverage, approximate soft proof) · print to system.
   ============================================================ */
const StudioWarp = (() => {
  'use strict';
  const P = window.PAS, Bus = P.Bus, History = P.History, Settings = P.Settings;
  const V = () => window.VEC, U = () => window.UI, S = () => window.Studio, T = () => window.Tools;
  const doc = () => P.Doc;
  const toast = (m, k) => U() && U().toast(m, k);
  const F = () => S().F;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ============================================================
     SIMILARITY MLS  (Schaefer et al.)  pins: [{x,y,tx,ty}]
     ============================================================ */
  function mlsSolver(pins, alpha = 1.2) {
    const act = pins.filter(p => p.tx != null); const n = act.length;
    if (!n) return v => v;
    if (n === 1) { const dx = act[0].tx - act[0].x, dy = act[0].ty - act[0].y; return v => ({ x: v.x + dx, y: v.y + dy }); }
    return v => {
      let sw = 0, px = 0, py = 0, qx = 0, qy = 0; const w = new Array(n);
      for (let i = 0; i < n; i++) { const p = act[i]; const d2 = (p.x - v.x) ** 2 + (p.y - v.y) ** 2; if (d2 < 1e-6) return { x: p.tx, y: p.ty }; w[i] = 1 / Math.pow(d2, alpha); sw += w[i]; px += w[i] * p.x; py += w[i] * p.y; qx += w[i] * p.tx; qy += w[i] * p.ty; }
      px /= sw; py /= sw; qx /= sw; qy /= sw;
      const dx = v.x - px, dy = v.y - py; let mu = 0, fx = 0, fy = 0;
      for (let i = 0; i < n; i++) {
        const p = act[i]; const ax = p.x - px, ay = p.y - py, bx = p.tx - qx, by = p.ty - qy;
        mu += w[i] * (ax * ax + ay * ay);
        const a11 = ax * dx + ay * dy, a12 = ax * dy - ay * dx, a21 = ay * dx - ax * dy, a22 = ay * dy + ax * dx;
        fx += w[i] * (bx * a11 + by * a21); fy += w[i] * (bx * a12 + by * a22);
      }
      if (mu < 1e-9) return { x: v.x + (qx - px), y: v.y + (qy - py) };
      return { x: fx / mu + qx, y: fy / mu + qy };
    };
  }
  /* deform a shape's anchors (handles move with their anchor's local frame) */
  function deformAnchors(anchors, f) {
    return anchors.map(a => { const p = f({ x: a.x, y: a.y }); const o = f({ x: a.x + (a.ox || 0), y: a.y + (a.oy || 0) }); const i = f({ x: a.x + (a.ix || 0), y: a.y + (a.iy || 0) }); return Object.assign({}, a, { x: p.x, y: p.y, ox: o.x - p.x, oy: o.y - p.y, ix: i.x - p.x, iy: i.y - p.y }); });
  }
  function toPathShape(sh) {
    if (sh.kind === 'path') return JSON.parse(JSON.stringify(sh));
    const loops = V().flattenLoops(sh, 1).filter(l => l.length >= 2);
    if (!loops.length) return null;
    const mk = lp => V().polyToAnchors(V().simplifyClosed ? V().simplifyClosed(lp, .4) : lp, true).map(a => ({ x: a.x, y: a.y, ox: 0, oy: 0, ix: 0, iy: 0, smooth: false }));
    const out = { kind: 'path', closed: sh.kind !== 'line' && sh.kind !== 'arc' && sh.kind !== 'spiral', anchors: mk(loops[0]), fill: sh.fill, stroke: sh.stroke, strokeWidth: sh.strokeWidth, fills: sh.fills, strokes: sh.strokes, opacity: sh.opacity };
    if (loops.length > 1) { out.subs = loops.slice(1).map(mk); out.compound = true; }
    return out;
  }
  /* raster: mesh warp with affine triangles */
  function warpRaster(src, f, cell = 24) {
    const w = src.width, h = src.height; const out = P.makeCanvas(w, h); const g = P.ctx2d(out);
    const nx = Math.ceil(w / cell), ny = Math.ceil(h / cell);
    const grid = []; for (let j = 0; j <= ny; j++) { const row = []; for (let i = 0; i <= nx; i++) { const x = Math.min(w, i * cell), y = Math.min(h, j * cell); row.push({ x, y, d: f({ x, y }) }); } grid.push(row); }
    const tri = (a, b, c) => {
      /* map source triangle (a,b,c).xy → destination .d via affine transform */
      const x0 = a.x, y0 = a.y, x1 = b.x, y1 = b.y, x2 = c.x, y2 = c.y; const u0 = a.d.x, v0 = a.d.y, u1 = b.d.x, v1 = b.d.y, u2 = c.d.x, v2 = c.d.y;
      const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(det) < 1e-9) return;
      const ma = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / det, mb = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / det;
      const mc = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / det, md = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / det;
      const me = u0 - ma * x0 - mc * y0, mf = v0 - mb * x0 - md * y0;
      g.save(); g.beginPath(); const e = .6; /* slight overdraw hides seams */
      const cx = (u0 + u1 + u2) / 3, cy = (v0 + v1 + v2) / 3; const ex = (px, py) => { const dx = px - cx, dy = py - cy; const L = Math.hypot(dx, dy) || 1; return [px + dx / L * e, py + dy / L * e]; };
      g.moveTo(...ex(u0, v0)); g.lineTo(...ex(u1, v1)); g.lineTo(...ex(u2, v2)); g.closePath(); g.clip();
      g.transform(ma, mb, mc, md, me, mf); g.drawImage(src, 0, 0); g.restore();
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i], d = grid[j + 1][i + 1]; tri(a, b, c); tri(b, d, c); }
    return out;
  }

  /* ============================================================
     PUPPET WARP TOOL
     ============================================================ */
  const pw = { layer: null, pins: [], orig: null, drag: null, dirty: false };
  function pwReset() { pw.layer = null; pw.pins = []; pw.orig = null; pw.drag = null; pw.dirty = false; }
  function pwBegin(l) {
    pwReset(); pw.layer = l;
    if (l.type === 'vector') { const ps = toPathShape(l.shape); if (!ps) return false; l.shape = ps; pw.orig = JSON.parse(JSON.stringify(ps)); }
    else if (l.type === 'raster') { const c = P.makeCanvas(l.canvas.width, l.canvas.height); P.ctx2d(c).drawImage(l.canvas, 0, 0); pw.orig = c; }
    else if (l.type === 'text') { toast('Text is converted to outlines for Puppet Warp (undo to restore)', 'ok'); U().convertToOutlines(l, { single: true }); const nl = P.activeLayer(); if (!nl || nl.type !== 'vector') return false; return pwBegin(nl); }
    else { toast('Puppet Warp works on vector shapes, text and image layers', 'err'); return false; }
    return true;
  }
  function pwApply(final) {
    const l = pw.layer; if (!l || !pw.orig) return;
    const alpha = clamp((T().ts('puppet').strength ?? 50) / 50, .4, 3);
    const f = mlsSolver(pw.pins, alpha);
    if (l.type === 'vector') {
      l.shape.anchors = deformAnchors(pw.orig.anchors, f); if (pw.orig.subs) l.shape.subs = pw.orig.subs.map(s => deformAnchors(s, f));
    } else {
      const cell = final ? 12 : (P.Platform && P.Platform.android ? 40 : 28);
      const w = warpRaster(pw.orig, f, cell); const g = P.ctx2d(l.canvas); g.clearRect(0, 0, l.canvas.width, l.canvas.height); g.drawImage(w, 0, 0); l._pix = true;
    }
    P.invalidateLayer(l); P.markDirty();
  }
  function pwCommit() {
    if (!pw.layer) return; const l = pw.layer;
    if (pw.pins.some(p => p.tx != null && (p.tx !== p.x || p.ty !== p.y))) { pwApply(true); History.pushFull('Puppet Warp'); toast('Puppet Warp applied', 'ok'); }
    else if (l.type === 'vector' && pw.orig) { l.shape = pw.orig; P.invalidateLayer(l); }
    pwReset(); P.markDirty(); S().refresh();
  }
  function pwCancel() {
    const l = pw.layer; if (l && pw.orig) { if (l.type === 'vector') l.shape = pw.orig; else { const g = P.ctx2d(l.canvas); g.clearRect(0, 0, l.canvas.width, l.canvas.height); g.drawImage(pw.orig, 0, 0); l._pix = true; } P.invalidateLayer(l); }
    pwReset(); P.markDirty(); P.requestRender();
  }
  function registerPuppet() {
    const I = T().internals; const defs = I.defs, H = I.handlers;
    defs.puppet = { skey: 'Shift+Q', name: 'Puppet Warp', icon: 'i-warp', grp: 'draw', cursor: false, hint: 'Click to add pins · drag a pin to bend the artwork · Enter applies · Esc cancels.', props: [{ k: 'strength', t: 'range', label: 'Falloff', min: 10, max: 150, def: 50, unit: '%' }, { k: 'mesh', t: 'check', label: 'Show pins & mesh', def: true }, { k: 'pnote', t: 'note', label: 'Vectors stay editable paths; images are re-meshed. Add 2–3 anchor pins to hold parts still.' }] };
    H.puppet = {
      down(pt, e) {
        let l = P.activeLayer();
        if (!pw.layer || pw.layer !== l) {
          const hit = I.pickLayerAt(pt.x, pt.y);
          if (hit && hit !== l) { doc().active = P.layerIndex(hit.id); l = hit; }
          if (!l) return; if (!pwBegin(l)) return; l = pw.layer;
        }
        const R = 10 / P.View.zoom; const i = pw.pins.findIndex(p => Math.hypot((p.tx ?? p.x) - pt.x, (p.ty ?? p.y) - pt.y) < R);
        if (i >= 0) { if (e && e.altKey) { pw.pins.splice(i, 1); pwApply(false); return; } pw.drag = { i, ox: pt.x - (pw.pins[i].tx ?? pw.pins[i].x), oy: pt.y - (pw.pins[i].ty ?? pw.pins[i].y) }; return; }
        pw.pins.push({ x: pt.x, y: pt.y, tx: pt.x, ty: pt.y }); P.requestRender();
        Bus.emit('hint', `${pw.pins.length} pin(s) · drag a pin to deform · Enter to apply`);
      },
      move(pt) { if (!pw.drag) return; const p = pw.pins[pw.drag.i]; p.tx = pt.x - pw.drag.ox; p.ty = pt.y - pw.drag.oy; pw.dirty = true; if (!pw._raf) pw._raf = requestAnimationFrame(() => { pw._raf = 0; pwApply(false); }); },
      up() { pw.drag = null; },
      key(e) { if (e.key === 'Enter') { pwCommit(); return true; } if (e.key === 'Escape') { pwCancel(); return true; } return false; },
      cancel() { pwCommit(); /* switching tools applies the warp (Esc discards) */ },
      overlay(g) {
        if (!pw.layer || !(T().ts('puppet').mesh ?? true)) return; const z = P.View.zoom;
        g.save(); g.lineWidth = 1 / z;
        if (pw.layer.type === 'raster') { g.strokeStyle = 'rgba(20,115,230,.25)'; const b = { x: 0, y: 0, w: pw.layer.canvas.width, h: pw.layer.canvas.height }; const f = mlsSolver(pw.pins, clamp((T().ts('puppet').strength ?? 50) / 50, .4, 3)); const cell = 40; for (let y = 0; y <= b.h; y += cell) { g.beginPath(); for (let x = 0; x <= b.w; x += cell) { const p = f({ x, y }); x ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); } g.stroke(); } for (let x = 0; x <= b.w; x += cell) { g.beginPath(); for (let y = 0; y <= b.h; y += cell) { const p = f({ x, y }); y ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); } g.stroke(); } }
        pw.pins.forEach(p => { g.beginPath(); g.arc(p.tx ?? p.x, p.ty ?? p.y, 6 / z, 0, 7); g.fillStyle = '#ffd666'; g.fill(); g.strokeStyle = '#000'; g.stroke(); g.beginPath(); g.arc(p.tx ?? p.x, p.ty ?? p.y, 2 / z, 0, 7); g.fillStyle = '#000'; g.fill(); });
        g.restore();
      }
    };
    const grp = T().RAIL_GROUPS.find(g => g.id === 'liquify'); if (grp && !grp.members.includes('puppet')) grp.members.push('puppet');
  }

  /* ============================================================
     TOUCH TYPE TOOL
     ============================================================ */
  const tt = { layer: null, key: null, drag: null };
  function ttFx() { const l = tt.layer; if (!l || !tt.key) return null; l.text.charFx = l.text.charFx || {}; return l.text.charFx[tt.key] = l.text.charFx[tt.key] || { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0 }; }
  function ttSyncProps() { const fx = tt.layer && tt.key && tt.layer.text.charFx && tt.layer.text.charFx[tt.key]; const s = T().ts('touchtype'); s.scale = fx ? Math.round(fx.sx * 100) : 100; s.rot = fx ? Math.round(fx.rot * 180 / Math.PI) : 0; s.base = fx ? -Math.round(fx.dy) : 0; T().saveTS(); Bus.emit('props'); }
  function registerTouchType() {
    const I = T().internals; const defs = I.defs, H = I.handlers;
    defs.touchtype = { skey: 'Shift+T', name: 'Touch Type', icon: 'i-text', grp: 'text', cursor: false, hint: 'Click a character to select it · drag to move · Shift-drag rotates · Alt-drag scales. Use the properties for exact values.', props: [{ k: 'scale', t: 'range', label: 'Scale', min: 20, max: 400, def: 100, unit: '%' }, { k: 'rot', t: 'range', label: 'Rotation', min: -180, max: 180, def: 0, unit: '°' }, { k: 'base', t: 'range', label: 'Baseline shift', min: -200, max: 200, def: 0, unit: 'px' }, { k: 'tnote', t: 'note', label: 'Per-character edits stay live — the text remains editable.' }] };
    H.touchtype = {
      down(pt, e) {
        let l = P.activeLayer(); if (!l || l.type !== 'text') { const hit = I.pickLayerAt(pt.x, pt.y); if (hit && hit.type === 'text') { doc().active = P.layerIndex(hit.id); l = hit; } else { toast('Click on a text object', 'err'); return; } }
        if (l.text.curved && l.text.curved.enabled) { toast('Touch Type is not available on type-on-path', 'err'); return; }
        tt.layer = l;
        const boxes = P.textCharBoxes(l.text); const fxs = l.text.charFx || {};
        let best = null, bd = 1e9;
        boxes.forEach(b => { const fx = fxs[b.line + ':' + b.idx]; const cx = b.x + b.w / 2 + (fx ? fx.dx : 0), cy = b.y + b.h / 2 + (fx ? fx.dy : 0); const d = Math.hypot(pt.x - cx, pt.y - cy); const inside = Math.abs(pt.x - cx) <= Math.max(b.w, 8) * (fx ? fx.sx : 1) / 2 + 4 && Math.abs(pt.y - cy) <= b.h * (fx ? fx.sy : 1) / 2 + 4; if (inside && d < bd) { bd = d; best = b; } });
        if (!best) { tt.key = null; P.requestRender(); return; }
        tt.key = best.line + ':' + best.idx; const fx = ttFx();
        tt.drag = { x: pt.x, y: pt.y, dx: fx.dx, dy: fx.dy, rot: fx.rot, sx: fx.sx, sy: fx.sy, mode: e && e.shiftKey ? 'rot' : e && e.altKey ? 'scale' : 'move', box: best };
        ttSyncProps(); P.requestRender();
      },
      move(pt) {
        if (!tt.drag || !tt.layer) return; const d = tt.drag, fx = ttFx();
        if (d.mode === 'move') { fx.dx = d.dx + pt.x - d.x; fx.dy = d.dy + pt.y - d.y; }
        else if (d.mode === 'rot') fx.rot = d.rot + (pt.x - d.x) * .01;
        else { const k = Math.max(.2, d.sx * (1 + (pt.x - d.x) / 100)); fx.sx = k; fx.sy = k; }
        P.invalidateLayer(tt.layer); P.markDirty();
      },
      up() { if (tt.drag && tt.layer) { History.pushFull('Touch Type'); ttSyncProps(); } tt.drag = null; },
      key(e) { if (e.key === 'Escape') { tt.key = null; P.requestRender(); return true; } if ((e.key === 'Delete' || e.key === 'Backspace') && tt.key && tt.layer) { delete tt.layer.text.charFx[tt.key]; P.invalidateLayer(tt.layer); History.pushFull('Reset character'); P.markDirty(); return true; } return false; },
      cancel() { tt.key = null; tt.drag = null; },
      overlay(g) {
        if (!tt.layer || tt.layer.type !== 'text') return; const z = P.View.zoom; const boxes = P.textCharBoxes(tt.layer.text); const fxs = tt.layer.text.charFx || {};
        g.save(); g.lineWidth = 1 / z;
        boxes.forEach(b => { const k = b.line + ':' + b.idx; const fx = fxs[k]; const sel = k === tt.key; if (!sel && !fx) return; g.save(); g.translate(b.x + b.w / 2 + (fx ? fx.dx : 0), b.y + b.h * .8 + (fx ? fx.dy : 0)); g.rotate(fx ? fx.rot : 0); g.scale(fx ? fx.sx : 1, fx ? fx.sy : 1); g.strokeStyle = sel ? '#1473e6' : 'rgba(20,115,230,.4)'; g.strokeRect(-b.w / 2, -b.h * .8, b.w, b.h); if (sel) { g.fillStyle = '#1473e6'; [[-b.w / 2, -b.h * .8], [b.w / 2, -b.h * .8], [-b.w / 2, b.h * .2], [b.w / 2, b.h * .2]].forEach(([x, y]) => g.fillRect(x - 3 / z, y - 3 / z, 6 / z, 6 / z)); g.beginPath(); g.arc(0, -b.h * .8 - 10 / z, 4 / z, 0, 7); g.fill(); } g.restore(); });
        g.restore();
      }
    };
    /* properties → selected character */
    Bus.on('props', () => { if (T().active !== 'touchtype' || !tt.layer || !tt.key || tt.drag) return; const s = T().ts('touchtype'); const fx = ttFx(); const sx = (s.scale ?? 100) / 100, rot = (s.rot ?? 0) * Math.PI / 180, dy = -(s.base ?? 0); if (fx.sx !== sx || fx.rot !== rot || fx.dy !== dy) { fx.sx = fx.sy = sx; fx.rot = rot; fx.dy = dy; P.invalidateLayer(tt.layer); P.markDirty(); clearTimeout(tt._h); tt._h = setTimeout(() => History.pushFull('Touch Type'), 400); } });
    const grp = T().RAIL_GROUPS.find(g => g.id === 'text'); if (grp && !grp.members.includes('touchtype')) grp.members.push('touchtype');
  }

  /* ============================================================
     PRINT PREVIEW
     ============================================================ */
  const PAPERS = { A4: [210, 297], A3: [297, 420], A5: [148, 210], Letter: [215.9, 279.4], Legal: [215.9, 355.6], Tabloid: [279.4, 431.8], 'Custom (document size)': null };
  function inkCoverage(canvas) {
    const g = P.ctx2d(canvas); const w = canvas.width, h = canvas.height; const step = Math.max(1, Math.floor(Math.sqrt(w * h / 40000)));
    const d = g.getImageData(0, 0, w, h).data; let maxT = 0, sum = 0, n = 0, over = 0;
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const i = (y * w + x) * 4; if (d[i + 3] < 8) continue; const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255, k = 1 - Math.max(R, G, B); let tac = k * 100; if (k < 1) tac += ((1 - R - k) + (1 - G - k) + (1 - B - k)) / (1 - k) * 100; maxT = Math.max(maxT, tac); sum += tac; n++; if (tac > 300) over++; }
    return { max: Math.round(maxT), avg: n ? Math.round(sum / n) : 0, overPct: n ? Math.round(over / n * 100) : 0 };
  }
  function softProof(canvas) {
    /* approximate CMYK gamut compression (no ICC profile): pull saturated RGB primaries toward printable range */
    const c = P.makeCanvas(canvas.width, canvas.height); const g = P.ctx2d(c); g.drawImage(canvas, 0, 0);
    const id = g.getImageData(0, 0, c.width, c.height), d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], gg = d[i + 1], b = d[i + 2]; const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); const sat = mx ? (mx - mn) / mx : 0;
      if (sat > .6) { const k = 1 - (sat - .6) * .45; const l = (mx + mn) / 2; r = l + (r - l) * k; gg = l + (gg - l) * k; b = l + (b - l) * k; }
      /* pure RGB blue/green are far outside CMYK: nudge */
      if (b > 200 && r < 80 && gg < 120) { r += 25; b -= 20; } if (gg > 200 && r < 80 && b < 120) { gg -= 30; r += 20; }
      d[i] = clamp(r * .97 + 6, 0, 255); d[i + 1] = clamp(gg * .97 + 6, 0, 255); d[i + 2] = clamp(b * .97 + 6, 0, 255);
    }
    g.putImageData(id, 0, 0); return c;
  }
  function printPreview() {
    if (!doc()) return toast('Open a document first', 'err');
    const f = F(); const D = doc(); const meta = D.meta || (D.meta = {});
    const o = Object.assign({ paper: 'A4', landscape: D.width > D.height, scale: 'fit', pct: 100, bleed: meta.bleed || 0, marks: false, proof: false, info: true, center: true }, JSON.parse(localStorage.getItem('pas.print') || '{}'));
    const dpi = meta.dpi || 300; const mm = px => px / dpi * 25.4;
    const flat = P.flattenCanvas({ transparent: false }); const cov = inkCoverage(flat); let proofed = null;
    const cv = document.createElement('canvas'); cv.className = 'print-preview';
    const info = document.createElement('p'); info.className = 'hint';
    const draw = () => {
      const paper = PAPERS[o.paper] ? PAPERS[o.paper].slice() : [mm(D.width) + o.bleed * 2 + (o.marks ? 10 : 0), mm(D.height) + o.bleed * 2 + (o.marks ? 10 : 0)];
      if (o.landscape && paper[0] < paper[1] || !o.landscape && paper[0] > paper[1]) paper.reverse();
      const W = 360; const s = W / paper[0]; cv.width = W; cv.height = Math.round(paper[1] * s); const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.strokeStyle = '#999'; g.strokeRect(.5, .5, cv.width - 1, cv.height - 1);
      const artMM = [mm(D.width), mm(D.height)]; const margin = o.marks ? 6 : 0; const avail = [paper[0] - 2 * (o.bleed + margin), paper[1] - 2 * (o.bleed + margin)];
      let k = o.scale === 'fit' ? Math.min(avail[0] / artMM[0], avail[1] / artMM[1]) : o.pct / 100;
      const aw = artMM[0] * k, ah = artMM[1] * k; const ax = o.center ? (paper[0] - aw) / 2 : o.bleed + margin, ay = o.center ? (paper[1] - ah) / 2 : o.bleed + margin;
      const src = o.proof ? (proofed || (proofed = softProof(flat))) : flat;
      if (o.bleed > 0) { g.save(); g.globalAlpha = .35; g.drawImage(src, (ax - o.bleed) * s, (ay - o.bleed) * s, (aw + 2 * o.bleed) * s, (ah + 2 * o.bleed) * s); g.restore(); }
      g.drawImage(src, ax * s, ay * s, aw * s, ah * s);
      if (o.marks) { g.strokeStyle = '#000'; g.lineWidth = .6; const L = 4 * s, gap = (o.bleed + 1) * s; const X0 = ax * s, Y0 = ay * s, X1 = (ax + aw) * s, Y1 = (ay + ah) * s; [[X0, Y0, -1, -1], [X1, Y0, 1, -1], [X0, Y1, -1, 1], [X1, Y1, 1, 1]].forEach(([x, y, sx, sy]) => { g.beginPath(); g.moveTo(x + sx * gap, y); g.lineTo(x + sx * (gap + L), y); g.moveTo(x, y + sy * gap); g.lineTo(x, y + sy * (gap + L)); g.stroke(); }); g.strokeStyle = '#1473e6'; g.setLineDash([3, 2]); g.strokeRect(X0, Y0, X1 - X0, Y1 - Y0); g.setLineDash([]); if (o.bleed > 0) { g.strokeStyle = '#e5484d'; g.setLineDash([2, 2]); g.strokeRect((ax - o.bleed) * s, (ay - o.bleed) * s, (aw + 2 * o.bleed) * s, (ah + 2 * o.bleed) * s); g.setLineDash([]); } }
      const fits = aw <= paper[0] + .01 && ah <= paper[1] + .01;
      info.innerHTML = `Paper ${paper[0].toFixed(0)} × ${paper[1].toFixed(0)} mm · artwork ${artMM[0].toFixed(1)} × ${artMM[1].toFixed(1)} mm at ${dpi} dpi → printed ${aw.toFixed(1)} × ${ah.toFixed(1)} mm (${Math.round(k * 100)} %)${fits ? '' : ' · <b style="color:#ff6b6b">does not fit the page</b>'}<br>Ink coverage (naive CMYK): max ${cov.max} % · avg ${cov.avg} %${cov.overPct ? ` · <b style="color:#ffb347">${cov.overPct} % of pixels exceed 300 % TAC</b>` : ''}${o.proof ? '<br><i>Soft proof is an approximation — no ICC profile is embedded or applied.</i>' : ''}`;
      o._k = k; o._paper = paper;
    };
    U().openDialog({
      title: 'Print Preview', cls: 'wide',
      body(b) {
        const row = document.createElement('div'); row.className = 'row'; row.style.alignItems = 'flex-start';
        const left = document.createElement('div'); left.style.flex = '0 0 380px'; left.appendChild(cv); left.appendChild(info);
        const right = document.createElement('div'); right.style.flex = '1';
        right.appendChild(f.select('Paper', o.paper, Object.keys(PAPERS), v => { o.paper = v; draw(); }));
        right.appendChild(f.row(f.check('Landscape', o.landscape, v => { o.landscape = v; draw(); }), f.check('Centre on page', o.center, v => { o.center = v; draw(); })));
        right.appendChild(f.select('Scale', o.scale, [['fit', 'Fit to printable area'], ['pct', 'Custom percentage']], v => { o.scale = v; draw(); }));
        right.appendChild(f.range('Percentage', o.pct, 10, 400, v => { o.pct = v; o.scale = 'pct'; draw(); }, { unit: '%' }));
        right.appendChild(f.range('Bleed', o.bleed, 0, 10, v => { o.bleed = v; draw(); }, { unit: ' mm' }));
        right.appendChild(f.row(f.check('Crop marks', o.marks, v => { o.marks = v; draw(); }), f.check('Soft proof (approx.)', o.proof, v => { o.proof = v; draw(); })));
        right.appendChild(f.hint('Document DPI and bleed come from File › Document Setup. For press-ready output use File › Export for Screens & Print › PDF (CMYK, bleed, TrimBox).'));
        row.appendChild(left); row.appendChild(right); b.appendChild(row); draw();
      },
      buttons: [{ label: 'Close', cancel: true, onClick: c => { localStorage.setItem('pas.print', JSON.stringify(o)); c(); } },
      { label: 'Export print PDF…', onClick: c => { localStorage.setItem('pas.print', JSON.stringify(o)); c(); S().Cmd.run('file.exportScreens'); } },
      { label: 'Print…', primary: true, onClick: async c => {
          localStorage.setItem('pas.print', JSON.stringify(o));
          const src = o.proof ? (proofed || (proofed = softProof(flat))) : flat; const url = src.toDataURL('image/png'); const pp = o._paper; const k = o._k; const w = mm(D.width) * k, h = mm(D.height) * k;
          const html = `<!doctype html><html><head><title>${(D.name || 'Print').replace(/</g, '')}</title><style>@page{size:${pp[0]}mm ${pp[1]}mm;margin:0}html,body{margin:0;width:${pp[0]}mm;height:${pp[1]}mm}img{position:absolute;left:${o.center ? (pp[0] - w) / 2 : o.bleed}mm;top:${o.center ? (pp[1] - h) / 2 : o.bleed}mm;width:${w}mm;height:${h}mm}</style></head><body><img src="${url}" onload="setTimeout(()=>print(),200)"></body></html>`;
          if (P.Platform && P.Platform.android && window.AndroidBridge) { const blob = await StudioIO.exportPDF({ bleed: o.bleed, marks: o.marks, cmyk: false }); await P.downloadBlob((D.name || 'print') + '.pdf', blob); toast('PDF saved — open it with your print service', 'ok'); c(); return; }
          const win = window.open('', '_blank'); if (!win) { toast('Pop-up blocked — allow pop-ups to print, or export a PDF', 'err'); return; } win.document.write(html); win.document.close(); c();
        } }]
    });
  }

  function init() {
    registerPuppet(); registerTouchType(); T().buildRail(); T().syncRail();
    const C = S().Cmd;
    C.add('file.printPreview', 'Print Preview…', printPreview, { key: 'Ctrl+P', group: 'File' });
    C.add('obj.puppet', 'Puppet Warp (tool)', () => T().setActive('puppet'), { group: 'Object', noRecord: true });
    U().addMenuItems('File', [null, ['Print Preview…', 'Ctrl+P', printPreview, () => !doc()]]);
    U().addMenuItems('Object', [['Envelope Distort › Puppet Warp', '', () => T().setActive('puppet'), () => !doc()]]);
    U().buildMenubar();
  }
  return { init, mlsSolver, warpRaster, deformAnchors, toPathShape, printPreview, inkCoverage, softProof, PAPERS, _pw: pw, _tt: tt };
})();
window.StudioWarp = StudioWarp;
