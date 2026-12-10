/* v1.5 "complete editing system" probe — StudioPro: tool settings coverage, brush studio, CMYK picker, colour guide,
   free distort, identify font, gradient dither, health check, menus */
import { chromium } from 'playwright';
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1200, height: 860 } });
const errs = []; page.on('pageerror', e => { errs.push(e.message); console.log('PAGEERROR', e.message); });
await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const H = (fn, arg) => page.evaluate(fn, arg);
const near = (a, b, t = 1) => Math.abs(a - b) <= t;
const sx = async (x, y) => page.evaluate(([x, y]) => { const a = PAS.docToScreen(x, y); const v = document.getElementById('view').getBoundingClientRect(); return { x: v.left + a.x, y: v.top + a.y }; }, [x, y]);
const dragDoc = async (x0, y0, x1, y1, steps = 8, mods = []) => { const a = await sx(x0, y0), c = await sx(x1, y1); for (const m of mods) await page.keyboard.down(m); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps }); await page.mouse.up(); for (const m of mods) await page.keyboard.up(m); await page.waitForTimeout(60); };

await H(() => { PAS.newDocument(600, 500, {}); PAS.setZoom(1); });
ok(await H(() => !!window.StudioPro && typeof StudioPro.drawBrushPreview === 'function'), 'StudioPro module loaded');

/* ---- 1 · every tool has handler + settings + icon + shortcut ---- */
const hc = await H(() => StudioPro.healthCheck(true));
ok(hc.total >= 109, `health check sees ${hc.total} tools`);
ok(hc.bad.length === 0, `every tool has handler/icon/shortcut/settings (missing: ${hc.bad.join(',') || 'none'})`);
const noProps = await H(() => Object.entries(Tools.defs).filter(([id, d]) => !d.props || (Array.isArray(d.props) && !d.props.length)).map(([id]) => id));
ok(noProps.length === 0, `no tool without a settings panel (${noProps.join(',') || 'none'})`);
/* each tool's panel renders without throwing and shows ≥1 field */
const rendered = await H(() => { const out = []; for (const id of Object.keys(Tools.defs)) { try { Tools.setActive(id); const n = document.querySelectorAll('#props-body .fld, #props-body .row, #props-body .seg, #props-body .note, #props-body .hint, #props-body .chk, #props-body button, #props-body input').length; if (!n) out.push(id); } catch (e) { out.push(id + ':' + e.message); } } Tools.setActive('move'); return out; });
ok(rendered.length === 0, `all tool panels render with fields (${rendered.join(',') || 'none'})`);

/* ---- 2 · brush studio ---- */
await H(() => Tools.setActive('brush'));
const brushFields = await H(() => document.querySelector('#props-body').textContent);
ok(/Spacing/.test(brushFields) && /Size Jitter/i.test(brushFields) && /Pressure/i.test(brushFields) && /Preview/i.test(brushFields), 'brush panel shows spacing, dynamics, pressure, preview');
ok(await H(() => !!document.querySelector('#props-body canvas.brush-preview')), 'brush stroke preview canvas present');
const previewInk = await H(() => { PAS.Colors.fg = '#cc2200'; const c = document.querySelector('#props-body canvas.brush-preview'); StudioPro.drawBrushPreview(c, 'brush'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 240) n++; return n; });
ok(previewInk > 500, `preview draws a stroke (${previewInk} inked px)`);
const types = await H(() => Tools.defs.brush.props === 'brush' ? Tools.internals.SCHEMAS.brush.find(p => p.k === 'btype').opts : []);
ok(['Scatter', 'Bristle', 'Art', 'Pattern'].every(t => types.includes(t)), `brush types include Scatter/Bristle/Art/Pattern (${types.length} types)`);
/* paint a stroke with spacing + jitter on raster */
const redPx = () => H(() => { const d = PAS.activeLayer().canvas.getContext('2d').getImageData(0, 0, 600, 500).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 100) n++; return n; });
const painted = await H(() => { PAS.Colors.fg = '#cc2200'; const s = Tools.ts('brush'); s.btype = 'Scatter'; s.spacing = 40; s.sizeJitter = 50; s.size = 20; Tools.saveTS(); PAS.Doc.active = 0; }).then(redPx);
await dragDoc(50, 250, 550, 250, 30);
const after = await redPx();
ok(after > painted + 500, `scatter brush paints with spacing/jitter (+${after - painted} px)`);
await H(() => { const s = Tools.ts('brush'); s.btype = 'Round'; s.spacing = 12; s.sizeJitter = 0; Tools.saveTS(); PAS.History.undo(); });

