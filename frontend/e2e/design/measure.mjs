/**
 * Measure a quiz screen's layout boxes, in the design and in the app, and
 * print the differences (handoff §3.5).
 *
 *   node e2e/design/measure.mjs
 *
 * §3.5 asks for a visual diff "at 1440×900 ... Tolerance: layout boxes within
 * 2px; colours exact." This measures rather than diffing pixels, for two
 * reasons:
 *
 *  - The content differs on purpose. The prototype asks about meiosis; a real
 *    session asks about whatever the student uploaded. A pixel diff of two
 *    different questions is 100% different and tells you nothing.
 *  - A number is reviewable. "option row 68px, design says 60" is a thing to
 *    fix; "the screenshots differ" is not.
 *
 * **The prototype is scaled and this is why the numbers were confusing.** It
 * renders the Simulation at `min((innerWidth - 268) / 1440, (innerHeight - 24)
 * / 900)` so it fits beside the reviewer panel. In a 1536-wide window that is
 * 0.88, so everything on screen is 12% smaller than its own design value, and
 * an app rendered at true size looks "too large" beside it. Two defences: the
 * design window is opened at 1708×924 so the scale is exactly 1, and the
 * numbers come from `getComputedStyle`, which reports the value before any
 * transform. §3.1 forbids scaling in production, so the app is measured at
 * 1440×900 with no transform at all.
 */
import { chromium } from "playwright";

const DESIGN = process.env.DESIGN_URL ?? "http://127.0.0.1:4173";
const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.API_URL ?? "http://localhost:5050";
const USER = process.env.QUIZ_USER ?? "user_101943847465851028450";

/** The design's own frame: 1440×900 at 1×. */
const VIEWPORT = { width: 1440, height: 900 };
/** 1440 + the 268px reviewer panel, 900 + 24, so the prototype's scale is 1. */
const DESIGN_VIEWPORT = { width: 1708, height: 924 };

const PROPS = [
  "width",
  "height",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "borderRadius",
  "paddingLeft",
  "gap",
  "color",
  "backgroundColor",
];

/**
 * Read named elements' boxes.
 *
 * Four ways to find one, because the design has no test ids and guessing an
 * ancestor depth produced nonsense (a "Check button" 22px tall was the label
 * span inside it):
 *
 *   sel          a CSS selector (our side, which has test ids)
 *   text         exact text of a leaf element
 *   contains     leaf element whose text starts with this
 *   closest      from whatever was found, the nearest matching ancestor
 *   upToWidth    from whatever was found, climb until the box is this wide
 */
async function boxes(page, finders) {
  return page.evaluate(
    ({ finders, PROPS }) => {
      const leaves = () => [...document.querySelectorAll("*")].filter((e) => !e.children.length);
      const out = {};
      for (const [name, how] of Object.entries(finders)) {
        let el = null;
        if (how.sel) el = document.querySelector(how.sel);
        else if (how.text) el = leaves().find((e) => e.textContent.trim() === how.text);
        else if (how.contains)
          el = leaves().find((e) => e.textContent.trim().startsWith(how.contains));
        if (el && how.closest) el = el.closest(how.closest) ?? el;
        if (el && how.styled) {
          // Climb to the first ancestor that is drawn — a pill, a card, a
          // button. Comparing a text span on one side against the pill that
          // contains it on the other is how "border-radius 0 vs 33554400px"
          // happens.
          let n = el;
          for (let i = 0; i < 4 && n.parentElement; i++) {
            const cs = getComputedStyle(n);
            const drawn =
              cs.backgroundColor !== "rgba(0, 0, 0, 0)" ||
              parseFloat(cs.borderRadius) > 0 ||
              parseFloat(cs.borderTopWidth) > 0;
            if (drawn) break;
            n = n.parentElement;
          }
          el = n;
        }
        if (el && how.upToWidth) {
          while (el.parentElement && el.getBoundingClientRect().width < how.upToWidth) {
            el = el.parentElement;
          }
        }
        if (!el) {
          out[name] = null;
          continue;
        }
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        out[name] = {
          ...Object.fromEntries(PROPS.map((prop) => [prop, cs[prop]])),
          width: Math.round(r.width * 10) / 10 + "px",
          height: Math.round(r.height * 10) / 10 + "px",
        };
      }
      return out;
    },
    { finders, PROPS },
  );
}

function diff(design, ours) {
  const rows = [];
  for (const key of Object.keys(design)) {
    const d = design[key];
    const o = ours[key];
    if (!d) {
      rows.push([key, "—", "design: not found", ""]);
      continue;
    }
    if (!o) {
      rows.push([key, "—", "ours: NOT FOUND", "missing"]);
      continue;
    }
    for (const prop of Object.keys(d)) {
      const a = d[prop];
      const b = o[prop];
      if (a === b) continue;
      const na = parseFloat(a);
      const nb = parseFloat(b);
      // §3.5: boxes within 2px; colours exact.
      const numeric = Number.isFinite(na) && Number.isFinite(nb);
      if (numeric && Math.abs(na - nb) <= 2) continue;
      rows.push([`${key}.${prop}`, a, b, numeric ? `${(nb - na > 0 ? "+" : "")}${(nb - na).toFixed(1)}` : "≠"]);
    }
  }
  return rows;
}

const b = await chromium.launch();

