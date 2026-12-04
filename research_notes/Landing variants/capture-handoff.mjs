// Frames of the constellation's hand-off into the study loop's pinned stage,
// fine-grained, to judge whether the move is smooth and stays in its frame.
//   node capture-handoff.mjs <outDir> [viewports=1440x900,1728x1117] [stepShare=0.04]
// From 1.2 screens before the act's end to the stage's first step holding,
// one frame every <stepShare> of a screen (scrolled instantly, then 120 ms
// to settle), as <outDir>/<w>x<h>-<nnn>.png, plus report.json with, per
// frame, the scroll position, the frame's rect, whether anything of the
// act's picture is drawn outside the frame's rect (sampled from the canvas
// wrapper's transformed box), and the opacities the hand-off wrote.
// Then a contact sheet per viewport with ffmpeg (sheet-<w>x<h>.png).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const require = createRequire('/Users/cjxsez/Desktop/Sapling/.claude/worktrees/landing-tree/frontend/package.json');
const { chromium } = require('@playwright/test');
const [out, vps = '1440x900,1728x1117', stepArg = '0.04'] = process.argv.slice(2);
if (!out) { console.error('usage: node capture-handoff.mjs <outDir> [viewports] [stepShare]'); process.exit(2); }
mkdirSync(out, { recursive: true });
const params = new URLSearchParams({ hero: 'a', body: 'stage', more: 'off', screens: 'off', start: 'off', trust: 'off', proof: 'off', extra: 'off' });
const URL = `http://127.0.0.1:3110/?${params}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { url: URL, viewports: {} };
for (const vp of vps.split(',')) {
  const [W, H] = vp.split('x').map(Number);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(5000);
  await page.addStyleTag({ content: 'nav[aria-label="Prototype variants"], [data-slot-picker], nextjs-portal { visibility: hidden !important; }' });
  const geo = await page.evaluate(() => {
    const act = document.getElementById('constellation');
    const loop = document.getElementById('loop');
    const top = (el) => el ? el.getBoundingClientRect().top + window.scrollY : null;
    return { actTop: top(act), actH: act?.offsetHeight ?? null, loopTop: top(loop) };
  });
  // Walk down slowly so the scene and lazy chunks arrive as a visitor's would.
  for (let y = 0; y < (geo.actTop ?? 0) + (geo.actH ?? 0) - 2.2 * H; y += Math.round(H * 0.5)) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await sleep(250); }
  const from = (geo.actTop ?? 0) + (geo.actH ?? 0) - 2.2 * H;
  const to = (geo.loopTop ?? from + 3 * H) + 0.4 * H;
  const step = Math.max(8, Math.round(H * Number(stepArg)));
  const frames = [];
  let n = 0;
  for (let y = Math.round(from); y <= to && n < 120; y += step) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await sleep(140);
    const m = await page.evaluate(() => {
      const frame = document.querySelector('#loop [data-stage-frame], #loop [data-landing-frame], #loop [data-testid*="frame"]');
      const fr = frame?.getBoundingClientRect();
      const act = document.getElementById('constellation');
      const screen = act && [...act.children].find((c) => getComputedStyle(c).position === 'sticky');
      const sr = screen?.getBoundingClientRect();
      const cs = screen ? getComputedStyle(screen) : null;
      const loop = document.getElementById('loop');
      return {
        frame: fr ? { l: Math.round(fr.left), t: Math.round(fr.top), r: Math.round(fr.right), b: Math.round(fr.bottom) } : null,
        actScreen: sr ? { l: Math.round(sr.left), t: Math.round(sr.top), r: Math.round(sr.right), b: Math.round(sr.bottom), clip: cs.clipPath, transform: cs.transform, opacity: cs.opacity, visibility: cs.visibility } : null,
        loopOpacity: loop ? getComputedStyle(loop).opacity : null,
      };
    });
    const file = `${out}/${W}x${H}-${String(n).padStart(3, '0')}.png`;
    await page.screenshot({ path: file });
    frames.push({ y, file, ...m });
    n++;
  }
  report.viewports[`${W}x${H}`] = { geo, step, errors, frames };
  try {
    const cols = 6;
    execFileSync('/opt/homebrew/bin/ffmpeg', ['-y', '-loglevel', 'error', '-start_number', '0', '-i', `${out}/${W}x${H}-%03d.png`, '-vf', `scale=360:-1,tile=${cols}x${Math.ceil(n / cols)}`, '-frames:v', '1', `${out}/sheet-${W}x${H}.png`]);
  } catch (e) { report.viewports[`${W}x${H}`].sheetError = String(e).slice(0, 200); }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(Object.fromEntries(Object.entries(report.viewports).map(([k, v]) => [k, { frames: v.frames.length, errors: v.errors.length }]))));