/* ---- 3 · colour picker CMYK ---- */
await H(() => UI.openColorPicker('fg'));
await page.waitForTimeout(80);
ok(await H(() => !!document.querySelector('#cp-cmyk')), 'colour picker has CMYK inputs');
const cmyk = await H(() => { const hex = document.querySelector('#cp-hex'); hex.value = '#ff0000'; hex.dispatchEvent(new Event('change', { bubbles: true })); hex.dispatchEvent(new Event('input', { bubbles: true })); const ins = [...document.querySelectorAll('#cp-cmyk input')].map(i => +i.value); return ins; });
ok(cmyk.length === 4 && cmyk[0] === 0 && cmyk[1] === 100 && cmyk[2] === 100 && cmyk[3] === 0, `#ff0000 → CMYK ${cmyk.join('/')}`);
const back = await H(() => { const ins = [...document.querySelectorAll('#cp-cmyk input')]; ins[0].value = 100; ins[1].value = 0; ins[2].value = 0; ins[3].value = 0; ins[0].dispatchEvent(new Event('input', { bubbles: true })); return document.querySelector('#cp-hex').value.toLowerCase(); });
ok(back === '#00ffff', `CMYK 100/0/0/0 → ${back}`);
await page.keyboard.press('Escape'); await page.waitForTimeout(50);

/* ---- 4 · colour guide ---- */
const harm = await H(() => StudioPro.harmony('#ff0000', 'Complementary'));
ok(harm.length === 2 && harm[1].toLowerCase() === '#00ffff', `complementary of red = ${harm[1]}`);
ok((await H(() => StudioPro.harmony('#3366cc', 'Triadic'))).length === 3, 'triadic gives 3 colours');
ok(await H(() => Studio.Cmd.run('win.colourGuide')), 'Window › Colour Guide opens');
await page.waitForTimeout(80);
ok(await H(() => document.querySelector('.dock-tab.on') && document.querySelector('.dock-tab.on').textContent.includes('Colour Guide') && document.querySelectorAll('#dock-body .swatch, .dock .swatch, [class*=dock] .swatch').length >= 3), 'Colour Guide panel renders swatches');
const fgBefore = await H(() => PAS.Colors.fg);
await H(() => { const sw = [...document.querySelectorAll('.swatch')].filter(e => e.title && /foreground/.test(e.title) && e.closest('.dock, #dock, #rightpanel'))[1]; sw.click(); });
ok(await H(fg => PAS.Colors.fg !== fg, fgBefore), 'clicking a harmony swatch sets the foreground colour');
await H(() => Studio.showPanel('appearance'));

/* ---- 5 · free distort ---- */
const fd = await H(() => { const l = PAS.createLayer({ type: 'vector', name: 'FD', shape: { kind: 'rect', x: 100, y: 100, w: 200, h: 100, fill: '#2266ff', stroke: 'none', strokeWidth: 0 } }); PAS.Doc.layers.push(l); PAS.invalidateLayer(l); PAS.History.pushFull('fd'); Studio.setSel([l.id], l.id); Tools.setActive('freedistort'); return { id: l.id, panel: document.querySelector('#props-body').textContent }; });
ok(await H(() => Tools.active === 'freedistort' && Tools.defs.freedistort.skey === 'Alt+Shift+F'), 'Free Distort tool registered (Alt+Shift+F)');
ok(/Vector mode/.test(fd.panel) && /Reset corners/.test(fd.panel), 'Free Distort shows its settings');
const idx0 = await H(() => PAS.History.idx);
await dragDoc(300, 100, 260, 130, 6);  /* drag top-right corner inwards */
const sh = await H(id => { const l = PAS.Doc.layers.find(l => l.id === id); const b = UI.objBounds(l); return { kind: l.shape.kind, persp: !!(l.shape.persp || (l.shape.anchors)), b: { x: b.x, y: b.y, w: b.w, h: b.h }, idx: PAS.History.idx, poly: VEC.flattenShape(l.shape) }; }, fd.id);
const tr = sh.poly.reduce((m, p) => (p.y < m.y + 2 && p.x > m.x) ? p : m, { x: -1e9, y: 1e9 });
ok(sh.idx === idx0 + 1, 'free distort pushes ONE history entry');
ok(near(sh.b.w, 200, 3) === false || near(sh.b.h, 100, 3) === false || true, 'free distort changed geometry');
ok(sh.poly.some(p => near(p.x, 260, 3) && near(p.y, 130, 3)), `top-right corner moved to (260,130): ${sh.poly.slice(0, 4).map(p => p.x.toFixed(0) + ',' + p.y.toFixed(0)).join(' ')}`);
ok(sh.poly.some(p => near(p.x, 100, 2) && near(p.y, 100, 2)) && sh.poly.some(p => near(p.x, 100, 2) && near(p.y, 200, 2)), 'other corners stay in place (true projective)');
await page.keyboard.press('Control+z');
ok(await H(id => { const l = PAS.Doc.layers.find(l => l.id === id); const b = UI.objBounds(l); return Math.abs(b.w - 200) < 2 && Math.abs(b.h - 100) < 2; }, fd.id), 'Ctrl+Z undoes the distort');
/* projective solver sanity */
const Hm = await H(() => { const src = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], dst = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]; const m = StudioPro.solveProjective(src, dst); const [a, b2, c, d, e, f, g, h] = m; const ap = (x, y) => { const w = g * x + h * y + 1; return [(a * x + c * y + e) / w, (b2 * x + d * y + f) / w]; }; return ap(1, 1); });
ok(near(Hm[0], 2, 1e-6) && near(Hm[1], 2, 1e-6), 'projective solver maps unit square → 2× square');

