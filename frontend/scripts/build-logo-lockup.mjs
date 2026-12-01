#!/usr/bin/env node
//
// Builds public/sapling-word-icon.png: the Sapling symbol beside the wordmark,
// the lockup for headers and documents (design-system/assets.json lists it
// under Logos). Also public/sapling-word-icon-white.png, the same lockup in
// white for dark grounds (the README shows it in GitHub's dark theme), white
// the way the nav rail whitens the symbol.
//
// Both drawings are the originals in public/design/sapling/originals/. The
// lockup sets them the way the brand boards do:
//
//   - the symbol stands on the wordmark's baseline, a hair below it as the
//     round letters do, and rises a third above the capitals;
//   - the space between them is about a fifth of the symbol's width.
//
// Documents and email clients can't be trusted with SVG, so a real browser
// (Playwright's Chromium, already installed for the E2E lane) draws the two
// into one transparent PNG. Re-run after changing either drawing:
//
//   cd frontend && node scripts/build-logo-lockup.mjs

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGINALS = join(FRONTEND, "public", "design", "sapling", "originals");
const OUT = join(FRONTEND, "public", "sapling-word-icon.png");
const OUT_WHITE = join(FRONTEND, "public", "sapling-word-icon-white.png");

// Each drawing's own frame (its viewBox) and where to load it from.
function original(file) {
  const path = join(ORIGINALS, file);
  const [, , w, h] = readFileSync(path, "utf8").match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  return { w, h, href: pathToFileURL(path).href };
}
const word = original("logo-letters.svg");
const symbol = original("logo-symbol.svg");

// Measured on logo-letters.svg, in its own units: the line the letters stand
// on, and the top of the capital S.
const BASELINE = 299;
const CAP_TOP = 4;

// Everything below is in the wordmark's units, with its frame's top at 0.
const SYMBOL_H = 1.34 * (BASELINE - CAP_TOP);
const SYMBOL_W = SYMBOL_H * (symbol.w / symbol.h);
const SYMBOL_TOP = BASELINE + 1.5 - SYMBOL_H; // above the frame: the symbol is the taller of the two
const GAP = 62;
const UNITS_W = SYMBOL_W + GAP + word.w;
const UNITS_H = word.h - SYMBOL_TOP;

// Shown 543px wide, the width this file has always had; drawn at 2x. The few
// pixels of padding keep the soft edge of each shape inside the picture.
const W = 543;
const PAD = 4;
const SCALE = (W - 2 * PAD) / UNITS_W;
const H = Math.ceil(UNITS_H * SCALE) + 2 * PAD;
const px = (units) => `${(units * SCALE).toFixed(3)}px`;

function page() {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; padding: 0; background: transparent; }
#lockup { position: relative; width: ${W}px; height: ${H}px; }
#lockup img { position: absolute; display: block; }
#symbol { left: ${PAD}px; top: ${PAD}px; width: ${px(SYMBOL_W)}; height: ${px(SYMBOL_H)}; }
#word { left: calc(${PAD}px + ${px(SYMBOL_W + GAP)}); top: calc(${PAD}px + ${px(-SYMBOL_TOP)}); width: ${px(word.w)}; height: ${px(word.h)}; }
</style></head><body>
<div id="lockup">
  <img id="symbol" src="${symbol.href}" alt="">
  <img id="word" src="${word.href}" alt="Sapling">
</div>
</body></html>`;
}

const dir = mkdtempSync(join(tmpdir(), "logo-lockup-"));
try {
  const html = join(dir, "lockup.html");
  writeFileSync(html, page());
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
    await tab.goto(pathToFileURL(html).href);
    await tab.waitForFunction(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0));
    await tab.locator("#lockup").screenshot({ path: OUT, type: "png", omitBackground: true });
    await tab.addStyleTag({ content: "#lockup img { filter: brightness(0) invert(1); }" });
    await tab.locator("#lockup").screenshot({ path: OUT_WHITE, type: "png", omitBackground: true });
  } finally {
    await browser.close();
  }
  console.log(`wrote ${OUT} and ${OUT_WHITE} (${W * 2}x${H * 2})`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