// ── the design, at true scale ───────────────────────────────────────────────
const dctx = await b.newContext({ viewport: DESIGN_VIEWPORT });
const dpage = await dctx.newPage();
await dpage.goto(`${DESIGN}/Quiz%20Simulation.dc.html`);
await dpage.waitForTimeout(2000);
// The prototype opens on the Study Hub. Its reviewer panel is how a reviewer
// reaches a question - never built, but it is the only way in from here.
// Found by text rather than accessible name: the panel stacks "Q1" and its
// type in two spans, so the name has no word boundary after the number.
await dpage.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find((x) =>
    /^Q1(\D|$)/.test(x.textContent.trim()),
  );
  if (btn) btn.click();
});
await dpage.waitForTimeout(1500);
const scale = await dpage.evaluate(() => {
  const host = document.querySelector('[style*="transform"]');
  return host ? getComputedStyle(host).transform : "none";
});

const designBoxes = await boxes(dpage, {
  column: {
    text: "What holds sister chromatids together until anaphase?",
    upToWidth: 900,
  },
  stem: { text: "What holds sister chromatids together until anaphase?" },
  option: { text: "Spindle fibers", closest: "button,label,li" },
  chipConcept: { text: "Mitosis", styled: true },
  prereqBanner: {
    text: "Let's check the foundation first: Mitosis",
    upToWidth: 900,
  },
  wagerCaption: { text: "Set before you check" },
  check: { text: "Check", closest: "button" },
  hint: { contains: "Hint", styled: true },
  footer: { text: "Check", closest: "button", upToWidth: 1300 },
});

// ── the app, at 1440×900, no transform ─────────────────────────────────────
const actx = await b.newContext({ viewport: VIEWPORT });
await actx.request.post(`${API}/api/auth/test-login`, {
  data: { user_id: USER },
  headers: { Origin: API },
});
const apage = await actx.newPage();
const session = process.env.SESSION_ID;
await apage.goto(session ? `${APP}/quiz/session/${session}?from=hub` : `${APP}/quiz?from=hub`);
await apage.waitForTimeout(3500);
// Session start → the question.
const start = apage.getByRole("button", { name: /Start session/i });
if (await start.count()) {
  await start.first().click();
  await apage.waitForTimeout(2500);
}

// §3.5 forbids scaling the UI. Only a SCALE on an ancestor of the quiz
// counts: a spinner rotating inside it is motion, not layout.
const appScale = await apage.evaluate(() => {
  let n = document.querySelector('[data-testid="quiz-v2-root"]') ?? document.body;
  for (; n && n !== document.documentElement; n = n.parentElement) {
    const t = getComputedStyle(n).transform;
    if (!t || t === "none") continue;
    const m = t.match(/matrix\(([^)]+)\)/);
    if (!m) continue;
    const [a, , , d] = m[1].split(",").map(Number);
    const sx = Math.hypot(a, Number(m[1].split(",")[1]));
    const sy = Math.hypot(Number(m[1].split(",")[2]), d);
    if (Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01) return t;
  }
  return "none";
});

const where = await apage.evaluate(() => ({
  url: location.pathname,
  screen: document.querySelector('[data-testid="quiz-v2-root"]')?.dataset.screen ?? null,
  ids: [...document.querySelectorAll('[data-testid]')]
    .map((e) => e.dataset.testid)
    .filter((t) => t.startsWith('quiz-v2'))
    .slice(0, 12),
}));
console.log('app is on:', JSON.stringify(where));

const appBoxes = await boxes(apage, {
  column: { sel: '[data-testid="quiz-v2-question"]' },
  stem: { sel: '[data-testid="quiz-v2-prompt"]' },
  option: { sel: '[data-testid*="-option-0"]', closest: "button,label,li" },
  chipConcept: { sel: '[data-testid="quiz-v2-meta"] > *' },
  prereqBanner: { sel: '[data-testid="quiz-v2-warmup"]' },
  wagerCaption: { sel: '[data-testid="quiz-v2-wager-caption"]' },
  check: { sel: '[data-testid="quiz-v2-check"]', closest: "button" },
  hint: { sel: '[data-testid="quiz-v2-hint"]', closest: "button" },
  footer: { sel: '[data-testid="quiz-v2-footer"]' },
});

console.log(`design viewport ${DESIGN_VIEWPORT.width}x${DESIGN_VIEWPORT.height}  transform: ${scale}`);
console.log(`app    viewport ${VIEWPORT.width}x${VIEWPORT.height}  transform: ${appScale}`);
if (appScale !== "none") console.log("!! §3.5: production must not use transform: scale");
console.log();

const rows = diff(designBoxes, appBoxes);
if (!rows.length) {
  console.log("every measured box is within §3.5's 2px tolerance");
} else {
  const w = (i) => Math.max(...rows.map((r) => String(r[i]).length), 6);
  const [a, c, d] = [w(0), w(1), w(2)];
  console.log(
    "what".padEnd(a) + "  " + "design".padEnd(c) + "  " + "ours".padEnd(d) + "  diff",
  );
  for (const r of rows) {
    console.log(
      String(r[0]).padEnd(a) + "  " + String(r[1]).padEnd(c) + "  " + String(r[2]).padEnd(d) + "  " + r[3],
    );
  }
  console.log(`\n${rows.length} differences`);
}

await b.close();
