import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await p.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
const r = await p.evaluate(async () => {
  const out = {}; const P = window.PAS, S = window.Studio;
  out.mods = ['StudioIO', 'StudioType', 'Studio3D', 'StudioPattern', 'StudioAI'].map(m => !!window[m]);
  P.newDocument(600, 400, { name: 'io' });
  out.menus = [...document.querySelectorAll('#menubar .menu > button')].map(b => b.textContent);
  out.cmdCount = S.Cmd.list().length;
  // SVG import roundtrip
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect x="10" y="10" width="80" height="50" fill="#ff0000"/><circle cx="150" cy="60" r="30" fill="#00ff00"/><path d="M20 120 C 40 80, 80 80, 100 120 S 160 160, 180 120 Z" fill="#0000ff" stroke="#000" stroke-width="3"/><text x="20" y="190" font-size="20" fill="#333">Hi</text></svg>`;
  out.svgLayers = StudioIO.importSVG(svg, 'test.svg').length;
  out.layerKinds = P.Doc.layers.map(l => l.type + ':' + (l.shape ? l.shape.kind : l.type === 'text' ? l.text.content : ''));
  const pathL = P.Doc.layers.find(l => l.shape && l.shape.kind === 'path'); out.pathAnchors = pathL ? pathL.shape.anchors.length : 0; out.pathHasBez = pathL ? pathL.shape.anchors.some(a => a.ox || a.ix) : false;
  // trace
  const c = P.makeCanvas(120, 120); const g = P.ctx2d(c); g.fillStyle = '#fff'; g.fillRect(0, 0, 120, 120); g.fillStyle = '#e00'; g.beginPath(); g.arc(60, 60, 40, 0, 7); g.fill(); g.fillStyle = '#00e'; g.fillRect(10, 10, 30, 30);
  const before = P.Doc.layers.length; const tr = StudioIO.traceImage(c, Object.assign({}, StudioIO.TRACE_PRESETS[Object.keys(StudioIO.TRACE_PRESETS)[0]], { name: 't' })); out.traceResult = typeof tr === 'number' ? tr : (tr && tr.length) || (P.Doc.layers.length - before); out.traceKeys = Object.keys(StudioIO.TRACE_PRESETS);
  // PDF / EPS / zip / png dpi
  P.History.pushFull('setup');
  const pdf = await StudioIO.exportPDF({ bleed: 3, marks: true, cmyk: true }); const pdfTxt = await pdf.slice(0, 8).text(); out.pdf = pdfTxt; out.pdfSize = pdf.size;
  const eps = await StudioIO.exportEPS({}); out.eps = (await eps.slice(0, 11).text()); out.epsSize = eps.size;
  const png = await StudioIO.rasterBlob('image/png', { scale: 2, transparent: true, dpi: 300 }); out.pngW = png.width; out.pngSize = png.blob.size;
  const buf = new Uint8Array(await png.blob.slice(0, 64).arrayBuffer()); out.pHYs = String.fromCharCode(...buf).includes('pHYs');
  const zip = await StudioIO.makeZip([{ name: 'a.png', blob: png.blob }, { name: 'b.pdf', blob: pdf }]); const zb = new Uint8Array(await zip.slice(0, 4).arrayBuffer()); out.zipMagic = [...zb].map(x => x.toString(16)).join(' ');
  // versions
  await StudioIO.Versions.snapshot('probe'); out.versions = (await StudioIO.Versions.list()).length;
  // templates
  out.templates = StudioIO.TEMPLATES.length;
  // 3D extrude on rect
  const rectL = P.Doc.layers.find(l => l.name === 'Rectangle'); S.setSel([rectL.id], rectL.id); P.Doc.active = P.layerIndex(rectL.id);
  const n0 = P.Doc.layers.length; const r3 = Studio3D.apply([rectL], { mode: 'extrude', rx: -20, ry: 30, rz: 0, depth: 40, bevel: 0, perspective: .2, lightAz: -45, lightEl: 45, ambient: .35, intensity: 1, material: 'plastic', cull: true, seams: true }); out.faces3d = r3.made.length; out.faceColors = [...new Set(r3.made.map(l => l.shape.fill))].length;
  const rv = Studio3D.apply([rectL], { mode: 'revolve', rx: -20, ry: 0, rz: 0, segments: 12, sweep: 360, offset: 10, axisSide: 'left', perspective: 0, material: 'metal', ambient: .3, intensity: 1 }); out.revolve = rv.made.length;
  // text: character props render
  const tl = P.createLayer({ type: 'text', name: 'T', text: { content: 'Hello world again and again and again', x: 20, y: 300, size: 24, font: 'Arial', color: '#000', align: 'justify', width: 300, columns: 2, caps: 'small', strike: true, lh: 1 } }); P.Doc.layers.push(tl); P.Doc.active = P.Doc.layers.length - 1; S.setSel([tl.id], tl.id);
  P.invalidateLayer(tl); P.getComposite(); out.textBounds = P.textBounds(tl.text);
  S.Cmd.run('type.caseTitle'); out.titled = tl.text.content;
  // thread overflow
  tl.text.height = 30; StudioType.threadOverflow(tl); out.threaded = P.Doc.layers.filter(l => l.type === 'text').length;
  // swatches / recolor
  const sw = StudioType.Swatches.add('#123456', 'Probe', true); StudioType.Swatches.applyTo(sw, 'fill'); out.swatchApplied = P.activeLayer().text ? P.activeLayer().text.color : P.activeLayer().shape.fill;
  StudioType.Swatches.update(sw.id, '#654321'); out.globalUpdated = P.activeLayer().text ? P.activeLayer().text.color : P.activeLayer().shape.fill;
  out.harmony = StudioType.harmony('#1473e6', 'Triadic'); out.cmyk = StudioType.hexToCmyk('#1473e6');
  StudioType.recolorWithPalette(['#111111', '#999999', '#eeeeee']); out.recolored = true;
  // panels render without error
  for (const id of ['character', 'paragraph', 'glyphs', 'swatches', 'actions', 'patterns', 'ai', 'links']) { try { S.showPanel(id); out['panel_' + id] = !!document.querySelector('#dock-body') && document.querySelector('#dock-body').children.length > 0; } catch (e) { out['panel_' + id] = 'ERR ' + e.message; } }
  // actions: record a command, play it
  StudioType.Actions.start('probe'); S.Cmd.run('obj.front'); P.Filters.invert(P.Doc.layers.find(l => l.type === 'raster') || P.Doc.layers[0]); StudioType.Actions.stop(); out.actionSteps = StudioType.Actions.list.at(-1).steps.map(s => s.cmd || s.filter);
  // pattern
  S.setSel([rectL.id], rectL.id); const pat = StudioPattern.fromCanvas(StudioPattern.tileFromLayers([rectL]).canvas, 'probe'); StudioPattern.applyFill(pat, [rectL]); await new Promise(r => setTimeout(r, 50)); P.invalidateLayer(rectL); P.getComposite(); out.patFill = rectL.shape.fill.preset; out.patCell = !!StudioPattern.cellCanvas(pat);
  // dimension tools registered
  out.dimTools = ['lineardim', 'angulardim', 'radialdim'].map(t => !!window.Tools.defs[t]);
  window.Tools.setActive('lineardim'); out.activeTool = window.Tools.active;
  // AI unavailable path
  try { await StudioAI.chat([{ role: 'user', content: 'x' }]); out.ai = 'unexpected'; } catch (e) { out.ai = e.kind + ': ' + e.message.slice(0, 40); }
  out.undoOK = P.History.canUndo ? P.History.canUndo() : 'n/a';
  return out;
});
console.log(JSON.stringify(r, null, 1)); console.log('errors:', errs);
await p.screenshot({ path: 'shots/14-studio2.png' });
await b.close();
