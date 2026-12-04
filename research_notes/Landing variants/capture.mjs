// Captures one landing body below the hero, the same way for every critic.
//   node capture.mjs <bodyKey> <outDir> [viewports=1440x900,1288x800,390x844]
// Writes <outDir>/<w>x<h>-<n>.png (scrolling in 0.6-screen steps from the end
// of the hero to the footer, normal motion), <w>x<h>-rm-<n>.png (reduced
// motion), and report.json (body height in screens, console errors, the
// visible text of the body, and the scroll positions).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire('/Users/cjxsez/Desktop/Sapling/.claude/worktrees/landing-tree/frontend/package.json');
const { chromium } = require('@playwright/test');
const [key, out, vps = '1440x900,1288x800,390x844'] = process.argv.slice(2);
if (!key || !out) { console.error('usage: node capture.mjs <bodyKey> <outDir> [viewports]'); process.exit(2); }
mkdirSync(out, { recursive: true });
const URL = `http://127.0.0.1:3110/?hero=a&body=${key}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const report = { key, url: URL, viewports: {} };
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
      if (!ok) await sleep(20000);
    }
    await page.addStyleTag({ content: 'nav[aria-label="Prototype variants"], nextjs-portal { visibility: hidden !important; }' });
    const info = await page.evaluate(() => {
      const hero = document.querySelector('section');
      const start = hero ? hero.getBoundingClientRect().bottom + window.scrollY : window.innerHeight;
      const footer = document.querySelector('footer');
      const end = footer ? footer.getBoundingClientRect().top + window.scrollY : document.documentElement.scrollHeight;
      return { start, end };
    });
    const step = Math.round(H * 0.6);
    const shots = [];
    let n = 0;
    for (let y = Math.max(0, info.start - Math.round(H * 0.3)); y < info.end + H * 0.5 && n < 60; y += step) {
      await page.evaluate((yy) => window.scrollTo(0, yy), y);
      await sleep(reduced ? 500 : 1300);
      const file = `${out}/${W}x${H}${reduced ? '-rm' : ''}-${String(n).padStart(2, '0')}.png`;
      await page.screenshot({ path: file });
      shots.push({ y, file });
      n++;
    }
    const text = await page.evaluate(({ start, end }) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const parts = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const el = node.parentElement;
        if (!el || !node.textContent.trim()) continue;
        const r = el.getBoundingClientRect();
        const y = r.top + window.scrollY;
        if (y < start || y > end) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        parts.push(node.textContent.trim());
      }
      return parts.join(' ').replace(/\s+/g, ' ');
    }, info);
    report.viewports[`${W}x${H}${reduced ? '-rm' : ''}`] = {
      bodyScreens: +((info.end - info.start) / H).toFixed(2), errors: [...new Set(errors)].slice(0, 20), shots,
      words: text.split(' ').length, text: text.slice(0, 6000),
    };
    await ctx.close();
  }
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(Object.fromEntries(Object.entries(report.viewports).map(([k, v]) => [k, { screens: v.bodyScreens, shots: v.shots.length, errors: v.errors.length, words: v.words }]))));
