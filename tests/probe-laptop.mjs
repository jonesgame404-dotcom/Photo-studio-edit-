/* Laptop mode (mini keyboard + trackpad) probe — runs with the Android flag so Settings.shortcuts is false */
import { chromium, devices } from 'playwright';
const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 820, height: 800 } }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.addInitScript(() => { window.PAS_ANDROID = true; });
await p.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
const R = {}; const ok = (k, v) => { R[k] = !!v; console.log((v ? ' ✓ ' : ' ✗ ') + k); };

await p.evaluate(() => { PAS.newDocument(400, 300, {}); });
ok('shortcuts ON in Android build', await p.evaluate(() => PAS.Settings.shortcuts === true && PAS.Platform.android));
ok('no ✕/Enter commit buttons', await p.evaluate(() => !document.getElementById('touch-commit') && !document.getElementById('touch-enter')));
ok('rail shows shortcut labels on Android', await p.evaluate(() => Tools.shortcutLabel(Tools.defs.move) === 'V' && /\(V\)/.test([...document.querySelectorAll('#toolrail [data-tip]')].map(b => b.dataset.tip).join(' '))));
/* new-tool shortcuts via the real key path */
for (const [k, id] of [['N', 'shaper'], ['H', 'rotateview'], ['U', 'objectsonpath'], ['D', 'dimension']]) {
  await p.evaluate(k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: true, bubbles: true, cancelable: true })), k);
  ok(`Shift+${k} → ${id}`, await p.evaluate(id => Tools.active === id, id));
}
await p.evaluate(() => { Tools.setActive('move'); });
ok('shortcut editor lists the new tools with keys', await p.evaluate(() => { const d = Studio.Keys.defaults(); return ['shaper', 'rotateview', 'objectsonpath', 'dimension'].every(t => d.find(e => e.key === 'tool:' + t && e.def)); }));
ok('no duplicate Shift+letter in new assignments', await p.evaluate(() => ['Shift+N', 'Shift+H', 'Shift+U', 'Shift+D'].every(c => Object.values(Tools.defs).filter(d => d.skey === c).length === 1)));
ok('fab present & visible', await p.evaluate(() => { const f = document.getElementById('laptop-fab'); return f && getComputedStyle(f).display !== 'none'; }));
await p.tap('#laptop-fab'); await p.waitForTimeout(150);
ok('panel opens from fab', await p.evaluate(() => Laptop.isOpen() && document.body.classList.contains('laptop-on')));
ok('panel on-screen', await p.evaluate(() => { const r = document.getElementById('laptop').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }));

/* 1 · on-screen key taps drive tool shortcuts even with shortcuts off */
await p.tap('.lp-key[data-k="b"]'); await p.waitForTimeout(80);
ok('tap B key → Paintbrush', await p.evaluate(() => Tools.active === 'brush'));
await p.tap('.lp-key[data-k="Shift"]'); ok('Shift layer shows Shift+letter legends', await p.evaluate(() => document.querySelector('.lp-key[data-k="n"] .lp-leg').textContent === 'Shaper'));
await p.tap('.lp-key[data-k="n"]'); await p.waitForTimeout(80);
ok('tap Shift then N → Shaper', await p.evaluate(() => Tools.active === 'shaper' && Laptop.mods.Shift === 0));
await p.tap('.lp-key[data-k="Alt"]'); await p.tap('.lp-key[data-k="c"]'); await p.waitForTimeout(60);
ok('Laptop Alt + C → Scissors (Alt-layer tool defaults)', await p.evaluate(() => Tools.active === 'scissors' && Laptop.mods.Alt === 0));
await p.tap('.lp-key[data-k="Alt"]'); await p.tap('.lp-key[data-k="Shift"]'); await p.tap('.lp-key[data-k="d"]'); await p.waitForTimeout(60);
ok('Laptop Alt+Shift+D → Linear Dimension', await p.evaluate(() => Tools.active === 'lineardim'));
ok('every tool has a shortcut', await p.evaluate(() => Object.values(Tools.defs).every(d => d.skey || d.key)));
await p.evaluate(() => { Tools.setActive('move'); });
await p.tap('.lp-key[data-k="v"]'); await p.waitForTimeout(80);
ok('tap V key → Selection tool', await p.evaluate(() => Tools.active === 'move'));
/* sticky Shift + letter */
await p.tap('.lp-key[data-k="Shift"]');
ok('Shift one-shot armed', await p.evaluate(() => Laptop.mods.Shift === 1 && document.querySelector('.lp-key[data-k="a"] .lp-cap').textContent === 'A'));
await p.tap('.lp-key[data-k="Shift"]'); await p.tap('.lp-key[data-k="Shift"]');
ok('Shift cycles off', await p.evaluate(() => Laptop.mods.Shift === 0));

