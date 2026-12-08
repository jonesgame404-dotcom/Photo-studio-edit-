/* Integration: import · export · projects · recovery · remaining tools */
import { chromium } from 'playwright';
import fs from 'fs';

let pass = 0, fail = 0;
const fails = [];
const ok = (c, n) => { c ? (pass++, console.log('  ✓ ' + n)) : (fail++, fails.push(n), console.log('  ✗ ' + n)); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);

/* make a test image: white bg, two red squares, blue circle */
const pngB64 = await page.evaluate(() => {
  const c = document.createElement('canvas');
  c.width = 600; c.height = 400;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 600, 400);
  g.fillStyle = '#dd2222'; g.fillRect(40, 40, 120, 120); g.fillRect(420, 220, 120, 120);
  g.fillStyle = '#2255dd'; g.beginPath(); g.arc(300, 200, 90, 0, Math.PI * 2); g.fill();
  return c.toDataURL('image/png').split(',')[1];
});
fs.writeFileSync('/home/user/tests/fixture.png', Buffer.from(pngB64, 'base64'));

console.log('— Import image from file —');
await page.setInputFiles('#file-input', '/home/user/tests/fixture.png');
await page.waitForTimeout(700);
const imp = await page.evaluate(() => ({
  w: window.PAS.Doc && window.PAS.Doc.width,
  h: window.PAS.Doc && window.PAS.Doc.height,
  name: window.PAS.activeLayer() && window.PAS.activeLayer().name,
  layers: window.PAS.Doc && window.PAS.Doc.layers.length
}));
ok(imp.w === 600 && imp.h === 400, `imported at native size (${imp.w}×${imp.h})`);
ok(imp.name === 'fixture', `layer named from file (${imp.name})`);

console.log('— Clone stamp —');
const clone = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  T.setActive('clone');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const pt = (x, y) => ({ clientX: r.left + x, clientY: r.top + y, pointerId: 50, button: 0, bubbles: true, pointerType: 'mouse' });
  const ev = (t, o) => c.dispatchEvent(new PointerEvent(t, o));
  const a = P.docToScreen(80, 80);      /* source: red square area */
  const b = P.docToScreen(300, 60);     /* target: white area */
  ev('pointerdown', pt(a.x, a.y)); ev('pointerup', pt(a.x, a.y));   /* set source */
  const before = (() => { const d = P.ctx2d(P.activeLayer().canvas).getImageData(250, 20, 160, 100).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s; })();
  T.ts('clone').size = 60;
  ev('pointerdown', pt(b.x, b.y));
  ev('pointermove', pt(b.x + 60, b.y + 30));
  ev('pointerup', pt(b.x + 60, b.y + 30));
  await new Promise(res => setTimeout(res, 200));
  const after = (() => { const d = P.ctx2d(P.activeLayer().canvas).getImageData(250, 20, 160, 100).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s; })();
  return { changed: Math.abs(after - before) > 500 };
});
ok(clone.changed, 'clone stamp copies pixels from source');

console.log('— Blur / Sharpen / Smudge / Healing —');
const brushes = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { clientX: r.left + x, clientY: r.top + y, pointerId: 51, button: 0, bubbles: true, pointerType: 'mouse' }));
  const snap = () => P.activeLayer().canvas.toDataURL().length;
  const out = {};
  for (const tool of ['blur', 'sharpen', 'smudge', 'heal']) {
    T.setActive(tool);
    T.ts(tool).size = 50;
    if (tool === 'heal') {
      const s = P.docToScreen(80, 80);
      ev('pointerdown', s.x, s.y); ev('pointerup', s.x, s.y); /* set source */
    }
    const a = snap();
    const p1 = P.docToScreen(250, 150), p2 = P.docToScreen(380, 240);
    ev('pointerdown', p1.x, p1.y);
    ev('pointermove', p2.x, p2.y);
    ev('pointerup', p2.x, p2.y);
    await new Promise(res => setTimeout(res, 120));
    out[tool] = snap() !== a;
  }
  return out;
});
ok(brushes.blur, 'blur tool alters pixels');
ok(brushes.sharpen, 'sharpen tool alters pixels');
ok(brushes.smudge, 'smudge tool alters pixels');
ok(brushes.heal, 'healing brush alters pixels');

