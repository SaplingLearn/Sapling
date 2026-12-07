/**
 * Put the app's screenshot of a state beside the prototype's.
 *
 *   node e2e/design/pair.mjs                    # every state both folders have
 *   node e2e/design/pair.mjs session-mc         # ids starting with
 *
 * Run it from frontend/. It reads `out/prototype/<id>.png` (written by
 * `capture-prototype.mjs`) and `out/app/<id>.png` (written by
 * `e2e/quiz-v2-design.spec.ts`) and writes `out/pairs/<id>.png`: the design
 * on the left, the app on the right, each under its own label, at 1:1.
 *
 * The two are the same 1440x900 frame, so anything that sits somewhere else
 * is visible by looking across. It is a picture for a person; the numbers
 * are the spec's job (`out/report/<id>.md`).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROTOTYPE = path.join(HERE, "out/prototype");
const APP = path.join(HERE, "out/app");
const PAIRS = path.join(HERE, "out/pairs");

const LABEL = 36;
const GAP = 24;
const PAPER = { r: 26, g: 24, b: 20, alpha: 1 };

/** A strip of text as an image: sharp draws SVG, and SVG draws text. */
function label(text, width) {
  const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${LABEL}">` +
      `<text x="0" y="24" font-family="sans-serif" font-size="18" font-weight="600" fill="#f4efe4">${safe}</text>` +
      "</svg>",
  );
}

async function pair(id) {
  const design = sharp(path.join(PROTOTYPE, `${id}.png`));
  const app = sharp(path.join(APP, `${id}.png`));
  const [d, a] = await Promise.all([design.metadata(), app.metadata()]);
  const width = d.width + GAP + a.width;
  const height = LABEL + Math.max(d.height, a.height);
  await sharp({ create: { width, height, channels: 4, background: PAPER } })
    .composite([
      { input: label(`design: ${id} (${d.width}x${d.height})`, d.width), left: 0, top: 0 },
      { input: label(`app (${a.width}x${a.height})`, a.width), left: d.width + GAP, top: 0 },
      { input: await design.toBuffer(), left: 0, top: LABEL },
      { input: await app.toBuffer(), left: d.width + GAP, top: LABEL },
    ])
    .png()
    .toFile(path.join(PAIRS, `${id}.png`));
}

const prefix = process.argv[2] ?? "";
if (!fs.existsSync(APP)) {
  console.error(`no app screenshots in ${APP}: run e2e/quiz-v2-design.spec.ts first`);
  process.exit(2);
}
const ids = fs
  .readdirSync(APP)
  .filter((name) => name.endsWith(".png"))
  .map((name) => name.slice(0, -4))
  .filter((id) => id.startsWith(prefix) && fs.existsSync(path.join(PROTOTYPE, `${id}.png`)));

fs.mkdirSync(PAIRS, { recursive: true });
for (const id of ids) {
  await pair(id);
  console.log(`  paired ${id}`);
}
console.log(`${ids.length} pairs -> ${PAIRS}`);