/* 2 · Ctrl+Z via API undoes */
await p.evaluate(() => { const l = PAS.Doc.layers[0]; l.x += 40; PAS.invalidateLayer(l); PAS.History.push('Move'); });
const hBefore = await p.evaluate(() => PAS.History.canUndo ? PAS.History.canUndo() : true);
await p.evaluate(() => Laptop.sendKey('z', { ctrl: true })); await p.waitForTimeout(100);
ok('Ctrl+Z (virtual) undoes', await p.evaluate(() => PAS.Doc.layers[0].x === 0) && hBefore);

/* 3 · typing into a text field (letters, Shift, Backspace, Enter → change) */
await p.evaluate(() => { const i = document.createElement('input'); i.id = 'probe-in'; i.style.cssText = 'position:fixed;left:10px;top:10px;z-index:5'; document.body.appendChild(i); i.focus(); i.__chg = 0; i.addEventListener('change', () => i.__chg++); });
await p.tap('.lp-key[data-k="h"]'); await p.tap('.lp-key[data-k="Shift"]'); await p.tap('.lp-key[data-k="i"]'); await p.tap('.lp-key[data-k="1"]'); await p.tap('.lp-key[data-k="Backspace"]'); await p.tap('.lp-key[data-k="1"]'); await p.tap('.lp-key[data-k="Enter"]');
const typed = await p.evaluate(() => { const i = document.getElementById('probe-in'); return [i.value, i.__chg, Tools.active]; });
console.log('   typed:', typed);
ok('text entry hI1 (Shift one-shot, Backspace) + Enter→change', typed[0] === 'hI1' && typed[1] === 1);
ok('typing did not trigger shortcuts', typed[2] === 'move');
await p.evaluate(() => document.getElementById('probe-in').remove());