console.log('— Lasso / Ellipse marquee / Quick selection —');
const sels = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { clientX: r.left + x, clientY: r.top + y, pointerId: 52, button: 0, bubbles: true, pointerType: 'mouse' }));
  const out = {};
  /* freehand lasso */
  T.setActive('lasso');
  P.Sel.clear();
  const pts = [[200, 150], [320, 130], [360, 230], [240, 280], [180, 220]];
  const s0 = P.docToScreen(pts[0][0], pts[0][1]);
  ev('pointerdown', s0.x, s0.y);
  for (let i = 1; i < pts.length; i++) { const s = P.docToScreen(pts[i][0], pts[i][1]); ev('pointermove', s.x, s.y); }
  ev('pointerup', s0.x + 1, s0.y + 1);
  await new Promise(res => setTimeout(res, 120));
  out.lasso = !!P.Sel.mask;
  /* ellipse marquee */
  T.setActive('ellipsem');
  P.Sel.clear();
  const e0 = P.docToScreen(150, 100), e1 = P.docToScreen(450, 320);
  ev('pointerdown', e0.x, e0.y); ev('pointermove', e1.x, e1.y); ev('pointerup', e1.x, e1.y);
  await new Promise(res => setTimeout(res, 120));
  out.ellipse = !!P.Sel.mask && !!P.Sel.bounds;
  /* quick selection paint */
  T.setActive('quick');
  const q0 = P.docToScreen(300, 200), q1 = P.docToScreen(360, 240);
  ev('pointerdown', q0.x, q0.y); ev('pointermove', q1.x, q1.y); ev('pointerup', q1.x, q1.y);
  await new Promise(res => setTimeout(res, 150));
  out.quick = !!P.Sel.mask;
  /* polygonal lasso via Enter close */
  T.setActive('polylasso');
  P.Sel.clear();
  [[100, 100], [250, 90], [250, 240], [100, 230]].forEach(([x, y]) => {
    const s = P.docToScreen(x, y);
    ev('pointerdown', s.x, s.y); ev('pointerup', s.x, s.y);
  });
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  return out;
});
await page.keyboard.press('Enter');
await page.waitForTimeout(150);
const polyOk = await page.evaluate(() => !!window.PAS.Sel.mask);
ok(sels.lasso, 'freehand lasso creates selection');
ok(sels.ellipse, 'ellipse marquee creates selection');
ok(sels.quick, 'quick selection extends selection');
ok(polyOk, 'polygonal lasso commits with Enter');

console.log('— Non-contiguous paint bucket —');
const bucket = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  P.Sel.clear();
  T.setActive('bucket');
  T.ts('bucket').contig = false;
  T.ts('bucket').useBg = false;
  P.Colors.fg = '#00cc44';
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const s = P.docToScreen(90, 90); /* on first red square */
  c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 53, button: 0, bubbles: true, pointerType: 'mouse' }));
  c.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 53, button: 0, bubbles: true, pointerType: 'mouse' }));
  await new Promise(res => setTimeout(res, 250));
  const at = (x, y) => { const d = P.ctx2d(P.activeLayer().canvas).getImageData(x, y, 1, 1).data; return `${d[0]},${d[1]},${d[2]}`; };
  T.ts('bucket').contig = true;
  return { sq1: at(90, 90), sq2: at(470, 270) };
});
ok(bucket.sq1 === '0,204,68', `square 1 filled (${bucket.sq1})`);
ok(bucket.sq2 === '0,204,68', `square 2 filled too — non-contiguous (${bucket.sq2})`);

