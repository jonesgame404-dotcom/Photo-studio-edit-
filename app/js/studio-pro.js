/* =====================================================================
   PHOTO ART STUDIO — studio-pro.js  (v1.5 "Complete editing system" pass)
   · settings panels for the tools that had none (Direct / Object / Group
     Selection, Polygonal Lasso, Scissors, Knife, Hand)
   · Free Distort tool (true projective distortion of vector art)
   · Colour Guide panel (harmony rules → swatches)
   · Font Identification (match a selected raster region against the
     available fonts)
   · brush stroke preview + gradient dithering toggle
   · "Edit › Tool Health Check" — verifies every tool has a working handler
   ===================================================================== */
(function () {
  'use strict';
  const P = () => window.PAS, S = () => window.Studio, T = () => window.Tools, U = () => window.UI, V = () => window.VEC, X = () => window.XF;
  const doc = () => P() && P().Doc;
  const toast = (m, k) => U() && U().toast && U().toast(m, k);
  const $ = s => document.querySelector(s);

  /* ================================================================
     1 · settings for prop-less tools
     ================================================================ */
  function pathLayer() { const l = P().activeLayer(); return l && l.type === 'vector' && l.shape && l.shape.kind === 'path' ? l : null; }
  function anchorsOp(fn, label) {
    const ls = S().selLayers().filter(l => l.type === 'vector' && l.shape.kind === 'path'); const l0 = pathLayer(); if (l0 && !ls.includes(l0)) ls.push(l0);
    if (!ls.length) { toast('Select a path first (draw one with the Pen tool)', 'err'); return false; }
    ls.forEach(l => { fn(l.shape); l._vdirty = true; l._pix = true; P().invalidateLayer(l); });
    P().History.pushFull(label); P().markDirty(); P().requestRender(); return true;
  }
  const smoothAll = () => anchorsOp(sh => { const A = sh.anchors; A.forEach((a, i) => { const p = A[(i - 1 + A.length) % A.length], n = A[(i + 1) % A.length]; const dx = n.x - p.x, dy = n.y - p.y; const L = Math.hypot(dx, dy) || 1; const d1 = Math.hypot(a.x - p.x, a.y - p.y) / 3, d2 = Math.hypot(n.x - a.x, n.y - a.y) / 3; a.ix = -dx / L * d1; a.iy = -dy / L * d1; a.ox = dx / L * d2; a.oy = dy / L * d2; a.smooth = true; }); }, 'Smooth Anchors');
  const cornerAll = () => anchorsOp(sh => sh.anchors.forEach(a => { a.ix = a.iy = a.ox = a.oy = 0; a.smooth = false; }), 'Corner Anchors');
  const togglePathClosed = () => anchorsOp(sh => { sh.closed = !sh.closed; }, 'Toggle Closed');
  const reversePath = () => anchorsOp(sh => { sh.anchors.reverse(); sh.anchors.forEach(a => { const ix = a.ix, iy = a.iy; a.ix = a.ox; a.iy = a.oy; a.ox = ix; a.oy = iy; }); }, 'Reverse Path');
  function toolProps() {
    const defs = T().internals.defs;
    const add = (id, props) => { if (!defs[id]) return; if (!Array.isArray(defs[id].props) || !defs[id].props.length) defs[id].props = props; };
    add('direct', [
      { k: 'dnote', t: 'note', label: 'Click an anchor to drag it; drag a direction handle to reshape the curve. Buttons act on the active / selected paths.' },
      { k: 'radius', t: 'range', label: 'Anchor hit radius', min: 4, max: 24, def: 8, unit: 'px' },
      { k: 'smoothAll', t: 'btn', label: 'Anchors', btn: 'Make all smooth', fn: smoothAll },
      { k: 'cornerAll', t: 'btn', label: '', btn: 'Make all corners', fn: cornerAll },
      { k: 'closeP', t: 'btn', label: 'Path', btn: 'Open / close path', fn: togglePathClosed },
      { k: 'revP', t: 'btn', label: '', btn: 'Reverse direction', fn: reversePath },
      { k: 'simpl', t: 'btn', label: '', btn: 'Simplify…', fn: () => S().Cmd.run('path.simplify') }
    ]);
    add('object', [
      { k: 'onote', t: 'note', label: 'Click an object or drag a box to select the layer under the pointer. The mode above combines with an existing pixel selection.' },
      { k: 'byBounds', t: 'check', label: 'Select by bounding box (easier on touch)', def: true },
      { k: 'selAll', t: 'btn', label: 'Objects', btn: 'Select all', fn: () => S().Cmd.run('sel.all') },
      { k: 'selSim', t: 'btn', label: '', btn: 'Select similar', fn: () => S().Cmd.run('sel.similar') }
    ]);
    add('groupselect', [
      { k: 'gnote', t: 'note', label: 'Click once to select an object inside a group, again to select its whole group. Drag moves what is selected.' },
      { k: 'grp', t: 'btn', label: 'Group', btn: 'Group selection (Ctrl+G)', fn: () => S().Cmd.run('obj.group') },
      { k: 'ungrp', t: 'btn', label: '', btn: 'Ungroup', fn: () => S().Cmd.run('obj.ungroup') },
      { k: 'iso', t: 'btn', label: '', btn: 'Isolate', fn: () => S().Cmd.run('obj.isolate') }
    ]);
    add('polylasso', [
      { k: 'feather', t: 'range', label: 'Feather', min: 0, max: 60, def: 0, unit: 'px' },
      { k: 'pnote', t: 'note', label: 'Click to add corners · click the first point or press Enter to close · Backspace removes the last point · Esc cancels.' }
    ]);
    add('scissors', [
      { k: 'snote', t: 'note', label: 'Click a path segment to cut it into two open paths. Both halves keep their stroke; cuts are undoable.' },
      { k: 'joinSel', t: 'btn', label: 'Paths', btn: 'Join selected paths (Ctrl+J)', fn: () => { if (T().defs.join) T().setActive('join'); toast('Join tool: click two open ends to connect them'); } },
      { k: 'undoCut', t: 'btn', label: '', btn: 'Undo last cut', fn: () => P().History.undo() }
    ]);
    add('knife', [
      { k: 'knote', t: 'note', label: 'Drag a freehand line across closed shapes to slice them into pieces. Hold Alt for a straight cut.' },
      { k: 'keepStroke', t: 'check', label: 'Keep stroke on cut pieces', def: true },
      { k: 'pf', t: 'btn', label: 'More', btn: 'Pathfinder › Divide', fn: () => S().Cmd.run('pf.divide') }
    ]);
    add('crop', [
      { k: 'cnote', t: 'note', label: 'Drag to set the crop area, move the box or its corners, then press Enter (or the ✓ button) to apply. Esc cancels.' },
      { k: 'aspect', t: 'select', label: 'Aspect', opts: ['Free', '1:1', '4:3', '3:2', '16:9', '9:16', 'Original'], def: 'Free' },
      { k: 'apply', t: 'btn', label: 'Crop', btn: 'Apply (Enter)', fn: () => { const h = T().internals.handlers.crop; if (h && h.key) h.key({ key: 'Enter', preventDefault() { } }); } },
      { k: 'cancel', t: 'btn', label: '', btn: 'Cancel (Esc)', fn: () => { const h = T().internals.handlers.crop; if (h && h.key) h.key({ key: 'Escape', preventDefault() { } }); } },
      { k: 'isize', t: 'btn', label: 'Canvas', btn: 'Image Size…', fn: () => { const m = (U().allMenus ? U().allMenus() : U().MENUS).find(x => x[0] === 'Image'); const it = m && m[1].find(i => i && /Image Size/.test(i[0])); it && it[2](); } }
    ]);
    add('hand', [
      { k: 'hnote', t: 'note', label: 'Drag to pan. Hold Space with any tool to pan temporarily; double-click the tool to fit the artboard.' },
      { k: 'fit', t: 'btn', label: 'View', btn: 'Fit to screen', act: 'fit' },
      { k: 'h100', t: 'btn', label: '', btn: '100 %', act: '100' },
      { k: 'resetRot', t: 'btn', label: '', btn: 'Reset rotation', fn: () => S().Cmd.run('view.resetRotation') }
    ]);
  }

  /* ================================================================
     2 · Free Distort tool — drag the 4 corners of the selection box;
         vector / mesh art gets a true projective transform (8-matrix),
         other layer types the best-fitting affine transform
     ================================================================ */
  const FD = { corners: null, b: null, drag: null, ls: null, snaps: null };
  function solveProjective(src, dst) { /* src/dst: 4 points → [a b c d e f g h] with x' = (ax+cy+e)/(gx+hy+1) */
    const A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i], { x: X2, y: Y2 } = dst[i];
      A.push([x, y, 1, 0, 0, 0, -X2 * x, -X2 * y]); B.push(X2);
      A.push([0, 0, 0, x, y, 1, -Y2 * x, -Y2 * y]); B.push(Y2);
    }
    /* gaussian elimination */
    const n = 8; const M = A.map((r, i) => [...r, B[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null; [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const h = M.map((r, i) => r[n] / r[i]);
    /* VEC convention: x' = (a x + c y + e)/(g x + h y + 1) with m = [a, b, c, d, e, f, g, h] */
    return [h[0], h[3], h[1], h[4], h[2], h[5], h[6], h[7]];
  }
  function affineFit(src, dst) { /* least squares affine from 4 correspondences */
    let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0, n = 4; const tx = [0, 0, 0], ty = [0, 0, 0];
    src.forEach((p, i) => { sx += p.x; sy += p.y; sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y; tx[0] += p.x * dst[i].x; tx[1] += p.y * dst[i].x; tx[2] += dst[i].x; ty[0] += p.x * dst[i].y; ty[1] += p.y * dst[i].y; ty[2] += dst[i].y; });
    const Mx = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
    const solve = (M, b) => { const m = M.map((r, i) => [...r, b[i]]); for (let c = 0; c < 3; c++) { let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r; [m[c], m[p]] = [m[p], m[c]]; if (Math.abs(m[c][c]) < 1e-12) return null; for (let r = 0; r < 3; r++) { if (r === c) continue; const f = m[r][c] / m[c][c]; for (let k = c; k <= 3; k++) m[r][k] -= f * m[c][k]; } } return m.map((r, i) => r[3] / r[i]); };
    const a = solve(Mx, tx), b = solve(Mx, ty); if (!a || !b) return null;
    return [a[0], b[0], a[1], b[1], a[2], b[2]];
  }
  function fdLayers() { const ls = S().selLayers().filter(l => !l.locked && l.visible !== false && l.type !== 'raster' || (l.type === 'raster' && !l.locked && P().Doc.layers[0] !== l)); return ls; }
  function fdReset() {
    const ls = fdLayers(); if (!ls.length) { FD.corners = null; FD.ls = null; return; }
    const b = window.SelectionTool ? SelectionTool.union(ls) : S().unionBounds(ls); if (!b) { FD.corners = null; return; }
    FD.b = b; FD.ls = ls; FD.snaps = ls.map(l => ({ l, s: X().snapLayer(l) }));
    FD.corners = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
    FD.key = ls.map(l => l.id).join(',');
  }
  function fdApply(commit) {
    if (!FD.corners || !FD.ls) return;
    const src = [{ x: FD.b.x, y: FD.b.y }, { x: FD.b.x + FD.b.w, y: FD.b.y }, { x: FD.b.x + FD.b.w, y: FD.b.y + FD.b.h }, { x: FD.b.x, y: FD.b.y + FD.b.h }];
    const H = solveProjective(src, FD.corners), Aff = affineFit(src, FD.corners);
    FD.snaps.forEach(({ l, s }) => {
      X().restoreLayer(l, s);
      const m = (l.type === 'vector' || l.type === 'mesh') && H && T().ts('freedistort').mode !== 'Affine' ? H : Aff;
      if (!m) return;
      if (!X().xfApply(l, m)) { if (Aff) X().xfApply(l, Aff); }
    });
    P().markDirty(); P().requestRender();
    if (commit) { P().History.pushFull('Free Distort'); P().Bus.emit('props'); fdReset(); }
  }
  const fdHandler = {
    hover: true,
    down(pt) {
      if (!doc()) return;
      if (!FD.corners || FD.key !== fdLayers().map(l => l.id).join(',')) fdReset();
      if (!FD.corners) { toast('Select an object first (Selection tool), then drag its corners', 'err'); return; }
      const tol = 12 / P().View.zoom; let best = -1, bd = tol;
      FD.corners.forEach((c, i) => { const d = Math.hypot(c.x - pt.x, c.y - pt.y); if (d < bd) { bd = d; best = i; } });
      if (best < 0) { /* click elsewhere: let the selection tool pick */ if (window.SelectionTool) { const h = SelectionTool.hitAt(pt.x, pt.y); if (h) { S().setSel([h.id], h.id); fdReset(); P().requestRender(); } } return; }
      FD.drag = { i: best, moved: false };
    },
    move(pt, e) {
      if (!FD.drag) { FD.hoverPt = pt; return; }
      const c = FD.corners[FD.drag.i]; c.x = pt.x; c.y = pt.y; FD.drag.moved = true;
      if (e && e.shiftKey) { /* mirror the opposite side for a symmetric perspective */ const j = FD.drag.i ^ 1; const cx = FD.b.x + FD.b.w / 2; FD.corners[j].x = 2 * cx - c.x; FD.corners[j].y = c.y; }
      fdApply(false);
    },
    up() { const d = FD.drag; FD.drag = null; if (d && d.moved) fdApply(true); },
    cancel() { if (FD.snaps && FD.drag) FD.snaps.forEach(({ l, s }) => X().restoreLayer(l, s)); FD.drag = null; fdReset(); P().requestRender(); },
    key(e) { if (e.key === 'Escape') { fdHandler.cancel(); return true; } if (e.key === 'Enter') { fdReset(); return true; } return false; },
    overlay(g) {
      if (!doc()) return;
      if (!FD.corners || FD.key !== fdLayers().map(l => l.id).join(',')) fdReset();
      if (!FD.corners) return;
      const z = P().View.zoom; g.save();
      g.strokeStyle = '#4da3ff'; g.lineWidth = 1 / z; g.setLineDash([4 / z, 3 / z]);
      g.beginPath(); FD.corners.forEach((c, i) => i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y)); g.closePath(); g.stroke(); g.setLineDash([]);
      /* perspective grid lines */
      g.strokeStyle = 'rgba(77,163,255,.35)'; g.beginPath();
      for (let k = 1; k < 4; k++) { const t = k / 4; const a = lerpP(FD.corners[0], FD.corners[1], t), b = lerpP(FD.corners[3], FD.corners[2], t); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); const c = lerpP(FD.corners[0], FD.corners[3], t), d = lerpP(FD.corners[1], FD.corners[2], t); g.moveTo(c.x, c.y); g.lineTo(d.x, d.y); }
      g.stroke();
      FD.corners.forEach(c => { g.fillStyle = '#fff'; g.strokeStyle = '#4da3ff'; g.lineWidth = 1.5 / z; g.beginPath(); g.arc(c.x, c.y, 6 / z, 0, Math.PI * 2); g.fill(); g.stroke(); });
      g.restore();
    }
  };
  const lerpP = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  /* ================================================================
     3 · Colour Guide — harmony rules from the foreground colour
     ================================================================ */
  const RULES = {
    'Complementary': h => [0, 180], 'Analogous': h => [-30, -15, 0, 15, 30], 'Triadic': h => [0, 120, 240], 'Split Complementary': h => [0, 150, 210],
    'Tetradic': h => [0, 90, 180, 270], 'Monochromatic': h => [0, 0, 0, 0, 0], 'Shades': h => [0, 0, 0, 0, 0], 'Pentagram': h => [0, 72, 144, 216, 288]
  };
  function hsl2hex(h, s, l) { h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l)); const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2; let r = 0, g = 0, b = 0; if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x]; const to = v => Math.round((v + m) * 255).toString(16).padStart(2, '0'); return '#' + to(r) + to(g) + to(b); }
  function hex2hsl(hex) { const { r, g, b } = P().hexToRgb(hex); const R = r / 255, G = g / 255, B = b / 255; const mx = Math.max(R, G, B), mn = Math.min(R, G, B); let h = 0, s = 0; const l = (mx + mn) / 2; if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); if (mx === R) h = (G - B) / d + (G < B ? 6 : 0); else if (mx === G) h = (B - R) / d + 2; else h = (R - G) / d + 4; h *= 60; } return { h, s, l }; }
  function harmony(base, rule) {
    const { h, s, l } = hex2hsl(base); const offs = (RULES[rule] || RULES.Complementary)(h);
    if (rule === 'Monochromatic') return [0.15, 0.3, 0.5, 0.7, 0.85].map(L => hsl2hex(h, s, L));
    if (rule === 'Shades') return [1, .8, .6, .4, .2].map(k => hsl2hex(h, s * k, l * (.4 + .6 * k)));
    return offs.map(o => hsl2hex(h + o, s, l));
  }
  function colourGuidePanel(body) {
    body.innerHTML = '';
    const st = (colourGuidePanel.st = colourGuidePanel.st || { rule: 'Complementary' });
    const base = P().Colors.fg;
    const head = document.createElement('div'); head.className = 'row'; head.style.gap = '6px'; head.style.alignItems = 'center';
    head.innerHTML = `<span class="hint" style="margin:0">Base</span><button class="swatch" style="background:${base}" title="Foreground colour — click to change"></button><select style="flex:1"></select>`;
    const sel = head.querySelector('select'); Object.keys(RULES).forEach(r => { const o = document.createElement('option'); o.value = o.textContent = r; if (r === st.rule) o.selected = true; sel.appendChild(o); });
    sel.onchange = () => { st.rule = sel.value; colourGuidePanel(body); };
    head.querySelector('.swatch').onclick = () => U().openColorPicker ? U().openColorPicker('fg') : P().Bus.emit('open-picker', 'fg');
    body.appendChild(head);
    const cols = harmony(base, st.rule);
    const grid = document.createElement('div'); grid.style.cssText = 'display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin:8px 0';
    cols.forEach(c => { const b = document.createElement('button'); b.className = 'swatch'; b.style.cssText = `background:${c};height:34px;width:100%;border-radius:4px`; b.title = c + ' — click: foreground · Shift-click: background · Alt-click: apply to selection fill'; b.onclick = e => { if (e.altKey) { if (window.SelectionTool) { SelectionTool.setStyle('fill', c); P().History.pushFull('Fill Colour'); } } else if (e.shiftKey) P().Colors.bg = c; else P().Colors.fg = c; P().Bus.emit('colors'); }; grid.appendChild(b); });
    body.appendChild(grid);
    /* tints & shades of each */
    const sh = document.createElement('div'); sh.style.cssText = 'display:grid;grid-template-columns:repeat(5,1fr);gap:4px';
    cols.forEach(c => { const col = document.createElement('div'); col.style.cssText = 'display:flex;flex-direction:column;gap:2px'; const { h, s } = hex2hsl(c); [.9, .75, .6, .45, .3, .18].forEach(L => { const b = document.createElement('button'); const hx = hsl2hex(h, s, L); b.style.cssText = `background:${hx};height:14px;border:0;border-radius:2px;cursor:pointer`; b.title = hx; b.onclick = e => { if (e.shiftKey) P().Colors.bg = hx; else P().Colors.fg = hx; P().Bus.emit('colors'); }; col.appendChild(b); }); sh.appendChild(col); });
    body.appendChild(sh);
    const row = document.createElement('div'); row.className = 'row'; row.style.marginTop = '8px';
    const b1 = document.createElement('button'); b1.className = 'btn sm'; b1.textContent = 'Save as swatch group'; b1.onclick = () => { try { const list = JSON.parse(localStorage.getItem('pas.swatches') || '[]'); cols.forEach(c => { if (!list.includes(c)) list.push(c); }); localStorage.setItem('pas.swatches', JSON.stringify(list)); P().Bus.emit('colors'); toast('Harmony colours added to Swatches', 'ok'); } catch (e) { toast('Could not save swatches', 'err'); } };
    const b2 = document.createElement('button'); b2.className = 'btn sm'; b2.textContent = 'Recolor Artwork…'; b2.onclick = () => S().Cmd.run('color.recolor');
    row.append(b1, b2); body.appendChild(row);
    const hint = document.createElement('p'); hint.className = 'hint'; hint.textContent = 'Harmony rules are computed from the foreground colour (HSL). Click a swatch to make it the foreground, Shift-click for background, Alt-click to fill the selected objects.'; body.appendChild(hint);
  }

  /* ================================================================
     4 · Font Identification — compare a raster region (or a text
         layer) with every available font family
     ================================================================ */
  function fontList() {
    const base = ['Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Courier New', 'Impact', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Palatino', 'Garamond', 'Comic Sans MS', 'Inter', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Oswald', 'Playfair Display', 'Merriweather', 'Source Sans Pro', 'Noto Sans', 'Ubuntu', 'Futura', 'Gill Sans', 'Baskerville', 'Didot', 'Rockwell', 'Lucida Console', 'Brush Script MT', 'Segoe UI', 'DejaVu Sans', 'DejaVu Serif', 'Liberation Sans', 'Liberation Serif', 'Liberation Mono'];
    const custom = (window.StudioType && StudioType.Fonts && StudioType.Fonts.custom) ? StudioType.Fonts.custom.map(f => f.family) : [];
    const avail = []; try { document.fonts && document.fonts.forEach(f => avail.push(f.family)); } catch (e) { }
    return [...new Set([...base, ...custom, ...avail])];
  }
  function fontAvailable(fam) { try { return document.fonts.check(`16px "${fam}"`) || ['Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Impact', 'Tahoma', 'Trebuchet MS'].includes(fam); } catch (e) { return true; } }
  /* normalised 96×32 binary signature of a canvas region */
  function signatureOf(src, sx, sy, sw, sh, invert) {
    const W = 96, Hh = 32;
    const tmp = P().makeCanvas(sw, sh), tg = P().ctx2d(tmp); tg.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
    const d = tg.getImageData(0, 0, sw, sh).data;
    /* threshold: dark on light unless `invert` */
    let x0 = sw, y0 = sh, x1 = -1, y1 = -1; const bin = new Uint8Array(sw * sh);
    let sum = 0, n = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 20) { sum += (d[i] + d[i + 1] + d[i + 2]) / 3; n++; } }
    const mean = n ? sum / n : 128;
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const i = (y * sw + x) * 4; if (d[i + 3] < 20) continue; const v = (d[i] + d[i + 1] + d[i + 2]) / 3; const ink = invert ? v > mean : v < mean; if (ink) { bin[y * sw + x] = 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 < 0) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1; const out = new Float32Array(W * Hh);
    /* area-average downsample (anti-aliased) so thin serifs survive */
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const px0 = x0 + Math.floor(x * bw / W), px1 = Math.max(px0 + 1, x0 + Math.floor((x + 1) * bw / W)), py0 = y0 + Math.floor(y * bh / Hh), py1 = Math.max(py0 + 1, y0 + Math.floor((y + 1) * bh / Hh));
      let acc = 0, cnt = 0; for (let yy = py0; yy < py1; yy++) for (let xx = px0; xx < px1; xx++) { acc += bin[yy * sw + xx]; cnt++; }
      out[y * W + x] = cnt ? acc / cnt : 0;
    }
    /* column / row ink profiles + stroke-weight estimate */
    const col = new Float32Array(W), row = new Float32Array(Hh); let ink = 0;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const v = out[y * W + x]; col[x] += v; row[y] += v; ink += v; }
    return { sig: out, aspect: bw / bh, col, row, density: ink / (W * Hh) };
  }
  function renderSig(text, family, bold, italic) {
    const c = P().makeCanvas(900, 160), g = P().ctx2d(c); g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 160); g.fillStyle = '#000'; g.textBaseline = 'middle';
    g.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : ''}90px "${family}"`; g.fillText(text, 10, 80);
    return signatureOf(c, 0, 0, 900, 160, false);
  }
  const corr = (a, b) => { const n = a.length; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n; let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; saa += x * x; sbb += y * y; } return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0; };
  const similarity = (a, b) => {
    let inter = 0, uni = 0; for (let i = 0; i < a.sig.length; i++) { const x = a.sig[i], y = b.sig[i]; inter += Math.min(x, y); uni += Math.max(x, y); }
    const iou = uni ? inter / uni : 0;
    const asp = 1 - Math.min(1, Math.abs(Math.log(a.aspect / b.aspect)) * 2);
    const prof = (Math.max(0, corr(a.col, b.col)) + Math.max(0, corr(a.row, b.row))) / 2;
    const dens = 1 - Math.min(1, Math.abs(a.density - b.density) * 4);
    return iou * .45 + prof * .35 + asp * .1 + dens * .1;
  };
  function identifyFont(opts = {}) {
    const d = doc(); if (!d) return false;
    const al = P().activeLayer();
    let region = null, sampleText = opts.text;
    if (al && al.type === 'text' && !P().Sel.mask) {
      /* a text layer: identity is known — report it and the closest alternatives */
      sampleText = sampleText || al.text.content || 'Sample';
      const b = P().textBounds(al.text); const tmp = P().makeCanvas(Math.ceil(b.w) + 8, Math.ceil(b.h) + 8), g = P().ctx2d(tmp); g.fillStyle = '#fff'; g.fillRect(0, 0, tmp.width, tmp.height); g.translate(-b.x + 4, -b.y + 4); P().drawText(g, al.text);
      region = signatureOf(tmp, 0, 0, tmp.width, tmp.height, false); region.known = al.text.font;
    } else {
      /* raster: use the pixel selection, else the whole active raster layer */
      const src = P().flattenCanvas ? P().flattenCanvas() : null;
      let x = 0, y = 0, w = d.width, h = d.height;
      if (P().Sel.mask && P().Sel.bounds) { const sb = P().Sel.bounds; x = sb.x; y = sb.y; w = sb.w; h = sb.h; }
      const base = src || (al && al.canvas);
      if (!base) { toast('Select text pixels first (marquee), or a text layer', 'err'); return false; }
      region = signatureOf(base, Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), false);
    }
    if (!region) { toast('No text-like pixels in the selection', 'err'); return false; }
    const go = text => {
      const fams = fontList().filter(fontAvailable);
      const res = [];
      fams.forEach(f => { [[false, false], [true, false], [false, true]].forEach(([bd, it]) => { const sg = renderSig(text, f, bd, it); if (sg) res.push({ family: f, bold: bd, italic: it, score: similarity(region, sg) }); }); });
      res.sort((a, b) => b.score - a.score);
      if (region.known) { const i = res.findIndex(r => r.family === region.known && !r.bold && !r.italic); const known = i >= 0 ? res.splice(i, 1)[0] : { family: region.known, bold: false, italic: false, score: 1 }; known.score = 1; res.unshift(known); }
      const top = res.slice(0, 8);
      const html = `<p class="hint">${region.known ? `This is a live text object set in <b>${region.known}</b>. Closest look-alikes:` : 'Best matches for the selected pixels (shape similarity, higher is better):'}</p>
        <div style="display:flex;flex-direction:column;gap:4px">${top.map((r, i) => `<button class="btn sm" data-i="${i}" style="display:flex;justify-content:space-between;align-items:center;text-align:left"><span style="font-family:'${r.family}';font-weight:${r.bold ? 700 : 400};font-style:${r.italic ? 'italic' : 'normal'};font-size:16px">${r.family}${r.bold ? ' Bold' : ''}${r.italic ? ' Italic' : ''}</span><span class="hint" style="margin:0">${Math.round(r.score * 100)} %</span></button>`).join('')}</div>
        <p class="hint">Click a match to use it for the Type tool (and the selected text objects).</p>`;
      const dlg = U().openDialog({ title: 'Identify Font', body: html, buttons: [] });
      const root = dlg && dlg.body ? dlg.body : document;
      root.querySelectorAll('button[data-i]').forEach(bt => bt.onclick = () => {
        const r = top[+bt.dataset.i]; const s = T().ts('text'); s.font = r.family; s.style = r.bold && r.italic ? 'Bold Italic' : r.bold ? 'Bold' : r.italic ? 'Italic' : 'Regular'; T().saveTS();
        S().selLayers().filter(l => l.type === 'text').forEach(l => { l.text.font = r.family; l.text.bold = r.bold; l.text.italic = r.italic; l._vdirty = true; P().invalidateLayer(l); });
        if (S().selLayers().some(l => l.type === 'text')) P().History.pushFull('Identify Font');
        P().markDirty(); P().Bus.emit('props'); toast(`Font set to ${r.family}`, 'ok'); if (dlg && dlg.close) dlg.close();
      });
      return true;
    };
    if (sampleText) return go(sampleText);
    U().promptDialog('Identify Font', 'Type the characters shown in the selection', 'Sample', v => { if (v) go(v); });
    return true;
  }

  /* ================================================================
     5 · brush stroke preview
     ================================================================ */
  function drawBrushPreview(cv, toolId) {
    const g = cv.getContext('2d'); const W = cv.width, H = cv.height; const fgc = P().Colors.fg, rgb = P().hexToRgb(fgc) || { r: 0, g: 0, b: 0 }, light = (rgb.r * .299 + rgb.g * .587 + rgb.b * .114) > 200;
    g.clearRect(0, 0, W, H); g.fillStyle = light ? '#3a3a3a' : '#fff'; g.fillRect(0, 0, W, H); cv.style.background = g.fillStyle;
    const s = T().ts(toolId || 'brush'); const stamp = T().internals.stamp; if (!stamp) return;
    const size = Math.min(40, Math.max(2, (s.size ?? 46) * .5)), hard = Math.min(1, Math.max(0, (s.hardness ?? 85) / 100)), flow = (s.flow ?? 100) / 100, bt = s.btype || 'Round';
    const color = P().Colors.fg; const spacing = Math.max(1, size * ((s.spacing ?? 12) / 100) * (bt === 'Airbrush' ? .35 : 1));
    const pts = []; for (let x = 12; x <= W - 12; x += 2) pts.push({ x, y: H / 2 + Math.sin((x / W) * Math.PI * 2) * H * .28 });
    let acc = 0, last = pts[0], len = 0; g.globalAlpha = (s.opacity ?? 100) / 100;
    pts.forEach(p => { const d = Math.hypot(p.x - last.x, p.y - last.y); acc += d; len += d; if (acc >= spacing) { acc = 0; const t = len / (W - 24); const sz = size * (1 - Math.random() * ((s.sizeJitter || 0) / 100)) * (bt === 'Art' ? Math.min(1, .25 + .75 * len / (size * 2.5)) : 1) * (0.55 + 0.45 * Math.sin(t * Math.PI)); const fl = flow * (1 - Math.random() * ((s.opacityJitter || 0) / 100)); const ang = (bt === 'Bristle' || bt === 'Art' || bt === 'Pattern') ? Math.atan2(p.y - last.y, p.x - last.x) * 180 / Math.PI : (s.angle ?? 45); stamp(g, p.x, p.y, sz, hard, color, fl, bt, ang + ((s.angleJitter || 0) ? (Math.random() * 2 - 1) * s.angleJitter : 0)); } last = p; });
    g.globalAlpha = 1;
  }

  /* ================================================================
     6 · Tool health check (Edit menu) — every tool has a handler with
         down/up, a name, an icon and a shortcut
     ================================================================ */
  function healthCheck(quiet) {
    const defs = T().defs, H = T().internals.handlers; const rows = [];
    Object.entries(defs).forEach(([id, d]) => { const h = H[id]; const ok = !!(h && typeof h.down === 'function' && typeof h.up === 'function'); const props = Array.isArray(d.props) ? d.props.length : (d.props ? 'schema' : 0); rows.push({ id, name: d.name, key: d.key || d.skey || '', handler: ok, props, icon: !!d.icon }); });
    const bad = rows.filter(r => !r.handler || !r.icon || !r.key || !r.props);
    if (!quiet) {
      const html = `<p class="hint">${rows.length} tools checked · ${rows.length - bad.length} fully wired${bad.length ? ` · <b>${bad.length} need attention</b>` : ''}.</p><div style="max-height:50vh;overflow:auto;font-size:12px">${rows.map(r => `<div style="display:flex;gap:8px;padding:2px 0;border-bottom:1px solid rgba(255,255,255,.06)"><span style="flex:1">${r.name}</span><span class="hint" style="margin:0;width:90px">${r.key}</span><span style="width:70px">${r.handler ? '✓ handler' : '✗ handler'}</span><span style="width:80px">${r.props ? '✓ settings' : '✗ settings'}</span></div>`).join('')}</div>`;
      U().openDialog({ title: 'Tool Health Check', body: html, buttons: [] });
    }
    return { total: rows.length, bad: bad.map(r => r.id), rows };
  }

  /* ================================================================
     init
     ================================================================ */
  function init() {
    if (!T() || !T().internals || !S()) return;
    const defs = T().internals.defs, handlers = T().internals.handlers;
    toolProps();
    /* free distort tool */
    defs.freedistort = { name: 'Free Distort Tool', icon: 'i-freetransform', skey: 'Alt+Shift+F', grp: 'modify', cursor: false, hint: 'Drag the four corners of the selection to distort it in perspective (Shift mirrors the opposite corner). Vector art is transformed exactly; text and images get the closest affine fit.',
      props: [{ k: 'mode', t: 'seg', label: 'Vector mode', opts: ['Perspective', 'Affine'], def: 'Perspective' }, { k: 'fdreset', t: 'btn', label: 'Corners', btn: 'Reset corners', fn: () => { fdReset(); P().requestRender(); } }, { k: 'fdnote', t: 'note', label: 'Works on the current selection. Esc cancels the drag; results stay editable paths.' }] };
    handlers.freedistort = fdHandler;
    const rg = (T().internals.RAIL_GROUPS || []).find(g => g.id === 'transform' || (g.members || []).includes('freetransform'));
    if (rg && rg.members && !rg.members.includes('freedistort')) rg.members.push('freedistort');
    if (window.StudioTools2 && StudioTools2.CHART) StudioTools2.CHART.freedistort = ['Free Distort Tool', 'Drags the corners of a selection to distort it in perspective.', 'modify'];
    try { T().buildRail(); T().syncRail(); } catch (e) { /* ignore */ }
    if (window.rebuildKeyMap) window.rebuildKeyMap();
    /* panel + commands */
    if (S().registerPanel) S().registerPanel('colourguide', 'Colour Guide', colourGuidePanel);
    else if (S().PANELS) { S().PANELS.colourguide = { id: 'colourguide', name: 'Colour Guide', render: colourGuidePanel }; }
    const Cmd = S().Cmd;
    Cmd.add('win.colourGuide', 'Colour Guide', () => { if (S().showPanel) { try { const v = JSON.parse(localStorage.getItem('pas.panelTabs') || 'null') || ['appearance', 'align', 'transform', 'pathfinder', 'swatches', 'character']; if (!v.includes('colourguide')) { v.push('colourguide'); localStorage.setItem('pas.panelTabs', JSON.stringify(v)); } } catch (e) { } S().showPanel('colourguide'); } else { U().openDialog({ title: 'Colour Guide', body: '<div id="cg-body"></div>', buttons: [] }); colourGuidePanel($('#cg-body')); } return true; }, { group: 'Window', needsDoc: false, noRecord: true });
    Cmd.add('type.identify', 'Identify Font…', () => identifyFont(), { group: 'Type' });
    Cmd.add('tool.freeDistort', 'Free Distort (tool)', () => { T().setActive('freedistort'); return true; }, { group: 'Object' });
    Cmd.add('view.gradDither', 'Gradient Dithering', () => { P().Settings.gradDither = !P().Settings.gradDither; P().saveSettings(); doc() && doc().layers.forEach(l => P().invalidateLayer(l)); P().markDirty(); P().requestRender(); U().buildMenubar(); return true; }, { group: 'View', noRecord: true });
    Cmd.add('edit.toolHealth', 'Tool Health Check…', () => healthCheck(false), { group: 'Edit', needsDoc: false });
    const mi = id => { const c = Cmd.map.get(id); return [c.name, c.key || '', () => Cmd.run(id), () => false]; };
    U().addMenuItems('Window', [null, mi('win.colourGuide')]);
    U().addMenuItems('Type', [null, mi('type.identify')]);
    U().addMenuItems('Object', [null, mi('tool.freeDistort')]);
    U().addMenuItems('View', [null, [Cmd.map.get('view.gradDither').name, '', () => Cmd.run('view.gradDither'), null, () => !!P().Settings.gradDither]]);
    U().addMenuItems('Edit', [null, mi('edit.toolHealth')]);
    U().buildMenubar();
    P().Bus.on('colors', () => { const b = document.querySelector('#cg-body'); if (b) colourGuidePanel(b); document.querySelectorAll('.brush-preview').forEach(c => { const w = c.parentElement; if (w && w._redraw) w._redraw(); }); });
    P().Bus.on('props', () => { document.querySelectorAll('.brush-preview').forEach(c => { const w = c.parentElement; if (w && w._redraw) w._redraw(); }); });
    P().Bus.on('sel-objects', () => { if (T().active === 'freedistort') { fdReset(); P().requestRender(); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 10)); else setTimeout(init, 10);

  window.StudioPro = { identifyFont, harmony, colourGuidePanel, drawBrushPreview, healthCheck, solveProjective, affineFit, freeDistort: { reset: fdReset, apply: fdApply, state: FD }, smoothAll, cornerAll, togglePathClosed, reversePath };
})();
