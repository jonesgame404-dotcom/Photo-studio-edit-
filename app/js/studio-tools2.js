/* ============================================================
   PHOTO ART STUDIO — studio-tools2.js
   Toolbar reference alignment: tool names + primary functions follow the
   six-category chart (Draw · Select · Navigate · Paint · Text · Modify).
   New tools: Shaper (sketch → crisp shape), Rotate View, Objects on Path,
   Dimension (distance / angle / radius in one tool).
   No keyboard shortcuts are added — the mobile build has none at all.
   ============================================================ */
const StudioTools2 = (() => {
  'use strict';
  const P = window.PAS, Bus = P.Bus, History = P.History;
  const V = () => window.VEC, U = () => window.UI, S = () => window.Studio, T = () => window.Tools;
  const doc = () => P.Doc;
  const toast = (m, k) => U() && U().toast(m, k);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------- chart: id → [name, function, category] ---------- */
  const CHART = {
    /* Draw */
    pen: ['Pen Tool', 'Draws connected lines and curves with precision using anchor points and direction handles.', 'draw'],
    pencil: ['Pencil Tool', 'Draws freehand paths like drawing with a pencil.', 'draw'],
    addanchor: ['Add Anchor Point Tool', 'Adds anchor points on paths.', 'draw'],
    delanchor: ['Delete Anchor Point Tool', 'Removes anchor points from paths.', 'draw'],
    anchorpoint: ['Anchor Point Tool', 'Converts corner points to smooth anchor points and adjusts direction handles.', 'draw'],
    curvature: ['Curvature Tool', 'Draws and edits connected lines and curves easily using anchor points.', 'draw'],
    line: ['Line Segment Tool', 'Draws straight line segments.', 'draw'],
    arc: ['Arc Tool', 'Draws curved arc segments.', 'draw'],
    spiral: ['Spiral Tool', 'Draws spiral shapes and rotates them to adjust size.', 'draw'],
    grid: ['Rectangular Grid Tool', 'Adds rectangular grids to the artboard.', 'draw'],
    polargrid: ['Polar Grid Tool', 'Adds polar grids containing concentric circles and radial divisions.', 'draw'],
    rect: ['Rectangle Tool', 'Draws rectangles and squares.', 'draw'],
    roundrect: ['Rounded Rectangle Tool', 'Draws rectangles with rounded corners.', 'draw'],
    ellipse: ['Ellipse Tool', 'Draws ellipses and circles.', 'draw'],
    polygon: ['Polygon Tool', 'Draws polygons with up to 1000 sides.', 'draw'],
    star: ['Star Tool', 'Draws stars with up to 1000 arms.', 'draw'],
    flare: ['Flare Tool', 'Adds flare objects with a bright center, halo, rays, and rings.', 'draw'],
    brush: ['Paintbrush Tool', 'Applies brush strokes freehand.', 'draw'],
    blobbrush: ['Blob Brush Tool', 'Draws filled shapes freehand.', 'draw'],
    smooth: ['Smooth Tool', 'Draws over an existing path to smooth it.', 'draw'],
    patheraser: ['Path Eraser Tool', 'Erases parts of a path segment by drawing over the path.', 'draw'],
    join: ['Join Tool', 'Joins two paths to create a single path.', 'draw'],
    shaper: ['Shaper Tool', 'Sketches rough freehand shapes and converts them into crisp vector shapes.', 'draw'],
    symbolsprayer: ['Symbol Sprayer Tool', 'Creates multiple instances of a symbol from the Symbols panel.', 'draw'],
    symbolshifter: ['Symbol Shifter Tool', 'Rearranges symbol instances in a symbol set.', 'draw'],
    symbolscruncher: ['Symbol Scruncher Tool', 'Adjusts spacing between symbol instances in a symbol set.', 'draw'],
    symbolsizer: ['Symbol Sizer Tool', 'Resizes symbol instances.', 'draw'],
    symbolspinner: ['Symbol Spinner Tool', 'Rotates symbol instances.', 'draw'],
    symbolstainer: ['Symbol Stainer Tool', 'Gradually changes the hue of symbol instances.', 'draw'],
    symbolscreener: ['Symbol Screener Tool', 'Adjusts the transparency of symbol instances.', 'draw'],
    symbolstyler: ['Symbol Styler Tool', 'Applies a style from the Graphic Styles panel to symbol instances.', 'draw'],
    graphcolumn: ['Column Graph Tool', 'Creates a graph with data presented as vertical bars.', 'draw'],
    graphstacked: ['Stacked Column Graph Tool', 'Creates a column graph with partitions for components of the whole.', 'draw'],
    graphbar: ['Bar Graph Tool', 'Creates a graph with data presented as horizontal bars.', 'draw'],
    graphstackedbar: ['Stacked Bar Graph Tool', 'Creates a bar graph with partitions for components of the whole.', 'draw'],
    graphline: ['Line Graph Tool', 'Creates a graph with lines connecting individual data points.', 'draw'],
    grapharea: ['Area Graph Tool', 'Creates a graph with lines connecting data points and fills the area below.', 'draw'],
    graphscatter: ['Scatter Graph Tool', 'Creates a graph using x-axis and y-axis values.', 'draw'],
    graphpie: ['Pie Graph Tool', 'Creates a circular graph with slices for proportions of data components.', 'draw'],
    graphradar: ['Radar Graph Tool', 'Creates a circular graph with axes growing outward from the center.', 'draw'],
    slice: ['Slice Tool', 'Divides the artboard into different areas and saves them as separate images.', 'draw'],
    sliceselect: ['Slice Selection Tool', 'Selects, moves, or transforms a slice.', 'draw'],
    perspective: ['Perspective Grid Tool', 'Shows, moves, and adjusts the perspective grid.', 'draw'],
    perspectivesel: ['Perspective Selection Tool', 'Selects, moves, scales, and duplicates objects in perspective.', 'draw'],
    freehand: ['Freehand Path Tool', 'Draws a free path that becomes an editable vector path.', 'draw'],
    curve: ['Curved Line Tool', 'Draws a curved line between two points.', 'draw'],
    custom: ['Custom Shape Tool', 'Places a shape from the custom shape library.', 'draw'],
    /* Select */
    move: ['Selection Tool', 'Selects objects or groups of objects to move and resize.', 'select'],
    direct: ['Direct Selection Tool', 'Selects anchor points and path segments to reshape objects.', 'select'],
    groupselect: ['Group Selection Tool', 'Selects an object within a group or a group within a parent group.', 'select'],
    object: ['Object Selection Tool', 'Selects the object under the pointer or inside a dragged box.', 'select'],
    magic: ['Magic Wand Tool', 'Selects objects or pixels that share an attribute like color or opacity.', 'select'],
    lasso: ['Lasso Tool', 'Drag to draw a shape around elements you want to select.', 'select'],
    polylasso: ['Polygonal Lasso Tool', 'Click to draw a straight-edged selection around elements.', 'select'],
    quick: ['Quick Selection Tool', 'Paints over an area to select similar colours quickly.', 'select'],
    marquee: ['Rectangular Marquee Tool', 'Selects a rectangular area.', 'select'],
    ellipsem: ['Elliptical Marquee Tool', 'Selects an elliptical area.', 'select'],
    artboard: ['Artboard Tool', 'Selects, creates, and adjusts artboards on the canvas.', 'select'],
    crop: ['Crop Tool', 'Trims the document to a dragged area.', 'select'],
    /* Navigate */
    hand: ['Hand Tool', 'Moves the canvas around to view different parts of your artwork.', 'navigate'],
    printtiling: ['Print Tiling Tool', 'Adjusts the printable area of artboards.', 'navigate'],
    rotateview: ['Rotate View Tool', 'Changes the canvas orientation to a specific angle.', 'navigate'],
    zoom: ['Zoom Tool', 'Zooms in and out of the canvas.', 'navigate'],
    /* Paint */
    gradient: ['Gradient Tool', 'Creates a gradual blend between colors.', 'paint'],
    freeformgrad: ['Freeform Gradient Tool', 'Paints multi-point freeform colour blends inside a shape.', 'paint'],
    mesh: ['Mesh Tool', 'Blends colors and creates contours on object surfaces.', 'paint'],
    shapebuilder: ['Shape Builder Tool', 'Creates complex shapes by merging and erasing simpler objects.', 'paint'],
    livepaint: ['Live Paint Bucket Tool', 'Creates a Live Paint group and applies color, patterns, or gradients.', 'paint'],
    liveselect: ['Live Paint Selection Tool', 'Selects elements of the Live Paint group.', 'paint'],
    bucket: ['Paint Bucket Tool', 'Fills an area with the current colour.', 'paint'],
    /* Text */
    text: ['Type Tool', 'Enters text at a point or in an area.', 'text'],
    areatype: ['Area Type Tool', 'Uses object boundaries to enter and control text flow.', 'text'],
    typepath: ['Type on a Path Tool', 'Enters text along the shape of a path.', 'text'],
    vertical: ['Vertical Type Tool', 'Enters text vertically at a point.', 'text'],
    varea: ['Vertical Area Type Tool', 'Uses object boundaries to enter and control vertical text flow.', 'text'],
    vtypepath: ['Vertical Type on a Path Tool', 'Enters vertical text along the shape of a path.', 'text'],
    touchtype: ['Touch Type Tool', 'Moves, scales, and rotates individual characters in a word.', 'text'],
    /* Modify */
    rotate: ['Rotate Tool', 'Rotates an object around a reference point.', 'modify'],
    reflect: ['Reflect Tool', 'Flips an object over a reference point.', 'modify'],
    scale: ['Scale Tool', 'Resizes an object relative to a reference point.', 'modify'],
    shear: ['Shear Tool', 'Slants or skews an object relative to a reference point.', 'modify'],
    reshape: ['Reshape Tool', 'Reshapes a path relative to an anchor point on the path.', 'modify'],
    width: ['Width Tool', 'Changes the thickness of strokes.', 'modify'],
    warp: ['Warp Tool', 'Shapes an object inward or outward.', 'modify'],
    twirl: ['Twirl Tool', 'Twirls an object around a reference point.', 'modify'],
    pucker: ['Pucker Tool', 'Stretches or shrinks an object to give a spiky appearance.', 'modify'],
    bloat: ['Bloat Tool', 'Stretches or shrinks an object to give a rounded appearance.', 'modify'],
    scallop: ['Scallop Tool', "Adds rounded projections on an object's outline.", 'modify'],
    crystallize: ['Crystallize Tool', "Adds spiky structures on an object's outline.", 'modify'],
    wrinkle: ['Wrinkle Tool', "Adds wrinkled structures on an object's outline.", 'modify'],
    puppet: ['Puppet Warp Tool', 'Adds pins to warp an object.', 'modify'],
    freetransform: ['Free Transform Tool', 'Distorts an object freeform.', 'modify'],
    measure: ['Measure Tool', 'Measures the distance between two points and the area of selected objects.', 'modify'],
    eyedropper: ['Eyedropper Tool', 'Picks a color from one object and applies it to another.', 'modify'],
    blend: ['Blend Tool', 'Blends objects or paths.', 'modify'],
    eraser: ['Eraser Tool', 'Removes parts of the artwork.', 'modify'],
    scissors: ['Scissors Tool', 'Splits a path at a segment or anchor point.', 'modify'],
    knife: ['Knife Tool', 'Cuts out objects or text along a freehand path.', 'modify'],
    dimension: ['Dimension Tool', 'Measures and plots dimensions such as distance, angle, and radius.', 'modify'],
    lineardim: ['Linear Dimension', 'Plots the distance between two points.', 'modify'],
    angulardim: ['Angular Dimension', 'Plots the angle between two arms.', 'modify'],
    radialdim: ['Radial Dimension', 'Plots the radius or diameter of a circle.', 'modify'],
    objectsonpath: ['Objects on Path Tool', 'Attaches and aligns objects to a path and rearranges them.', 'modify'],
    clone: ['Clone Stamp Tool', 'Paints with pixels sampled from another part of the image.', 'modify'],
    heal: ['Healing Brush Tool', 'Blends sampled pixels into the painted area to remove blemishes.', 'modify'],
    blur: ['Blur Tool', 'Softens the area under the brush.', 'modify'],
    sharpen: ['Sharpen Tool', 'Sharpens the area under the brush.', 'modify'],
    smudge: ['Smudge Tool', 'Smears colours as if dragging a finger through wet paint.', 'modify'],
  };
  const CATEGORIES = { draw: 'Draw', select: 'Select', navigate: 'Navigate', paint: 'Paint', text: 'Text', modify: 'Modify' };
  function applyChart() {
    const defs = T().defs;
    Object.entries(CHART).forEach(([id, [name, fn, cat]]) => { const d = defs[id]; if (!d) return; d.name = name; d.fn = fn; d.cat = cat; d.grp = cat; d.usage = d.usage || d.hint; d.hint = fn + (d.usage && d.usage !== fn ? ' ' + d.usage : ''); });
    Object.keys(T().GROUP_SEP).forEach(k => delete T().GROUP_SEP[k]); Object.assign(T().GROUP_SEP, CATEGORIES);
  }

  /* ============================================================
     SHAPER TOOL — gesture recognition → crisp shape; scribble → erase/merge
     ============================================================ */
  const sh = { pts: null };
  function recognise(pts) {
    const n = pts.length; if (n < 4) return null;
    const b = V().boundsOfPoly(pts); const diag = Math.hypot(b.w, b.h); if (diag < 6) return null;
    const closedGap = Math.hypot(pts[0].x - pts[n - 1].x, pts[0].y - pts[n - 1].y);
    let len = 0; for (let i = 1; i < n; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const closed = closedGap < Math.max(14, diag * .28);
    /* scribble: many sharp reversals, not closed */
    let reversals = 0; for (let i = 2; i < n; i++) { const a = Math.atan2(pts[i - 1].y - pts[i - 2].y, pts[i - 1].x - pts[i - 2].x), c = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x); let d = Math.abs(c - a); if (d > Math.PI) d = 2 * Math.PI - d; if (d > 2.2) reversals++; }
    if (!closed && reversals >= 3 && len > diag * 2.2) return { kind: 'scribble', bounds: b };
    let corners = V().simplifyDP(pts, Math.max(4, diag * .06));
    /* clean-up: merge corners closer than 12 % of the diagonal, drop shallow turns (< 28°) */
    const merged = []; corners.forEach(c => { const l = merged[merged.length - 1]; if (!l || Math.hypot(c.x - l.x, c.y - l.y) > diag * .12) merged.push(c); });
    if (closed && merged.length > 2 && Math.hypot(merged[0].x - merged[merged.length - 1].x, merged[0].y - merged[merged.length - 1].y) <= diag * .2) merged.pop();
    const turn = (a, b, c) => { const a1 = Math.atan2(b.y - a.y, b.x - a.x), a2 = Math.atan2(c.y - b.y, c.x - b.x); let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d; return d; };
    if (closed) { corners = merged.filter((c, i) => turn(merged[(i - 1 + merged.length) % merged.length], c, merged[(i + 1) % merged.length]) > .49); corners.push(corners[0]); }
    else corners = merged.filter((c, i) => i === 0 || i === merged.length - 1 || turn(merged[i - 1], c, merged[i + 1]) > .49);
    if (!closed) {
      if (corners.length <= 2 || (corners.length === 3 && len < diag * 1.08)) return { kind: 'line', x1: pts[0].x, y1: pts[0].y, x2: pts[n - 1].x, y2: pts[n - 1].y };
      return null;
    }
    const area = Math.abs(polyArea(pts)); const boxArea = b.w * b.h;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    /* ellipse test: radial distance variance after normalising the box */
    let varSum = 0; pts.forEach(p => { const r = Math.hypot((p.x - cx) / (b.w / 2 || 1), (p.y - cy) / (b.h / 2 || 1)); varSum += (r - 1) ** 2; }); const rv = Math.sqrt(varSum / n);
    const cc = Math.max(0, corners.length - 1); /* closed DP includes repeated end */
    if (rv < .12 && area / boxArea > .70) return { kind: 'ellipse', cx, cy, rx: b.w / 2, ry: b.h / 2 };
    if (cc === 3 && area / boxArea > .35) return { kind: 'polygon', sides: 3, cx, cy, r: Math.max(b.w, b.h) / 2, rot: -Math.PI / 2, bounds: b };
    if (cc === 4 && area / boxArea > .72) return { kind: 'rect', x: b.x, y: b.y, w: b.w, h: b.h };
    if (cc >= 5 && cc <= 8 && area / boxArea > .5) return { kind: 'polygon', sides: cc, cx, cy, r: Math.max(b.w, b.h) / 2, rot: -Math.PI / 2, bounds: b };
    if (area / boxArea > .72) return { kind: 'rect', x: b.x, y: b.y, w: b.w, h: b.h };
    return { kind: 'ellipse', cx, cy, rx: b.w / 2, ry: b.h / 2 };
  }
  function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y; } return a / 2; }
  function shapeFromGesture(r) {
    const st = T().ts('shaper'); const fill = st.fill ?? P.Colors.fg, stroke = st.stroke ?? 'none', sw = st.strokeWidth ?? 0;
    const base = { fill, stroke, strokeWidth: sw };
    if (r.kind === 'line') return Object.assign({ kind: 'line', x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2 }, base, { fill: 'none', stroke: stroke === 'none' ? P.Colors.fg : stroke, strokeWidth: sw || 2 });
    if (r.kind === 'rect') return Object.assign({ kind: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, r: 0 }, base);
    if (r.kind === 'ellipse') return Object.assign({ kind: 'ellipse', cx: r.cx, cy: r.cy, rx: r.rx, ry: r.ry }, base);
    if (r.kind === 'polygon') { const n = r.sides; const anchors = []; for (let i = 0; i < n; i++) { const a = r.rot + i * 2 * Math.PI / n; anchors.push({ x: r.cx + Math.cos(a) * r.bounds.w / 2, y: r.cy + Math.sin(a) * r.bounds.h / 2, ox: 0, oy: 0, ix: 0, iy: 0, smooth: false }); } return Object.assign({ kind: 'path', closed: true, anchors }, base); }
    return null;
  }
  function scribbleApply(b) {
    /* shapes whose bounds contain the scribble: one → delete it; two+ overlapping → unite them */
    const hits = doc().layers.filter(l => l.type === 'vector' && !l.locked && l.visible && (() => { const sb = P.shapeBounds(l.shape); return b.x + b.w / 2 >= sb.x && b.x + b.w / 2 <= sb.x + sb.w && b.y + b.h / 2 >= sb.y && b.y + b.h / 2 <= sb.y + sb.h; })());
    if (!hits.length) { toast('Scribble over a shape to erase it, or over an overlap to merge', 'err'); return; }
    if (hits.length === 1) { const ids = new Set([hits[0].id]); doc().layers = doc().layers.filter(l => !ids.has(l.id)); doc().active = Math.max(0, doc().layers.length - 1); History.pushFull('Shaper erase'); P.markDirty(); S().refresh(); toast('Shape erased', 'ok'); return; }
    S().setSel(hits.map(l => l.id), hits[hits.length - 1].id); doc().active = P.layerIndex(hits[hits.length - 1].id); S().pathfinder('unite'); toast(`${hits.length} shapes merged`, 'ok');
  }
  function registerShaper() {
    const I = T().internals; const defs = I.defs, H = I.handlers;
    defs.shaper = { skey: 'Shift+N', name: 'Shaper Tool', icon: 'i-shaper', grp: 'draw', cursor: false, hint: 'Sketch a rough shape — it snaps to a crisp rectangle, ellipse, triangle, polygon or line. Scribble across a shape to erase it, across an overlap to merge.', props: [{ k: 'fill', t: 'color', label: 'Fill', def: '#1473e6' }, { k: 'stroke', t: 'color', label: 'Stroke', def: '#000000' }, { k: 'strokeWidth', t: 'range', label: 'Stroke width', min: 0, max: 40, def: 0, unit: 'px' }, { k: 'snote', t: 'note', label: 'Recognised: line · rectangle · ellipse · triangle · 5–8 sided polygon · scribble (erase / merge).' }] };
    H.shaper = {
      down(pt) { sh.pts = [{ x: pt.x, y: pt.y }]; },
      move(pt) { if (!sh.pts) return; const l = sh.pts[sh.pts.length - 1]; if (Math.hypot(pt.x - l.x, pt.y - l.y) > 1.5 / P.View.zoom) { sh.pts.push({ x: pt.x, y: pt.y }); P.requestRender(); } },
      up() {
        const pts = sh.pts; sh.pts = null; if (!pts || pts.length < 4) { P.requestRender(); return; }
        const r = recognise(pts); if (!r) { toast('Not recognised — try a cleaner stroke', 'err'); P.requestRender(); return; }
        if (r.kind === 'scribble') { scribbleApply(r.bounds); return; }
        const shape = shapeFromGesture(r); if (!shape) return;
        const l = P.createLayer({ type: 'vector', name: { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', polygon: (r.sides === 3 ? 'Triangle' : 'Polygon') }[r.kind] || 'Shape', shape });
        doc().layers.push(l); doc().active = doc().layers.length - 1; S().setSel([l.id], l.id); P.invalidateLayer(l); History.pushFull('Shaper'); P.markDirty(); S().refresh();
        Bus.emit('hint', `Shaper: ${l.name.toLowerCase()} created`);
      },
      overlay(g) { if (!sh.pts || sh.pts.length < 2) return; g.save(); g.strokeStyle = '#1473e6'; g.lineWidth = 1.5 / P.View.zoom; g.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]); g.beginPath(); sh.pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke(); g.restore(); },
      cancel() { sh.pts = null; }
    };
    const grp = T().RAIL_GROUPS.find(g => g.id === 'paint'); if (grp && !grp.members.includes('shaper')) grp.members.splice(3, 0, 'shaper');
  }

  /* ============================================================
     ROTATE VIEW TOOL — drag to rotate the canvas, double-tap resets
     ============================================================ */
  function registerRotateView() {
    const I = T().internals; const defs = I.defs, H = I.handlers; const rv = {};
    defs.rotateview = { skey: 'Shift+H', name: 'Rotate View Tool', icon: 'i-rot-r', grp: 'navigate', cursor: false, hint: 'Drag to rotate the canvas view (Shift snaps to 15°) · double-click resets to 0°. The artwork itself is not changed.', props: [{ k: 'angle', t: 'range', label: 'View angle', min: -180, max: 180, def: 0, unit: '°' }, { k: 'rvnote', t: 'note', label: 'Use View › Reset Rotation to return to 0° at any time.' }] };
    const center = () => { const c = document.querySelector('#view'); return { x: c.clientWidth / 2, y: c.clientHeight / 2 }; };
    H.rotateview = {
      down(pt, e) { const c = center(); const s = P.docToScreen(pt.x, pt.y); rv.start = Math.atan2(s.y - c.y, s.x - c.x); rv.rot0 = P.View.rot; rv.last = Date.now(); if (rv.prev && Date.now() - rv.prev < 350) { P.View.rot = 0; Bus.emit('view'); P.markDirty(); rv.start = null; } rv.prev = Date.now(); },
      move(pt, e) { if (rv.start == null) return; const c = center(); const s = P.docToScreen(pt.x, pt.y); let a = Math.atan2(s.y - c.y, s.x - c.x) - rv.start; /* docToScreen already includes the current rotation → compute from pointer screen coords instead */ const ev = e && e.clientX != null ? e : null; if (ev) { const r = document.querySelector('#view').getBoundingClientRect(); a = Math.atan2(ev.clientY - r.top - c.y, ev.clientX - r.left - c.x) - rv.startScreen; } let rot = rv.rot0 + a; if (e && e.shiftKey) rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12); P.View.rot = rot; const st = T().ts('rotateview'); st.angle = Math.round(rot * 180 / Math.PI); Bus.emit('view'); P.markDirty(); },
      up() { rv.start = null; T().saveTS(); Bus.emit('props'); },
      cancel() { rv.start = null; }
    };
    /* capture the pointer's screen angle on down (handlers receive doc points; we need the screen angle) */
    const stage = document.querySelector('#view');
    if (stage) stage.addEventListener('pointerdown', e => { if (T().active !== 'rotateview') return; const r = stage.getBoundingClientRect(); const c = center(); rv.startScreen = Math.atan2(e.clientY - r.top - c.y, e.clientX - r.left - c.x); }, true);
    Bus.on('props', () => { if (T().active !== 'rotateview' || rv.start != null) return; const st = T().ts('rotateview'); const want = (st.angle || 0) * Math.PI / 180; if (Math.abs(want - P.View.rot) > 1e-3) { P.View.rot = want; Bus.emit('view'); P.markDirty(); } });
    S().Cmd.add('view.resetRotation', 'Reset Rotation', () => { P.View.rot = 0; const st = T().ts('rotateview'); st.angle = 0; T().saveTS(); Bus.emit('view'); P.markDirty(); return true; }, { group: 'View', noRecord: true });
    U().addMenuItems('View', [['Reset Rotation', '', () => S().Cmd.run('view.resetRotation'), () => !doc()]]);
    const grp = T().RAIL_GROUPS.find(g => g.id === 'nav'); if (grp && !grp.members.includes('rotateview')) grp.members.push('rotateview');
  }

  /* ============================================================
     OBJECTS ON PATH TOOL
     ============================================================ */
  function pathPoly(l) { const s = S().liveShapePath ? null : null; const loops = V().flattenLoops(l.shape, .5); const lp = loops.sort((a, b) => b.length - a.length)[0]; return lp && lp.length > 1 ? lp : null; }
  function alongPath(poly, closed) {
    const seg = []; let L = 0; const n = poly.length; const m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) { const a = poly[i], b = poly[(i + 1) % n]; const d = Math.hypot(b.x - a.x, b.y - a.y); seg.push({ a, b, d, s: L }); L += d; }
    return { total: L, at(t) { const s = clamp(t, 0, 1) * L; let sg = seg[seg.length - 1]; for (const g of seg) if (s <= g.s + g.d) { sg = g; break; } const k = sg.d ? (s - sg.s) / sg.d : 0; return { x: sg.a.x + (sg.b.x - sg.a.x) * k, y: sg.a.y + (sg.b.y - sg.a.y) * k, ang: Math.atan2(sg.b.y - sg.a.y, sg.b.x - sg.a.x) }; } };
  }
  function placeObjectsOnPath(objs, pathLayer, o) {
    const poly = pathPoly(pathLayer); if (!poly) { toast('Click a vector path', 'err'); return; }
    const closed = pathLayer.shape.kind !== 'line' && pathLayer.shape.kind !== 'arc' && pathLayer.shape.kind !== 'spiral' && pathLayer.shape.closed !== false;
    const ap = alongPath(poly, closed);
    let items = objs.slice(); const count = o.count > 0 ? o.count : items.length;
    if (count > items.length) { /* repeat copies of the selection to reach count */ const src = items.slice(); let i = 0; while (items.length < count) { const c = S().cloneLayer(src[i % src.length]); doc().layers.push(c); items.push(c); i++; } }
    const n = items.length; const span = (o.spanEnd - o.spanStart) / 100; const rev = o.reverse;
    items.forEach((l, i) => {
      let t = n === 1 ? .5 : (closed && o.spanEnd - o.spanStart >= 100 ? i / n : i / (n - 1)); t = o.spanStart / 100 + t * span; if (rev) t = 1 - t;
      const p = ap.at(t); const b = l.type === 'vector' ? P.shapeBounds(l.shape) : l.type === 'text' ? P.textBounds(l.text) : S().unionBounds([l]);
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2; const ang = o.align ? p.ang + (o.flip ? Math.PI : 0) : 0;
      const nx = -Math.sin(p.ang) * (o.offset || 0), ny = Math.cos(p.ang) * (o.offset || 0);
      let m = S().mat.t(p.x + nx - cx, p.y + ny - cy); if (ang) m = V().matMul(S().mat.r(ang, p.x + nx, p.y + ny), m);
      if (l.type === 'vector') V().transformShape(l.shape, m); else U().xfObj(l, m, null);
      l.onPath = { pathId: pathLayer.id, t }; P.invalidateLayer(l);
    });
    S().setSel(items.map(l => l.id), items[items.length - 1].id); History.pushFull('Objects on Path'); P.markDirty(); S().refresh();
    toast(`${n} object(s) placed on “${pathLayer.name}”`, 'ok');
  }
  function registerObjectsOnPath() {
    const I = T().internals; const defs = I.defs, H = I.handlers;
    defs.objectsonpath = { skey: 'Shift+U', name: 'Objects on Path Tool', icon: 'i-onpath', grp: 'modify', cursor: false, hint: 'Select the objects first, then click the path to attach them. Drag along the path to slide the set.', props: [{ k: 'count', t: 'range', label: 'Count (0 = selection)', min: 0, max: 60, def: 0 }, { k: 'align', t: 'check', label: 'Rotate to follow path', def: true }, { k: 'flip', t: 'check', label: 'Flip', def: false }, { k: 'reverse', t: 'check', label: 'Reverse direction', def: false }, { k: 'offset', t: 'range', label: 'Offset from path', min: -200, max: 200, def: 0, unit: 'px' }, { k: 'spanStart', t: 'range', label: 'Start', min: 0, max: 100, def: 0, unit: '%' }, { k: 'spanEnd', t: 'range', label: 'End', min: 0, max: 100, def: 100, unit: '%' }, { k: 'opnote', t: 'note', label: 'Objects are moved onto the path (undoable); extra copies are created when Count exceeds the selection.' }] };
    const st = {};
    H.objectsonpath = {
      down(pt) {
        const sel = S().selLayers().filter(l => l.type !== 'raster' || true);
        let hit = doc().layers.slice().reverse().find(l => l.type === 'vector' && l.visible && !l.locked && !sel.includes(l) && P.hitShape(l.shape, pt.x, pt.y, 14 / P.View.zoom));
        if (!hit) { const pk = I.pickLayerAt(pt.x, pt.y); if (pk && pk.type === 'vector' && !sel.includes(pk)) hit = pk; }
        if (!hit) { /* nearest stroke within 14 px */ let best = null, bd = 14 / P.View.zoom; doc().layers.forEach(l => { if (l.type !== 'vector' || !l.visible || l.locked || sel.includes(l)) return; const poly = pathPoly(l); if (!poly) return; for (let i = 1; i < poly.length; i++) { const a = poly[i - 1], c = poly[i]; const dx = c.x - a.x, dy = c.y - a.y; const L2 = dx * dx + dy * dy || 1; const t = clamp(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / L2, 0, 1); const d = Math.hypot(pt.x - (a.x + dx * t), pt.y - (a.y + dy * t)); if (d < bd) { bd = d; best = l; } } }); hit = best; }
        if (!hit) { const any = I.pickLayerAt(pt.x, pt.y); if (any) { S().setSel([any.id], any.id); doc().active = P.layerIndex(any.id); Bus.emit('hint', 'Object selected — now click the path (Shift-click adds objects)'); P.requestRender(); } return; }
        if (!sel.length) { toast('Select the objects to attach first', 'err'); return; }
        const o = Object.assign({}, T().ts('objectsonpath')); st.path = hit; st.objs = sel; st.o = o; st.x0 = pt.x; st.shift0 = o.spanStart; st.span = o.spanEnd - o.spanStart;
        placeObjectsOnPath(sel, hit, o);
      },
      move(pt) { if (!st.path) return; const d = (pt.x - st.x0) / 4; const start = clamp(st.shift0 + d, 0, 100 - st.span); if (Math.abs(start - st.o.spanStart) < .5) return; st.o.spanStart = start; st.o.spanEnd = start + st.span; History.undo(); placeObjectsOnPath(S().selLayers(), st.path, st.o); },
      up() { if (st.path) { const ts = T().ts('objectsonpath'); ts.spanStart = Math.round(st.o.spanStart); ts.spanEnd = Math.round(st.o.spanEnd); T().saveTS(); Bus.emit('props'); } st.path = null; },
      cancel() { st.path = null; }
    };
    Bus.on('props', () => { if (T().active !== 'objectsonpath' || !st.lastPath) return; });
    const grp = T().RAIL_GROUPS.find(g => g.id === 'build'); if (grp && !grp.members.includes('objectsonpath')) grp.members.push('objectsonpath');
    S().Cmd.add('obj.objectsOnPath', 'Objects on Path (tool)', () => T().setActive('objectsonpath'), { group: 'Object', noRecord: true });
    U().addMenuItems('Object', [['Objects on Path', '', () => T().setActive('objectsonpath'), () => !doc()]]);
  }

  /* ============================================================
     DIMENSION TOOL — one tool: distance (drag) · radius (click a circle) · angle (mode)
     ============================================================ */
  function registerDimension() {
    const I = T().internals; const defs = I.defs, H = I.handlers;
    defs.dimension = { skey: 'Shift+D', name: 'Dimension Tool', icon: 'i-dimension', grp: 'modify', cursor: false, hint: 'Auto: drag = distance, click a circle = radius. Switch the mode for angles (vertex, then two arms).', props: [{ k: 'mode', t: 'seg', label: 'Mode', opts: ['Auto', 'Distance', 'Angle', 'Radius'], def: 'Auto' }, { k: 'offset', t: 'range', label: 'Offset', min: 0, max: 120, def: 24, unit: 'px' }, { k: 'rdmode', t: 'seg', label: 'Circle', opts: ['Radius', 'Diameter'], def: 'Radius' }, { k: 'dnote', t: 'note', label: 'Units and precision: File › Document Setup. Results are grouped vector lines + editable text.' }] };
    const sub = () => { const m = T().ts('dimension').mode || 'Auto'; return m === 'Angle' ? 'angulardim' : m === 'Radius' ? 'radialdim' : m === 'Distance' ? 'lineardim' : null; };
    let cur = null;
    const pick = pt => { const m = sub(); if (m) return m; const l = doc().layers.slice().reverse().find(x => x.type === 'vector' && x.visible && ['ellipse', 'polygon', 'star'].includes(x.shape.kind) && P.hitShape(x.shape, pt.x, pt.y, 8 / P.View.zoom)); return l ? 'radialdim' : 'lineardim'; };
    const sync = () => { const d = T().ts('dimension'); Object.assign(T().ts('lineardim'), { offset: d.offset }); Object.assign(T().ts('radialdim'), { rdmode: d.rdmode }); };
    H.dimension = {
      down(pt, e) { sync(); cur = pick(pt); H[cur].down(pt, e); },
      move(pt, e) { if (cur) H[cur].move(pt, e); },
      up(pt, e) { if (cur) H[cur].up(pt, e); if (cur !== 'angulardim') cur = null; },
      overlay(g) { if (cur) H[cur].overlay(g); },
      cancel() { if (cur && H[cur].cancel) H[cur].cancel(); cur = null; }
    };
    const grp = T().RAIL_GROUPS.find(g => g.id === 'color'); if (grp) { ['lineardim', 'angulardim', 'radialdim'].forEach(id => { const i = grp.members.indexOf(id); if (i >= 0) grp.members.splice(i, 1); }); if (!grp.members.includes('dimension')) grp.members.push('dimension'); }
    /* keep the three specialised tools available via Customize (hidden from the default rail) */
  }

  function init() {
    registerShaper(); registerRotateView(); registerObjectsOnPath(); registerDimension();
    applyChart();
    /* rail group labels follow the chart categories */
    const G = T().RAIL_GROUPS; const rename = { select: 'Select', region: 'Select · Region', doc: 'Select · Artboard & Slice', paint: 'Draw · Brushes', fill: 'Paint', retouch: 'Modify · Retouch', liquify: 'Modify · Liquify & Puppet', pen: 'Draw · Pen & Path', shape: 'Draw · Shapes', gen: 'Draw · Generators', text: 'Text', xform: 'Modify · Transform', build: 'Paint · Shape Build & Blend', symbol: 'Draw · Symbols', graph: 'Draw · Graphs', color: 'Modify · Eyedropper & Measure', persp: 'Draw · Perspective', nav: 'Navigate', zoomg: 'Navigate · Zoom' };
    G.forEach(g => { if (rename[g.id]) g.name = rename[g.id]; });
    T().buildRail(); T().syncRail(); U().buildMenubar();
  }
  return { init, CHART, CATEGORIES, recognise, placeObjectsOnPath, alongPath };
})();
window.StudioTools2 = StudioTools2;
