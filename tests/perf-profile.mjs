/* PHOTO ART STUDIO — performance profile (v1.10.0)
   Builds a heavy document (2 raster layers incl. a photo, 300 vector objects, 30 text objects, groups,
   effects, gradients) and times the hot paths a user hits while editing. Prints a table; with
   PAS_PERF_JSON=path it also writes the numbers so before/after runs can be diffed.
   run: node tests/perf-profile.mjs   (server on :8765)   — add `phone` as argv[2] for a 412×915 touch viewport */
import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = process.env.PAS_URL || 'http://localhost:8765/';
const phone = process.argv[2] === 'phone';
const b = await chromium.launch({ args: ['--enable-precise-memory-info'] });
const ctx = phone ? await b.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.6 }) : await b.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); else if (/^perf /.test(m.text())) console.log('  ' + m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
const H = (fn, arg) => page.evaluate(fn, arg);

const R = await H(async () => {
  const out = {}; const T = (k, v) => { out[k] = +v.toFixed(2); console.log('perf', k, out[k]); };
  const now = () => performance.now();
  const time = (k, fn, n = 1) => { const t0 = now(); for (let i = 0; i < n; i++) fn(i); T(k, (now() - t0) / n); return out[k]; };
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  /* ---------- build the heavy document ---------- */
  const W = 2000, Hh = 1400;
  const t0 = now();
  PAS.newDocument(W, Hh, {}); PAS.Doc.layers = PAS.Doc.layers.filter(l => l.type !== 'vector');
  const bg = PAS.Doc.layers[0]; bg.ctx.fillStyle = '#f4f1ea'; bg.ctx.fillRect(0, 0, W, Hh);
  /* "photo" raster layer: gradient + noise */
  const ph = PAS.createLayer({ type: 'raster', name: 'Photo' }); PAS.Doc.layers.push(ph);
  { const g = ph.ctx; const gr = g.createLinearGradient(0, 0, W, Hh); gr.addColorStop(0, '#264653'); gr.addColorStop(.5, '#2a9d8f'); gr.addColorStop(1, '#e9c46a'); g.fillStyle = gr; g.fillRect(100, 100, W - 200, Hh - 200);
    const id = g.getImageData(100, 100, W - 200, Hh - 200); const d = id.data; for (let i = 0; i < d.length; i += 16) { d[i] ^= (i * 7) & 31; } g.putImageData(id, 100, 100); }
  /* vector objects */
  const kinds = ['rect', 'ellipse', 'star', 'polygon', 'path'];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cols = ['#e63946', '#f1faee', '#a8dadc', '#457b9d', '#1d3557', '#ffb703', '#fb8500', '#8ecae6', '#219ebc', '#023047'];
  const groups = []; for (let gi = 0; gi < 10; gi++) { const id = 'g' + gi; PAS.Doc.groups[id] = { id, name: 'Group ' + gi, kind: 'group' }; groups.push(id); }
  const vecIds = [];
  for (let i = 0; i < 300; i++) {
    const k = kinds[i % kinds.length]; const x = rnd() * (W - 200), y = rnd() * (Hh - 200), s = 30 + rnd() * 160; let shape;
    const fill = i % 9 === 0 ? { type: i % 18 === 0 ? 'radial' : 'linear', angle: 45, stops: [{ t: 0, color: cols[i % 10], alpha: 1 }, { t: 1, color: cols[(i + 3) % 10], alpha: 1 }] } : cols[i % 10];
    const stroke = i % 4 === 0 ? '#222' : 'none';
    if (k === 'rect') shape = { kind: 'rect', x, y, w: s, h: s * .7, r: i % 2 ? 12 : 0, fill, stroke, strokeWidth: 3 };
    else if (k === 'ellipse') shape = { kind: 'ellipse', cx: x, cy: y, rx: s / 2, ry: s / 3, fill, stroke, strokeWidth: 3 };
    else if (k === 'star') shape = { kind: 'star', cx: x, cy: y, points: 5 + (i % 4), r1: s / 2, r2: s / 4, rot: 0, fill, stroke, strokeWidth: 2 };
    else if (k === 'polygon') shape = { kind: 'polygon', cx: x, cy: y, sides: 3 + (i % 6), r: s / 2, rot: 0, fill, stroke, strokeWidth: 2 };
    else { const an = []; for (let j = 0; j < 8; j++) { const a = j / 8 * Math.PI * 2; const r = s / 2 * (0.6 + rnd() * .6); an.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, ix: -Math.sin(a) * r * .4, iy: Math.cos(a) * r * .4, ox: Math.sin(a) * r * .4, oy: -Math.cos(a) * r * .4, smooth: true }); } shape = { kind: 'path', anchors: an, closed: true, fill, stroke, strokeWidth: 2 }; }
    const l = PAS.createLayer({ type: 'vector', name: k + ' ' + i, shape }); l.opacity = i % 7 === 0 ? .7 : 1;
    if (i % 11 === 0) l.effects = { shadow: { blur: 8, x: 4, y: 4, color: '#000', opacity: .5 } };
    if (i % 30 < 6) l.groupId = groups[Math.floor(i / 30)];
    PAS.Doc.layers.push(l); vecIds.push(l.id);
  }
  /* text objects */
  const fonts = ['sans-serif', 'serif', 'monospace'];
  for (let i = 0; i < 30; i++) { const l = PAS.createLayer({ type: 'text', name: 'Text ' + i, text: { content: 'PHOTO ART STUDIO ' + i, x: rnd() * (W - 600), y: 80 + rnd() * (Hh - 100), size: 26 + (i % 5) * 14, font: fonts[i % 3], color: cols[i % 10], bold: i % 2 === 0, italic: i % 3 === 0, rot: i % 4 === 0 ? .3 : 0 } }); PAS.Doc.layers.push(l); }
  PAS.Doc.active = PAS.Doc.layers.length - 1;
  PAS.History.reset(); PAS.Bus.emit('layers'); PAS.Bus.emit('doc'); PAS.markDirty(); await frame();
  T('build_doc', now() - t0);
  out.layers = PAS.Doc.layers.length;
  /* ---------- composite / render ---------- */
  time('composite_full', () => { PAS.Doc._dirty = true; PAS.getComposite(); }, 5);
  time('render_view', () => { PAS.renderView(); }, 5);
  /* edit ONE vector object → full pipeline (what every drag frame costs) */
  const v = PAS.Doc.layers.find(l => l.type === 'vector' && l.shape.kind === 'rect');
  time('edit_one_object_frame', i => { v.shape.x += (i % 2 ? 1 : -1); PAS.invalidateLayer(v); PAS.getComposite(); PAS.renderView(); }, 20);
  const tx = PAS.Doc.layers.find(l => l.type === 'text');
  time('edit_one_text_frame', i => { tx.text.content = 'PHOTO ART ' + i; PAS.invalidateLayer(tx); PAS.getComposite(); PAS.renderView(); }, 10);
  /* pan / zoom */
  time('pan_frame', i => { PAS.View.panX += 3; PAS.renderView(); }, 20);
  time('zoom_frame', i => { PAS.setZoom(0.5 + (i % 10) * .1); PAS.renderView(); }, 20);
  /* ---------- selection tool drag (real handler) ---------- */
  Studio.setSel([v.id], v.id); Tools.setActive('move'); await frame();
  { const hd = Tools.internals.handlers.move; const b0 = PAS.shapeBounds(v.shape); const p = { x: b0.x + b0.w / 2, y: b0.y + b0.h / 2 };
    const t1 = now(); hd.down(p, {}); for (let i = 1; i <= 30; i++) { hd.move({ x: p.x + i * 2, y: p.y + i }, {}); PAS.getComposite(); PAS.renderView(); } hd.up({ x: p.x + 60, y: p.y + 30 }, {}); T('select_drag_30_steps', now() - t1); T('select_drag_per_step', (now() - t1) / 30); }
  /* multi-select 40 objects + drag */
  { const ids = vecIds.slice(0, 40); Studio.setSel(ids, ids[0]); await frame(); const hd = Tools.internals.handlers.move; const l0 = PAS.Doc.layers.find(l => l.id === ids[0]); const b0 = PAS.shapeBounds(l0.shape); const p = { x: b0.x + b0.w / 2, y: b0.y + b0.h / 2 };
    const t1 = now(); hd.down(p, {}); for (let i = 1; i <= 20; i++) { hd.move({ x: p.x + i * 2, y: p.y + i }, {}); PAS.getComposite(); PAS.renderView(); } hd.up({ x: p.x + 40, y: p.y + 20 }, {}); T('drag_40_objects_per_step', (now() - t1) / 20); }
  /* ---------- history ---------- */
  time('history_pushFull', () => PAS.History.pushFull('perf'), 3);
  time('history_push', () => PAS.History.push('perf'), 3);
  time('history_undo', () => PAS.History.undo(), 2);
  time('history_redo', () => PAS.History.redo(), 2);
  out.history_bytes_MB = +(PAS.History.bytes / 1048576).toFixed(1);
  /* ---------- panels ---------- */
  time('layers_panel_render', () => window.LayersPanel.render(), 3);
  time('bus_layers_event_sync', () => PAS.Bus.emit('layers'), 3);
  await new Promise(r => setTimeout(r, 120));
  time('props_render_tool_switch', i => { Tools.setActive(['brush', 'pen', 'move', 'text', 'rect', 'shapebuilder', 'livepaint', 'gradient', 'direct', 'eraser'][i % 10]); }, 20);
  const allTools = Tools.defs ? Object.keys(Tools.defs) : (Tools.list ? Tools.list().map(t => t.id) : []);
  { const t1 = now(); let worst = 0, worstId = ''; allTools.forEach(id => { const a = now(); try { Tools.setActive(id); } catch (e) { errors.push(id + ': ' + e.message); } const d = now() - a; if (d > worst) { worst = d; worstId = id; } }); T('tool_switch_all', now() - t1); T('tool_switch_worst', worst); out.tool_switch_worst_id = worstId; out.tools = allTools.length; }
  Tools.setActive('move');
  /* ---------- brush stroke on the photo layer ---------- */
  PAS.Doc.active = PAS.Doc.layers.indexOf(ph); Tools.setActive('brush'); await frame();
  { const hd = Tools.internals.handlers.brush; const t1 = now(); hd.down({ x: 300, y: 300 }, { pressure: .5 }); for (let i = 1; i <= 60; i++) { hd.move({ x: 300 + i * 6, y: 300 + Math.sin(i / 5) * 40 }, { pressure: .5 }); PAS.getComposite(); PAS.renderView(); } hd.up({ x: 660, y: 300 }, {}); T('brush_60_steps_per_step', (now() - t1) / 60); }
  /* ---------- shape builder arrangement (40 overlapping shapes) ---------- */
  { const ids = []; for (let i = 0; i < 40; i++) { const l = PAS.createLayer({ type: 'vector', name: 'sb' + i, shape: { kind: 'ellipse', cx: 600 + (i % 8) * 60, cy: 600 + Math.floor(i / 8) * 60, rx: 50, ry: 50, fill: cols[i % 10], stroke: 'none', strokeWidth: 0 } }); PAS.Doc.layers.push(l); ids.push(l.id); }
    Studio.setSel(ids, ids[0]); Tools.setActive('shapebuilder'); await frame();
    time('shapebuilder_arrangement_40', () => { ShapeBuilder.arrangement(true); }, 1);
    const hd = Tools.internals.handlers.shapebuilder; time('shapebuilder_hover_frame', i => { hd.move({ x: 600 + i * 7, y: 630 }, {}); PAS.renderView(); }, 10);
    PAS.Doc.layers = PAS.Doc.layers.filter(l => !ids.includes(l.id)); Studio.clearSel(); Tools.setActive('move'); PAS.markDirty(); }
  /* ---------- autosave / serialisation ---------- */
  { /* wall time + main-thread busy time (long tasks) of a project serialisation, cold and with the PNG cache warm */
    let busy = 0; const po = typeof PerformanceObserver !== 'undefined' ? new PerformanceObserver(list => list.getEntries().forEach(e => busy += e.duration)) : null; try { po && po.observe({ type: 'longtask' }); } catch (e) { }
    const t1 = now(); await PAS.docToJSON(); T('docToJSON', now() - t1);
    const t2 = now(); await PAS.docToJSON(); T('docToJSON_cached', now() - t2);
    await new Promise(r => setTimeout(r, 50)); po && po.disconnect(); out.docToJSON_longtask_ms = +busy.toFixed(1); }
  time('flattenCanvas', () => PAS.flattenCanvas({ transparent: false }), 1);
  if (window.__autosaveNow) { const t1 = now(); await window.__autosaveNow(); T('autosave_total', now() - t1); }
  /* ---------- memory ---------- */
  const vc = PAS.Doc.layers.filter(l => l._vcache); out.vcache_count = vc.length; out.vcache_MB = +(vc.reduce((a, l) => a + l._vcache.width * l._vcache.height * 4, 0) / 1048576).toFixed(0);
  if (performance.memory) out.js_heap_MB = +(performance.memory.usedJSHeapSize / 1048576).toFixed(0);
  /* ---------- long-task count during a scripted interaction ---------- */
  if ('PerformanceObserver' in window) { const longs = []; const po = new PerformanceObserver(list => list.getEntries().forEach(e => longs.push(e.duration))); try { po.observe({ type: 'longtask', buffered: false }); } catch (e) { } 
    Studio.setSel([v.id], v.id); Tools.setActive('move'); const hd = Tools.internals.handlers.move; const b0 = PAS.shapeBounds(v.shape); const p = { x: b0.x + b0.w / 2, y: b0.y + b0.h / 2 }; hd.down(p, {});
    for (let i = 1; i <= 20; i++) { hd.move({ x: p.x + i, y: p.y }, {}); await frame(); } hd.up({ x: p.x + 20, y: p.y }, {}); await frame(); await new Promise(r => setTimeout(r, 200)); po.disconnect(); out.long_tasks_during_drag = longs.length; out.long_task_max_ms = +(Math.max(0, ...longs)).toFixed(0); }
  return out;
});
const errs = await H(() => []);
console.log((phone ? 'PHONE' : 'DESKTOP') + ' profile — ' + R.layers + ' layers, ' + R.tools + ' tools');
Object.entries(R).forEach(([k, v]) => console.log(String(k).padEnd(30), typeof v === 'number' ? (v + (/_MB$|count$|layers|tools|tasks|^history_bytes/.test(k) ? '' : ' ms')) : v));
console.log('errors:', errors.length ? errors.slice(0, 5) : 'none');
if (process.env.PAS_PERF_JSON) fs.writeFileSync(process.env.PAS_PERF_JSON, JSON.stringify(R, null, 1));
await b.close();