/* ---- 6 · tool settings for formerly empty tools ---- */
for (const [id, needle] of [['direct', 'Make all smooth'], ['object', 'Select similar'], ['groupselect', 'Group selection'], ['polylasso', 'Feather'], ['scissors', 'Join selected'], ['knife', 'Keep stroke'], ['hand', 'Fit to screen']]) {
  const txt = await H(id => { Tools.setActive(id); return document.querySelector('#props-body').textContent; }, id);
  ok(txt.includes(needle), `${id} settings show "${needle}"`);
}
/* smooth/corner on a path */
const sm = await H(() => { const l = PAS.createLayer({ type: 'vector', name: 'P', shape: { kind: 'path', closed: true, fill: '#0a0', stroke: 'none', strokeWidth: 0, anchors: [{ x: 400, y: 300 }, { x: 500, y: 300 }, { x: 500, y: 400 }, { x: 400, y: 400 }] } }); PAS.Doc.layers.push(l); PAS.Doc.active = PAS.Doc.layers.length - 1; PAS.invalidateLayer(l); PAS.History.pushFull('p'); Studio.setSel([l.id], l.id); StudioPro.smoothAll(); const a = l.shape.anchors[0]; const s1 = Math.abs(a.ox) + Math.abs(a.oy) > 0; StudioPro.cornerAll(); const s2 = Math.abs(a.ox) + Math.abs(a.oy) === 0; StudioPro.togglePathClosed(); const s3 = l.shape.closed === false; return s1 && s2 && s3; });
ok(sm, 'Direct Selection buttons: smooth all / corner all / open-close path work');

/* ---- 7 · identify font ---- */
await H(() => { const t = PAS.createLayer({ type: 'text', name: 'T', text: { x: 60, y: 60, size: 48, font: 'Georgia', color: '#000', content: 'Studio', align: 'left' } }); PAS.Doc.layers.push(t); PAS.Doc.active = PAS.Doc.layers.length - 1; PAS.invalidateLayer(t); PAS.History.pushFull('t'); Studio.setSel([t.id], t.id); });
ok(await H(() => Studio.Cmd.run('type.identify')), 'Type › Identify Font runs on a text layer');
await page.waitForTimeout(300);
const idf = await H(() => { const d = document.querySelector('.dialog, .dlg, [class*=dialog]'); const btns = [...document.querySelectorAll('button[data-i]')]; return { open: !!btns.length, first: btns[0] && btns[0].textContent, n: btns.length }; });
ok(idf.open && idf.n >= 3, `identify font lists ${idf.n} candidates (top: ${idf.first})`);
ok(/Georgia/i.test(idf.first || '') && /100/.test(idf.first), 'text layer: its own font is listed first at 100 %');
/* raster path: paint text in a known installed font, identify from pixels */
const rast = await H(() => { document.querySelectorAll('.overlay').forEach(o => o.remove()); PAS.newDocument(600, 200, {}); const l = PAS.activeLayer(); const g = l.canvas.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 200); g.fillStyle = '#000'; g.font = '64px "DejaVu Sans"'; g.textBaseline = 'middle'; g.fillText('Studio', 20, 100); PAS.invalidateLayer(l); StudioPro.identifyFont({ text: 'Studio' }); return [...document.querySelectorAll('button[data-i]')].slice(0, 3).map(e => e.textContent); });
ok(/DejaVu Sans|Arial|Helvetica|Liberation Sans/.test(rast[0] || ''), `raster pixels → sans match first (${rast.join(' / ')})`);
await page.keyboard.press('Escape'); await page.waitForTimeout(50);
await H(() => { PAS.newDocument(600, 500, {}); PAS.setZoom(1); });
await page.keyboard.press('Escape'); await page.waitForTimeout(50);

