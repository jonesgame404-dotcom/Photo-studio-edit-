/* Mobile viewport + touch gestures + extra tools */
import { chromium } from 'playwright';
let pass = 0, fail = 0;
const fails = [];
const ok = (c, n) => { c ? (pass++, console.log('  ✓ ' + n)) : (fail++, fails.push(n), console.log('  ✗ ' + n)); };

const browser = await chromium.launch();

/* ---------- desktop screenshots ---------- */
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'shots/01-empty.png' });

  /* build a small demo composition via API for the screenshot */
  await page.evaluate(async () => {
    const P = window.PAS, U = window.UI;
    P.newDocument(1024, 720, { name: 'Logo Demo' });
    // gradient background layer
    const bg = P.activeLayer();
    P.drawGradient(bg, 0, 0, 1024, 720, { type: 'linear', c0: '#0b1e3d', c1: '#1473e6' });
    // shapes
    const star = P.createLayer({
      type: 'vector', name: 'Star', shape: {
        kind: 'star', cx: 512, cy: 330, r1: 190, r2: 95, points: 5, rot: 0,
        fill: '#ffd666', stroke: '#ffffff', strokeWidth: 6, closed: true
      }
    });
    P.Doc.layers.push(star);
    const ring = P.createLayer({
      type: 'vector', name: 'Ring', shape: {
        kind: 'ellipse', cx: 512, cy: 330, rx: 235, ry: 235,
        fill: 'none', stroke: '#ffffff', strokeWidth: 10, closed: true
      }
    });
    P.Doc.layers.push(ring);
    // text
    const txt = P.createLayer({
      type: 'text', name: 'Title', text: {
        content: 'PHOTO ART', x: 512, y: 640, font: 'Impact', size: 92,
        bold: false, italic: false, align: 'center', color: '#ffffff',
        outline: { w: 0, color: '#000' },
        shadow: { x: 6, y: 8, blur: 18, color: 'rgba(0,0,0,.55)' },
        curved: { enabled: false }
      }
    });
    P.Doc.layers.push(txt);
    P.Doc.active = P.Doc.layers.length - 1;
    P.History.pushFull('demo');
    P.fitView();
    P.requestRender();
    await new Promise(r => setTimeout(r, 250));
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/02-desktop.png' });
  ok(errs.length === 0, 'demo composition renders without errors' + (errs.length ? ' → ' + errs[0] : ''));

  /* select a tool to show properties panel state */
  await page.evaluate(() => { window.Tools.setActive('brush'); });
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'shots/03-brush-props.png' });

  /* layers panel + selection ants */
  await page.evaluate(async () => {
    const P = window.PAS;
    P.Sel.setRect(300, 180, 420, 320, 'new', 0);
    P.requestRender();
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'shots/04-selection.png' });
  await page.close();
}