console.log('— Freehand path & curved line —');
const paths = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { clientX: r.left + x, clientY: r.top + y, pointerId: 54, button: 0, bubbles: true, pointerType: 'mouse' }));
  const n0 = P.Doc.layers.length;
  T.setActive('freehand');
  const a = P.docToScreen(120, 300);
  ev('pointerdown', a.x, a.y);
  for (let i = 1; i < 8; i++) { const s = P.docToScreen(120 + i * 30, 300 + Math.sin(i) * 40); ev('pointermove', s.x, s.y); }
  ev('pointerup', a.x + 2, a.y + 2);
  await new Promise(res => setTimeout(res, 150));
  const freeOk = P.Doc.layers.length === n0 + 1 && P.activeLayer().type === 'vector' && P.activeLayer().shape.kind === 'path';
  T.setActive('curve');
  const b0 = P.docToScreen(120, 340), b1 = P.docToScreen(420, 340);
  ev('pointerdown', b0.x, b0.y); ev('pointermove', b1.x, b1.y); ev('pointerup', b1.x, b1.y);
  await new Promise(res => setTimeout(res, 150));
  const curveOk = P.activeLayer().type === 'vector' && P.activeLayer().shape.kind === 'path' && P.activeLayer().shape.anchors.length === 2;
  return { freeOk, curveOk };
});
ok(paths.freeOk, 'freehand drawing creates editable path');
ok(paths.curveOk, 'curved line tool creates bezier segment');

console.log('— Text editing via Properties —');
const textEdit = await page.evaluate(async () => {
  const P = window.PAS, T = window.Tools;
  T.setActive('text');
  const c = document.querySelector('#view');
  const r = c.getBoundingClientRect();
  const s = P.docToScreen(300, 330);
  c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 55, button: 0, bubbles: true, pointerType: 'mouse' }));
  c.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + s.x, clientY: r.top + s.y, pointerId: 55, button: 0, bubbles: true, pointerType: 'mouse' }));
  await new Promise(res => setTimeout(res, 250));
  const ta = document.querySelector('#props-body textarea');
  if (!ta) return { ok: false, reason: 'no textarea' };
  ta.value = 'EDITED TEXT';
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(res => setTimeout(res, 100));
  return { ok: P.activeLayer().type === 'text' && P.activeLayer().text.content === 'EDITED TEXT' };
});
ok(textEdit.ok, `properties textarea edits text layer (${textEdit.reason || 'ok'})`);

console.log('— Space-bar pan —');
await page.evaluate(() => {
  const ae = document.activeElement;
  if (ae && ae.blur) ae.blur();
  window.PAS.View.panX = 0; window.PAS.View.panY = 0;
  window.PAS.Bus.emit('view');
  return true;
});
await page.keyboard.down('Space');
const cbox = await page.locator('#view').boundingBox();
await page.mouse.move(cbox.x + 400, cbox.y + 300);
await page.mouse.down();
await page.mouse.move(cbox.x + 480, cbox.y + 340, { steps: 5 });
await page.mouse.up();
await page.keyboard.up('Space');
const pan = await page.evaluate(() => ({ x: window.PAS.View.panX, y: window.PAS.View.panY }));
ok(Math.abs(pan.x) > 10 || Math.abs(pan.y) > 5, `space+drag pans canvas (panX=${pan.x.toFixed(0)})`);

console.log('— Export via dialog (download) —');
await page.evaluate(() => window.UI.exportDialog());
await page.waitForSelector('.dialog');
const dl = page.waitForEvent('download', { timeout: 8000 });
await page.click('.dialog footer button.primary');
const download = await dl;
const fname = download.suggestedFilename();
ok(/\.(png|jpg|webp)$/.test(fname), `export downloaded file (${fname})`);
await page.evaluate(() => document.querySelectorAll('#modal-root .overlay').forEach(o => o.remove()));

