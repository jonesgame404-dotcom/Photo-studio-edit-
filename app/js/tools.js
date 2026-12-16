'use strict';
/* ============================================================
   PHOTO ART STUDIO — tools.js
   All editing tools · pointer pipeline · brush engine
   ============================================================ */
const Tools = (() => {
  const P = window.PAS;
  const { Bus, Settings, Colors, Sel, History } = P;

  /* ---------------- tool state ---------------- */
  const TS = Object.assign({}, JSON.parse(localStorage.getItem('pas.tools') || '{}'));
  function schemaOf(id) {
    const d = def(id);
    if (!d) return [];
    let p = d.props || [];
    if (typeof p === 'string') p = SCHEMAS[p] || [];
    return p;
  }
  function ts(id) {
    if (!TS[id]) TS[id] = {};
    schemaOf(id).forEach(p => { if (p.k && TS[id][p.k] === undefined) TS[id][p.k] = p.def; });
    return TS[id];
  }
  function saveTS() { try { localStorage.setItem('pas.tools', JSON.stringify(TS)); } catch (e) { } }
  function resetTS(id) {
    TS[id] = {};
    schemaOf(id).forEach(p => { if (p.k) TS[id][p.k] = p.def; });
    saveTS(); Bus.emit('props'); Bus.emit('tool');
  }

  /* ---------------- families ---------------- */
  const FAMILIES = {
    M: ['rect', 'roundrect', 'ellipse', 'line', 'polygon', 'star', 'custom', 'flare'],
    Q: ['lasso', 'polylasso', 'quick'],
    L: ['lasso', 'polylasso', 'marquee', 'ellipsem'],
    B: ['brush', 'pencil'],
    G: ['gradient', 'freeformgrad', 'bucket'],
    S: ['scale', 'clone', 'heal'],
    R: ['rotate', 'reflect', 'shear', 'blur', 'sharpen', 'smudge'],
    E: ['freetransform', 'eraser', 'patheraser'],
    P: ['pen', 'addanchor', 'delanchor', 'anchorpoint', 'curvature', 'freehand', 'curve'],
    T: ['text', 'areatype', 'typepath', 'vertical', 'varea'],
    K: ['livepaint', 'liveselect'],
    J: ['graphcolumn', 'graphbar', 'graphstacked', 'graphstackedbar', 'graphline', 'grapharea', 'graphpie', 'graphscatter', 'graphradar'],
    I: ['eyedropper', 'measure'],
    U: ['mesh']
  };
  const defs = {
    /* ---- selection ---- */
    move: { name: 'Move Tool', icon: 'i-move', key: 'V', grp: 'select', hint: 'Drag to move the active layer. With a selection, moves selected pixels.', auto: true, props: [{ k: 'auto', t: 'check', label: 'Auto-select layer', def: true }] },
    direct: { name: 'Direct Selection', icon: 'i-direct', key: 'A', grp: 'select', hint: 'Click a path to edit its anchor points and handles. Drag to move anchors.' },
    object: { name: 'Object Selection', icon: 'i-object', key: 'O', grp: 'select', hint: 'Click or drag over the canvas to select the layer under the pointer.' },
    groupselect: { skey: 'Shift+A', name: 'Group Selection', icon: 'i-groupsel', grp: 'select', hint: 'Click to select the whole group · drag to move all its layers together.' },
    magic: { name: 'Magic Wand', icon: 'i-wand', key: 'Y', grp: 'select', hint: 'Click to select a contiguous area of similar colour.', props: [{ k: 'tol', t: 'range', label: 'Tolerance', min: 0, max: 200, def: 40 }, { k: 'contig', t: 'check', label: 'Contiguous', def: true }, { k: 'sample', t: 'select', label: 'Sample', opts: ['Current Layer', 'Composite'], def: 'Current Layer' }] },
    lasso: { name: 'Lasso Tool', icon: 'i-lasso', key: 'Q', grp: 'select', hint: 'Draw a freehand selection. Release to close the loop.', props: [{ k: 'feather', t: 'range', label: 'Feather', min: 0, max: 60, def: 0, unit: 'px' }] },
    polylasso: { name: 'Polygonal Lasso', icon: 'i-polylasso', key: 'Q', grp: 'select', hint: 'Click to add points · click first point or Enter to close · Esc to cancel.' },
    quick: { name: 'Quick Selection', icon: 'i-quick', key: 'Q', grp: 'select', cursor: true, hint: 'Paint over an area to select similar colours quickly.', props: [{ k: 'size', t: 'range', label: 'Brush Size', min: 4, max: 300, def: 46, unit: 'px' }, { k: 'tol', t: 'range', label: 'Tolerance', min: 0, max: 200, def: 45 }] },
    marquee: { name: 'Rectangular Marquee', icon: 'i-marquee', key: 'L', grp: 'select', hint: 'Drag to select a rectangular area.', props: [{ k: 'feather', t: 'range', label: 'Feather', min: 0, max: 60, def: 0, unit: 'px' }] },
    ellipsem: { name: 'Elliptical Marquee', icon: 'i-marquee-e', key: 'L', grp: 'select', hint: 'Drag to select an elliptical area.', props: [{ k: 'feather', t: 'range', label: 'Feather', min: 0, max: 60, def: 0, unit: 'px' }] },
    crop: { name: 'Crop Tool', icon: 'i-crop', key: 'C', grp: 'select', hint: 'Drag to set the crop area · Enter to apply · Esc to cancel.' },
    /* ---- drawing ---- */
    brush: { name: 'Brush Tool', icon: 'i-brush', key: 'B', grp: 'draw', cursor: true, hint: 'Paint with the foreground colour. Alt-click to sample colour.', props: 'brush' },
    pencil: { name: 'Pencil Tool', icon: 'i-pencil', key: 'N', grp: 'draw', cursor: true, hint: 'Draw hard-edged freehand lines.', props: 'brush' },
    eraser: { name: 'Eraser Tool', icon: 'i-eraser', skey: 'Shift+E', grp: 'draw', cursor: true, hint: 'Erase pixels from the active layer.', props: 'brush' },
    scissors: { skey: 'Alt+C', name: 'Scissors', icon: 'i-scissors', grp: 'draw', cursor: true, hint: 'Click a path to cut it into two paths at that point.' },
    knife: { skey: 'Alt+K', name: 'Knife', icon: 'i-knife', grp: 'draw', cursor: true, hint: 'Drag a line to slice straight through shapes.' },
    bucket: { name: 'Paint Bucket', icon: 'i-bucket', key: 'G', grp: 'draw', hint: 'Click to fill an area with the foreground colour.', props: [{ k: 'tol', t: 'range', label: 'Tolerance', min: 0, max: 200, def: 40 }, { k: 'contig', t: 'check', label: 'Contiguous', def: true }, { k: 'useBg', t: 'check', label: 'Use background colour', def: false }] },
    gradient: { name: 'Gradient Tool', icon: 'i-gradient', key: 'G', grp: 'draw', hint: 'Drag to draw a gradient from foreground to background.', props: [{ k: 'type', t: 'seg', label: 'Type', opts: ['Linear', 'Radial'], def: 'Linear' }, { k: 'reverse', t: 'check', label: 'Reverse colours', def: false }] },
    clone: { name: 'Clone Stamp', icon: 'i-clone', key: 'S', grp: 'draw', cursor: true, hint: 'Alt-click to set the clone source, then paint.', props: 'brush' },
    heal: { name: 'Healing Brush', icon: 'i-heal', key: 'S', grp: 'draw', cursor: true, hint: 'Alt-click to sample an area, then paint to blend it in.', props: 'brush' },
    blur: { name: 'Blur Tool', icon: 'i-blur', key: 'R', grp: 'draw', cursor: true, hint: 'Paint to blur the area under the brush.', props: 'brush' },
    sharpen: { name: 'Sharpen Tool', icon: 'i-sharpen', key: 'R', grp: 'draw', cursor: true, hint: 'Paint to sharpen the area under the brush.', props: 'brush' },
    smudge: { name: 'Smudge Tool', icon: 'i-smudge', key: 'R', grp: 'draw', cursor: true, hint: 'Paint to smear colours as if wet paint.', props: 'brush' },
    warp: { name: 'Warp Tool', icon: 'i-warp', skey: 'Shift+R', grp: 'draw', cursor: true, hint: 'Drag to push pixels in the stroke direction.', props: 'brush' },
    twirl: { skey: 'Alt+T', name: 'Twirl Tool', icon: 'i-twirl', grp: 'draw', cursor: true, hint: 'Hold or drag to twirl pixels around the brush.', props: 'brush' },
    pucker: { skey: 'Alt+P', name: 'Pucker Tool', icon: 'i-pucker', grp: 'draw', cursor: true, hint: 'Pull pixels toward the brush centre.', props: 'brush' },
    bloat: { skey: 'Alt+B', name: 'Bloat Tool', icon: 'i-bloat', grp: 'draw', cursor: true, hint: 'Push pixels away from the brush centre.', props: 'brush' },
    scallop: { skey: 'Alt+S', name: 'Scallop Tool', icon: 'i-scallop', grp: 'draw', cursor: true, hint: 'Pull pixels inward in a scalloped pattern.', props: 'brush' },
    crystallize: { skey: 'Alt+Y', name: 'Crystallize Tool', icon: 'i-crystal', grp: 'draw', cursor: true, hint: 'Push pixels outward into spikes.', props: 'brush' },
    wrinkle: { skey: 'Alt+W', name: 'Wrinkle Tool', icon: 'i-wrinkle', grp: 'draw', cursor: true, hint: 'Wrinkle pixels with jagged noise.', props: 'brush' },
    /* ---- shapes ---- */
    rect: { name: 'Rectangle', icon: 'i-rect', key: 'M', grp: 'shape', hint: 'Drag to draw a rectangle (Shift = square, Alt = from centre).', props: 'shape' },
    ellipse: { name: 'Ellipse', icon: 'i-ellipse', key: 'M', grp: 'shape', hint: 'Drag to draw an ellipse (Shift = circle).', props: 'shape' },
    line: { name: 'Line Tool', icon: 'i-line', key: 'M', grp: 'shape', hint: 'Drag to draw a straight line.', props: 'shape' },
    polygon: { name: 'Polygon', icon: 'i-polygon', key: 'M', grp: 'shape', hint: 'Drag from centre to draw a polygon.', props: 'shape' },
    star: { name: 'Star', icon: 'i-star', key: 'M', grp: 'shape', hint: 'Drag from centre to draw a star.', props: 'shape' },
    custom: { name: 'Custom Shape', icon: 'i-custom', key: 'M', grp: 'shape', hint: 'Drag to place a custom shape.', props: 'shape' },
    pen: { name: 'Pen Tool', icon: 'i-pen', key: 'P', grp: 'shape', hint: 'Click to add anchors · drag for curves · Enter commits · Esc cancels.', props: 'path' },
    freehand: { name: 'Freehand Drawing', icon: 'i-free', key: 'P', grp: 'shape', cursor: true, hint: 'Draw a free path — it becomes an editable vector path.', props: 'path' },
    curve: { name: 'Curved Line', icon: 'i-curve', key: 'P', grp: 'shape', hint: 'Drag from start to end to draw a curved line.', props: 'path' },
    /* ---- text ---- */
    text: { name: 'Add Text', icon: 'i-text', key: 'T', grp: 'text', hint: 'Click the canvas to add editable text.', props: 'text' },
    /* ---- colour / view ---- */
    eyedropper: { name: 'Eyedropper', icon: 'i-eyedropper', key: 'I', grp: 'color', hint: 'Click to pick a colour (Alt = background).', props: [{ k: 'src', t: 'select', label: 'Sample', opts: ['Composite', 'Current Layer'], def: 'Composite' }] },
    hand: { name: 'Hand Tool', icon: 'i-hand', key: 'H', grp: 'view', hint: 'Drag to pan the canvas. Space works anywhere.' },
    printtiling: { skey: 'Alt+Shift+P', name: 'Print Tiling', icon: 'i-tile', grp: 'select', hint: 'Drag to move the print tile grid over the canvas.', props: [{ k: 'page', t: 'select', label: 'Page size', opts: ['A4', 'A3', 'A5', 'Letter'], def: 'A4' }, { k: 'tilegrid', t: 'check', label: 'Show tile grid', def: true }, { k: 'tilenote', t: 'note', label: 'Tiles show how the canvas divides across printed pages. Export is unaffected.' }] },
    zoom: { name: 'Zoom Tool', icon: 'i-zoom', key: 'Z', grp: 'view', hint: 'Click to zoom in · Alt-click to zoom out.', props: [{ k: 'fit', t: 'btn', label: 'View', btn: 'Fit to screen', act: 'fit' }, { k: 'actual', t: 'btn', label: '', btn: '100%', act: '100' }] },

    /* ---- shapes & generators ---- */
    roundrect: { skey: 'Alt+M', name: 'Rounded Rectangle', icon: 'i-roundrect', grp: 'shape', hint: 'Drag to draw a rounded rectangle (Shift = square, Alt = from centre).', props: 'shape' },
    flare: { skey: 'Alt+Shift+L', name: 'Flare Tool', icon: 'i-flare', grp: 'shape', hint: 'Click or drag to place a lens-flare starburst.', props: 'shape' },
    arc: { skey: 'Alt+A', name: 'Arc Tool', icon: 'i-arc', grp: 'shape', hint: 'Drag from the centre to draw an arc (Open / Pie / Chord).', props: 'shape' },
    spiral: { skey: 'Alt+I', name: 'Spiral Tool', icon: 'i-spiral', grp: 'shape', hint: 'Drag from the centre outward to draw a spiral.', props: 'shape' },
    grid: { skey: 'Alt+G', name: 'Rectangular Grid', icon: 'i-grid', grp: 'shape', hint: 'Drag to draw a rectangular grid of rows and columns.', props: 'shape' },
    polargrid: { skey: 'Alt+Shift+G', name: 'Polar Grid', icon: 'i-polar', grp: 'shape', hint: 'Drag from the centre to draw a polar grid of rings and spokes.', props: 'shape' },

    /* ---- path editing ---- */
    addanchor: { skey: 'Alt+=', name: 'Add Anchor Point', icon: 'i-addanchor', grp: 'shape', hint: 'Click on a path segment to insert a new anchor point.', props: 'path' },
    delanchor: { skey: 'Alt+-', name: 'Delete Anchor Point', icon: 'i-delanchor', grp: 'shape', hint: 'Click an anchor to remove it from the path.', props: 'path' },
    anchorpoint: { name: 'Convert Anchor Point', icon: 'i-anchorconv', skey: 'Shift+C', grp: 'shape', hint: 'Click an anchor to toggle it between smooth and corner.', props: 'path' },
    curvature: { skey: 'Alt+U', name: 'Curvature Tool', icon: 'i-curvature', grp: 'shape', hint: 'Drag along a path to smooth or sharpen its anchors.', props: 'path' },
    smooth: { skey: 'Alt+Shift+S', name: 'Smooth Tool', icon: 'i-smooth', grp: 'shape', cursor: true, hint: 'Paint over anchors to relax and smooth the path.', props: 'path' },
    patheraser: { skey: 'Alt+Shift+E', name: 'Path Eraser', icon: 'i-patheraser', grp: 'shape', cursor: true, hint: 'Click or drag over anchors to erase them from the path.', props: 'path' },
    join: { skey: 'Alt+J', name: 'Join Paths', icon: 'i-join', grp: 'shape', hint: 'Join the open ends of two vector paths into one.', props: 'path' },

    /* ---- brush extras ---- */
    blobbrush: { name: 'Blob Brush', icon: 'i-blob', skey: 'Shift+B', grp: 'draw', cursor: true, hint: 'Paint solid organic shapes — strokes merge into one vector blob.', props: 'brush' },

    /* ---- text ---- */
    areatype: { skey: 'Alt+Shift+A', name: 'Area Type', icon: 'i-areatype', grp: 'text', hint: 'Drag a box — text wraps inside the area.', props: 'text' },
    typepath: { skey: 'Alt+Shift+T', name: 'Type on Path', icon: 'i-typepath', grp: 'text', hint: 'Click a path to flow text along it.', props: 'text' },
    vtypepath: { skey: 'Alt+Shift+V', name: 'Vertical Type on Path', icon: 'i-vtypepath', grp: 'text', hint: 'Click a path to stack upright characters along it.', props: 'text' },
    vertical: { skey: 'Shift+V', name: 'Vertical Type', icon: 'i-vertical', grp: 'text', hint: 'Click to add vertical (top-to-bottom) text.', props: 'text' },
    varea: { skey: 'Alt+Shift+W', name: 'Vertical Area Type', icon: 'i-varea', grp: 'text', hint: 'Drag a box — vertical text flows in columns inside it.', props: 'text' },

    /* ---- transform ---- */
    freetransform: { name: 'Free Transform', icon: 'i-freetransform', key: 'E', grp: 'shape', hint: 'Drag the 8 handles to move, scale or rotate. Shift = constrain, Alt = from centre.', props: [{ k: 'ftnote', t: 'note', label: 'Drag corner/edge handles to scale, the centre to move. Shift constrains, Alt scales from centre.' }] },
    rotate: { name: 'Rotate', icon: 'i-rotobj', key: 'R', grp: 'shape', hint: 'Drag around the object to rotate it. Shift = snap 15°.', props: [{ k: 'rotAngle', t: 'range', label: 'Angle', min: -180, max: 180, def: 0, unit: '°' }, { k: 'aprot', t: 'btn', label: '', btn: 'Apply Rotation', act: 'apply-xf' }] },
    scale: { name: 'Scale', icon: 'i-scale', key: 'S', grp: 'shape', hint: 'Drag to scale the object. Shift = keep proportions.', props: [{ k: 'scaleX', t: 'range', label: 'Width %', min: 10, max: 400, def: 100, unit: '%' }, { k: 'scaleY', t: 'range', label: 'Height %', min: 10, max: 400, def: 100, unit: '%' }, { k: 'apscale', t: 'btn', label: '', btn: 'Apply Scale', act: 'apply-xf' }] },
    reflect: { skey: 'Alt+O', name: 'Reflect', icon: 'i-reflect', grp: 'shape', hint: 'Drag an axis line to mirror the object across it.', props: [{ k: 'reflectAngle', t: 'range', label: 'Axis Angle', min: 0, max: 360, def: 90, unit: '°' }, { k: 'aprefl', t: 'btn', label: '', btn: 'Apply Reflect', act: 'apply-xf' }] },
    shear: { skey: 'Alt+H', name: 'Shear', icon: 'i-shear', grp: 'shape', hint: 'Drag to skew the object horizontally or vertically.', props: [{ k: 'shearX', t: 'range', label: 'Horizontal', min: -45, max: 45, def: 0, unit: '°' }, { k: 'shearY', t: 'range', label: 'Vertical', min: -45, max: 45, def: 0, unit: '°' }, { k: 'apshear', t: 'btn', label: '', btn: 'Apply Shear', act: 'apply-xf' }] },
    reshape: { skey: 'Alt+R', name: 'Reshape', icon: 'i-reshape', grp: 'shape', cursor: true, hint: 'Drag near path anchors to push them with a soft falloff.', props: [{ k: 'radius', t: 'range', label: 'Influence Radius', min: 8, max: 300, def: 80, unit: 'px' }] },
    width: { name: 'Width Tool', icon: 'i-width', skey: 'Shift+W', grp: 'shape', cursor: true, hint: 'Click a stroke and drag to widen or narrow it at that point.', props: [{ k: 'sw', t: 'range', label: 'Stroke Width', min: 1, max: 60, def: 8, unit: 'px' }] },

    /* ---- shape build ---- */
    shapebuilder: { name: 'Shape Builder', icon: 'i-shapebuilder', skey: 'Shift+M', grp: 'shape', hint: 'Click overlapping shapes to merge them. Alt-click to subtract.', props: [{ k: 'sbnote', t: 'note', label: 'Click two or more overlapping shapes to unite them. Hold Alt while clicking to subtract.' }] },
    livepaint: { name: 'Live Paint', icon: 'i-livepaint', key: 'K', grp: 'shape', hint: 'Click any enclosed region to fill it with live paint.', props: [{ k: 'fill', t: 'color', label: 'Fill Colour', def: '#1473e6' }, { k: 'lpnote', t: 'note', label: 'Click inside an enclosed area — each click paints that region.' }] },
    liveselect: { name: 'Live Paint Select', icon: 'i-liveselect', skey: 'Shift+L', grp: 'shape', hint: 'Click an enclosed region to turn it into a selection.', props: [{ k: 'selmode', t: 'seg', label: 'Mode', opts: ['New', 'Add', 'Subtract', 'Intersect'], def: 'New' }, { k: 'feather', t: 'range', label: 'Feather', min: 0, max: 40, def: 0, unit: 'px' }] },
    mesh: { name: 'Gradient Mesh', icon: 'i-mesh', key: 'U', grp: 'shape', hint: 'Click a shape to add a mesh, then drag nodes to warp it.', props: [{ k: 'count', t: 'select', label: 'Mesh Density', opts: ['2', '3', '4', '5', '6', '8', '10', '12'], def: '4' }, { k: 'mnote', t: 'note', label: 'Click the mesh on canvas to select a node, then drag it or recolour it in the panel.' }] },
    blend: { name: 'Blend Tool', icon: 'i-blend', key: 'W', grp: 'shape', hint: 'Drag from one object to another to blend between them.', props: [{ k: 'steps', t: 'range', label: 'Steps', min: 2, max: 40, def: 8, unit: '' }] },

    /* ---- symbols ---- */
    symbolsprayer: { name: 'Symbol Sprayer', icon: 'i-spray', skey: 'Shift+S', grp: 'shape', cursor: true, hint: 'Drag to spray symbol instances onto the canvas.', props: 'symbols' },
    symbolshifter: { name: 'Symbol Shifter', icon: 'i-sshift', skey: 'Shift+S', grp: 'shape', cursor: true, hint: 'Drag to nudge symbol instances around.', props: 'symbols' },
    symbolscruncher: { name: 'Symbol Scruncher', icon: 'i-sscrunch', skey: 'Shift+S', grp: 'shape', cursor: true, hint: 'Drag to pull symbol instances toward the cursor.', props: 'symbols' },
    symbolsizer: { name: 'Symbol Sizer', icon: 'i-ssize', skey: 'Shift+S', grp: 'shape', cursor: true, hint: 'Drag to grow or shrink symbol instances.', props: 'symbols' },
    symbolspinner: { name: 'Symbol Spinner', icon: 'i-sspin', skey: 'Shift+S', grp: 'shape', cursor: true, hint: 'Drag to spin symbol instances.', props: 'symbols' },
    symbolstainer: { name: 'Symbol Stainer', icon: 'i-sstain', skey: 'Shift+S', grp: 'shape', cursor: true, hint: 'Drag to tint symbol instances with the fill colour.', props: 'symbols' },
    symbolscreener: { name: 'Symbol Screener', icon: 'i-sscreen', skey: 'Shift+S', grp: 'shape', cursor: true, hint: 'Drag to fade symbol instances.', props: 'symbols' },
    symbolstyler: { name: 'Symbol Styler', icon: 'i-sstyle', skey: 'Shift+S', grp: 'shape', cursor: true, hint: 'Drag to restyle symbol instances (tint + opacity).', props: 'symbols' },

    /* ---- graphs ---- */
    graphcolumn: { name: 'Column Graph', icon: 'i-gcol', key: 'J', grp: 'shape', hint: 'Drag a box to draw a column chart with editable data.', props: 'graph' },
    graphbar: { name: 'Bar Graph', icon: 'i-gbar', skey: 'Shift+J', grp: 'shape', hint: 'Drag a box to draw a horizontal bar chart.', props: 'graph' },
    graphstacked: { name: 'Stacked Graph', icon: 'i-gstack', skey: 'Shift+J', grp: 'shape', hint: 'Drag a box to draw a stacked column chart.', props: 'graph' },
    graphstackedbar: { name: 'Stacked Bar Graph', icon: 'i-gstackbar', skey: 'Shift+J', grp: 'shape', hint: 'Drag a box to draw a stacked bar chart.', props: 'graph' },
    graphline: { name: 'Line Graph', icon: 'i-gline', skey: 'Shift+J', grp: 'shape', hint: 'Drag a box to draw a line chart.', props: 'graph' },
    grapharea: { name: 'Area Graph', icon: 'i-garea', skey: 'Shift+J', grp: 'shape', hint: 'Drag a box to draw an area chart.', props: 'graph' },
    graphpie: { name: 'Pie Graph', icon: 'i-gpie', skey: 'Shift+J', grp: 'shape', hint: 'Drag a box to draw a pie chart.', props: 'graph' },
    graphscatter: { name: 'Scatter Graph', icon: 'i-gscatter', skey: 'Shift+J', grp: 'shape', hint: 'Drag a box to draw a scatter chart.', props: 'graph' },
    graphradar: { name: 'Radar Graph', icon: 'i-gradar', skey: 'Shift+J', grp: 'shape', hint: 'Drag a box to draw a radar chart.', props: 'graph' },

    /* ---- artboards & slices ---- */
    artboard: { name: 'Artboard', icon: 'i-artboard', skey: 'Shift+O', grp: 'shape', hint: 'Drag to draw an artboard · click to select · double-click to rename.', props: [{ k: 'abbg', t: 'color', label: 'Artboard Background', def: '#ffffff' }, { k: 'abnote', t: 'note', label: 'Manage artboards in the panel below — add, delete, resize, rename and export per artboard.' }] },
    slice: { name: 'Slice Tool', icon: 'i-slice', skey: 'Shift+K', grp: 'shape', hint: 'Drag to draw an export slice.', props: [{ k: 'slname', t: 'note', label: 'Slices appear in the panel below and in the Export dialog scope list.' }] },
    sliceselect: { name: 'Slice Select', icon: 'i-sliceselect', skey: 'Shift+K', grp: 'shape', hint: 'Click a slice to select · drag to move · double-click to rename · Del to remove.', props: [{ k: 'ssnote', t: 'note', label: 'Select and edit slices on the canvas.' }] },

    /* ---- colour / gradient ---- */
    freeformgrad: { skey: 'Shift+G', name: 'Freeform Gradient', icon: 'i-freeform', grp: 'draw', hint: 'Click a shape to paint multi-stop freeform gradient points.', props: [{ k: 'size', t: 'range', label: 'Stop Radius', min: 20, max: 600, def: 160, unit: 'px' }] },

    /* ---- measure ---- */
    measure: { skey: 'Shift+I', name: 'Measure Tool', icon: 'i-measure', grp: 'color', hint: 'Drag to measure distance, angle and deltas.', props: [{ k: 'units', t: 'seg', label: 'Units', opts: ['px', 'in', 'cm'], def: 'px' }] },

    /* ---- perspective ---- */
    perspective: { name: 'Perspective Grid', icon: 'i-persp', skey: 'Shift+P', grp: 'shape', hint: 'Drag to set the horizon, then drag to place vanishing points.', props: [{ k: 'horizon', t: 'range', label: 'Horizon', min: 0, max: 100, def: 50, unit: '%' }, { k: 'vp', t: 'seg', label: 'Points', opts: ['1-point', '2-point'], def: '2-point' }, { k: 'planes', t: 'seg', label: 'Planes', opts: ['Both', 'Left', 'Right'], def: 'Both' }] },
    perspectivesel: { name: 'Perspective Selection', icon: 'i-perspsel', skey: 'Shift+P', grp: 'shape', hint: 'Drag to move the horizon and vanishing points.', props: [{ k: 'psnote', t: 'note', label: 'Drag on the canvas to reposition the grid. Undo restores it.' }] }
  };
  const ORDER = [
    ['move', 'direct', 'object', 'magic', 'lasso', 'polylasso', 'quick', 'marquee', 'ellipsem', 'crop'],
    ['brush', 'pencil', 'eraser', 'bucket', 'gradient', 'clone', 'heal', 'blur', 'sharpen', 'smudge'],
    ['rect', 'ellipse', 'line', 'polygon', 'star', 'custom', 'pen', 'freehand', 'curve'],
    ['text', 'eyedropper', 'hand', 'zoom']
  ];
  const GROUP_SEP = { select: 'Selection', draw: 'Drawing', shape: 'Shapes', text: 'Text', color: 'Colour', view: 'View' };

  /* default property schemas */
  const SCHEMAS = {
    brush: [
      { k: 'size', t: 'range', label: 'Size', min: 1, max: 500, def: 46, unit: 'px' },
      { k: 'hardness', t: 'range', label: 'Hardness', min: 0, max: 100, def: 85, unit: '%' },
      { k: 'opacity', t: 'range', label: 'Opacity', min: 1, max: 100, def: 100, unit: '%' },
      { k: 'flow', t: 'range', label: 'Flow', min: 1, max: 100, def: 100, unit: '%' },
      { k: 'btype', t: 'select', label: 'Brush Type', opts: ['Round', 'Calligraphy', 'Airbrush', 'Marker', 'Spray', 'Texture', 'Scatter', 'Art', 'Bristle', 'Pattern'], def: 'Round' },
      { k: 'angle', t: 'range', label: 'Angle', min: 0, max: 180, def: 45, unit: '°' },
      { k: 'spacing', t: 'range', label: 'Spacing', min: 1, max: 200, def: 12, unit: '%' },
      { k: 'smooth', t: 'range', label: 'Smoothing', min: 0, max: 95, def: 60, unit: '%' },
      { k: 'sizeJitter', t: 'range', label: 'Size Jitter', min: 0, max: 100, def: 0, unit: '%' },
      { k: 'opacityJitter', t: 'range', label: 'Opacity Jitter', min: 0, max: 100, def: 0, unit: '%' },
      { k: 'angleJitter', t: 'range', label: 'Angle Jitter', min: 0, max: 180, def: 0, unit: '°' },
      { k: 'pressureSize', t: 'check', label: 'Pressure → Size (pen)', def: true },
      { k: 'pressureOpacity', t: 'check', label: 'Pressure → Opacity (pen)', def: false },
      { k: 'preview', t: 'brushpreview', label: 'Stroke Preview' },
      { k: 'mode', t: 'seg', label: 'Draw Mode', opts: ['Normal', 'Behind', 'Inside'], def: 'Normal' },
      { k: 'lib', t: 'brushlib', label: 'Brush Library' },
      { k: 'colors', t: 'colors', label: 'Colour' },
      { k: 'source', t: 'note', label: 'clone-source' }
    ],
    shape: [
      { k: 'fillMode', t: 'seg', label: 'Fill', opts: ['Colour', 'None', 'Gradient', 'Pattern'], def: 'Colour' },
      { k: 'fill', t: 'color', label: 'Fill Colour', def: '#1473e6', onlyIfVal: { k: 'fillMode', v: 'Colour' } },
      { k: 'fillGrad', t: 'gradient', label: 'Gradient', onlyIfVal: { k: 'fillMode', v: 'Gradient' } },
      { k: 'patternPreset', t: 'select', label: 'Pattern', opts: ['checker', 'dots', 'stripes', 'grid', 'noise'], def: 'checker', onlyIfVal: { k: 'fillMode', v: 'Pattern' } },
      { k: 'strokeMode', t: 'seg', label: 'Stroke', opts: ['None', 'Colour'], def: 'None' },
      { k: 'stroke', t: 'color', label: 'Stroke Colour', def: '#ffffff' },
      { k: 'sw', t: 'range', label: 'Stroke Width', min: 1, max: 60, def: 4, unit: 'px' },
      { k: 'radius', t: 'range', label: 'Corner Radius', min: 0, max: 160, def: 0, unit: 'px', only: ['rect', 'roundrect'] },
      { k: 'sides', t: 'range', label: 'Sides', min: 3, max: 24, def: 6, unit: '', only: ['polygon'] },
      { k: 'points', t: 'range', label: 'Points', min: 3, max: 30, def: 5, unit: '', only: ['star'] },
      { k: 'inner', t: 'range', label: 'Inner Radius', min: 10, max: 90, def: 45, unit: '%', only: ['star'] },
      { k: 'shapeName', t: 'select', label: 'Shape', opts: ['heart', 'arrow', 'bolt', 'burst', 'badge', 'triangle', 'diamond'], def: 'heart', only: ['custom'] },
      { k: 'rays', t: 'range', label: 'Rays', min: 4, max: 24, def: 8, unit: '', only: ['flare'] },
      { k: 'ratio', t: 'range', label: 'Ratio', min: 10, max: 100, def: 50, unit: '%', only: ['arc'] },
      { k: 'sweep', t: 'select', label: 'Sweep', opts: ['90', '180', '270', '360'], def: '180', only: ['arc'] },
      { k: 'arcStyle', t: 'seg', label: 'Style', opts: ['Open', 'Pie', 'Chord'], def: 'Open', only: ['arc'] },
      { k: 'turns', t: 'range', label: 'Turns', min: 1, max: 12, def: 3, unit: '', only: ['spiral'] },
      { k: 'decay', t: 'range', label: 'Decay', min: 20, max: 100, def: 80, unit: '%', only: ['spiral'] },
      { k: 'rows', t: 'range', label: 'Rows', min: 1, max: 30, def: 4, unit: '', only: ['grid'] },
      { k: 'cols', t: 'range', label: 'Columns', min: 1, max: 30, def: 4, unit: '', only: ['grid'] },
      { k: 'circles', t: 'range', label: 'Circles', min: 1, max: 24, def: 5, unit: '', only: ['polargrid'] },
      { k: 'spokes', t: 'range', label: 'Spokes', min: 4, max: 48, def: 12, unit: '', only: ['polargrid'] }
    ],
    path: [
      { k: 'fillMode', t: 'seg', label: 'Fill', opts: ['Colour', 'None'], def: 'None' },
      { k: 'fill', t: 'color', label: 'Fill Colour', def: '#1473e6' },
      { k: 'strokeMode', t: 'seg', label: 'Stroke', opts: ['Colour', 'None'], def: 'Colour' },
      { k: 'stroke', t: 'color', label: 'Stroke Colour', def: '#ffffff' },
      { k: 'sw', t: 'range', label: 'Stroke Width', min: 1, max: 60, def: 4, unit: 'px' },
      { k: 'curveAmt', t: 'range', label: 'Curve Amount', min: -100, max: 100, def: 45, unit: '%', only: ['curve'] },
      { k: 'tol', t: 'range', label: 'Smoothing', min: 0, max: 95, def: 60, unit: '%', only: ['freehand'] },
      { k: 'radius', t: 'range', label: 'Edit Radius', min: 2, max: 160, def: 18, unit: 'px', only: ['curvature', 'smooth', 'patheraser'] }
    ],
    symbols: [
      { k: 'interval', t: 'range', label: 'Spacing', min: 10, max: 400, def: 120, unit: 'px', only: ['symbolsprayer', 'symbolshifter', 'symbolscruncher', 'symbolsizer', 'symbolstainer', 'symbolscreener', 'symbolstyler'] },
      { k: 'rate', t: 'range', label: 'Rate', min: 16, max: 500, def: 80, unit: 'ms', only: ['symbolspinner'] },
      { k: 'jitter', t: 'range', label: 'Jitter', min: 0, max: 160, def: 0, unit: 'px', only: ['symbolsprayer', 'symbolshifter', 'symbolscruncher'] },
      { k: 'angle', t: 'range', label: 'Rotation ±', min: 0, max: 180, def: 0, unit: '°', only: ['symbolsprayer', 'symbolshifter', 'symbolspinner'] },
      { k: 'sizeScale', t: 'range', label: 'Size ±', min: 0, max: 200, def: 0, unit: '%', only: ['symbolsizer'] },
      { k: 'opacity', t: 'range', label: 'Opacity', min: 5, max: 100, def: 100, unit: '%', only: ['symbolscreener', 'symbolstyler'] },
      { k: 'fill', t: 'color', label: 'Tint', def: '#1473e6', only: ['symbolstainer', 'symbolstyler'] },
      { k: 'snote', t: 'note', label: 'Drag on the canvas to spray instances of the selected layer.' }
    ],
    graph: [
      { k: 'gnote', t: 'note', label: 'Drag on the canvas to draw the chart. Edit values, labels, legend and colours in the Graph Data panel below.' }
    ],
    text: [
      { k: 'content', t: 'textarea', label: 'Text', def: 'Your Text' },
      { k: 'font', t: 'select', label: 'Font', opts: ['Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Impact', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Palatino', 'Garamond', 'Comic Sans MS', 'Inter'], def: 'Arial' },
      { k: 'size', t: 'range', label: 'Size', min: 8, max: 600, def: 96, unit: 'px' },
      { k: 'style', t: 'seg', label: 'Style', opts: ['Regular', 'Bold', 'Italic', 'Bold Italic'], def: 'Regular' },
      { k: 'align', t: 'seg', label: 'Align', opts: ['Left', 'Center', 'Right'], def: 'Center' },
      { k: 'color', t: 'color', label: 'Colour', def: '#ffffff' },
      { k: 'outlineW', t: 'range', label: 'Outline', min: 0, max: 30, def: 0, unit: 'px' },
      { k: 'outlineC', t: 'color', label: 'Outline Colour', def: '#000000' },
      { k: 'shadowX', t: 'range', label: 'Shadow X', min: -60, max: 60, def: 8, unit: 'px' },
      { k: 'shadowY', t: 'range', label: 'Shadow Y', min: -60, max: 60, def: 8, unit: 'px' },
      { k: 'shadowB', t: 'range', label: 'Shadow Blur', min: 0, max: 80, def: 14, unit: 'px' },
      { k: 'shadowC', t: 'color', label: 'Shadow Colour', def: '#000000' },
      { k: 'weight', t: 'select', label: 'Weight', opts: ['Auto', '300', '400', '500', '600', '700', '800', '900'], def: 'Auto' },
      { k: 'underline', t: 'check', label: 'Underline', def: false },
      { k: 'charSpacing', t: 'range', label: 'Character Spacing', min: -20, max: 120, def: 0, unit: 'px' },
      { k: 'lh', t: 'range', label: 'Line Spacing', min: 60, max: 300, def: 100, unit: '%' },
      { k: 'curved', t: 'check', label: 'Curved text', def: false },
      { k: 'curveR', t: 'range', label: 'Curve Radius', min: 40, max: 1200, def: 320, unit: 'px', onlyIf: 'curved' },
      { k: 'curveFlip', t: 'check', label: 'Flip curve', def: false, onlyIf: 'curved' },
      { k: 'mk-outlines', t: 'btn', label: 'Vector', btn: 'Create Outlines', act: 'outlines' }
    ]
  };
  function def(id) { return defs[id]; }
  function propsOf(id) {
    const d = defs[id]; if (!d) return [];
    let s = d.props;
    if (typeof s === 'string') s = SCHEMAS[s] || [];
    if (!Array.isArray(s)) s = [];
    const st = ts(id);
    return s.filter(p => {
      if (p.only && !p.only.includes(id)) return false;
      if (p.onlyIf && !st[p.onlyIf]) return false;
      if (p.onlyIfVal && st[p.onlyIfVal.k] !== p.onlyIfVal.v) return false;
      return true;
    });
  }

  /* ---------------- active tool ---------------- */
  let active = 'move';
  let prev = 'move';
  function setActive(id, cycle) {
    if (!defs[id]) return;
    if (id === active && cycle) {
      const fam = Object.values(FAMILIES).find(f => f.includes(id));
      if (fam) { id = fam[(fam.indexOf(id) + 1) % fam.length]; }
    }
    if (stroke) endStroke(true);
    if (id !== active) {
      const h = handlers[active];
      if (h && h.cancel) { try { h.cancel(); } catch (e) { } }
      polyPts = null; penPts = null;
      prev = active;
    }
    active = id;
    saveTS();
    Bus.emit('tool');
  }
  function current() { return defs[active]; }
  function keyFor(id) { return defs[id].key; }
  function cycleFamily(key) {
    const fam = FAMILIES[key];
    if (!fam) return null;
    return fam;
  }

  /* ---------------- brush stroke engine ---------------- */
  let stroke = null;
  let pointer = { x: 0, y: 0, sx: 0, sy: 0, over: false, down: false };
  let spaceHeld = false;

  function beginStroke(layer, opts = {}) {
    const l = layer;
    P.rasterize(l);
    const buf = P.makeCanvas(P.Doc.width, P.Doc.height);
    stroke = {
      layer: l, buf, bg: P.ctx2d(buf), pts: [], last: null,
      srcOffset: null, opts, healBuf: null, prevPt: null
    };
    if (opts.id === 'heal' || opts.kind === 'heal') {
      stroke.healBuf = P.makeCanvas(P.Doc.width, P.Doc.height);
      stroke.healCtx = P.ctx2d(stroke.healBuf);
    }
    return stroke;
  }
  function dabAlpha(st) {
    const s = ts(st.opts.id);
    return (s.flow ?? 100) / 100;
  }
  function stamp(g, x, y, size, hardness, color, alpha, type, angle) {
    const r = Math.max(.5, size / 2);
    type = type || 'Round';
    const ang = ((angle ?? 45) * Math.PI) / 180;
    if (type === 'Spray') {
      g.globalAlpha = alpha * .2;
      g.fillStyle = color;
      const n = Math.max(4, Math.round(r * 1.4));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
        g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, Math.max(.6, r * .16), 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
      return;
    }
    if (type === 'Scatter') {
      /* a few dabs scattered around the pointer with random size */
      g.globalAlpha = alpha * .8; g.fillStyle = color;
      const n = 3;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 1.4, rr = r * (.15 + Math.random() * .35);
        g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, rr, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1; return;
    }
    if (type === 'Bristle') {
      /* many thin hairs perpendicular to the stroke direction, slightly irregular */
      g.save(); g.translate(x, y); g.rotate(ang); g.globalAlpha = alpha * .55; g.strokeStyle = color; g.lineCap = 'round';
      const hairs = Math.max(5, Math.round(r / 1.6));
      for (let i = 0; i < hairs; i++) {
        const off = -r + (2 * r) * (i + .5) / hairs + (Math.random() - .5) * r * .18;
        g.lineWidth = Math.max(.6, r * .09 * (0.6 + Math.random() * .8));
        g.beginPath(); g.moveTo(-r * .35, off); g.lineTo(r * .35, off + (Math.random() - .5) * r * .12); g.stroke();
      }
      g.restore(); g.globalAlpha = 1; return;
    }
    if (type === 'Art') {
      /* flat ribbon that follows the stroke direction (size already tapered by the stroke engine) */
      g.save(); g.translate(x, y); g.rotate(ang); g.globalAlpha = alpha; g.fillStyle = color;
      g.beginPath(); g.ellipse(0, 0, r * .55, r, 0, 0, Math.PI * 2); g.fill();
      g.restore(); g.globalAlpha = 1; return;
    }
    if (type === 'Pattern') {
      /* repeating motif along the path: circle → diamond → square */
      stamp._pi = (stamp._pi || 0) + 1; const k = stamp._pi % 3;
      g.save(); g.translate(x, y); g.rotate(ang); g.globalAlpha = alpha; g.fillStyle = color; g.strokeStyle = color; g.lineWidth = Math.max(1, r * .18);
      if (k === 0) { g.beginPath(); g.arc(0, 0, r * .8, 0, Math.PI * 2); g.stroke(); }
      else if (k === 1) { g.beginPath(); g.moveTo(0, -r * .85); g.lineTo(r * .85, 0); g.lineTo(0, r * .85); g.lineTo(-r * .85, 0); g.closePath(); g.fill(); }
      else g.fillRect(-r * .6, -r * .6, r * 1.2, r * 1.2);
      g.restore(); g.globalAlpha = 1; return;
    }
    if (type === 'Calligraphy' || type === 'Marker') {
      g.save();
      g.translate(x, y); g.rotate(ang);
      g.globalAlpha = alpha;
      g.fillStyle = color;
      if (type === 'Marker') g.fillRect(-r, -r * .3, r * 2, r * .6);
      else { g.scale(1, .32); g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); }
      g.restore();
      g.globalAlpha = 1;
      return;
    }
    if (type === 'Texture') {
      const t = P.makeCanvas(size, size), tg = P.ctx2d(t);
      const rr = size / 2;
      if (hardness >= .995) { tg.fillStyle = color; tg.beginPath(); tg.arc(rr, rr, rr, 0, Math.PI * 2); tg.fill(); }
      else {
        const grd = tg.createRadialGradient(rr, rr, rr * Math.min(hardness, .98), rr, rr, rr);
        grd.addColorStop(0, color); grd.addColorStop(1, color);
        tg.fillStyle = grd; tg.beginPath(); tg.arc(rr, rr, rr, 0, Math.PI * 2); tg.fill();
      }
      tg.globalCompositeOperation = 'destination-out';
      const noise = textureNoise();
      const ox = (Math.random() * 64) | 0, oy = (Math.random() * 64) | 0;
      tg.drawImage(noise, -ox, -oy, 64, 64, 0, 0, size, size);
      g.globalAlpha = alpha;
      g.drawImage(t, x - rr, y - rr);
      g.globalAlpha = 1;
      return;
    }
    if (hardness >= .995 || type === 'Airbrush') {
      const a = type === 'Airbrush' ? alpha * .3 : alpha;
      g.globalAlpha = a;
      g.fillStyle = color;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      return;
    }
    const grd = g.createRadialGradient(x, y, r * Math.min(hardness, .98), x, y, r);
    const c = color;
    grd.addColorStop(0, c);
    grd.addColorStop(1, c.replace(/[\d.]+\)$/, '0)'));
    g.globalAlpha = alpha;
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
  }
  let _noise = null;
  function textureNoise() {
    if (_noise) return _noise;
    _noise = P.makeCanvas(64, 64);
    const g = P.ctx2d(_noise);
    const img = g.createImageData(64, 64);
    for (let i = 0; i < 64 * 64; i++) {
      const v = Math.random();
      img.data[i * 4 + 3] = v > .55 ? 255 : (v > .4 ? 120 : 0);
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
    }
    g.putImageData(img, 0, 0);
    return _noise;
  }
  function hexA(hex, a) {
    const c = P.hexToRgb(hex);
    return `rgba(${c.r},${c.g},${c.b},${a})`;
  }
  function forEachStamp(x0, y0, x1, y1, spacing, cb) {
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const n = Math.max(1, Math.ceil(dist / spacing));
    for (let i = 1; i <= n; i++) cb(x0 + dx * i / n, y0 + dy * i / n);
  }

  /* stamp into buffer from layer (clone/heal) */
  function stampClone(st, x, y) {
    const s = ts(st.opts.id), l = st.layer;
    const size = Math.max(2, s.size), r = size / 2;
    const sx = x + st.srcOffset.x - l.x, sy = y + st.srcOffset.y - l.y;
    const t = P.makeCanvas(size, size), g = P.ctx2d(t);
    g.drawImage(l.canvas, sx - r, sy - r, size, size, 0, 0, size, size);
    /* soft mask */
    g.globalCompositeOperation = 'destination-in';
    const h = Math.min(1, (s.hardness ?? 85) / 100);
    const grd = g.createRadialGradient(r, r, r * h * .98, r, r, r);
    grd.addColorStop(0, '#fff'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, size, size);
    const target = st.opts.id === 'heal' ? st.healCtx : st.bg;
    target.drawImage(t, x - r, y - r);
    if (st.opts.id === 'clone') {
      /* also paint straight for immediate feedback on buffer only */
    }
  }
  function stampBlur(st, x, y) {
    const s = ts(st.opts.id), l = st.layer;
    const size = Math.max(4, s.size), r = size / 2;
    const src = l.canvas;
    const t = P.makeCanvas(size, size), g = P.ctx2d(t);
    const small = Math.max(2, Math.round(size / 5));
    const t2 = P.makeCanvas(small, small), g2 = P.ctx2d(t2);
    g2.drawImage(src, x - r - l.x, y - r - l.y, size, size, 0, 0, small, small);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(t2, 0, 0, small, small, 0, 0, size, size);
    g.globalCompositeOperation = 'destination-in';
    const h = Math.min(1, (s.hardness ?? 70) / 100);
    const grd = g.createRadialGradient(r, r, r * h * .9, r, r, r);
    grd.addColorStop(0, '#fff'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, size, size);
    st.bg.globalAlpha = dabAlpha(st);
    st.bg.drawImage(t, x - r, y - r);
    st.bg.globalAlpha = 1;
  }
  function stampSharpen(st, x, y) {
    const s = ts(st.opts.id), l = st.layer;
    const size = Math.max(4, Math.min(s.size, 160)), r = size / 2;
    const lx = Math.round(x - r - l.x), ly = Math.round(y - r - l.y);
    if (lx < 0 || ly < 0 || lx + size > l.canvas.width || ly + size > l.canvas.height) return;
    const img = P.ctx2d(l.canvas).getImageData(lx, ly, size, size);
    const d = img.data, w = size, h = size;
    const out = new Uint8ClampedArray(d);
    const amt = 1.4;
    for (let yy = 1; yy < h - 1; yy++) {
      for (let xx = 1; xx < w - 1; xx++) {
        const i = (yy * w + xx) * 4;
        for (let k = 0; k < 3; k++) {
          const c = d[i + k];
          const blur = (d[i + k - 4] + d[i + k + 4] + d[i + k - w * 4] + d[i + k + w * 4]) / 4;
          let v = c + (c - blur) * amt;
          out[i + k] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
    const tmp = P.makeCanvas(size, size);
    P.ctx2d(tmp).putImageData(new ImageData(out, w, h), 0, 0);
    /* soft mask */
    const g = P.ctx2d(tmp);
    g.globalCompositeOperation = 'destination-in';
    const grd = g.createRadialGradient(r, r, r * .6, r, r, r);
    grd.addColorStop(0, '#fff'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, size, size);
    st.bg.globalAlpha = dabAlpha(st);
    st.bg.drawImage(tmp, x - r, y - r);
    st.bg.globalAlpha = 1;
  }
  function stampSmudge(st, x, y) {
    const s = ts(st.opts.id), l = st.layer;
    if (!st.prevPt) { st.prevPt = { x, y }; return; }
    const size = Math.max(4, s.size), r = size / 2;
    const px = st.prevPt.x, py = st.prevPt.y;
    const t = P.makeCanvas(size, size), g = P.ctx2d(t);
    g.drawImage(l.canvas, px - r - l.x, py - r - l.y, size, size, 0, 0, size, size);
    g.globalCompositeOperation = 'destination-in';
    const h = Math.min(1, (s.hardness ?? 60) / 100);
    const grd = g.createRadialGradient(r, r, r * h * .9, r, r, r);
    grd.addColorStop(0, '#fff'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, size, size);
    st.bg.globalAlpha = dabAlpha(st) * .9;
    st.bg.drawImage(t, x - r, y - r);
    st.bg.globalAlpha = 1;
    st.prevPt = { x, y };
  }

  /* commit a paint stroke buffer onto the layer */
  function commitStroke() {
    if (!stroke) return;
    const st = stroke; stroke = null;
    const s = ts(st.opts.id), l = st.layer;
    const g = l.ctx;
    g.save();
    const alpha = (s.opacity ?? 100) / 100;
    g.globalAlpha = alpha;
    let comp = 'source-over';
    if (st.opts.id === 'eraser') comp = 'destination-out';
    else if (s.mode === 'Behind') comp = 'destination-over';
    else if (s.mode === 'Inside') comp = 'source-atop';
    g.globalCompositeOperation = comp;
    if (Sel.mask) {
      /* clip buffer to selection */
      const t = P.makeCanvas(P.Doc.width, P.Doc.height), tg = P.ctx2d(t);
      tg.drawImage(st.buf, 0, 0);
      tg.globalCompositeOperation = 'destination-in';
      tg.drawImage(Sel.mask, 0, 0);
      tg.globalCompositeOperation = 'source-over';
      g.drawImage(t, -l.x, -l.y);
    } else {
      g.drawImage(st.buf, -l.x, -l.y);
    }
    g.restore();
    if (st.opts.id === 'heal' && st.healBuf) {
      /* colour-match the healed stroke to its surroundings */
      healMatch(l, st.healBuf);
    }
    P.invalidateLayer(l);
    History.push(def(st.opts.id).name);
  }
  function healMatch(l, healBuf) {
    const g = P.ctx2d(l.canvas);
    const bd = P.ctx2d(healBuf).getImageData(0, 0, healBuf.width, healBuf.height);
    const ld = g.getImageData(0, 0, l.canvas.width, l.canvas.height);
    let sr = 0, sg = 0, sb = 0, n = 0;
    const bdD = bd.data, ldD = ld.data;
    for (let i = 0; i < bdD.length; i += 4) if (bdD[i + 3] > 30) { sr += ldD[i]; sg += ldD[i + 1]; sb += ldD[i + 2]; n++; }
    if (!n) return;
    let hr = 0, hg = 0, hb = 0, m = 0;
    for (let i = 0; i < bdD.length; i += 4) if (bdD[i + 3] > 30) { hr += bdD[i]; hg += bdD[i + 1]; hb += bdD[i + 2]; m++; }
    const dr = sr / n - hr / m, dg = sg / n - hg / m, db = sb / n - hb / m;
    for (let i = 0; i < bdD.length; i += 4) {
      if (!bdD[i + 3]) continue;
      bdD[i] = Math.max(0, Math.min(255, bdD[i] + dr));
      bdD[i + 1] = Math.max(0, Math.min(255, bdD[i + 1] + dg));
      bdD[i + 2] = Math.max(0, Math.min(255, bdD[i + 2] + db));
    }
    g.save();
    if (Sel.mask) {
      const tmp = P.makeCanvas(healBuf.width, healBuf.height), tg = P.ctx2d(tmp);
      tg.putImageData(bd, 0, 0);
      tg.globalCompositeOperation = 'destination-in';
      tg.drawImage(Sel.mask, 0, 0);
      tg.globalCompositeOperation = 'source-over';
      g.globalAlpha = (ts('heal').opacity ?? 100) / 100;
      g.drawImage(tmp, -l.x, -l.y);
    } else {
      const tmp = P.makeCanvas(healBuf.width, healBuf.height), tg = P.ctx2d(tmp);
      tg.putImageData(bd, 0, 0);
      g.globalAlpha = (ts('heal').opacity ?? 100) / 100;
      g.drawImage(tmp, -l.x, -l.y);
    }
    g.restore();
  }
  function endStroke(cancel) {
    if (!stroke) return;
    if (cancel) { stroke = null; P.markDirty(); return; }
    commitStroke();
  }

  /* draw live stroke buffer (called from render) */
  function drawStrokePreview(g) {
    if (!stroke) return;
    const s = ts(stroke.opts.id);
    const alpha = (s.opacity ?? 100) / 100;
    g.save(); g.globalAlpha = alpha;
    if (Sel.mask && Sel.bounds) {
      /* clip the preview to the selection using a pooled, selection-sized scratch canvas */
      const b = Sel.bounds; const bw = Math.max(1, Math.ceil(b.w)), bh = Math.max(1, Math.ceil(b.h)), bx = Math.floor(b.x), by = Math.floor(b.y);
      const t = P.acquire(bw, bh), tg = P.ctx2d(t);
      tg.setTransform(1, 0, 0, 1, 0, 0); tg.globalCompositeOperation = 'source-over'; tg.globalAlpha = 1; tg.clearRect(0, 0, bw, bh);
      tg.drawImage(stroke.buf, bx, by, bw, bh, 0, 0, bw, bh);
      tg.globalCompositeOperation = 'destination-in';
      tg.drawImage(Sel.mask, bx, by, bw, bh, 0, 0, bw, bh);
      tg.globalCompositeOperation = 'source-over';
      g.drawImage(t, 0, 0, bw, bh, bx, by, bw, bh);
      P.release(t);
    } else g.drawImage(stroke.buf, 0, 0);
    g.restore();
  }

  /* ---------------- per-tool pointer handlers ---------------- */
  const handlers = {};
  const drag = {}; // transient drag state

  /* -- move -- */
  handlers.move = {
    down(pt, e) {
      const l = P.activeLayer();
      if (!l) return;
      if (l.locked) { Bus.emit('toast', 'Layer is locked', 'err'); return; }
      /* auto-select layer under cursor */
      if (ts('move').auto !== false && !e.shiftKey) {
        const hit = pickLayerAt(pt.x, pt.y);
        if (hit && hit !== l) { P.Doc.active = P.layerIndex(hit.id); Bus.emit('layers'); }
      }
      const al = P.activeLayer();
      if (al.locked) return;
      drag.move = { x: pt.x, y: pt.y, layer: al, moved: false, ox: al.x, oy: al.y, sel: !!Sel.mask && al.type === 'raster' };
      if (drag.move.sel) {
        /* lift selected pixels */
        P.rasterize(al);
        const t = P.makeCanvas(P.Doc.width, P.Doc.height), tg = P.ctx2d(t);
        tg.drawImage(al.canvas, 0, 0);
        tg.globalCompositeOperation = 'destination-in';
        tg.drawImage(Sel.mask, 0, 0);
        tg.globalCompositeOperation = 'destination-out';
        P.ctx2d(al.canvas).drawImage(Sel.mask, 0, 0);
        drag.move.lift = t;
        P.invalidateLayer(al);
      }
    },
    move(pt, e) {
      const d = drag.move; if (!d) return;
      const dx = pt.x - d.x, dy = pt.y - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 1) return;
      d.moved = true;
      const l = d.layer;
      if (d.sel) { d.dx = dx; d.dy = dy; }
      else if (l.type === 'raster') { l.x = d.ox + dx; l.y = d.oy + dy; }
      else if (l.type === 'vector') P.translateShape(l.shape, dx - (d.sdx || 0), dy - (d.sdy || 0)), d.sdx = dx, d.sdy = dy;
      else if (l.type === 'text') P.translateText(l.text, dx - (d.sdx || 0), dy - (d.sdy || 0)), d.sdx = dx, d.sdy = dy;
      P.markDirty();
    },
    up(pt) {
      const d = drag.move; drag.move = null; if (!d || !d.moved) return;
      const l = d.layer;
      if (d.sel && d.lift) {
        const g = l.ctx;
        g.drawImage(d.lift, Math.round(d.dx || 0), Math.round(d.dy || 0));
        P.invalidateLayer(l);
      } else if (l.type === 'raster') { l._pix = true; }
      History.push('Move');
      P.markDirty();
    },
    cancel() { if (drag.move) { const d = drag.move; drag.move = null; const l = d.layer; if (d.sel && d.lift) { P.ctx2d(l.canvas).clearRect(0, 0, l.canvas.width, l.canvas.height); P.ctx2d(l.canvas).drawImage(d.lift, 0, 0); } else if (l.type === 'raster') { l.x = d.ox; l.y = d.oy; } P.markDirty(); } }
  };

  function pickLayerAt(x, y) {
    const ls = P.Doc.layers;
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i];
      if (!l.visible || l.locked) continue;
      const s = P.sampleLayerAt(l, x, y);
      if (s && s.a > 12) return l;
      const b = l.type === 'vector' ? P.shapeBounds(l.shape) : l.type === 'text' ? P.textBounds(l.text) : null;
      if (b && x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) return l;
    }
    return null;
  }

  /* -- direct selection -- */
  handlers.direct = {
    down(pt, e) {
      const l = P.activeLayer();
      if (l && l.type === 'vector' && l.shape.kind === 'path') {
        const tol = 8 / P.View.zoom;
        const A = l.shape.anchors;
        for (let i = 0; i < A.length; i++) {
          const a = A[i];
          if (Math.hypot(a.x - pt.x, a.y - pt.y) < tol) { drag.direct = { mode: 'anchor', i, l, sx: pt.x, sy: pt.y }; return; }
          if (a.ox || a.oy) if (Math.hypot(a.x + a.ox - pt.x, a.y + a.oy - pt.y) < tol) { drag.direct = { mode: 'out', i, l, sx: pt.x, sy: pt.y }; return; }
          if (a.ix || a.iy) if (Math.hypot(a.x + a.ix - pt.x, a.y + a.iy - pt.y) < tol) { drag.direct = { mode: 'in', i, l, sx: pt.x, sy: pt.y }; return; }
        }
      }
      /* fall back: pick & allow whole-layer move */
      const hit = pickLayerAt(pt.x, pt.y);
      if (hit) { P.Doc.active = P.layerIndex(hit.id); Bus.emit('layers'); }
      handlers.move.down(pt, e);
      if (drag.move) drag.move.fallback = true;
    },
    move(pt, e) {
      const d = drag.direct;
      if (d) {
        const A = d.l.shape.anchors, a = A[d.i];
        const dx = pt.x - d.sx, dy = pt.y - d.sy;
        d.sx = pt.x; d.sy = pt.y;
        if (d.mode === 'anchor') { a.x += dx; a.y += dy; }
        else if (d.mode === 'out') {
          a.ox += dx; a.oy += dy;
          if (a.smooth) { a.ix = -a.ox; a.iy = -a.oy; }
        } else {
          a.ix += dx; a.iy += dy;
          if (a.smooth) { a.ox = -a.ix; a.oy = -a.iy; }
        }
        d.l._vdirty = true; d.l._pix = true;
        P.markDirty();
        return;
      }
      handlers.move.move(pt, e);
    },
    up(pt) {
      if (drag.direct) { const d = drag.direct; drag.direct = null; d.l._pix = true; History.push('Direct Select'); P.markDirty(); return; }
      handlers.move.up(pt);
    },
    cancel() { drag.direct = null; handlers.move.cancel(); }
  };
  function drawDirectOverlay(g) {
    const l = P.activeLayer();
    if (!l || l.type !== 'vector' || l.shape.kind !== 'path') return;
    const A = l.shape.anchors, z = P.View.zoom;
    g.save();
    A.forEach(a => {
      if (a.ox || a.oy) {
        g.strokeStyle = 'rgba(120,180,255,.85)'; g.lineWidth = 1 / z;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x + a.ox, a.y + a.oy); g.stroke();
        g.fillStyle = '#8cc2ff'; g.fillRect(a.x + a.ox - 3 / z, a.y + a.oy - 3 / z, 6 / z, 6 / z);
      }
      if (a.ix || a.iy) {
        g.strokeStyle = 'rgba(120,180,255,.85)'; g.lineWidth = 1 / z;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x + a.ix, a.y + a.iy); g.stroke();
        g.fillStyle = '#8cc2ff'; g.fillRect(a.x + a.ix - 3 / z, a.y + a.iy - 3 / z, 6 / z, 6 / z);
      }
      g.fillStyle = a.sel ? '#ffcf5e' : '#fff';
      g.strokeStyle = '#1473e6'; g.lineWidth = 1.5 / z;
      g.fillRect(a.x - 4 / z, a.y - 4 / z, 8 / z, 8 / z);
      g.strokeRect(a.x - 4 / z, a.y - 4 / z, 8 / z, 8 / z);
    });
    g.restore();
  }

  /* -- object selection -- */
  handlers.object = {
    down(pt) { drag.obj = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y, moved: false }; },
    move(pt) { const d = drag.obj; if (!d) return; d.x1 = pt.x; d.y1 = pt.y; if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) > 4) d.moved = true; P.markDirty(); },
    up(pt) {
      const d = drag.obj; drag.obj = null; if (!d) return;
      if (!d.moved) {
        const hit = pickLayerAt(pt.x, pt.y);
        if (hit) { P.Doc.active = P.layerIndex(hit.id); Bus.emit('layers'); Bus.emit('toast', `Selected “${hit.name}”`); }
        P.markDirty(); return;
      }
      const x0 = Math.min(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
      const ls = P.Doc.layers;
      for (let i = ls.length - 1; i >= 0; i--) {
        const l = ls[i]; if (!l.visible) continue;
        const b = l.type === 'raster' ? { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height }
          : l.type === 'vector' ? P.shapeBounds(l.shape) : P.textBounds(l.text);
        const ix = Math.max(0, Math.min(x0 + w, b.x + b.w) - Math.max(x0, b.x));
        const iy = Math.max(0, Math.min(y0 + h, b.y + b.h) - Math.max(y0, b.y));
        if (ix * iy > 0) { P.Doc.active = i; Bus.emit('layers'); Bus.emit('toast', `Selected “${l.name}”`); break; }
      }
      P.markDirty();
    },
    cancel() { drag.obj = null; P.markDirty(); }
  };
  function drawObjOverlay(g) {
    const d = drag.obj; if (!d || !d.moved) return;
    g.save();
    g.strokeStyle = '#4da3ff'; g.lineWidth = 1 / P.View.zoom;
    g.setLineDash([6 / P.View.zoom, 4 / P.View.zoom]);
    g.strokeRect(d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0);
    g.restore();
  }

  /* -- magic wand -- */
  handlers.magic = {
    down(pt) {
      const s = ts('magic');
      const l = P.activeLayer();
      if (!l) return;
      let src;
      if (s.sample === 'Composite') {
        const c = P.getComposite();
        const img = P.ctx2d(c).getImageData(0, 0, c.width, c.height);
        src = { data: img.data, w: c.width, h: c.height, ox: 0, oy: 0 };
      } else {
        P.rasterize(l);
        src = { data: P.ctx2d(l.canvas).getImageData(0, 0, l.canvas.width, l.canvas.height).data, w: l.canvas.width, h: l.canvas.height, ox: l.x, oy: l.y };
      }
      const x = Math.floor(pt.x - src.ox), y = Math.floor(pt.y - src.oy);
      if (x < 0 || y < 0 || x >= src.w || y >= src.h) return;
      const mask = magicRegion(src, x, y, s.tol ?? 40, s.contig !== false);
      const mc = P.makeCanvas(src.w, src.h);
      P.ctx2d(mc).putImageData(mask, 0, 0);
      /* position mask in doc space */
      const dm = P.makeCanvas(P.Doc.width, P.Doc.height);
      P.ctx2d(dm).drawImage(mc, src.ox, src.oy);
      Sel.applyMaskCanvas(dm, Sel.mode);
      History.push('Magic Wand');
    }, move() { }, up() { }, cancel() { }
  };
  function magicRegion(src, x, y, tol, contig) {
    const w = src.w, h = src.h, d = src.data;
    const out = new ImageData(w, h);
    const od = out.data;
    const i0 = (y * w + x) * 4;
    const t = [d[i0], d[i0 + 1], d[i0 + 2], d[i0 + 3]];
    const t2 = tol * tol * 3;
    const match = i => {
      const dr = d[i] - t[0], dg = d[i + 1] - t[1], db = d[i + 2] - t[2], da = d[i + 3] - t[3];
      return dr * dr + dg * dg + db * db + da * da <= t2;
    };
    if (!contig) {
      for (let i = 0; i < d.length; i += 4) if (match(i)) od[i + 3] = 255;
      return out;
    }
    const vis = new Uint8Array(w * h);
    const stack = [y * w + x];
    while (stack.length) {
      const p = stack.pop();
      if (vis[p]) continue;
      vis[p] = 1;
      const i = p * 4;
      if (!match(i)) continue;
      od[i + 3] = 255;
      const px = p % w, py = (p / w) | 0;
      if (px > 0) stack.push(p - 1);
      if (px < w - 1) stack.push(p + 1);
      if (py > 0) stack.push(p - w);
      if (py < h - 1) stack.push(p + w);
    }
    return out;
  }

  /* -- marquee / ellipse -- */
  function marqueeHandler(ellipse) {
    return {
      down(pt, e) { drag.marq = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y, add: e.shiftKey || Sel.mode === 'add' }; },
      move(pt) { const d = drag.marq; if (!d) return; d.x1 = pt.x; d.y1 = pt.y; P.markDirty(); },
      up(pt, e) {
        const d = drag.marq; drag.marq = null; if (!d) return;
        const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
        const w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
        if (w < 2 || h < 2) { Sel.clear(); return; }
        const feather = ts(ellipse ? 'ellipsem' : 'marquee').feather || 0;
        if (ellipse) Sel.setEllipse(x, y, w, h, e.altKey ? 'sub' : Sel.mode, feather);
        else Sel.setRect(x, y, w, h, e.altKey ? 'sub' : Sel.mode, feather);
        History.push('Selection');
      },
      cancel() { drag.marq = null; P.markDirty(); }
    };
  }
  handlers.marquee = marqueeHandler(false);
  handlers.ellipsem = marqueeHandler(true);
  function drawMarqueeOverlay(g) {
    const d = drag.marq; if (!d) return;
    g.save();
    g.strokeStyle = '#fff'; g.lineWidth = 1 / P.View.zoom;
    g.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
    if (drag.marq && drag.marq.ell) { }
    g.strokeRect(d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0);
    g.restore();
  }
  function drawMarqueeOverlayE(g) {
    const d = drag.marq; if (!d) return;
    g.save();
    g.strokeStyle = '#fff'; g.lineWidth = 1 / P.View.zoom;
    g.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
    g.beginPath();
    g.ellipse((d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2, Math.abs(d.x1 - d.x0) / 2, Math.abs(d.y1 - d.y0) / 2, 0, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  /* -- lasso -- */
  handlers.lasso = {
    down(pt) { drag.lasso = { pts: [{ x: pt.x, y: pt.y }] }; },
    move(pt) {
      const d = drag.lasso; if (!d) return;
      const last = d.pts[d.pts.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) > 2 / P.View.zoom) d.pts.push({ x: pt.x, y: pt.y });
      P.markDirty();
    },
    up() {
      const d = drag.lasso; drag.lasso = null; if (!d || d.pts.length < 3) return;
      Sel.setPoly(d.pts, true, Sel.mode, ts('lasso').feather || 0);
      History.push('Lasso Selection');
    },
    cancel() { drag.lasso = null; P.markDirty(); }
  };
  function drawLassoOverlay(g) {
    const d = drag.lasso; if (!d || d.pts.length < 2) return;
    g.save();
    g.strokeStyle = '#fff'; g.lineWidth = 1 / P.View.zoom;
    g.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
    g.beginPath();
    g.moveTo(d.pts[0].x, d.pts[0].y);
    d.pts.forEach(p => g.lineTo(p.x, p.y));
    g.stroke();
    g.restore();
  }

  /* -- polygonal lasso -- */
  let polyPts = null;
  handlers.polylasso = {
    down(pt) {
      if (!polyPts) { polyPts = [{ x: pt.x, y: pt.y }]; Bus.emit('hint', 'Polygonal Lasso · click to add points · Enter/click first point to close · Esc cancel'); }
      else {
        const first = polyPts[0];
        if (polyPts.length > 2 && Math.hypot(pt.x - first.x, pt.y - first.y) < 8 / P.View.zoom) { closePoly(); return; }
        polyPts.push({ x: pt.x, y: pt.y });
      }
      P.markDirty();
    },
    move(pt) { if (polyPts) { drag.polyHover = pt; P.markDirty(); } },
    up() { },
    cancel() { polyPts = null; drag.polyHover = null; P.markDirty(); },
    dblclick() { closePoly(); },
    key(e) {
      if (!polyPts) return false;
      if (e.key === 'Enter') { closePoly(); return true; }
      if (e.key === 'Escape') { polyPts = null; P.markDirty(); Bus.emit('hint', ''); return true; }
      if (e.key === 'Backspace') { polyPts.pop(); if (!polyPts.length) polyPts = null; P.markDirty(); return true; }
      return false;
    }
  };
  function closePoly() {
    if (polyPts && polyPts.length >= 3) {
      Sel.setPoly(polyPts, true, Sel.mode, ts('polylasso').feather || 0);
      History.push('Polygonal Selection');
    }
    polyPts = null; drag.polyHover = null;
    Bus.emit('hint', '');
    P.markDirty();
  }
  function drawPolyOverlay(g) {
    if (!polyPts) return;
    g.save();
    g.strokeStyle = '#fff'; g.lineWidth = 1 / P.View.zoom;
    g.setLineDash([5 / P.View.zoom, 4 / P.View.zoom]);
    g.beginPath();
    g.moveTo(polyPts[0].x, polyPts[0].y);
    polyPts.forEach(p => g.lineTo(p.x, p.y));
    if (drag.polyHover) g.lineTo(drag.polyHover.x, drag.polyHover.y);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#4da3ff';
    polyPts.forEach(p => { g.beginPath(); g.arc(p.x, p.y, 3 / P.View.zoom, 0, Math.PI * 2); g.fill(); });
    g.restore();
  }

  /* -- quick selection -- */
  handlers.quick = {
    down(pt) {
      const s = ts('quick');
      const l = P.activeLayer(); if (!l) return;
      P.rasterize(l);
      drag.quick = { l, tol: s.tol ?? 45, size: s.size ?? 46 };
      quickDab(pt.x, pt.y);
    },
    move(pt) { if (drag.quick) quickDab(pt.x, pt.y); },
    up() { if (drag.quick) { drag.quick = null; History.push('Quick Selection'); } },
    cancel() { drag.quick = null; }
  };
  function quickDab(x, y) {
    const d = drag.quick, l = d.l;
    const r = d.size / 2;
    const lx = Math.floor(x - r - l.x), ly = Math.floor(y - r - l.y);
    const w = Math.ceil(d.size), h = Math.ceil(d.size);
    const sx = Math.max(0, lx), sy = Math.max(0, ly);
    const sw = Math.min(l.canvas.width - sx, w + (sx - lx)), sh = Math.min(l.canvas.height - sy, h + (sy - ly));
    if (sw <= 0 || sh <= 0) return;
    const img = P.ctx2d(l.canvas).getImageData(sx, sy, sw, sh);
    const cx = Math.floor(x - l.x) - sx, cy = Math.floor(y - l.y) - sy;
    if (cx < 0 || cy < 0 || cx >= sw || cy >= sh) return;
    const region = magicRegion({ data: img.data, w: sw, h: sh }, cx, cy, d.tol, true);
    /* circular brush mask */
    const bc = P.makeCanvas(sw, sh), bg = P.ctx2d(bc);
    bg.putImageData(region, 0, 0);
    bg.globalCompositeOperation = 'destination-in';
    bg.beginPath(); bg.arc(cx, cy, r, 0, Math.PI * 2); bg.fill();
    bg.globalCompositeOperation = 'source-over';
    const dm = P.makeCanvas(P.Doc.width, P.Doc.height);
    P.ctx2d(dm).drawImage(bc, sx + l.x, sy + l.y);
    Sel.applyMaskCanvas(dm, 'add');
  }
  function drawQuickCursor(g, dpr, vw, vh) { drawBrushRing(g, dpr, vw, vh, ts('quick').size); }

  /* -- crop -- */
  handlers.crop = {
    down(pt) {
      if (drag.crop && drag.crop.handle) { return; } /* handled in move via hit */
      drag.crop = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y, fixed: false, handle: null };
      if (cropState.active) {
        /* check handle grab */
        const hs = cropHit(pt);
        if (hs) { drag.crop = { handle: hs, ...cropState.rect && {} }; drag.cropStart = { ...cropState.rect }; return; }
        /* if inside rect → move rect */
        if (pt.x > cropState.rect.x && pt.x < cropState.rect.x + cropState.rect.w &&
          pt.y > cropState.rect.y && pt.y < cropState.rect.y + cropState.rect.h) {
          drag.crop = { handle: 'move', x0: pt.x, y0: pt.y };
          drag.cropStart = { ...cropState.rect };
          return;
        }
        /* outside → start new rect */
      }
      drag.crop = { handle: null, x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
      cropState.active = true;
      cropState.rect = null;
    },
    move(pt, e) {
      const d = drag.crop; if (!d) return;
      if (d.handle) {
        const r = { ...drag.cropStart };
        const asp = cropAspect();
        let x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
        if (d.handle.includes('n')) y0 = pt.y;
        if (d.handle.includes('s')) y1 = pt.y;
        if (d.handle.includes('w')) x0 = pt.x;
        if (d.handle.includes('e')) x1 = pt.x;
        if (d.handle === 'move') { cropState.rect = { x: r.x + (pt.x - d.x0), y: r.y + (pt.y - d.y0), w: r.w, h: r.h }; P.markDirty(); return; }
        let w = x1 - x0, h = y1 - y0;
        if (asp && asp !== 'free') {
          const [aw, ah] = asp === '1:1' ? [1, 1] : asp === '16:9' ? [16, 9] : asp === '4:3' ? [4, 3] : asp === '3:2' ? [3, 2] : asp === '9:16' ? [9, 16] : [0, 0];
          if (aw) { if (Math.abs(w / aw) > Math.abs(h / ah)) h = w * ah / aw; else w = h * aw / ah; }
        }
        cropState.rect = { x: d.handle.includes('w') ? x1 - w : x0, y: d.handle.includes('n') ? y1 - h : y0, w: Math.abs(w), h: Math.abs(h) };
        P.markDirty(); return;
      }
      let x1 = pt.x, y1 = pt.y;
      if ((e && e.shiftKey || cropAspect() !== 'free') && cropAspect() !== 'free') {
        const [aw, ah] = cropAspect().split(':').map(Number);
        const w = x1 - d.x0; y1 = d.y0 + w * ah / aw;
      }
      d.x1 = x1; d.y1 = y1;
      cropState.rect = normRect(d);
      P.markDirty();
    },
    up() {
      const d = drag.crop; drag.crop = null;
      if (d && !d.handle && cropState.rect) {
        cropState.rect = normRect(d);
        Bus.emit('props'); P.markDirty();
      }
    },
    cancel() { drag.crop = null; cropState.active = false; cropState.rect = null; Bus.emit('hint', ''); P.markDirty(); },
    dblclick() { applyCrop(); },
    key(e) {
      if (!cropState.active) return false;
      if (e.key === 'Enter') { applyCrop(); return true; }
      if (e.key === 'Escape') { handlers.crop.cancel(); return true; }
      return false;
    }
  };
  const cropState = { active: false, rect: null, aspect: 'free' };
  function cropAspect() { const a = (ts('crop').aspect || 'Free'); if (a === 'Free') return cropState.aspect || 'free'; if (a === 'Original') return P.Doc ? `${P.Doc.width}:${P.Doc.height}` : 'free'; return a; }
  function normRect(d) {
    return { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) };
  }
  function cropHit(pt) {
    const r = cropState.rect; if (!r) return null;
    const tol = 9 / P.View.zoom;
    const xs = [r.x, r.x + r.w / 2, r.x + r.w], ys = [r.y, r.y + r.h / 2, r.y + r.h];
    const names = [['nw', 'n', 'ne'], ['w', '', 'e'], ['sw', 's', 'se']];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (!names[i][j]) continue;
      if (Math.abs(pt.x - xs[j]) <= tol && Math.abs(pt.y - ys[i]) <= tol) return names[i][j];
    }
    return null;
  }
  function applyCrop() {
    const r = cropState.rect;
    if (!r || r.w < 4 || r.h < 4) { handlers.crop.cancel(); return; }
    P.cropDocument(r.x, r.y, r.w, r.h);
    cropState.active = false; cropState.rect = null;
    Bus.emit('hint', ''); Bus.emit('props');
  }
  function drawCropOverlay(g) {
    if (!cropState.active || !cropState.rect) return;
    const r = cropState.rect, D = P.Doc, z = P.View.zoom;
    g.save();
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.beginPath();
    g.rect(0, 0, D.width, D.height);
    g.rect(r.x, r.y, r.w, r.h);
    g.fill('evenodd');
    g.strokeStyle = '#fff'; g.lineWidth = 1.4 / z;
    g.strokeRect(r.x, r.y, r.w, r.h);
    /* thirds */
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1 / z;
    g.beginPath();
    for (let i = 1; i < 3; i++) {
      g.moveTo(r.x + r.w * i / 3, r.y); g.lineTo(r.x + r.w * i / 3, r.y + r.h);
      g.moveTo(r.x, r.y + r.h * i / 3); g.lineTo(r.x + r.w, r.y + r.h * i / 3);
    }
    g.stroke();
    /* handles */
    const hs = 9 / z;
    g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 1 / z;
    const xs = [r.x, r.x + r.w / 2, r.x + r.w], ys = [r.y, r.y + r.h / 2, r.y + r.h];
    [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]].forEach(([j, i]) => {
      g.fillRect(xs[j] - hs / 2, ys[i] - hs / 2, hs, hs);
      g.strokeRect(xs[j] - hs / 2, ys[i] - hs / 2, hs, hs);
    });
    g.restore();
    Bus.emit('hint', `Crop ${Math.round(r.w)} × ${Math.round(r.h)} · Enter to apply · Esc to cancel`);
  }

  /* -- brush family -- */
  function paintHandler(kind) {
    return {
      down(pt, e) {
        const l = P.activeLayer();
        if (!l) return;
        if (l.locked) { Bus.emit('toast', 'Layer is locked', 'err'); return; }
        /* alt = sample colour for brush */
        if (e.altKey && kind !== 'eraser') {
          const c = kind === 'clone' || kind === 'heal' ? null : P.pickColorAt(pt.x, pt.y);
          if (c) { setFg(c); Bus.emit('toast', `Sampled ${c}`); return; }
        }
        if (kind === 'clone' || kind === 'heal') {
          const l2 = P.activeLayer();
          P.rasterize(l2);
          if (!cloneSrc.has(l2.id)) {
            if (e.altKey || !drag.cloneInit) {
              cloneSrc.set(l2.id, { x: pt.x - l2.x, y: pt.y - l2.y });
              Bus.emit('hint', 'Clone source set — paint to clone');
              return;
            }
          } else if (e.altKey) {
            cloneSrc.set(l2.id, { x: pt.x - l2.x, y: pt.y - l2.y });
            Bus.emit('hint', 'Clone source updated');
            return;
          }
          if (!cloneSrc.has(l2.id)) { Bus.emit('hint', 'Alt-click to set the clone source first'); return; }
          const src = cloneSrc.get(l2.id);
          beginStroke(l2, { id: kind });
          stroke.srcOffset = { x: src.x - pt.x, y: src.y - pt.y };
        } else {
          P.rasterize(l);
          beginStroke(l, { id: kind });
        }
        paintTo(pt.x, pt.y, true);
      },
      move(pt) { if (stroke) paintTo(pt.x, pt.y, false); },
      up() { endStroke(); },
      cancel() { endStroke(true); }
    };
  }
  const cloneSrc = new Map();
  let curPressure = 1;
  function paintTo(x, y, first) {
    if (!stroke) return;
    const s = ts(stroke.opts.id);
    const size = Math.max(1, s.size ?? 46);
    const hard = (s.hardness ?? 85) / 100;
    const flow = (s.flow ?? 100) / 100;
    const id = stroke.opts.id;
    if (first) {
      stroke.pts = [{ x, y }];
      stampOne(x, y);
      stroke.last = { x, y };
      P.requestRender(); /* the live stroke is an overlay — the composite is untouched until commit */
      return;
    }
    const last = stroke.last;
    if (!last) return;
    /* smoothing (0–95% from tool settings) */
    const sm = Math.min(.7, ((s.smooth ?? 60) / 100) * .62);
    const sx = last.x + (x - last.x) * (1 - sm), sy = last.y + (y - last.y) * (1 - sm);
    let spacing = Math.max(1, size * ((s.spacing ?? 12) / 100));
    if ((s.btype || 'Round') === 'Airbrush') spacing = Math.max(.5, spacing * .35);
    stroke.dir = Math.atan2(y - last.y, x - last.x); stroke.len = (stroke.len || 0) + Math.hypot(x - last.x, y - last.y);
    const dist = Math.hypot(x - last.x, y - last.y);
    const n = Math.max(1, Math.ceil(dist / spacing));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      stampOne(last.x + (x - last.x) * t, last.y + (y - last.y) * t);
    }
    stroke.last = { x, y };
    P.requestRender();
  }
  function stampOne(x, y) {
    const st = stroke; if (!st) return;
    const s = ts(st.opts.id);
    const pr = curPressure < 1 ? curPressure : 1;
    const jit = (amt) => 1 - Math.random() * Math.max(0, Math.min(1, amt / 100));
    let size = Math.max(1, (s.size ?? 46) * ((s.pressureSize !== false && pr < 1) ? (.25 + .75 * pr) : 1) * jit(s.sizeJitter || 0));
    const hard = Math.min(1, Math.max(0, (s.hardness ?? 85) / 100));
    let flow = ((s.flow ?? 100) / 100) * ((s.pressureOpacity && pr < 1) ? (.15 + .85 * pr) : 1) * jit(s.opacityJitter || 0);
    const angJ = (s.angleJitter || 0) ? (Math.random() * 2 - 1) * s.angleJitter : 0;
    if ((s.btype || 'Round') === 'Art') { const L = st.len || 0; size *= Math.min(1, .25 + .75 * L / Math.max(1, size * 2.5)); } /* art brush: tapered start */
    const id = st.opts.id;
    const g = st.bg;
    if (id === 'eraser') {
      /* stamp alpha into buffer (used as destination-out mask) */
      const r = size / 2;
      g.globalAlpha = flow;
      const grd = g.createRadialGradient(x, y, r * Math.min(hard, .98), x, y, r);
      grd.addColorStop(0, 'rgba(0,0,0,1)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      return;
    }
    if (id === 'clone' || id === 'heal') { stampClone(st, x, y); return; }
    if (id === 'blur') { stampBlur(st, x, y); return; }
    if (id === 'sharpen') { stampSharpen(st, x, y); return; }
    if (id === 'smudge') { stampSmudge(st, x, y); return; }
    /* brush & pencil */
    const color = hexA(Colors.fg, 1);
    const bt = s.btype || 'Round';
    const angle = (bt === 'Bristle' || bt === 'Art' || bt === 'Pattern') ? ((st.dir || 0) * 180 / Math.PI + angJ) : ((s.angle ?? 45) + angJ);
    if (id === 'pencil') { stamp(g, x, y, Math.max(1, size), 1, color, flow, bt, angle); return; }
    stamp(g, x, y, size, hard, color, flow, bt, angle);
  }
  handlers.brush = paintHandler('brush');
  handlers.pencil = paintHandler('pencil');
  handlers.eraser = paintHandler('eraser');
  handlers.clone = paintHandler('clone');
  handlers.heal = paintHandler('heal');
  handlers.blur = paintHandler('blur');
  handlers.sharpen = paintHandler('sharpen');
  handlers.smudge = paintHandler('smudge');

  /* -- bucket -- */
  handlers.bucket = {
    down(pt, e) {
      const s = ts('bucket');
      const l = P.activeLayer(); if (!l || l.locked) return;
      const color = s.useBg ? Colors.bg : Colors.fg;
      P.floodFill(l, pt.x, pt.y, color, s.tol ?? 40, s.contig !== false);
    }, move() { }, up() { }, cancel() { }
  };

  /* -- gradient -- */
  handlers.gradient = {
    down(pt) { drag.grad = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
    move(pt) { if (drag.grad) { drag.grad.x1 = pt.x; drag.grad.y1 = pt.y; P.markDirty(); } },
    up() {
      const d = drag.grad; drag.grad = null; if (!d) return;
      const s = ts('gradient');
      const c0 = s.reverse ? Colors.bg : Colors.fg, c1 = s.reverse ? Colors.fg : Colors.bg;
      P.drawGradient(P.activeLayer(), d.x0, d.y0, d.x1, d.y1, { type: s.type === 'Radial' ? 'radial' : 'linear', c0, c1 });
    },
    cancel() { drag.grad = null; P.markDirty(); }
  };
  function drawGradOverlay(g) {
    const d = drag.grad; if (!d) return;
    g.save();
    g.strokeStyle = '#fff'; g.lineWidth = 1.5 / P.View.zoom;
    g.beginPath(); g.moveTo(d.x0, d.y0); g.lineTo(d.x1, d.y1); g.stroke();
    [[d.x0, d.y0], [d.x1, d.y1]].forEach(([x, y]) => {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 4 / P.View.zoom, 0, Math.PI * 2); g.fill();
    });
    g.restore();
  }

  /* -- shapes -- */
  handlers.rect = shapeHandler('rect');
  handlers.roundrect = shapeHandler('roundrect');
  handlers.ellipse = shapeHandler('ellipse');
  handlers.line = shapeHandler('line');
  handlers.polygon = shapeHandler('polygon');
  handlers.star = shapeHandler('star');
  handlers.custom = shapeHandler('custom');
  function shapeHandler(kind) {
    return {
      down(pt, e) {
        drag.shape = { kind, x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y, shift: e.shiftKey, alt: e.altKey };
      },
      move(pt, e) {
        const d = drag.shape; if (!d) return;
        d.x1 = pt.x; d.y1 = pt.y; d.shift = e.shiftKey; d.alt = e.altKey;
        P.markDirty();
      },
      up() {
        const d = drag.shape; drag.shape = null; if (!d) return;
        const sh = buildShape(d);
        if (!sh) return;
        const l = P.createLayer({ type: 'vector', name: shapeName(kind), shape: sh });
        P.Doc.layers.push(l);
        P.Doc.active = P.Doc.layers.length - 1;
        History.pushFull('Add Shape');
        Bus.emit('layers'); P.markDirty();
      },
      cancel() { drag.shape = null; P.markDirty(); },
      dblclick() { }
    };
  }
  function shapeName(k) {
    return { rect: 'Rectangle', roundrect: 'Rounded Rectangle', ellipse: 'Ellipse', line: 'Line', polygon: 'Polygon', star: 'Star', custom: 'Custom Shape', flare: 'Flare' }[k] || 'Shape';
  }
  function buildShape(d) {
    const s = ts(d.kind);
    let fill;
    if (s.fillMode === 'None') fill = 'none';
    else if (s.fillMode === 'Gradient') fill = (s.fillGrad && typeof s.fillGrad === 'object') ? JSON.parse(JSON.stringify(s.fillGrad)) : (window.VEC ? window.VEC.defaultGradient(Colors.fg, Colors.bg) : Colors.fg);
    else if (s.fillMode === 'Pattern') fill = { type: 'pattern', preset: s.patternPreset || 'checker', color: Colors.fg, color2: Colors.bg };
    else fill = s.fill || Colors.fg;
    const stroke = s.strokeMode === 'Colour' ? (s.stroke || Colors.bg) : 'none';
    const sw = s.sw ?? 4;
    let x0 = d.x0, y0 = d.y0, x1 = d.x1, y1 = d.y1;
    if (d.shift) {
      const w = x1 - x0, h = y1 - y0;
      const m = Math.max(Math.abs(w), Math.abs(h));
      x1 = x0 + Math.sign(w || 1) * m; y1 = y0 + Math.sign(h || 1) * m;
    }
    if (d.alt) { const cx = x0, cy = y0; x0 = cx - (x1 - cx); y0 = cy - (y1 - cy); }
    const base = { fill, stroke, strokeWidth: sw, closed: true };
    switch (d.kind) {
      case 'rect':
      case 'roundrect':
        return { ...base, kind: 'rect', x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0), r: s.radius || (d.kind === 'roundrect' ? 24 : 0) };
      case 'ellipse':
        return { ...base, kind: 'ellipse', cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: Math.abs(x1 - x0) / 2, ry: Math.abs(y1 - y0) / 2 };
      case 'line':
        return { fill: 'none', stroke: stroke === 'none' ? (s.stroke || Colors.fg) : stroke, strokeWidth: sw, kind: 'line', x1: d.x0, y1: d.y0, x2: d.x1, y2: d.y1, closed: false };
      case 'polygon': {
        const r = Math.hypot(x1 - x0, y1 - y0);
        return { ...base, kind: 'polygon', cx: x0, cy: y0, r, sides: s.sides || 6, rot: 0 };
      }
      case 'star': {
        const r = Math.hypot(x1 - x0, y1 - y0);
        return { ...base, kind: 'star', cx: x0, cy: y0, r1: r, r2: r * (s.inner ?? 45) / 100, points: s.points || 5, rot: 0 };
      }
      case 'custom': {
        const x = Math.min(x0, x1), y = Math.min(y0, y1);
        return { ...base, kind: 'custom', name: s.shapeName || 'heart', x, y, w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      }
    }
    return null;
  }
  function drawShapeOverlay(g) {
    const d = drag.shape; if (!d) return;
    const sh = buildShape(d); if (!sh) return;
    g.save(); g.globalAlpha = .8;
    P.drawShape(g, sh);
    g.restore();
  }

  /* -- pen / freehand / curve -- */
  let penPts = null, penClosed = false;
  handlers.pen = {
    down(pt, e) {
      const tol = 9 / P.View.zoom;
      if (!penPts) { penPts = []; penClosed = false; Bus.emit('hint', 'Pen · click to add points · drag for curves · Enter commits · Esc cancels'); }
      if (penPts.length > 2 && Math.hypot(pt.x - penPts[0].x, pt.y - penPts[0].y) < tol) {
        penClosed = true; commitPen(); return;
      }
      const a = { x: pt.x, y: pt.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: false };
      penPts.push(a);
      drag.pen = { i: penPts.length - 1, start: { x: pt.x, y: pt.y }, moved: false };
    },
    move(pt, e) {
      if (drag.pen) {
        const dx = pt.x - drag.pen.start.x, dy = pt.y - drag.pen.start.y;
        if (Math.hypot(dx, dy) > 3 / P.View.zoom) {
          drag.pen.moved = true;
          const a = penPts[drag.pen.i];
          a.ox = dx; a.oy = dy; a.ix = -dx; a.iy = -dy; a.smooth = true;
        }
      }
      drag.penHover = pt;
      P.markDirty();
    },
    up() { drag.pen = null; P.markDirty(); },
    dblclick() { if (penPts && penPts.length >= 2) commitPen(); },
    key(e) {
      if (!penPts) return false;
      if (e.key === 'Enter') { commitPen(); return true; }
      if (e.key === 'Escape') { penPts = null; Bus.emit('hint', ''); P.markDirty(); return true; }
      if (e.key === 'Backspace') { penPts.pop(); if (!penPts.length) penPts = null; P.markDirty(); return true; }
      return false;
    },
    cancel() { penPts = null; drag.pen = null; Bus.emit('hint', ''); P.markDirty(); }
  };
  function commitPen() {
    if (!penPts || penPts.length < 2) { penPts = null; return; }
    const s = ts('pen');
    const sh = {
      kind: 'path', anchors: JSON.parse(JSON.stringify(penPts)), closed: penClosed,
      fill: s.fillMode === 'None' ? 'none' : (s.fill || Colors.fg),
      stroke: s.strokeMode === 'None' ? 'none' : (s.stroke || Colors.fg),
      strokeWidth: s.sw ?? 4
    };
    const l = P.createLayer({ type: 'vector', name: 'Path', shape: sh });
    P.Doc.layers.push(l); P.Doc.active = P.Doc.layers.length - 1;
    penPts = null; penClosed = false;
    History.pushFull('Add Path');
    Bus.emit('hint', ''); Bus.emit('layers'); P.markDirty();
  }
  function drawPenOverlay(g) {
    if (!penPts || !penPts.length) return;
    const z = P.View.zoom;
    g.save();
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1.4 / z;
    g.beginPath();
    g.moveTo(penPts[0].x, penPts[0].y);
    for (let i = 1; i < penPts.length; i++) bezierSeg(g, penPts[i - 1], penPts[i]);
    if (drag.penHover) {
      const last = penPts[penPts.length - 1];
      g.lineTo(drag.penHover.x, drag.penHover.y);
    }
    g.stroke();
    penPts.forEach((a, i) => {
      if (a.ox || a.oy) {
        g.strokeStyle = 'rgba(120,180,255,.8)'; g.lineWidth = 1 / z;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x + a.ox, a.y + a.oy); g.stroke();
        g.fillStyle = '#8cc2ff'; g.fillRect(a.x + a.ox - 3 / z, a.y + a.oy - 3 / z, 6 / z, 6 / z);
      }
      g.fillStyle = i === 0 ? '#ffd666' : '#fff'; g.strokeStyle = '#1473e6'; g.lineWidth = 1.4 / z;
      g.beginPath(); g.arc(a.x, a.y, 4 / z, 0, Math.PI * 2); g.fill(); g.stroke();
    });
    g.restore();
  }

  handlers.freehand = {
    down(pt) { drag.free = { pts: [{ x: pt.x, y: pt.y }] }; },
    move(pt) {
      const d = drag.free; if (!d) return;
      const last = d.pts[d.pts.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) > 2 / P.View.zoom) d.pts.push({ x: pt.x, y: pt.y });
      P.markDirty();
    },
    up() {
      const d = drag.free; drag.free = null;
      if (!d || d.pts.length < 4) return;
      const s = ts('freehand');
      const pts = simplify(d.pts, 1 + (100 - (s.tol ?? 60)) / 12);
      const sh = {
        kind: 'path', anchors: pts.map(p => ({ x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0, smooth: true })),
        closed: false,
        fill: 'none',
        stroke: s.strokeMode === 'None' ? 'none' : (s.stroke || Colors.fg),
        strokeWidth: s.sw ?? 4
      };
      const l = P.createLayer({ type: 'vector', name: 'Free Path', shape: sh });
      P.Doc.layers.push(l); P.Doc.active = P.Doc.layers.length - 1;
      History.pushFull('Freehand Path');
      Bus.emit('layers'); P.markDirty();
    },
    cancel() { drag.free = null; P.markDirty(); }
  };
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i], prev = out[out.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) >= tol) out.push(p);
    }
    out.push(pts[pts.length - 1]);
    /* smooth via quadratics */
    if (out.length < 3) return out;
    const res = [out[0]];
    for (let i = 1; i < out.length - 1; i++) {
      const mx = (out[i].x + out[i + 1].x) / 2, my = (out[i].y + out[i + 1].y) / 2;
      res.push({ x: out[i].x, y: out[i].y, _m: { x: mx, y: my } });
    }
    res.push(out[out.length - 1]);
    return res.map(p => ({ x: p.x, y: p.y }));
  }
  function drawFreeOverlay(g) {
    const d = drag.free; if (!d || d.pts.length < 2) return;
    g.save();
    g.strokeStyle = Colors.fg; g.lineWidth = (ts('freehand').sw || 4);
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath(); g.moveTo(d.pts[0].x, d.pts[0].y);
    d.pts.forEach(p => g.lineTo(p.x, p.y));
    g.stroke(); g.restore();
  }

  handlers.curve = {
    down(pt) { drag.curve = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }; },
    move(pt) { if (drag.curve) { drag.curve.x1 = pt.x; drag.curve.y1 = pt.y; P.markDirty(); } },
    up() {
      const d = drag.curve; drag.curve = null; if (!d) return;
      if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) < 6) return;
      const s = ts('curve');
      const amt = (s.curveAmt ?? 45) / 100;
      const mx = (d.x0 + d.x1) / 2, my = (d.y0 + d.y1) / 2;
      const dx = d.x1 - d.x0, dy = d.y1 - d.y0;
      const cx = mx - dy * amt, cy = my + dx * amt;
      const sh = {
        kind: 'path', closed: false,
        anchors: [
          { x: d.x0, y: d.y0, ix: 0, iy: 0, ox: cx - d.x0, oy: cy - d.y0, smooth: true },
          { x: d.x1, y: d.y1, ix: cx - d.x1, iy: cy - d.y1, ox: 0, oy: 0, smooth: true }
        ],
        fill: 'none',
        stroke: s.strokeMode === 'None' ? (s.stroke || Colors.fg) : (s.stroke || Colors.fg),
        strokeWidth: s.sw ?? 4
      };
      const l = P.createLayer({ type: 'vector', name: 'Curve', shape: sh });
      P.Doc.layers.push(l); P.Doc.active = P.Doc.layers.length - 1;
      History.pushFull('Curved Line');
      Bus.emit('layers'); P.markDirty();
    },
    cancel() { drag.curve = null; P.markDirty(); }
  };
  function drawCurveOverlay(g) {
    const d = drag.curve; if (!d) return;
    const s = ts('curve');
    const amt = (s.curveAmt ?? 45) / 100;
    const mx = (d.x0 + d.x1) / 2, my = (d.y0 + d.y1) / 2;
    const dx = d.x1 - d.x0, dy = d.y1 - d.y0;
    const cx = mx - dy * amt, cy = my + dx * amt;
    g.save();
    g.strokeStyle = Colors.fg; g.lineWidth = Math.max(1, s.sw || 4);
    g.beginPath(); g.moveTo(d.x0, d.y0); g.quadraticCurveTo(cx, cy, d.x1, d.y1); g.stroke();
    g.restore();
  }

  /* -- text -- */
  let editingText = null;
  handlers.text = {
    down(pt) {
      const hit = pickLayerAt(pt.x, pt.y);
      if (hit && hit.type === 'text') { P.Doc.active = P.layerIndex(hit.id); editingText = hit; Bus.emit('layers'); Bus.emit('props'); Bus.emit('toast', 'Editing text — change it in Properties'); return; }
      const s = ts('text');
      const t = textFromProps(s, pt);
      const l = P.createLayer({ type: 'text', name: (s.content || 'Text').slice(0, 18), text: t });
      P.Doc.layers.push(l); P.Doc.active = P.Doc.layers.length - 1;
      editingText = l;
      History.pushFull('Add Text');
      Bus.emit('layers'); Bus.emit('props'); P.markDirty();
      setTimeout(() => Bus.emit('focus-text'), 30);
    }, move() { }, up() { }, cancel() { }
  };
  function textFromProps(s, pt) {
    const style = s.style || 'Regular';
    return {
      content: s.content ?? 'Your Text',
      x: pt ? pt.x : P.Doc.width / 2,
      y: pt ? pt.y : P.Doc.height / 2,
      font: s.font || 'Arial',
      size: s.size ?? 96,
      bold: style.includes('Bold'),
      italic: style.includes('Italic'),
      align: (s.align || 'Center').toLowerCase(),
      color: s.color || '#ffffff',
      weight: s.weight && s.weight !== 'Auto' ? +s.weight : null,
      underline: !!s.underline,
      charSpacing: s.charSpacing || 0,
      lh: (s.lh ?? 100) / 100,
      outline: { w: s.outlineW || 0, color: s.outlineC || '#000000' },
      shadow: { x: s.shadowX ?? 8, y: s.shadowY ?? 8, blur: s.shadowB ?? 14, color: s.shadowC || '#000000' },
      curved: { enabled: !!s.curved, radius: s.curveR ?? 320, flip: !!s.curveFlip }
    };
  }
  function syncEditText() {
    const l = P.activeLayer();
    if (!l || l.type !== 'text') return;
    const TEXT_FAMILY = ['text', 'areatype', 'typepath', 'vertical', 'varea'];
    const tid = TEXT_FAMILY.includes(active) ? active : 'text';
    const s = ts(tid);
    const t = textFromProps(s, null);
    /* keep position & layout modes */
    t.x = l.text.x; t.y = l.text.y;
    if (l.text.vertical || tid === 'vertical' || tid === 'varea') t.vertical = true;
    if (l.text.vh) t.vh = l.text.vh;
    if (l.text.width) t.width = l.text.width;
    if (l.text.curved && l.text.curved.mode === 'path' && l.text.curved.anchors && s.curved) {
      t.curved = Object.assign({}, l.text.curved, { enabled: true });
    }
    l.text = t;
    l._vdirty = true; l._pix = true;
    l.name = (s.content || 'Text').split('\n')[0].slice(0, 18) || 'Text';
    P.markDirty(); Bus.emit('layers');
  }

  /* -- eyedropper -- */
  handlers.eyedropper = {
    down(pt, e) {
      const s = ts('eyedropper');
      let c;
      if (s.src === 'Current Layer') {
        const l = P.activeLayer();
        const v = l && P.sampleLayerAt(l, pt.x, pt.y);
        if (v && v.a > 0) c = P.rgbToHex(v.r, v.g, v.b);
      } else c = P.pickColorAt(pt.x, pt.y);
      if (c) { if (e.altKey) setBg(c); else setFg(c); }
    }, move() { }, up() { }, cancel() { }
  };
  function setFg(c) { P.Colors.fg = P.normalizeHex(c); pushRecentColor(P.Colors.fg); saveColorsLocal(); Bus.emit('colors'); }
  function setBg(c) { P.Colors.bg = P.normalizeHex(c); pushRecentColor(P.Colors.bg); saveColorsLocal(); Bus.emit('colors'); }
  function pushRecentColor(c) {
    const i = P.Colors.recent.indexOf(c); if (i >= 0) P.Colors.recent.splice(i, 1);
    P.Colors.recent.unshift(c); P.Colors.recent = P.Colors.recent.slice(0, 16);
  }
  function saveColorsLocal() { try { localStorage.setItem('pas.colors', JSON.stringify(P.Colors)); } catch (e) { } }

  /* -- hand / zoom -- */
  handlers.hand = {
    down(pt) { drag.hand = { x: pt.sx, y: pt.sy, px: P.View.panX, py: P.View.panY }; document.getElementById('stage')?.classList.add('panning'); },
    move(pt, e, ev) {
      const d = drag.hand; if (!d) return;
      P.View.panX = d.px + (pt.sx - d.x);
      P.View.panY = d.py + (pt.sy - d.y);
      Bus.emit('view'); P.markDirty();
    },
    up() { drag.hand = null; document.getElementById('stage')?.classList.remove('panning'); },
    cancel() { drag.hand = null; document.getElementById('stage')?.classList.remove('panning'); }
  };
  handlers.zoom = {
    down(pt, e) {
      const z = P.View.zoom * (e.altKey || e.shiftKey ? 1 / 1.6 : 1.6);
      P.setZoom(z, pt.sx, pt.sy);
    }, move() { }, up() { }, cancel() { }
  };

  /* ---------------- overlay dispatcher ---------------- */
  function drawOverlay(g) {
    drawStrokePreview(g);
    switch (active) {
      case 'direct': drawDirectOverlay(g); break;
      case 'object': drawObjOverlay(g); break;
      case 'lasso': drawLassoOverlay(g); break;
      case 'polylasso': drawPolyOverlay(g); break;
      case 'marquee': drawMarqueeOverlay(g); break;
      case 'ellipsem': drawMarqueeOverlayE(g); break;
      case 'crop': drawCropOverlay(g); break;
      case 'gradient': drawGradOverlay(g); break;
      case 'pen': drawPenOverlay(g); break;
      case 'freehand': drawFreeOverlay(g); break;
      case 'curve': drawCurveOverlay(g); break;
    }
    const hd = handlers[active];
    if (hd && hd.overlay) hd.overlay(g);
    if (drag.shape) drawShapeOverlay(g);
    if (drag.obj && drag.obj.moved) drawObjOverlay(g);
    if (drag.marq && active !== 'marquee' && active !== 'ellipsem') { }
    if (active === 'move' && drag.move && drag.move.sel && drag.move.lift) {
      g.save();
      g.globalAlpha = .85;
      g.drawImage(drag.move.lift, drag.move.dx || 0, drag.move.dy || 0);
      g.restore();
    }
  }
  function drawScreenOverlay(g, dpr, vw, vh) {
    /* brush ring */
    const d = defs[active];
    if (d.cursor && Settings.brushCursor && pointer.over && !pointer.out) {
      const s = ts(active);
      if (s.size) drawBrushRing(g, dpr, vw, vh, s.size);
    }
    if (pointer.over && active === 'eyedropper') {
      const c = P.pickColorAt(...docPt());
      g.save();
      g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.beginPath(); g.arc(pointer.sx, pointer.sy, 8, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath(); g.arc(pointer.sx, pointer.sy, 9.5, 0, Math.PI * 2); g.stroke();
      g.restore();
    }
  }
  function drawBrushRing(g, dpr, vw, vh, size) {
    const r = Math.max(2, size * P.View.zoom / 2);
    g.save();
    g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 2.5;
    g.beginPath(); g.arc(pointer.sx, pointer.sy, r, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(pointer.sx, pointer.sy, r, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
  function docPt() {
    if (!P.Doc) return [0, 0];
    const p = P.screenToDoc(pointer.sx, pointer.sy);
    return [p.x, p.y];
  }

  /* ---------------- pointer pipeline ---------------- */
  const pointers = new Map();
  let pinch = null;

  function bindStage(stage, canvas) {
    const toLocal = e => {
      const r = canvas.getBoundingClientRect();
      return { sx: e.clientX - r.left, sy: e.clientY - r.top };
    };
    const toDoc = (sx, sy) => P.Doc ? P.screenToDoc(sx, sy) : { x: 0, y: 0 };

    canvas.addEventListener('pointerdown', e => {
      if (!P.Doc) return;
      const ae = document.activeElement;
      if (ae && /TEXTAREA|INPUT/.test(ae.tagName) && ae.closest && ae.closest('#props-body') && active !== 'text') ae.blur();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointers */ }
      pointers.set(e.pointerId, toLocal(e));
      if (pointers.size === 2) {
        /* two fingers: object gesture (selection tool on a selected object) or view pinch */
        const hg = handlers[active];
        if (hg && hg.gesture && hg.gesture('start', [...pointers.values()].map(q => ({ ...q, ...toDoc(q.sx, q.sy) })), e)) { pinch = { obj: true }; return; }
        if (stroke) endStroke(true);
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.sx - b.sx, a.sy - b.sy), z: P.View.zoom, cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2, pan: { x: P.View.panX, y: P.View.panY }, mid: { x: (a.sx + b.sx) / 2, y: (a.sy + b.sy) / 2 } };
        cancelActive();
        return;
      }
      if (pointers.size > 1) return;
      if (e.button === 1 || spaceHeld || active === 'hand') {
        handlers.hand.down({ ...toLocal(e), ...toDoc(toLocal(e).sx, toLocal(e).sy) }, e);
        return;
      }
      const L = toLocal(e);
      curPressure = (e.pointerType === 'pen' && P.Settings.pressure !== false) ? Math.max(.05, e.pressure || .5) : 1;
      pointer = { sx: L.sx, sy: L.sy, ...toDoc(L.sx, L.sy), over: true, down: true, pressure: curPressure };
      const h = handlers[active];
      if (h) h.down(pointer, e);
      Bus.emit('status-pos', pointer);
      P.requestRender();
    });

    canvas.addEventListener('pointermove', e => {
      const L = toLocal(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, L);
      if (pinch && pinch.obj && pointers.size >= 2) {
        const hg = handlers[active];
        if (hg && hg.gesture) hg.gesture('move', [...pointers.values()].map(q => ({ ...q, ...toDoc(q.sx, q.sy) })), e);
        P.requestRender();
        return;
      }
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.sx - b.sx, a.sy - b.sy);
        const mid = { x: (a.sx + b.sx) / 2, y: (a.sy + b.sy) / 2 };
        const z = Math.max(.02, Math.min(64, pinch.z * (d / Math.max(1, pinch.d))));
        P.setZoom(z, mid.x, mid.y);
        P.View.panX += mid.x - pinch.mid.x;
        P.View.panY += mid.y - pinch.mid.y;
        pinch.mid = mid;
        Bus.emit('view'); P.markDirty();
        return;
      }
      const D = toDoc(L.sx, L.sy);
      if (pointer.down && e.pointerType === 'pen' && P.Settings.pressure !== false) curPressure = Math.max(.05, e.pressure || curPressure);
      pointer = { sx: L.sx, sy: L.sy, ...D, over: true, down: pointer.down, pressure: curPressure };
      if (spaceHeld || active === 'hand') {
        if (drag.hand) handlers.hand.move(pointer, e, e);
      } else {
        const h = handlers[active];
        if (h && (pointer.down || h.hover)) h.move(pointer, e, e);
      }
      Bus.emit('status-pos', pointer);
      P.requestRender();
      updateCursorRing();
    });

    const finish = e => {
      const L = toLocal(e);
      pointers.delete(e.pointerId);
      if (pinch && pinch.obj && pointers.size < 2) { const hg = handlers[active]; if (hg && hg.gesture) hg.gesture('end', [], e); pinch = null; pointer.down = false; P.requestRender(); return; }
      if (pointers.size < 2) pinch = null;
      const D = toDoc(L.sx, L.sy);
      const pt = { sx: L.sx, sy: L.sy, ...D };
      if (drag.hand) { handlers.hand.up(pt, e); P.requestRender(); return; }
      const h = handlers[active];
      if (h) h.up(pt, e);
      pointer.down = false;
      P.requestRender();
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); pinch = null; cancelActive(); });
    canvas.addEventListener('pointerleave', () => { pointer.over = false; P.requestRender(); });
    canvas.addEventListener('pointerenter', () => { pointer.over = true; });

    canvas.addEventListener('dblclick', e => {
      const h = handlers[active];
      if (h && h.dblclick) { const L = toLocal(e); h.dblclick({ sx: L.sx, sy: L.sy, ...toDoc(L.sx, L.sy) }, e); }
    });

    canvas.addEventListener('wheel', e => {
      if (!P.Doc) return;
      e.preventDefault();
      const L = toLocal(e);
      const factor = Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 16 : 1));
      P.setZoom(P.View.zoom * factor, L.sx, L.sy);
    }, { passive: false });

    /* touch: prevent page scroll */
    canvas.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    canvas.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  }
  function cancelActive() {
    const h = handlers[active];
    if (h && h.cancel) h.cancel();
    if (polyPts) { polyPts = null; }
    if (penPts) { penPts = null; Bus.emit('hint', ''); }
    P.requestRender();
  }
  function updateCursorRing() {
    const stage = document.getElementById('stage');
    if (!stage) return;
    const ring = document.getElementById('cursor-ring');
    const d = defs[active];
    if (d && d.cursor && Settings.brushCursor && pointer.over && P.Doc) {
      const s = ts(active);
      const size = Math.max(4, (s.size || 40) * P.View.zoom);
      ring.style.display = 'block';
      ring.style.left = pointer.sx + 'px';
      ring.style.top = pointer.sy + 'px';
      ring.style.width = size + 'px';
      ring.style.height = size + 'px';
    } else ring.style.display = 'none';
  }

  /* keyboard */
  function handleKey(e) {
    const h = handlers[active];
    const ae = document.activeElement;
    const typing = ae && ae !== document.body && (/INPUT|TEXTAREA|SELECT/.test(ae.tagName) || ae.isContentEditable);
    if (h && h.key && !e.ctrlKey && !e.metaKey && !typing) {
      if (h.key(e)) { e.preventDefault(); return true; }
    }
    return false;
  }

  /* ---------------- build rail ---------------- */
  const RAIL_GROUPS = [
    { id: 'select', name: 'Selection', members: ['move', 'direct', 'object', 'groupselect'] },
    { id: 'region', name: 'Region Select', members: ['magic', 'lasso', 'polylasso', 'quick', 'marquee', 'ellipsem'] },
    { id: 'doc', name: 'Artboard & Slice', members: ['crop', 'artboard', 'slice', 'sliceselect', 'scissors', 'knife'] },
    { id: 'paint', name: 'Brushes', members: ['brush', 'pencil', 'blobbrush', 'eraser', 'smooth', 'patheraser'] },
    { id: 'fill', name: 'Fill & Gradient', members: ['bucket', 'gradient', 'freeformgrad'] },
    { id: 'retouch', name: 'Retouch', members: ['clone', 'heal', 'blur', 'sharpen', 'smudge'] },
    { id: 'liquify', name: 'Liquify', members: ['warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystallize', 'wrinkle'] },
    { id: 'pen', name: 'Pen & Path', members: ['pen', 'addanchor', 'delanchor', 'anchorpoint', 'curvature', 'freehand', 'curve', 'join'] },
    { id: 'shape', name: 'Shapes', members: ['rect', 'roundrect', 'ellipse', 'line', 'polygon', 'star', 'custom', 'flare'] },
    { id: 'gen', name: 'Path Generators', members: ['arc', 'spiral', 'grid', 'polargrid'] },
    { id: 'text', name: 'Type', members: ['text', 'areatype', 'typepath', 'vtypepath', 'vertical', 'varea'] },
    { id: 'xform', name: 'Transform', members: ['freetransform', 'rotate', 'scale', 'reflect', 'shear', 'reshape', 'width'] },
    { id: 'build', name: 'Shape Build', members: ['shapebuilder', 'livepaint', 'liveselect', 'mesh', 'blend'] },
    { id: 'symbol', name: 'Symbols', members: ['symbolsprayer', 'symbolshifter', 'symbolscruncher', 'symbolsizer', 'symbolspinner', 'symbolstainer', 'symbolscreener', 'symbolstyler'] },
    { id: 'graph', name: 'Graphs', members: ['graphcolumn', 'graphbar', 'graphstacked', 'graphstackedbar', 'graphline', 'grapharea', 'graphpie', 'graphscatter', 'graphradar'] },
    { id: 'color', name: 'Colour', members: ['eyedropper', 'measure'] },
    { id: 'persp', name: 'Perspective', members: ['perspective', 'perspectivesel'] },
    { id: 'nav', name: 'Navigate', members: ['hand', 'printtiling'] },
    { id: 'zoomg', name: 'Zoom', members: ['zoom'] }
  ];
  function railCustom() { try { return JSON.parse(localStorage.getItem('pas.railx') || '{}'); } catch (e) { return {}; } }
  function saveRailCustom(c) { try { localStorage.setItem('pas.railx', JSON.stringify(c)); } catch (e) { } }
  function groupMembers(g) {
    const c = railCustom();
    let ids = g.members.filter(id => defs[id]);
    const ord = c.order && c.order[g.id];
    if (ord) {
      const inOrd = ord.filter(id => ids.includes(id));
      ids = inOrd.concat(ids.filter(id => !inOrd.includes(id)));
    }
    if (c.hidden) ids = ids.filter(id => !c.hidden[id]);
    return ids;
  }
  function shortcutLabel(d) {
    if (!P.Settings.shortcuts) return '';
    if (window.Studio && Studio.Keys) return Studio.Keys.labelFor(d);
    return d.skey || d.key || '';
  }
  let flyEl = null;
  function closeFly() { if (flyEl) { flyEl.remove(); flyEl = null; } }
  function openFlyout(btn, g) {
    closeFly();
    const list = groupMembers(g);
    if (!list.length) return;
    const fly = document.createElement('div');
    fly.className = 'flyout';
    fly.setAttribute('role', 'menu');
    list.forEach(id => {
      const d = defs[id];
      const it = document.createElement('button');
      it.type = 'button';
      it.className = 'fly-item' + (id === active ? ' on' : '');
      it.innerHTML = `<svg class="ic"><use href="#${d.icon}"/></svg><span class="fly-name">${d.name}</span><kbd>${shortcutLabel(d)}</kbd>`;
      it.addEventListener('click', () => { setActive(id); closeFly(); });
      fly.appendChild(it);
    });
    document.body.appendChild(fly);
    const r = btn.getBoundingClientRect();
    fly.style.visibility = 'hidden';
    const fw = fly.offsetWidth, fh = fly.offsetHeight;
    let x = r.right + 6;
    if (x + fw > innerWidth - 4) x = Math.max(4, r.left - fw - 6);
    const y = Math.max(4, Math.min(r.top, innerHeight - fh - 4));
    fly.style.left = x + 'px'; fly.style.top = y + 'px';
    fly.style.visibility = '';
    flyEl = fly;
    setTimeout(() => {
      const off = ev => { if (flyEl && !flyEl.contains(ev.target)) { closeFly(); document.removeEventListener('pointerdown', off, true); } };
      document.addEventListener('pointerdown', off, true);
      const esc = ev => { if (ev.key === 'Escape') { closeFly(); document.removeEventListener('keydown', esc, true); } };
      document.addEventListener('keydown', esc, true);
    }, 0);
  }
  function railPos() { try { return JSON.parse(localStorage.getItem('pas.railpos') || 'null'); } catch (e) { return null; } }
  function applyRailPos(rail) {
    const p = railPos();
    if (p && p.float) { rail.classList.add('floating'); rail.style.left = p.x + 'px'; rail.style.top = p.y + 'px'; }
  }
  let _railBound = false;
  function buildRail() {
    const rail = document.getElementById('toolrail');
    if (!rail) return;
    rail.innerHTML = '';
    closeFly();
    const grip = document.createElement('div');
    grip.className = 'rail-grip';
    grip.dataset.tip = 'Drag to float the toolbar · double-click to dock';
    grip.textContent = '⠿';
    grip.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      const rect = rail.getBoundingClientRect();
      const offX = e.clientX - rect.left, offY = e.clientY - rect.top;
      let moved = false;
      const mv = ev => {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6) return;
        moved = true;
        rail.classList.add('floating');
        rail.style.left = Math.max(0, Math.min(innerWidth - 90, ev.clientX - offX)) + 'px';
        rail.style.top = Math.max(0, Math.min(innerHeight - 80, ev.clientY - offY)) + 'px';
      };
      const up = ev => {
        removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
        if (!moved) return;
        if (ev.clientX < 90) {
          rail.classList.remove('floating'); rail.style.left = ''; rail.style.top = '';
          try { localStorage.removeItem('pas.railpos'); } catch (err) { }
        } else {
          try { localStorage.setItem('pas.railpos', JSON.stringify({ float: true, x: rail.offsetLeft, y: rail.offsetTop })); } catch (err) { }
        }
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    grip.addEventListener('dblclick', () => {
      rail.classList.remove('floating'); rail.style.left = ''; rail.style.top = '';
      try { localStorage.removeItem('pas.railpos'); } catch (err) { }
    });
    rail.appendChild(grip);
    RAIL_GROUPS.forEach(g => {
      const list = groupMembers(g);
      if (!list.length) return;
      const show = list.slice(0, 2);
      const grp = document.createElement('div');
      grp.className = 'rail-group' + (list.length > show.length ? ' has-more' : '');
      const main = document.createElement('div');
      main.className = 'rail-main';
      show.forEach(id => {
        const d = defs[id];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tool-btn';
        b.dataset.tool = id;
        b.dataset.tip = d.name + (shortcutLabel(d) ? ` (${shortcutLabel(d)})` : '');
        b.innerHTML = `<svg class="ic"><use href="#${d.icon}"/></svg>`;
        b.addEventListener('click', () => {
          if (id === active) {
            const i = list.indexOf(id);
            setActive(list[(i + 1) % list.length]);
          } else setActive(id);
        });
        bindHold(b, () => openFlyout(b, g));
        main.appendChild(b);
      });
      grp.appendChild(main);
      if (list.length > show.length) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tool-btn tool-more';
        b.dataset.group = g.id;
        b.dataset.tip = `${g.name} — more tools (click or hold)`;
        b.innerHTML = `<svg class="ic"><use href="#${defs[list[show.length]].icon}"/></svg><span class="corner"></span>`;
        b.addEventListener('click', () => openFlyout(b, g));
        bindHold(b, () => openFlyout(b, g));
        grp.appendChild(b);
      }
      rail.appendChild(grp);
    });
    const cz = document.createElement('button');
    cz.type = 'button';
    cz.className = 'rail-tool';
    cz.dataset.tip = 'Customize toolbar — show, hide and reorder tools';
    cz.innerHTML = `<svg class="ic"><use href="#i-settings"/></svg><span>Customize</span>`;
    cz.addEventListener('click', () => { if (window.UI && UI.railCustomize) UI.railCustomize(); });
    rail.appendChild(cz);
    /* FG/BG swatches */
    const fb = document.createElement('div');
    fb.id = 'fgbg';
    fb.dataset.tip = 'Foreground / Background colour — click to pick';
    fb.innerHTML = `<div class="sw" id="sw-fg"></div><div class="sw" id="sw-bg"></div>
      <div class="swap" id="sw-swap" title="Swap (X)">⇄</div><div class="def" id="sw-def" title="Default (D)">▪</div>`;
    fb.addEventListener('click', e => {
      if (e.target.id === 'sw-swap') { const t = P.Colors.fg; P.Colors.fg = P.Colors.bg; P.Colors.bg = t; saveColorsLocal(); Bus.emit('colors'); return; }
      if (e.target.id === 'sw-def') { P.Colors.fg = '#ffffff'; P.Colors.bg = '#000000'; saveColorsLocal(); Bus.emit('colors'); return; }
      Bus.emit('open-picker', e.target.id === 'sw-bg' ? 'bg' : 'fg');
    });
    rail.appendChild(fb);
    applyRailPos(rail);
    syncRail();
    if (!_railBound) {
      _railBound = true;
      Bus.on('tool', syncRail);
      Bus.on('colors', syncRail);
    }
  }
  function bindHold(btn, onHold) {
    let timer = null, held = false;
    let sx = 0, sy = 0;
    btn.addEventListener('pointerdown', e => {
      if (e.button === 2) return;
      held = false; sx = e.clientX; sy = e.clientY;
      timer = setTimeout(() => { held = true; timer = null; onHold(); }, 420);
    });
    const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, clear));
    /* a finger that starts scrolling the rail must not open the fly-out */
    btn.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) clear(); });
    btn.addEventListener('click', e => { if (held) { e.stopImmediatePropagation(); held = false; } }, true);
    btn.addEventListener('contextmenu', e => { e.preventDefault(); onHold(); });
  }
  function sep() { const s = document.createElement('div'); s.className = 'rail-sep'; return s; }
  function syncRail() {
    document.querySelectorAll('#toolrail .tool-btn[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === active));
    document.querySelectorAll('#toolrail .tool-btn[data-group]').forEach(b => {
      const g = RAIL_GROUPS.find(x => x.id === b.dataset.group);
      if (!g) return;
      const list = groupMembers(g);
      const inG = list.includes(active);
      b.classList.toggle('on', inG);
      const showId = inG ? active : list[0];
      const d = showId && defs[showId];
      if (d) { const u = b.querySelector('use'); if (u) u.setAttribute('href', '#' + d.icon); }
    });
    const fg = document.getElementById('sw-fg'), bg = document.getElementById('sw-bg');
    if (fg) fg.style.background = P.Colors.fg;
    if (bg) bg.style.background = P.Colors.bg;
    const stage = document.getElementById('stage');
    if (stage) {
      stage.className = 'tool-' + active;
      if (!P.Doc) stage.classList.add('empty');
    }
    updateCursorRing();
  }

  return {
    defs, ORDER, GROUP_SEP, SCHEMAS, FAMILIES,
    RAIL_GROUPS, groupMembers, railCustom, saveRailCustom, shortcutLabel,
    ts, propsOf, resetTS, saveTS,
    get active() { return active; },
    get prev() { return prev; },
    setActive, current, keyFor, cycleFamily,
    bindStage, handleKey, drawOverlay, drawScreenOverlay,
    get drag() { return drag; },
    get cropState() { return cropState; },
    applyCrop,
    syncEditText, textFromProps, editingText: () => editingText,
    setEditingText: t => { editingText = t; },
    cancelActive, updateCursorRing,
    get pointer() { return pointer; },
    setSpace: v => { spaceHeld = v; },
    get strokeActive() { return !!stroke; },
    setCloneSource(pt) {
      const l = P.activeLayer(); if (!l) return;
      cloneSrc.set(l.id, { x: pt.x - l.x, y: pt.y - l.y });
      Bus.emit('hint', 'Clone source set');
    },
    syncRail, buildRail,
    /* extension surface for tools-extra.js */
    internals: {
      defs, handlers, FAMILIES, SCHEMAS, ORDER, drag,
      ts, saveTS, resetTS,
      beginStroke, commitStroke, endStroke, stamp, forEachStamp, hexA,
      pickLayerAt, simplify, bezier: null,
      getStroke: () => stroke,
      setStroke: v => { stroke = v; },
      getPen: () => ({ penPts: () => penPts }),
      openFlyout, closeFly
    }
  };
})();
window.Tools = Tools;