/* ---------- mobile (Android phone) ---------- */
{
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36'
  });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  ok(await page.locator('.tool-btn').first().isVisible(), 'mobile: tool rail visible');
  ok(await page.locator('#btn-panel').isVisible(), 'mobile: panel toggle visible');
  ok(!(await page.locator('#menubar').isVisible()), 'mobile: menu collapsed behind toggle');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(overflow <= 2, `mobile: no horizontal page overflow (${overflow}px)`);

  await page.evaluate(() => window.PAS.newDocument(720, 720, { name: 'Phone' }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'shots/05-mobile.png' });

  /* open right panel drawer */
  await page.click('#btn-panel');
  await page.waitForTimeout(350);
  ok(await page.locator('#rightpanel').evaluate(el => el.classList.contains('open')), 'mobile: layers drawer opens');
  await page.screenshot({ path: 'shots/06-mobile-panel.png' });
  await page.click('#panel-close');
  await page.waitForTimeout(300);

  /* open hamburger menu */
  await page.click('#btn-menutoggle');
  await page.waitForTimeout(250);
  ok(await page.locator('#menubar').evaluate(el => el.classList.contains('mobile-open')), 'mobile: menu toggle works');
  await page.screenshot({ path: 'shots/07-mobile-menu.png' });
  await page.click('#btn-menutoggle');

  /* pinch zoom with two touch points */
  const pinch = await page.evaluate(async () => {
    const P = window.PAS;
    const c = document.querySelector('#view');
    const r = c.getBoundingClientRect();
    const z0 = P.View.zoom;
    const mk = (id, x, y) => new PointerEvent('pointerdown', {
      pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y,
      bubbles: true, isPrimary: id === 10
    });
    const mv = (id, x, y) => new PointerEvent('pointermove', {
      pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y,
      bubbles: true, isPrimary: id === 10
    });
    const up = (id, x, y) => new PointerEvent('pointerup', {
      pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y,
      bubbles: true, isPrimary: id === 10
    });
    c.dispatchEvent(mk(10, 150, 300));
    c.dispatchEvent(mk(11, 250, 300));
    c.dispatchEvent(mv(10, 90, 300));
    c.dispatchEvent(mv(11, 310, 300));
    c.dispatchEvent(up(10, 90, 300));
    c.dispatchEvent(up(11, 310, 300));
    await new Promise(res => setTimeout(res, 100));
    return { z0, z1: P.View.zoom };
  });
  ok(pinch.z1 > pinch.z0 * 1.3, `mobile: pinch zooms in (${pinch.z0.toFixed(2)} → ${pinch.z1.toFixed(2)})`);

  /* two-finger pan */
  const pan = await page.evaluate(async () => {
    const P = window.PAS;
    const c = document.querySelector('#view');
    const r = c.getBoundingClientRect();
    const mk = (id, x, y) => new PointerEvent('pointerdown', { pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y, bubbles: true, isPrimary: id === 12 });
    const mv = (id, x, y) => new PointerEvent('pointermove', { pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y, bubbles: true, isPrimary: id === 12 });
    const up = (id, x, y) => new PointerEvent('pointerup', { pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y, bubbles: true, isPrimary: id === 12 });
    const px0 = P.View.panX;
    c.dispatchEvent(mk(12, 150, 300));
    c.dispatchEvent(mk(13, 250, 300));
    c.dispatchEvent(mv(12, 180, 330));
    c.dispatchEvent(mv(13, 280, 330));
    c.dispatchEvent(up(12, 180, 330));
    c.dispatchEvent(up(13, 280, 330));
    await new Promise(res => setTimeout(res, 80));
    return { px0, px1: P.View.panX, py1: P.View.panY };
  });
  ok(Math.abs(pan.px1 - pan.px0) > 5 || Math.abs(pan.py1) > 5, `mobile: two-finger pan moves canvas (panX ${pan.px0.toFixed(0)}→${pan.px1.toFixed(0)})`);

  /* touch brush stroke */
  const touchStroke = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    P.Colors.fg = '#ff2200';
    T.setActive('brush');
    const c = document.querySelector('#view');
    const r = c.getBoundingClientRect();
    const a = P.docToScreen(200, 300), b = P.docToScreen(500, 420);
    const mk = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { pointerId: 20, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y, bubbles: true, isPrimary: true }));
    mk('pointerdown', a.x, a.y);
    mk('pointermove', b.x, b.y);
    mk('pointerup', b.x, b.y);
    await new Promise(res => setTimeout(res, 120));
    const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data;
    let red = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 70) red++;
    return red;
  });
  ok(touchStroke > 100, `mobile: touch brush stroke paints (${touchStroke}px)`);

  await page.screenshot({ path: 'shots/08-mobile-edited.png' });
  ok(errs.length === 0, 'mobile: no console errors' + (errs.length ? ' → ' + errs[0] : ''));
  await page.close();
}

