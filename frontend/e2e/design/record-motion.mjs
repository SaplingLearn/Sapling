/**
 * Record the PROTOTYPE's motion, and put it beside the app's.
 *
 *   node e2e/design/record-motion.mjs
 *
 * Run it from frontend/. It plays one fixed sequence in the simulator
 * (docs/design/quiz-v2-reference/Quiz Simulation.dc.html) with a video
 * running: a right answer checked, Continue, a wrong answer checked, Try
 * again, the leave dialog, the key card, "How to answer". Unlike
 * `capture-prototype.mjs` nothing is held or seeded here: the simulator's
 * own timers run as written, because the timing is what is being recorded.
 *
 * It writes `out/motion/prototype.webm`, copies the app's recording of the
 * same sequence to `out/motion/app.webm` if `e2e/quiz-v2-report.spec.ts`
 * has been run (it leaves a video in `test-results/`), and writes
 * `out/motion/index.html`, which plays the two side by side from one Play
 * button. Open that file in a browser.
 *
 * This is a recording for a person to watch. The numbers (which animation,
 * how long, on what curve) are asserted by `e2e/quiz-v2-motion.spec.ts`.
 */
import { chromium } from "playwright";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REF = path.resolve(HERE, "../../../docs/design/quiz-v2-reference");
const PAGE_FILE = "Quiz Simulation.dc.html";
/** The one size at which the simulator draws its 1440x900 stage at 1:1. */
const VIEWPORT = { width: 1708, height: 924 };
const OUT = path.join(HERE, "out/motion");
const RAW = path.join(OUT, "_raw");
const CACHE = path.join(HERE, "out/prototype/_cache");
const RESULTS = path.resolve(HERE, "../../test-results");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".json": "application/json",
};

function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? "/").split("?")[0]);
    const file = path.normalize(path.join(REF, rel));
    if (!file.startsWith(REF + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/** The simulator's two CDN scripts, from the capture harness's cache. */
async function external(url) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, url.replace(/^https?:\/\//, "").replace(/[^a-zA-Z0-9._-]/g, "_"));
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(file, buf);
  return buf;
}

async function recordPrototype() {
  fs.rmSync(RAW, { recursive: true, force: true });
  fs.mkdirSync(RAW, { recursive: true });
  const server = await serve();
  const port = server.address().port;
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    recordVideo: { dir: RAW, size: VIEWPORT },
  });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
    try {
      const body = await external(route.request().url());
      await route.fulfill({ status: 200, body, headers: { "content-type": "text/javascript; charset=utf-8", "access-control-allow-origin": "*" } });
    } catch {
      await route.abort();
    }
  });
  const page = await context.newPage();
  const wait = (ms) => page.waitForTimeout(ms);
  try {
    await page.goto(`http://127.0.0.1:${port}/${encodeURIComponent(PAGE_FILE)}`);
    const panel = page.locator("xpath=//span[normalize-space()='Simulator']/ancestor::div[2]");
    await panel.getByRole("button", { name: "Restart" }).waitFor();
    const footer = page.locator("footer").first();
    const answer = page.locator("xpath=//h2/parent::div/following-sibling::div[1]").first();
    const verdict = page.locator('[role="status"]');
    const fresh = async () => {
      await panel.getByRole("button", { name: "Restart", exact: true }).click();
      await wait(300);
      await panel.getByRole("button", { name: "Auto (grade it)", exact: true }).click();
      await panel.getByRole("button", { name: /^Q1(?!\d)/ }).click();
      await page.locator("h2", { hasText: "What holds sister chromatids together" }).waitFor();
    };

    // A right answer, checked, then Continue.
    await fresh();
    await wait(900);
    await answer.getByRole("radio", { name: "Cohesin proteins at the centromere", exact: true }).click();
    await wait(400);
    await footer.getByRole("radio", { name: "Certain", exact: true }).click();
    await wait(400);
    await footer.getByRole("button", { name: /^Check$/ }).click();
    await verdict.first().waitFor();
    await wait(1500);
    await footer.getByRole("button", { name: /Continue/ }).click();
    await wait(1500);

    // A wrong answer, checked, then Try again.
    await fresh();
    await wait(700);
    await answer.getByRole("radio", { name: "Spindle fibers", exact: true }).click();
    await wait(400);
    await footer.getByRole("radio", { name: "Certain", exact: true }).click();
    await wait(400);
    await footer.getByRole("button", { name: /^Check$/ }).click();
    await verdict.first().waitFor();
    await wait(1500);
    await footer.getByRole("button", { name: /Try again/ }).click();
    await wait(1000);

    // What opens over the question.
    await page.getByRole("button", { name: "Leave session" }).click();
    await wait(900);
    await page.keyboard.press("Escape");
    await wait(500);
    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await wait(900);
    await page.keyboard.press("Escape");
    await wait(500);
    await page.getByRole("button", { name: "How to answer this question" }).click();
    await wait(900);
    await page.keyboard.press("Escape");
    await wait(500);
  } finally {
    const video = page.video();
    await context.close();
    if (video) fs.copyFileSync(await video.path(), path.join(OUT, "prototype.webm"));
    await browser.close();
    server.close();
    fs.rmSync(RAW, { recursive: true, force: true });
  }
}

