import { chromium } from 'playwright';
import fs from 'fs';
const sizes = { 'mipmap-mdpi': 48, 'mipmap-hdpi': 72, 'mipmap-xhdpi': 96, 'mipmap-xxhdpi': 144, 'mipmap-xxxhdpi': 192 };
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<canvas id="c"></canvas>');
for (const [dir, size] of Object.entries(sizes)) {
  const b64 = await page.evaluate(size => {
    const c = document.getElementById('c');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    const u = size / 24; // unit
    // rounded blue background
    const r = 5 * u;
    g.fillStyle = '#1473e6';
    g.beginPath();
    g.moveTo(r, 0); g.lineTo(size - r, 0); g.quadraticCurveTo(size, 0, size, r);
    g.lineTo(size, size - r); g.quadraticCurveTo(size, size, size - r, size);
    g.lineTo(r, size); g.quadraticCurveTo(0, size, 0, size - r);
    g.lineTo(0, r); g.quadraticCurveTo(0, 0, r, 0);
    g.closePath(); g.fill();
    // sun
    g.fillStyle = '#ffd666';
    g.beginPath(); g.arc(16.8 * u, 7 * u, 2 * u, 0, Math.PI * 2); g.fill();
    // mountain / wave
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(5 * u, 18.5 * u);
    g.lineTo(9.5 * u, 9 * u);
    g.lineTo(12.7 * u, 14.4 * u);
    g.lineTo(14.8 * u, 11.4 * u);
    g.lineTo(19 * u, 18.5 * u);
    g.closePath(); g.fill();
    return c.toDataURL('image/png').split(',')[1];
  }, size);
  const dirPath = `/home/user/android-build/res/${dir}`;
  fs.mkdirSync(dirPath, { recursive: true });
  fs.writeFileSync(`${dirPath}/ic_launcher.png`, Buffer.from(b64, 'base64'));
  console.log(`${dir}/ic_launcher.png ${size}x${size}`);
}
await browser.close();
