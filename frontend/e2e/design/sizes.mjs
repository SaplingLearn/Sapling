/**
 * What the question screen actually measures, element by element.
 *
 *   node e2e/design/sizes.mjs            # at 1440x900, the design's frame
 *   W=2013 H=1040 node e2e/design/sizes.mjs
 *
 * `measure.mjs` compares us against the prototype and needs it running.
 * This one answers a narrower question — "how big is this, really?" — so
 * it needs only the app, and it prints the design's own target beside each
 * number. Those targets are measured values from the prototype at 1:1
 * (handoff §3.3, §4.3), written down here so a reading is reviewable
 * without opening anything.
 */
import { chromium } from "playwright";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.API_URL ?? "http://localhost:5050";
const USER = process.env.QUIZ_USER ?? "user_101943847465851028450";
const W = Number(process.env.W ?? 1440);
const H = Number(process.env.H ?? 900);

/**
 * what to find → [selector, the number to hold it to]
 *
 * Two kinds of target share this column, and the difference matters.
 *
 * "§3.3" / "§measured" are the HANDOFF's own values, read off the
 * prototype at 1:1 in its 1708x924 frame. Those are the authority
 * wherever they still apply.
 *
 * "app" marks a number the owner moved OFF the handoff on 2026-12-06. The
 * prototype's absolute px were drawn around a fixed 1000px column inside a
 * 1708px frame; on a real laptop that column is 69-78% of the screen and
 * the same keys read as oversized, with nowhere left for the question.
 * Each one is matched to its twin in `styles/components.css` instead --
 * the reasoning is in `quizV2/kit.tsx`. These are deliberate deviations
 * from the handoff, written down here so they stay reviewable.
 */
const WANT = {
  column: ['[data-testid="quiz-v2-question"]', "width 1000 (§3.3)"],
  chipConcept: ['[data-testid="quiz-v2-concept"]', "h 28, pad-x 10, 12px/700 (app; §4.3 drew 36)"],
  chipSource: ['[data-testid="quiz-v2-source"]', "h 28, pad-x 10, 12px/700 (app; §4.3 drew 36)"],
  stem: ['[data-testid="quiz-v2-prompt"]', "22px/600 Aleo (app; §4.2 drew 28-30)"],
  option: ['[data-testid*="-option-0"]', "h 48, r14, pad 9/14 (§4.3's compact row)"],
  optionText: ['[data-testid*="-option-0"] span:nth-child(2)', "15px/400 (§4.3's compact row)"],
  hint: ['[data-testid="quiz-v2-hint"]', "h 40, r12, 14px/700 (§4.3's own 40px key)"],
  guide: ['[data-testid="quiz-v2-guide-open"]', "h 40, r12, 14px/700 (§4.3's own 40px key)"],
  skip: ['[data-testid="quiz-v2-skip"]', "h 40, r12, 14px/700 (§4.3's own 40px key)"],
  check: ['[data-testid="quiz-v2-check"]', "h 40, r12, 14px/700, no border (§4.3)"],
  wager: ['[data-testid="quiz-v2-wager"]', "r999, pad 4 (app; §6.4 drew h 50)"],
  wagerOpt: ['[data-testid="quiz-v2-wager-unsure"]', "h 32, pad-x 14, 13px (app; §6.4 drew 38/14px)"],
  footer: ['[data-testid="quiz-v2-footer"]', "h 76 (app; §3.3 drew 100)"],
  header: ["header", "h 60 (app; §3.3 drew 76)"],
};

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: W, height: H } });
await ctx.request.post(`${API}/api/auth/test-login`, {
  data: { user_id: USER },
  headers: { Origin: API },
});
const p = await ctx.newPage();
const session = process.env.SESSION_ID;
await p.goto(session ? `${APP}/quiz/session/${session}?from=hub` : `${APP}/quiz?from=hub`);
await p.waitForTimeout(4000);
const start = p.getByRole("button", { name: /Start session/i });
if (await start.count()) {
  await start.first().click();
  await p.waitForTimeout(2500);
}

const rows = await p.evaluate((want) => {
  const out = [];
  for (const [name, [sel, target]] of Object.entries(want)) {
    const el = document.querySelector(sel);
    if (!el) {
      out.push([name, "NOT FOUND", target]);
      continue;
    }
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const px = (v) => Math.round(parseFloat(v) * 10) / 10;
    out.push([
      name,
      `${Math.round(r.width)}x${Math.round(r.height)}  r${px(cs.borderRadius)}  ` +
        `${px(cs.fontSize)}/${cs.fontWeight}  pad ${px(cs.paddingTop)}/${px(cs.paddingLeft)}`,
      target,
    ]);
  }
  // The gap between stacked options, measured rather than read off a class.
  const opts = [...document.querySelectorAll('[data-testid*="-option-"]')];
  if (opts.length > 1) {
    // The VERTICAL gap, which is the one the design states. When the
    // options are paired two to a row (`shared.tsx::pairs`), opts[0] and
    // opts[1] are side by side and their clearance is negative -- so find
    // the first option that starts on a row below the first one.
    const a = opts[0].getBoundingClientRect();
    const below = opts.slice(1).find((o) => o.getBoundingClientRect().top >= a.bottom - 1);
    const gap = below ? Math.round(below.getBoundingClientRect().top - a.bottom) : null;
    const rowMates = opts.filter((o) => Math.abs(o.getBoundingClientRect().top - a.top) < 1).length;
    out.push([
      "optionGap",
      gap === null ? `n/a (one row of ${rowMates})` : `${gap}px clear (${rowMates} per row)`,
      "16 (§measured)",
    ]);
  }
  out.push([
    "scrolls?",
    (() => {
      const s = document.querySelector('[data-testid="quiz-v2-question"]')?.closest(".overflow-y-auto");
      return s ? (s.scrollHeight > s.clientHeight ? `YES by ${s.scrollHeight - s.clientHeight}px` : "no") : "?";
    })(),
    "no, at >=900 tall",
  ]);
  return out;
}, WANT);

console.log(`viewport ${W}x${H}\n`);
const w0 = Math.max(...rows.map((r) => r[0].length));
const w1 = Math.max(...rows.map((r) => String(r[1]).length));
console.log("what".padEnd(w0) + "  " + "ours".padEnd(w1) + "  design");
for (const r of rows) {
  console.log(String(r[0]).padEnd(w0) + "  " + String(r[1]).padEnd(w1) + "  " + r[2]);
}
await b.close();