/* 4 · trackpad drag draws a marquee on the canvas */
await p.evaluate(() => { Tools.setActive('marquee'); PAS.Sel.clear(); });
const canvasBox = await p.evaluate(() => { const r = document.getElementById('view').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
const x0 = canvasBox.x + 40, y0 = canvasBox.y + 30;
await p.evaluate(([x, y]) => Laptop.moveTo(x, y), [x0, y0]); await p.waitForTimeout(50);
await p.evaluate(() => Laptop.press(0));
for (let i = 1; i <= 6; i++) { await p.evaluate(([x, y]) => Laptop.moveTo(x, y), [x0 + i * 20, y0 + i * 15]); await p.waitForTimeout(20); }
await p.evaluate(() => Laptop.release()); await p.waitForTimeout(100);
const sel = await p.evaluate(() => PAS.Sel.bounds ? [PAS.Sel.bounds.w || (PAS.Sel.bounds.x2 - PAS.Sel.bounds.x1), PAS.Sel.bounds.h || (PAS.Sel.bounds.y2 - PAS.Sel.bounds.y1)] : null);
console.log('   marquee bounds', sel);
ok('trackpad drag → marquee selection', sel && sel[0] > 20 && sel[1] > 15);

/* 5 · physical trackpad gesture (finger on the pad) moves the pointer; tap clicks a rail button */
const padBox = await p.locator('.lp-pad').boundingBox();
const c0 = await p.evaluate(() => Laptop.cursor);
await p.mouse.move(padBox.x + 40, padBox.y + 40); await p.mouse.down();
for (let i = 0; i < 10; i++) await p.mouse.move(padBox.x + 40 + i * 6, padBox.y + 40 + i * 3);
await p.mouse.up(); await p.waitForTimeout(80);
const c1 = await p.evaluate(() => Laptop.cursor);
ok('finger slide on pad moves pointer (no click)', c1.x > c0.x + 30 && c1.y > c0.y + 10 && await p.evaluate(() => !!PAS.Sel.mask));
/* put the pointer over the Paintbrush rail button and tap the pad */
const bb = await p.evaluate(() => { const b = document.querySelector('#toolrail [data-tool="brush"], #toolrail [data-id="brush"]') || [...document.querySelectorAll('#toolrail button')].find(x => /brush/i.test(x.dataset.tip || x.title || x.getAttribute('aria-label') || '')); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
if (bb) { await p.evaluate(([x, y]) => Laptop.moveTo(x, y), bb); await p.waitForTimeout(40); await p.mouse.click(padBox.x + 60, padBox.y + 50, { delay: 40 }); await p.waitForTimeout(120); }
ok('pad tap clicks rail button → Paintbrush', bb && await p.evaluate(() => Tools.active === 'brush'));

/* 6 · right click → contextmenu; wheel → zoom */
const rc = await p.evaluate(([x, y]) => { let n = 0; document.getElementById('view').addEventListener('contextmenu', e => { n++; e.preventDefault(); }, { once: true }); Laptop.moveTo(x, y); Laptop.click(2); return n; }, [x0 + 20, y0 + 20]);
ok('R button → contextmenu on canvas', rc === 1);
const z0 = await p.evaluate(() => PAS.View.zoom);
await p.evaluate(() => { Laptop.wheel(0, -240); });
const z1 = await p.evaluate(() => PAS.View.zoom);
ok('scroll strip / two-finger → wheel zoom', z1 > z0);

/* 7 · hover updates the status position (pointermove reaches the canvas) */
const sp0 = await p.textContent('#status-pos');
await p.evaluate(([x, y]) => Laptop.moveTo(x, y), [x0 + 100, y0 + 60]); await p.waitForTimeout(120);
const sp1 = await p.textContent('#status-pos');
ok('hover move updates status position', sp0 !== sp1);

/* 8 · Esc / Enter keys on the mini keyboard reach tool handlers (crop) */
await p.evaluate(() => { Tools.setActive('crop'); const H = Tools.internals.handlers.crop; H.down({ x: 50, y: 50 }, {}); H.move({ x: 250, y: 200 }, {}); H.up({ x: 250, y: 200 }, {}); });
await p.tap('.lp-key[data-k="Enter"]'); await p.waitForTimeout(150);
ok('mini-keyboard Enter commits crop', await p.evaluate(() => PAS.Doc.width === 200 && PAS.Doc.height === 150));

/* 9 · header toggles + persistence + close */
await p.tap('.lp-hb[data-a="kb"]'); ok('keyboard hides', await p.evaluate(() => getComputedStyle(document.querySelector('.lp-kb')).display === 'none'));
await p.tap('.lp-hb[data-a="kb"]');
await p.tap('.lp-hb[data-a="close"]'); await p.waitForTimeout(80);
ok('close hides panel + cursor', await p.evaluate(() => !Laptop.isOpen() && getComputedStyle(document.getElementById('vcursor')).display === 'none'));
ok('window menu entry registered', await p.evaluate(() => !!(Studio.Cmd.list().find(c => c.id === 'win.laptop'))));
await p.screenshot({ path: 'shots/19-laptop.png' }).catch(() => {});
await p.evaluate(() => Laptop.open()); await p.waitForTimeout(100);
await p.screenshot({ path: 'shots/19-laptop.png' });

const fails = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
console.log(fails.length === 0 && errs.length === 0 ? 'PASS' : 'FAIL', fails, errs);
await b.close();
