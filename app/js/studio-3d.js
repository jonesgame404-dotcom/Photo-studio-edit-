/* ============================================================
   PHOTO ART STUDIO — studio-3d.js
   3D Extrude & Bevel · Revolve · Rotate — a software 3D renderer that
   outputs editable, shaded vector faces (grouped path layers).
   Lighting (azimuth / elevation / ambient / specular), materials,
   perspective camera, turntable views.
   ============================================================ */
const Studio3D = (() => {
  'use strict';
  const P = window.PAS, History = P.History;
  const V = () => window.VEC, U = () => window.UI, S = () => window.Studio;
  const doc = () => P.Doc;
  const toast = (m, k) => U() && U().toast(m, k);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MATERIALS = { plastic: { spec: .45, shin: 24, amb: .35 }, matte: { spec: .05, shin: 4, amb: .45 }, metal: { spec: .9, shin: 10, amb: .22 }, glossy: { spec: .8, shin: 60, amb: .3 }, wire: { wire: true } };

  function hexRgb(h) { const c = P.hexToRgb(P.normalizeHex(h)); return [c.r, c.g, c.b]; }
  function shade(rgb, k, spec) { const f = v => clamp(Math.round(v * k + 255 * spec), 0, 255); return P.rgbToHex(f(rgb[0]), f(rgb[1]), f(rgb[2])); }
  function rot(p, rx, ry, rz) {
    let [x, y, z] = p;
    let c = Math.cos(rx), s = Math.sin(rx); [y, z] = [y * c - z * s, y * s + z * c];
    c = Math.cos(ry); s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c];
    c = Math.cos(rz); s = Math.sin(rz); [x, y] = [x * c - y * s, x * s + y * c];
    return [x, y, z];
  }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y; } return a / 2; }
  function sourceLoops(l) {
    const sh = S().shapeOf(l); if (!sh) return null;
    let loops = V().flattenLoops(sh, 1).filter(lp => lp.length >= 3);
    loops = loops.map(lp => { let s = V().simplifyClosed(lp, 1.2); if (s.length > 96) s = V().resamplePoly(s, 96, true); return s; });
    return loops.length ? loops : null;
  }
  /* build faces for a layer; faces: {pts:[[x,y,z]...], base:'#hex', kind:'front'|'back'|'side'|'bevel'} */
  function buildFaces(loops, o, base) {
    const faces = [];
    const depth = o.depth, bev = o.bevel || 0, bh = bev * .7;
    loops.forEach(lp => {
      const ccw = polyArea(lp) > 0;
      const n = lp.length;
      const z0 = bev ? bh : 0;
      const front = lp.map(p => [p.x, p.y, z0]);
      let frontPts = front;
      if (bev) {
        /* inset front face: push each vertex along its inward bisector */
        const cx = lp.reduce((s, p) => s + p.x, 0) / n, cy = lp.reduce((s, p) => s + p.y, 0) / n;
        const inset = lp.map((p, i) => { const a = lp[(i - 1 + n) % n], b = lp[(i + 1) % n]; let nx = -(b.y - a.y), ny = b.x - a.x; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L; if (!ccw) { nx = -nx; ny = -ny; } /* inward for ccw(screen) */ const tx = p.x - nx * bev, ty = p.y - ny * bev; return [tx, ty, z0]; });
        frontPts = inset;
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push({ pts: [[lp[i].x, lp[i].y, 0], [lp[j].x, lp[j].y, 0], inset[j], inset[i]], base, kind: 'bevel' }); }
      }
      if (o.mode !== 'rotate') {
        faces.push({ pts: frontPts.map(p => [p[0], p[1], p[2]]), base, kind: 'front' });
        if (o.mode === 'extrude') {
          faces.push({ pts: lp.map(p => [p.x, p.y, -depth]).reverse(), base, kind: 'back' });
          for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push({ pts: [[lp[i].x, lp[i].y, 0], [lp[i].x, lp[i].y, -depth], [lp[j].x, lp[j].y, -depth], [lp[j].x, lp[j].y, 0]], base, kind: 'side' }); }
        }
      } else faces.push({ pts: lp.map(p => [p.x, p.y, 0]), base, kind: 'front' });
    });
    return faces;
  }
  function buildRevolve(loops, o, base, bounds) {
    const faces = [];
    const axisX = o.axisSide === 'right' ? bounds.x + bounds.w + o.offset : bounds.x - o.offset;
    const segs = clamp(Math.round(o.segments || 24), 6, 64), sweep = (o.sweep ?? 360) * Math.PI / 180;
    loops.forEach(lp => {
      let prof = lp; if (prof.length > 40) prof = V().resamplePoly(prof, 40, true);
      const m = prof.length;
      for (let j = 0; j < segs; j++) {
        const a0 = sweep * j / segs, a1 = sweep * (j + 1) / segs;
        for (let i = 0; i < m; i++) {
          const p = prof[i], q = prof[(i + 1) % m]; if (i === m - 1 && !o.closedProfile) continue;
          const r0 = p.x - axisX, r1 = q.x - axisX;
          const pt = (r, y, a) => [axisX + r * Math.cos(a), y, r * Math.sin(a)];
          faces.push({ pts: [pt(r0, p.y, a0), pt(r1, q.y, a0), pt(r1, q.y, a1), pt(r0, p.y, a1)], base, kind: 'side' });
        }
      }
    });
    return faces;
  }
  function render(faces, o, bounds) {
    const cx = bounds.x + bounds.w / 2, cy = bounds.y + bounds.h / 2;
    const rx = (o.rx || 0) * Math.PI / 180, ry = (o.ry || 0) * Math.PI / 180, rz = (o.rz || 0) * Math.PI / 180;
    const focal = o.perspective > 0 ? Math.max(bounds.w, bounds.h) * (6 - 5 * clamp(o.perspective, 0, 1)) : 0;
    const az = (o.lightAz ?? -45) * Math.PI / 180, el = (o.lightEl ?? 45) * Math.PI / 180;
    const L = norm([Math.cos(el) * Math.sin(az), -Math.sin(el), Math.cos(el) * Math.cos(az)]);   /* towards light; +z = viewer */
    const mat = MATERIALS[o.material] || MATERIALS.plastic;
    const amb = o.ambient ?? mat.amb, inten = o.intensity ?? 1;
    const out = [];
    faces.forEach(f => {
      const pts = f.pts.map(p => rot([p[0] - cx, p[1] - cy, p[2]], rx, ry, rz));
      /* normal from first three non-collinear points */
      let nrm = null;
      for (let i = 0; i < pts.length && !nrm; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], c = pts[(i + 2) % pts.length]; const n = cross(sub(b, a), sub(c, a)); if (Math.hypot(...n) > 1e-6) nrm = norm(n); }
      if (!nrm) return;
      /* screen-space winding decides if we see the front or the back of the face; both are rendered (two-sided) */
      const proj = pts.map(p => { const k = focal ? focal / (focal + Math.max(-focal * .9, p[2] * -1)) : 1; return { x: cx + p[0] * k, y: cy + p[1] * k }; });
      const facing = polyArea(proj) < 0 ? 1 : -1;     /* canvas y-down: negative signed area = CCW on screen */
      let nz = nrm; if (dot(nz, [0, 0, 1]) * facing < 0) nz = [-nz[0], -nz[1], -nz[2]];
      if (o.cull && f.kind !== 'front' && nz[2] < -0.02 && o.mode === 'extrude') return;
      const diff = Math.max(0, dot(nz, L));
      const H = norm([L[0], L[1], L[2] + 1]); const spec = mat.wire ? 0 : Math.pow(Math.max(0, dot(nz, H)), mat.shin) * mat.spec * inten;
      const k = clamp(amb + (1 - amb) * diff * inten, 0, 1.15);
      const depth = pts.reduce((s, p) => s + p[2], 0) / pts.length;
      out.push({ poly: proj, color: mat.wire ? 'none' : shade(hexRgb(f.base), k, spec), depth, kind: f.kind, band: Math.round(k * 20) + '|' + Math.round(spec * 20) + '|' + f.base, stroke: mat.wire ? f.base : null });
    });
    out.sort((a, b) => a.depth - b.depth);
    return out;
  }
  function toLayers(rendered, o, name, gid) {
    /* merge consecutive faces with identical shade into compound paths (keeps painter's order) */
    const layers = []; let cur = null;
    rendered.forEach(f => {
      if (cur && cur.band === f.band && cur.kind === f.kind && cur.polys.length < 400) cur.polys.push(f.poly);
      else { cur = { band: f.band, kind: f.kind, color: f.color, stroke: f.stroke, polys: [f.poly] }; layers.push(cur); }
    });
    return layers.map((L, i) => {
      const sh = { kind: 'path', closed: true, anchors: V().polyToAnchors(L.polys[0], true).map(a => ({ ...a, ix: 0, iy: 0, ox: 0, oy: 0, smooth: false })), fill: L.color, stroke: L.stroke || (o.seams === false ? 'none' : L.color), strokeWidth: L.stroke ? 1 : (o.seams === false ? 0 : .6) };
      if (L.polys.length > 1) { sh.subs = L.polys.slice(1).map(p => V().polyToAnchors(p, true).map(a => ({ ...a, ix: 0, iy: 0, ox: 0, oy: 0, smooth: false }))); sh.compound = true; }
      const l = P.createLayer({ type: 'vector', name: `${name} ${L.kind} ${i + 1}`, shape: sh }); l.groupId = gid; return l;
    });
  }
  function apply(ls, o, opts = {}) {
    const made = [];
    const gid = '3d' + Math.random().toString(36).slice(2, 8); doc().groups = doc().groups || {}; doc().groups[gid] = { id: gid, name: `3D ${o.mode}` };
    let insertAt = Math.max(...ls.map(l => P.layerIndex(l.id))) + 1;
    ls.forEach(l => {
      const loops = sourceLoops(l); if (!loops) return;
      const base = (() => { const sh = S().shapeOf(l); const f = sh && typeof sh.fill === 'string' && sh.fill !== 'none' ? sh.fill : (l.type === 'text' ? l.text.color : null); return f || P.Colors.fg || '#1473e6'; })();
      const b = V().boundsOfPoly(loops.flat());
      const faces = o.mode === 'revolve' ? buildRevolve(loops, o, base, b) : buildFaces(loops, o, base);
      const rendered = render(faces, o, b);
      if (opts.dx) rendered.forEach(f => f.poly.forEach(p => { p.x += opts.dx; p.y += opts.dy || 0; }));
      const out = toLayers(rendered, o, l.name, gid);
      out.forEach(nl => { doc().layers.splice(insertAt++, 0, nl); made.push(nl); P.invalidateLayer(nl); });
    });
    return { made, gid };
  }
  function dialog(mode = 'extrude') {
    const ls = S().selLayers().filter(l => l.type === 'vector' || l.type === 'text');
    if (!ls.length) { toast('Select a vector shape or text object', 'err'); return; }
    const F = S().F;
    const o = Object.assign({ mode, rx: -18, ry: 25, rz: 0, depth: 60, bevel: 0, perspective: .2, lightAz: -45, lightEl: 45, ambient: .35, intensity: 1, material: 'plastic', cull: true, seams: true, segments: 24, sweep: 360, offset: 0, axisSide: 'left', keep: false }, JSON.parse(localStorage.getItem('pas.3d') || '{}'), { mode });
    let preview = [], pgid = null;
    const clear = () => { if (preview.length) { const ids = new Set(preview.map(x => x.id)); doc().layers = doc().layers.filter(x => !ids.has(x.id)); preview = []; } if (pgid && doc().groups) delete doc().groups[pgid]; pgid = null; };
    let timer = null;
    const run = () => { clearTimeout(timer); timer = setTimeout(() => { clear(); const r = apply(ls, o); preview = r.made; pgid = r.gid; ls.forEach(l => { l._hidden3d = l.visible; l.visible = false; }); P.markDirty(); U().renderLayers(); const inf = document.querySelector('#d3-info'); if (inf) inf.textContent = `${preview.length} face layers`; }, 30); };
    const restoreSrc = () => ls.forEach(l => { if (l._hidden3d !== undefined) { l.visible = l._hidden3d; delete l._hidden3d; } });
    U().openDialog({
      title: { extrude: '3D Extrude & Bevel', revolve: '3D Revolve', rotate: '3D Rotate' }[mode], cls: 'narrow',
      body(b) {
        b.appendChild(F.h('Position'));
        b.appendChild(F.range('Rotate X', o.rx, -180, 180, v => { o.rx = v; run(); }, { unit: '°' }));
        b.appendChild(F.range('Rotate Y', o.ry, -180, 180, v => { o.ry = v; run(); }, { unit: '°' }));
        b.appendChild(F.range('Rotate Z', o.rz, -180, 180, v => { o.rz = v; run(); }, { unit: '°' }));
        b.appendChild(F.range('Perspective', Math.round(o.perspective * 100), 0, 100, v => { o.perspective = v / 100; run(); }, { unit: '%' }));
        if (mode === 'extrude') { b.appendChild(F.h('Extrude & Bevel')); b.appendChild(F.range('Depth', o.depth, 0, 400, v => { o.depth = v; run(); }, { unit: 'px' })); b.appendChild(F.range('Bevel', o.bevel, 0, 30, v => { o.bevel = v; run(); }, { unit: 'px' })); b.appendChild(F.check('Hide back faces (faster)', o.cull, v => { o.cull = v; run(); })); }
        if (mode === 'revolve') { b.appendChild(F.h('Revolve')); b.appendChild(F.range('Angle', o.sweep, 10, 360, v => { o.sweep = v; run(); }, { unit: '°' })); b.appendChild(F.range('Segments', o.segments, 6, 64, v => { o.segments = v; run(); })); b.appendChild(F.range('Offset from axis', o.offset, 0, 300, v => { o.offset = v; run(); }, { unit: 'px' })); b.appendChild(F.select('Axis', o.axisSide, [['left', 'Left edge'], ['right', 'Right edge']], v => { o.axisSide = v; run(); })); }
        b.appendChild(F.h('Surface & lighting'));
        b.appendChild(F.select('Material', o.material, [['plastic', 'Plastic'], ['matte', 'Matte / Diffuse'], ['glossy', 'Glossy'], ['metal', 'Metal'], ['wire', 'Wireframe']], v => { o.material = v; run(); }));
        b.appendChild(F.range('Light direction', o.lightAz, -180, 180, v => { o.lightAz = v; run(); }, { unit: '°' }));
        b.appendChild(F.range('Light height', o.lightEl, 0, 90, v => { o.lightEl = v; run(); }, { unit: '°' }));
        b.appendChild(F.range('Ambient', Math.round(o.ambient * 100), 0, 100, v => { o.ambient = v / 100; run(); }, { unit: '%' }));
        b.appendChild(F.range('Intensity', Math.round(o.intensity * 100), 0, 200, v => { o.intensity = v / 100; run(); }, { unit: '%' }));
        b.appendChild(F.check('Hairline seams (hide anti-alias gaps)', o.seams, v => { o.seams = v; run(); }));
        b.appendChild(F.check('Keep original 2D object', o.keep, v => o.keep = v));
        const inf = document.createElement('p'); inf.className = 'hint'; inf.id = 'd3-info'; b.appendChild(inf);
        b.appendChild(F.hint('Result: a group of shaded, fully editable path layers. Use Turntable (Effect menu) to export rotated views.'));
        run();
      },
      buttons: [{ label: 'Cancel', cancel: true, onClick: c => { clear(); restoreSrc(); P.markDirty(); U().renderLayers(); c(); } },
      { label: 'Apply', primary: true, onClick: c => { if (!preview.length) { toast('Nothing to apply', 'err'); return; } localStorage.setItem('pas.3d', JSON.stringify(o)); restoreSrc(); if (!o.keep) { const ids = new Set(ls.map(l => l.id)); doc().layers = doc().layers.filter(x => !ids.has(x.id)); } doc().active = P.layerIndex(preview[preview.length - 1].id); doc().selIds = preview.map(x => x.id); preview = []; History.pushFull('3D ' + mode); P.markDirty(); S().refresh(); c(); } }]
    });
  }
  function turntable() {
    const ls = S().selLayers().filter(l => l.type === 'vector' || l.type === 'text');
    if (!ls.length) { toast('Select a vector shape or text object', 'err'); return; }
    const F = S().F; let views = 6, span = 360, gap = 40;
    const o = Object.assign({ mode: 'extrude', rx: -18, ry: 0, rz: 0, depth: 60, bevel: 0, perspective: .2, lightAz: -45, lightEl: 45, ambient: .35, intensity: 1, material: 'plastic', cull: true, seams: true }, JSON.parse(localStorage.getItem('pas.3d') || '{}'), { mode: 'extrude' });
    U().openDialog({
      title: 'Turntable Views', cls: 'narrow',
      body(b) { b.appendChild(F.range('Views', views, 2, 24, v => views = v)); b.appendChild(F.range('Rotation span', span, 30, 360, v => span = v, { unit: '°' })); b.appendChild(F.range('Gap', gap, 0, 300, v => gap = v, { unit: 'px' })); b.appendChild(F.hint('Creates one 3D rendering per view in a row (uses the last Extrude settings) and adds an artboard for each — export them with Export for Screens → All artboards.')); },
      buttons: [{ label: 'Cancel', onClick: c => c() }, {
        label: 'Create', primary: true, onClick: c => {
          const b0 = S().unionBounds(ls); const step = b0.w + o.depth + gap; const D = doc();
          D.artboards = D.artboards || [];
          for (let i = 0; i < views; i++) { const oi = { ...o, ry: o.ry + span * i / views }; const r = apply(ls, oi, { dx: step * i, dy: 0 }); D.groups[r.gid].name = `View ${i + 1} (${Math.round(oi.ry)}°)`; D.artboards.push({ id: Date.now() + i, name: `View ${i + 1}`, x: Math.round(b0.x - gap / 2 + step * i), y: Math.round(b0.y - o.depth - gap / 2), w: Math.round(step), h: Math.round(b0.h + o.depth * 2 + gap), bg: null }); }
          const need = Math.max(D.width, Math.round(b0.x + step * views + gap)); if (need > D.width) P.cropDocument(0, 0, need, Math.max(D.height, Math.round(b0.y + b0.h + o.depth + gap)));
          History.pushFull('Turntable'); P.markDirty(); S().refresh(); P.fitView(); c(); toast(`${views} turntable views created`, 'ok');
        }
      }]
    });
  }
  function init() {
    const C = S().Cmd;
    C.add('fx.3dExtrude', '3D Extrude & Bevel…', () => dialog('extrude'), { group: 'Effect' });
    C.add('fx.3dRevolve', '3D Revolve…', () => dialog('revolve'), { group: 'Effect' });
    C.add('fx.3dRotate', '3D Rotate…', () => dialog('rotate'), { group: 'Effect' });
    C.add('fx.turntable', '3D Turntable Views…', turntable, { group: 'Effect' });
    U().addMenuItems('Effect', [['3D › Turntable Views…', '', turntable, () => !doc()]]);
    U().buildMenubar();
  }
  return { init, dialog, turntable, apply, render, buildFaces, buildRevolve, MATERIALS };
})();
window.Studio3D = Studio3D;