console.log('— Save project & reopen —');
await page.evaluate(() => window.saveProjectQuick());
await page.waitForSelector('#pd-input');
await page.fill('#pd-input', 'My Test Project');
await page.click('.dialog footer button.primary');
await page.waitForTimeout(900);
const saved = await page.evaluate(async () => {
  const all = await window.Store.all('projects');
  return all.find(p => p.name === 'My Test Project') ? { found: true, layers: all.find(p => p.name === 'My Test Project').json.layers.length } : { found: false, n: all.length };
});
ok(saved.found, `project saved to IndexedDB (${saved.found ? saved.layers + ' layers' : saved.n + ' found'})`);
/* reopen it */
await page.evaluate(() => window.UI.openProjectsDialog());
await page.waitForSelector('.proj');
await page.click('.proj');
await page.waitForTimeout(900);
const reopened = await page.evaluate(() => window.PAS.Doc && window.PAS.Doc.name);
ok(reopened === 'My Test Project', `project reopened (${reopened})`);
await page.evaluate(() => document.querySelectorAll('#modal-root .overlay').forEach(o => o.remove()));

console.log('— Crash recovery —');
await page.evaluate(async () => {
  const P = window.PAS;
  P.newDocument(320, 240, { name: 'Recoverable' });
  const json = await P.docToJSON();
  await window.Store.put('kv', { key: 'autosave', ts: Date.now(), name: 'Recoverable', w: 320, h: 240, layers: 1, thumb: '', json }, 'autosave');
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const recovDlg = await page.locator('.dialog', { hasText: 'Recover previous session' }).count();
ok(recovDlg > 0, 'recovery dialog appears after reload');
if (recovDlg) {
  await page.click('.dialog footer button.primary');
  await page.waitForTimeout(700);
  const nm = await page.evaluate(() => window.PAS.Doc && window.PAS.Doc.name);
  ok(nm === 'Recoverable', `session recovered (${nm})`);
} else ok(false, 'session recovered');

console.log('— Menus work —');
await page.click('#menubar .menu:first-child > button');
await page.waitForTimeout(150);
const menuOpen = await page.locator('.menu-pop').count();
ok(menuOpen > 0, 'File menu opens');
const items = await page.locator('.menu-pop button').count();
ok(items >= 7, `File menu has items (${items})`);
await page.keyboard.press('Escape');
await page.click('body', { position: { x: 700, y: 500 } });
await page.waitForTimeout(100);

console.log('— Undo button click —');
await page.evaluate(() => {
  const P = window.PAS;
  if (!P.Doc) P.newDocument(400, 300, { name: 'X' });
  P.fillSelection(P.activeLayer(), '#4488cc');   /* create a history entry */
});
await page.waitForTimeout(250);
const btnUndoBefore = await page.evaluate(() => window.PAS.History.canUndo());
await page.click('#btn-undo');
await page.waitForTimeout(250);
const btnUndoAfter = await page.evaluate(() => window.PAS.History.canRedo());
ok(btnUndoBefore && btnUndoAfter, 'undo button steps history back');

console.log('— Android export bridge —');
const bridge = await page.evaluate(async () => {
  window.__saved = [];
  window.AndroidBridge = {
    saveFile: (n, m, d) => window.__saved.push({ n, m, head: d.slice(0, 30), len: d.length }),
    platform: () => 'android'
  };
  const blob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' });
  await downloadBlob('bridge-test.png', blob);
  const saved = window.__saved[0];
  delete window.AndroidBridge;
  return saved;
});
ok(bridge && bridge.n === 'bridge-test.png' && bridge.head.startsWith('data:image/png;base64,'),
  `downloadBlob routes to AndroidBridge (${bridge ? bridge.len + ' b64 chars' : 'none'})`);

ok(errors.length === 0, `no console errors (${errors.length})`);
errors.slice(0, 6).forEach(e => console.log('    ! ' + e));

await browser.close();
console.log(`\n===== ${pass} passed, ${fail} failed =====`);
if (fails.length) fails.forEach(f => console.log(' - ' + f));
process.exit(fail ? 1 : 0);
