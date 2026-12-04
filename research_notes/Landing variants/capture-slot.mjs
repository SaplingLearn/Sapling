// Captures one compared section (a slot of the stage body), the same way for
// every builder and critic.
//   node capture-slot.mjs <slot> <variant> <outDir> [viewports=1440x900,1288x800,390x844]
// Opens /?hero=a&body=stage with every other slot off, scrolls from a little
// above the slot to a little past it in 0.5-screen steps, and writes
// <outDir>/<w>x<h>-<n>.png (normal motion), <w>x<h>-rm-<n>.png (reduced
// motion) and report.json (the slot's height in screens, console errors, its
// visible text, scroll positions). Read-only against http://127.0.0.1:3110.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire('/Users/cjxsez/Desktop/Sapling/.claude/worktrees/landing-tree/frontend/package.json');
const { chromium } = require('@playwright/test');
const [slot, variant, out, vps = '1440x900,1288x800,390x844'] = process.argv.slice(2);
if (!slot || !variant || !out) { console.error('usage: node capture-slot.mjs <slot> <variant> <outDir> [viewports]'); process.exit(2); }
const SLOTS = ['more', 'screens', 'start', 'trust', 'proof', 'extra'];
mkdirSync(out, { recursive: true });
const params = new URLSearchParams({ hero: 'a', body: 'stage' });
for (const s of SLOTS) params.set(s, s === slot ? variant : 'off');
const URL = `http://127.0.0.1:3110/?${params}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const report = { slot, variant, url: URL, viewports: {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const vp of vps.split(',')) {
  const [W, H] = vp.split('x').map(Number);
  for (const reduced of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: W < 800, isMobile: W < 800 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    let ok = false;
    for (let attempt = 0; attempt < 5 && !ok; attempt++) {
      await page.goto(URL, { waitUntil: 'domcontentloaded' });
      await sleep(4000);
      ok = !(await page.evaluate(() => !!document.querySelector('nextjs-portal')?.shadowRoot?.querySelector('[data-nextjs-dialog], [data-nextjs-error-overlay]')));
      if (!ok) await sleep(15000);
    }
    await page.addStyleTag({ content: 'nav[aria-label="Prototype variants"], [data-slot-picker], nextjs-portal { visibility: hidden !important; }' });
    // Walk down to the slot so lazy parts and scroll-driven state arrive in order.
    const box = async () => page.evaluate((s) => {
      const el = document.querySelector(`[data-slot="${s}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height, text: el.innerText.slice(0, 4000) };
    }, slot);
    let b = await box();
    for (let y = 0; b && y < b.top - H; y += H) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await sleep(150); b = await box(); }
    await sleep(1500);
    b = await box();
    if (!b) { errors.push(`slot ${slot} not found`); }
    const shots = [];
    if (b) {
      const step = Math.round(H * 0.5);
      let n = 0;
      for (let y = Math.max(0, b.top - Math.round(H * 0.25)); y < b.top + b.height + H * 0.1 && n < 40; y += step) {
        await page.evaluate((yy) => window.scrollTo(0, yy), y);
        await sleep(reduced ? 500 : 1400);
        const file = `${out}/${W}x${H}${reduced ? '-rm' : ''}-${String(n).padStart(2, '0')}.png`;
        await page.screenshot({ path: file });
        shots.push({ y, file });
        n++;
      }
      b = await box();
    }
    report.viewports[`${W}x${H}${reduced ? '-rm' : ''}`] = { screens: b ? +(b.height / H).toFixed(2) : null, errors, text: b?.text ?? '', shots };
    await ctx.close();
  }
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(Object.fromEntries(Object.entries(report.viewports).map(([k, v]) => [k, { screens: v.screens, errors: v.errors.length, shots: v.shots.length }]))));