/** The newest video the report spec's motion test left behind, if any. */
function collectApp() {
  if (!fs.existsSync(RESULTS)) return false;
  const videos = fs
    .readdirSync(RESULTS)
    .filter((dir) => dir.startsWith("quiz-v2-report-") && dir.includes("motion"))
    .map((dir) => path.join(RESULTS, dir, "video.webm"))
    .filter((file) => fs.existsSync(file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (videos.length === 0) return false;
  fs.copyFileSync(videos[0], path.join(OUT, "app.webm"));
  return true;
}

const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>Quiz v2 motion: the simulation beside the app</title>
<style>
  body { margin: 0; padding: 20px; background: #1a1814; color: #f4efe4; font: 15px/1.5 system-ui, sans-serif; }
  .row { display: flex; gap: 16px; align-items: flex-start; }
  figure { margin: 0; flex: 1; min-width: 0; }
  video { width: 100%; background: #000; }
  button, select { font: inherit; padding: 6px 14px; margin: 0 8px 14px 0; }
  p { max-width: 80ch; color: #cfc8b8; }
</style>
<button id="play">Play both</button>
<button id="restart">From the start</button>
<label>Speed <select id="rate"><option>1</option><option>0.5</option><option>0.25</option></select></label>
<div class="row">
  <figure><figcaption>The simulation (its 1440x900 stage, in its 1708x924 page)</figcaption><video id="a" src="prototype.webm" muted playsinline controls></video></figure>
  <figure><figcaption>The app (1440x900, fixture questions)</figcaption><video id="b" src="app.webm" muted playsinline controls></video></figure>
</div>
<p>Both run the same sequence: a right answer checked, Continue, a wrong answer checked, Try again, the leave dialog, the key card, "How to answer". They are two recordings and not one, so a step can start a few frames apart; compare how each thing moves, not when it starts. The simulation waits 750ms on Check by design; the app waits for its server.</p>
<script>
  const a = document.getElementById("a"), b = document.getElementById("b");
  const both = (fn) => [a, b].forEach(fn);
  document.getElementById("play").onclick = () => both((v) => (v.paused ? v.play() : v.pause()));
  document.getElementById("restart").onclick = () => both((v) => { v.currentTime = 0; v.play(); });
  document.getElementById("rate").onchange = (e) => both((v) => { v.playbackRate = Number(e.target.value); });
</script>
`;

fs.mkdirSync(OUT, { recursive: true });
await recordPrototype();
const app = collectApp();
fs.writeFileSync(path.join(OUT, "index.html"), PAGE);
console.log(`prototype.webm written${app ? ", app.webm copied" : "; no app recording found (run e2e/quiz-v2-report.spec.ts with QUIZ_V2_REPORT=1)"}`);
console.log(`open ${path.join(OUT, "index.html")}`);
