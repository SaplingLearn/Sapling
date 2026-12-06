#!/usr/bin/env node
/*
 * Play the Graph Mode prototype and screenshot its states, at any desktop size.
 *
 *   node docs/design/graph-mode-prototype/shoot.cjs                      # 1440x900 and 1920x1080 into /tmp/graph-mode-proto
 *   node docs/design/graph-mode-prototype/shoot.cjs --size 1280x720 --size 2560x1440 --out /tmp/shots
 *   node docs/design/graph-mode-prototype/shoot.cjs --serve              # only serve the folder, then open it yourself
 *
 * It serves this folder on 127.0.0.1 itself (the pages do not work over file://) and needs no
 * internet: React, ReactDOM, Babel and both fonts are in _runtime/. Playwright comes from the
 * environment, or from frontend/node_modules (@playwright/test).
 *
 * Each state is reached the way a student reaches it, with real mouse and keyboard input on
 * Main-any-size.dc.html, which opens straight into Graph Mode and fills the window. Compare
 * your build against these at the same size.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const HERE = __dirname;
const REPO = path.resolve(HERE, '..', '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.woff2': 'font/woff2', '.txt': 'text/plain' };

function serve(port) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'Main-any-size.dc.html';
    const file = path.resolve(HERE, rel);
    if (!file.startsWith(HERE + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok(server)));
}

function loadChromium() {
  try { return require('playwright').chromium; } catch (e) { /* fall through */ }
  const req = createRequire(path.join(REPO, 'frontend', 'package.json'));
  return req('@playwright/test').chromium;
}

const args = process.argv.slice(2);
const opt = (name) => { const out = []; args.forEach((a, i) => { if (a === name && args[i + 1]) out.push(args[i + 1]); }); return out; };
const SIZES = (opt('--size').length ? opt('--size') : ['1440x900', '1920x1080']).map((s) => s.split('x').map(Number));
const OUT = opt('--out')[0] || '/tmp/graph-mode-proto';
const PORT = Number(opt('--port')[0] || 8931);
const PAGE = opt('--page')[0] || 'Main-any-size.dc.html';

const TOOLS = '[aria-label="Map tools"]';
// Each step: a name, and what a student does to get there.
const STEPS = [
  ['01-open-ready-now', async () => {}],
  ['02-ready-row-hover', async (p) => { const r = await p.locator('[data-row]').first().boundingBox(); await p.mouse.move(r.x + 40, r.y + r.height / 2, { steps: 4 }); }],
  ['03-by-exam-day', async (p) => { await p.mouse.move(5, 5); await p.getByText('By exam day', { exact: true }).first().click(); }],
  ['04-bridges', async (p) => { await p.getByText('Bridges', { exact: true }).first().click(); }],
  ['05-bridge-arc', async (p) => { const r = await p.locator('[data-row]').first().boundingBox(); await p.mouse.move(r.x + 40, r.y + r.height / 2, { steps: 4 }); }],
  ['06-back-to-ready-now', async (p) => { await p.mouse.move(5, 5); await p.getByText('Ready now', { exact: true }).first().click(); }],
  ['07-concept-hover', async (p) => { const b = await p.locator('[aria-label^="Mathematical Induction"]').first().boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 }); }],
  ['08-concept-click-clov', async (p) => { const b = await p.locator('[aria-label^="Mathematical Induction"]').first().boundingBox(); await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(5000); }],
  ['09-zoomed-out-far', async (p) => { await p.mouse.move(5, 5); for (let i = 0; i < 6; i++) await p.locator(TOOLS + ' [aria-label="Zoom out"]').click(); }],
  ['10-fit', async (p) => { await p.locator(TOOLS + ' [aria-label="See the whole map"]').click(); }],
  ['11-key-tab', async (p) => { await p.locator('[aria-label="Map"]').getByText('Key', { exact: true }).click(); }],
  ['12-search', async (p) => { await p.locator(TOOLS + ' [aria-label="Search concepts"]').click(); await p.keyboard.type('Rec'); }],
  ['13-search-closed', async (p) => { await p.keyboard.press('Escape'); await p.locator('[aria-label="Map"]').getByText('Map', { exact: true }).click(); }],
  ['14-lasso', async (p) => {
    await p.locator('[aria-label="Circle concepts to quiz together"]').click();
    const vp = p.viewportSize(); const cx = vp.width / 2 + 300, cy = vp.height / 2 + 150; const pts = [];
    for (let i = 0; i <= 28; i++) { const a = (i / 28) * 2 * Math.PI; pts.push([cx + 190 * Math.cos(a), cy + 130 * Math.sin(a)]); }
    await p.mouse.move(pts[0][0], pts[0][1]); await p.mouse.down(); for (const q of pts) await p.mouse.move(q[0], q[1], { steps: 2 }); await p.mouse.up();
  }],
];

(async () => {
  const server = await serve(PORT);
  const base = `http://127.0.0.1:${PORT}/`;
  if (args.includes('--serve')) {
    console.log(`Serving ${HERE} at ${base}\n  ${base}Main-any-size.dc.html (fills the window, opens in Graph Mode)\n  ${base}Main.dc.html (the original 1440x900 board; it opens on a dashboard stand-in: do not build that)\n  ${base}Signals.dc.html\n  ${base}Voice.dc.html\nCtrl+C to stop.`);
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const chromium = loadChromium();
  const browser = await chromium.launch();
  for (const [w, h] of SIZES) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + encodeURIComponent(PAGE));
    await page.waitForTimeout(6000);
    for (const [name, act] of STEPS) {
      try { await act(page); await page.waitForTimeout(2200); }
      catch (e) { console.log(`  ${w}x${h} ${name}: could not reach this state (${e.message.split('\n')[0]})`); continue; }
      const file = path.join(OUT, `${w}x${h}-${name}.png`);
      await page.screenshot({ path: file });
      console.log(file);
    }
    if (errors.length) console.log(`  page errors at ${w}x${h}:`, errors.slice(0, 5));
    await page.close();
  }
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