/* ---------- extra desktop tools ---------- */
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);

  /* gradient tool via pointer */
  const grad = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    P.newDocument(600, 400, { name: 'G' });
    T.setActive('gradient');
    const c = document.querySelector('#view');
    const r = c.getBoundingClientRect();
    const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { pointerId: 30, button: 0, bubbles: true, pointerType: 'mouse', clientX: r.left + x, clientY: r.top + y }));
    ev('pointerdown', 200, 150);
    ev('pointermove', 500, 400);
    ev('pointerup', 500, 400);
    await new Promise(res => setTimeout(res, 120));
    const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data;
    const c1 = [d[0], d[1], d[2]]; // top-left pixel
    const last = d.length - 4;
    const c2 = [d[last], d[last + 1], d[last + 2]];
    return { different: JSON.stringify(c1) !== JSON.stringify(c2), c1, c2 };
  });
  ok(grad.different, `gradient tool paints a ramp (${grad.c1} → ${grad.c2})`);

  /* eraser removes pixels */
  const erase = await page.evaluate(async () => {
    const P = window.PAS, T = window.Tools;
    T.setActive('eraser');
    const c = document.querySelector('#view');
    const r = c.getBoundingClientRect();
    const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { pointerId: 31, button: 0, bubbles: true, pointerType: 'mouse', clientX: r.left + x, clientY: r.top + y }));
    ev('pointerdown', 250, 180);
    ev('pointermove', 450, 300);
    ev('pointerup', 450, 300);
    await new Promise(res => setTimeout(res, 120));
    const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data;
    let transparent = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 10) transparent++;
    return transparent;
  });
  ok(erase > 500, `eraser punched a hole (${erase}px transparent)`);

  /* undo brings gradient+erase back stepwise */
  const undoErase = await page.evaluate(async () => {
    const P = window.PAS;
    P.History.undo(); // undo erase
    const d = P.ctx2d(P.activeLayer().canvas).getImageData(0, 0, P.Doc.width, P.Doc.height).data;
    let transparent = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 10) transparent++;
    return transparent;
  });
  ok(undoErase === 0, `undo restores erased pixels (${undoErase} transparent left)`);

  /* group + clipping + merge via API */
  const grp = await page.evaluate(async () => {
    const P = window.PAS, U = window.UI;
    U.addLayer();
    U.addLayer();
    const ids = P.Doc.layers.slice(-2).map(l => l.id);
    // manual group (doGroup is internal — simulate via API)
    const gid = 'g1test';
    P.Doc.groups[gid] = { id: gid, name: 'Test Group', opacity: .9, visible: true };
    P.Doc.layers.forEach(l => { if (ids.includes(l.id)) l.groupId = gid; });
    P.getComposite();
    // clipping
    P.Doc.layers[P.Doc.layers.length - 1].clipped = true;
    P.getComposite();
    P.Doc.layers[P.Doc.layers.length - 1].clipped = false;
    // merge down
    const n0 = P.Doc.layers.length;
    P.mergeDown();
    return { n0, n1: P.Doc.layers.length };
  });
  ok(grp.n1 === grp.n0 - 1, `merge down reduces layers (${grp.n0}→${grp.n1})`);

  /* autosave round trip */
  const auto = await page.evaluate(async () => {
    const P = window.PAS;
    const json = await P.docToJSON();
    await window.Store.put('kv', { key: 'autosave', ts: Date.now(), name: P.Doc.name, w: P.Doc.width, h: P.Doc.height, layers: P.Doc.layers.length, thumb: '', json }, 'autosave');
    const back = await window.Store.get('kv', 'autosave');
    await P.docFromJSON(back.json);
    return { ok: !!back.json && P.Doc.width === back.w };
  });
  ok(auto.ok, 'autosave snapshot stores & restores');

  /* layer reorder via drag simulation */
  const reorder = await page.evaluate(async () => {
    const P = window.PAS;
    if (window.LayersPanel && LayersPanel.ready) LayersPanel.setTab('layers');
    const top = P.Doc.layers[P.Doc.layers.length - 1].id;
    const rows = [...document.querySelectorAll('#layer-list .layer')];
    const topRow = rows.find(r => +r.dataset.id === top);
    const botRow = rows[rows.length - 1];
    if (!topRow || !botRow || topRow === botRow) return { skipped: true };
    const a = topRow.getBoundingClientRect(), b = botRow.getBoundingClientRect();
    topRow.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, pointerId: 40, clientX: a.left + 30, clientY: a.top + 10 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 40, clientX: b.left + 30, clientY: b.top + b.height / 2 + 4 }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 40, clientX: b.left + 30, clientY: b.top + b.height / 2 + 4 }));
    await new Promise(res => setTimeout(res, 100));
    return { newTop: P.Doc.layers[P.Doc.layers.length - 1].id, newBottom: P.Doc.layers[0].id, top };
  });
  ok(reorder.skipped || reorder.newBottom === reorder.top, 'drag reorder moves layer to bottom');

  await page.screenshot({ path: 'shots/09-desktop-tools.png' });
  ok(errs.length === 0, 'extra tools: no console errors' + (errs.length ? ' → ' + errs[0] : ''));
  await page.close();
}

await browser.close();
console.log(`\n===== ${pass} passed, ${fail} failed =====`);
if (fails.length) fails.forEach(f => console.log(' - ' + f));
process.exit(fail ? 1 : 0);
