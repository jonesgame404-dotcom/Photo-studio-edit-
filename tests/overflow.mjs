import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await page.goto('http://localhost:8765/', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
const info = await page.evaluate(() => {
  const vw = document.documentElement.clientWidth;
  const out = [];
  document.querySelectorAll('*').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.right > vw + 2 && r.width > 0) out.push({ tag: el.tagName, id: el.id, cls: (el.className + '').slice(0, 40), right: Math.round(r.right), w: Math.round(r.width) });
  });
  return { vw, scrollW: document.documentElement.scrollWidth, out: out.slice(0, 20) };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