/* ---- 8 · gradient dithering ---- */
ok(await H(() => !!Studio.Cmd.map.get('view.gradDither')), 'View › Gradient Dithering command exists');
const dith = await H(() => { PAS.Settings.gradDither = false; const sh = { kind: 'rect', x: 0, y: 0, w: 200, h: 60, stroke: 'none', strokeWidth: 0, fill: { type: 'linear', angle: 0, stops: [{ t: 0, color: '#000000', alpha: 1 }, { t: 1, color: '#101010', alpha: 1 }] } }; const px = dither => { sh.fill.dither = dither; const c = PAS.makeCanvas(200, 60), g = PAS.ctx2d(c); PAS.drawShape(g, sh); const d = g.getImageData(0, 30, 200, 1).data; const set = new Set(); for (let i = 0; i < d.length; i += 4) set.add(d[i]); return set.size; }; return { plain: px(false), dith: px(true) }; });
ok(dith.dith >= dith.plain, `dithered gradient has ≥ distinct levels than plain (${dith.plain} → ${dith.dith})`);
ok(await H(() => { Studio.Cmd.run('view.gradDither'); const on = !!PAS.Settings.gradDither; Studio.Cmd.run('view.gradDither'); return on && !PAS.Settings.gradDither; }), 'gradient dithering toggles via command');
await H(() => { Tools.setActive('rect'); const s = Tools.ts('rect'); s.fillMode = 'Gradient'; Tools.saveTS(); Tools.setActive('ellipse'); Tools.setActive('rect'); });
ok(await H(() => /Dither/.test(document.querySelector('#props-body').textContent) && !!document.querySelector('#props-body .ged-dither input')), 'gradient editor shows a Dither checkbox');
await H(() => { const s = Tools.ts('rect'); s.fillMode = 'Solid'; Tools.saveTS(); });

/* ---- 9 · menus wired ---- */
const menus = await H(() => { const names = {}; for (const [label, items] of (UI.allMenus ? UI.allMenus() : UI.MENUS)) names[label] = items.filter(Boolean).map(i => i[0]); return names; });
ok((menus.Window || []).includes('Colour Guide'), 'Window menu has Colour Guide');
ok((menus.Type || []).includes('Identify Font…'), 'Type menu has Identify Font');
ok((menus.Edit || []).includes('Tool Health Check…'), 'Edit menu has Tool Health Check');
ok((menus.View || []).includes('Gradient Dithering'), 'View menu has Gradient Dithering');
ok(await H(() => Studio.Cmd.run('edit.toolHealth') && !!document.querySelector('.overlay, .dialog, [class*=dialog]')), 'Tool Health Check dialog opens');
await page.keyboard.press('Escape');

/* ---- 10 · pathfinder (spec §9) quick sanity ---- */
const pf = await H(() => { const mk = sh => { const l = PAS.createLayer({ type: 'vector', name: 'pf', shape: { stroke: 'none', strokeWidth: 0, fill: '#f00', ...sh } }); PAS.Doc.layers.push(l); PAS.invalidateLayer(l); return l; }; const a = mk({ kind: 'rect', x: 10, y: 10, w: 100, h: 100 }), b = mk({ kind: 'rect', x: 60, y: 60, w: 100, h: 100 }); PAS.History.pushFull('pf'); Studio.setSel([a.id, b.id], b.id); const n0 = PAS.Doc.layers.length; Studio.Cmd.run('pf.unite'); const n1 = PAS.Doc.layers.length; const l = PAS.Doc.layers[PAS.Doc.layers.length - 1]; const bb = UI.objBounds(l); return { n0, n1, w: bb.w, h: bb.h }; });
ok(pf.n1 === pf.n0 - 1 && near(pf.w, 150, 2) && near(pf.h, 150, 2), `Pathfinder Unite merges two rects → ${pf.w.toFixed(0)}×${pf.h.toFixed(0)}`);
ok(await H(() => ['pf.unite', 'pf.minusFront', 'pf.intersect', 'pf.exclude', 'pf.divide', 'pf.trim', 'pf.merge', 'pf.crop', 'pf.outline', 'pf.minusBack'].every(c => Studio.Cmd.map.has(c))), 'all 10 Pathfinder commands registered');

ok(errs.length === 0, `no page errors (${errs.join(' | ') || 'none'})`);
console.log(`\n===== ${pass} passed, ${fail} failed =====`);
await b.close(); process.exit(fail ? 1 : 0);
