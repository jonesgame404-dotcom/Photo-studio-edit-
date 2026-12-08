import { chromium, devices } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['Pixel 7'] });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
await p.evaluate(() => PAS.newDocument(400, 300, {}));
const info = await p.evaluate(() => { const r = document.querySelector('#toolrail'); const cs = getComputedStyle(r); return { scrollH: r.scrollHeight, clientH: r.clientHeight, overflowY: cs.overflowY, touchAction: cs.touchAction, top: r.scrollTop }; });
console.log('rail', info);
// swipe up on the rail via CDP touch events
const cdp = await ctx.newCDPSession(p);
const box = await p.locator('#toolrail').boundingBox();
const x = box.x + box.width / 2; let y = box.y + box.height * .8;
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
for (let i = 0; i < 12; i++) { y -= 30; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); await p.waitForTimeout(16); }
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await p.waitForTimeout(400);
const after = await p.evaluate(() => ({ top: document.querySelector('#toolrail').scrollTop, fly: !!document.querySelector('.rail-fly, .flyout, .tool-fly'), active: Tools.active }));
console.log('after swipe', after);
await p.screenshot({ path: 'shots/16-rail-scrolled.png' });
console.log(after.top > 100 && !after.fly && after.active === 'move' ? 'PASS rail scrolls by touch' : 'FAIL', 'errors:', errs);
await b.close();
