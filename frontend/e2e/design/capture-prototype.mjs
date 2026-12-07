/**
 * Capture the quiz v2 PROTOTYPE (docs/design/quiz-v2-reference/Quiz Simulation.dc.html)
 * as reference screenshots + measured styles, so the real app can be diffed
 * against it.
 *
 *   node e2e/design/capture-prototype.mjs                       # every state
 *   node e2e/design/capture-prototype.mjs --only session-mc     # ids starting with
 *   node e2e/design/capture-prototype.mjs --out /tmp/proto      # another folder
 *
 * Run it from frontend/. It serves the reference folder itself on an ephemeral
 * 127.0.0.1 port, drives the simulator at 1708x924 (the prototype draws a
 * 1440x900 stage scaled by min((w-244-24)/1440, (h-24)/900), which is exactly 1
 * only at that size), and writes, per state:
 *
 *   <out>/<id>.png    the 1440x900 STAGE only (not the reviewer panel)
 *   <out>/<id>.json  named parts: box relative to the stage + computed styles
 *   <out>/manifest.json   every state, how it was reached, source lines, and
 *                         anything that could not be reached, with the reason
 *
 * Determinism (see the init script): Math.random is seeded; the stopwatch
 * (setInterval 1000) and the generation steps (setInterval 1400) do not run on
 * their own, the harness ticks them; the simulator's own one-shot timers of
 * 750 / 1100 / 2000 / 3200 ms (Check latency, the dialogue reply, the predict
 * lock, toast auto-close) are held until the harness releases them; the tip
 * rotation (3000 ms) is dropped. Finite CSS animations are awaited, infinite
 * ones (spinners, pulses) are parked at t=0.
 *
 * Every state is independent: each flow starts with the panel's Restart, so XP,
 * streak and the stopwatch are the same however the run is filtered.
 *
 * Source line numbers in comments and the manifest are lines of
 * "Quiz Simulation.dc.html".
 */
import { chromium } from "playwright";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REF = path.resolve(HERE, "../../../docs/design/quiz-v2-reference");
const PAGE_FILE = "Quiz Simulation.dc.html";
const VIEWPORT = { width: 1708, height: 924 };

// ---------------------------------------------------------------- CLI

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const ONLY = flag("--only");
const OUT = path.resolve(flag("--out") ?? path.join(HERE, "out/prototype"));
const CACHE = path.join(OUT, "_cache");
fs.mkdirSync(CACHE, { recursive: true });

const wanted = (id) => !ONLY || id.startsWith(ONLY);
/** A flow whose state ids all start with `prefix` is worth running when --only overlaps it. */
const flowWanted = (p) => (Array.isArray(p) ? p.some(wanted) : !ONLY || p.startsWith(ONLY) || ONLY.startsWith(p));

// ---------------------------------------------------------------- static server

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

// ---------------------------------------------------------------- determinism

/** Runs before any page script. Everything the harness needs lives on window.__cap. */
const INIT_SCRIPT = () => {
  let seed = 0x9e3779b9;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const nST = window.setTimeout.bind(window);
  const nCT = window.clearTimeout.bind(window);
  const nSI = window.setInterval.bind(window);
  const nCI = window.clearInterval.bind(window);
  const HOLD = new Set([750, 1100, 2000, 3200]); // L1118 check, L1212 dialogue reply, L1219 lock-in, L1042 toast close (+ L1048, L1025)
  const DROP = new Set([3000]); // L1034-1035 loading tip rotation
  const GATE = new Set([1000, 1400]); // L1006 stopwatch + L1205 mic clock, L1036 generation steps
  const held = [];
  const ivs = new Map();
  let fake = -1;
  let ivId = 1e6;
  window.setTimeout = (fn, ms, ...a) => {
    if (typeof fn === "function" && DROP.has(ms)) return fake--;
    if (typeof fn === "function" && HOLD.has(ms)) {
      const id = fake--;
      held.push({ id, fn, ms, a });
      return id;
    }
    return nST(fn, ms, ...a);
  };
  window.clearTimeout = (id) => {
    const i = held.findIndex((h) => h.id === id);
    if (i >= 0) held.splice(i, 1);
    else nCT(id);
  };
  window.setInterval = (fn, ms, ...a) => {
    if (typeof fn === "function" && GATE.has(ms)) {
      const id = ivId++;
      ivs.set(id, { fn, ms, a });
      return id;
    }
    return nSI(fn, ms, ...a);
  };
  window.clearInterval = (id) => {
    if (!ivs.delete(id)) nCI(id);
  };
  window.__cap = {
    pending: (ms) => held.filter((h) => h.ms === ms).length,
    release(ms) {
      const run = held.filter((h) => h.ms === ms);
      for (const h of run) held.splice(held.indexOf(h), 1);
      for (const h of run) {
        try {
          h.fn(...h.a);
        } catch (e) {
          console.error("held timer threw", e);
        }
      }
      return run.length;
    },
    clear: () => { held.length = 0; },
    intervals: (ms) => [...ivs.values()].filter((v) => v.ms === ms).length,
    tick(ms) {
      const run = [...ivs.values()].filter((v) => v.ms === ms);
      for (const v of run) v.fn(...v.a);
      return run.length;
    },
  };
};

// ---------------------------------------------------------------- measuring

const STYLE_PROPS = [
  "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform",
  "color", "background-color",
  "border-radius", "padding", "margin", "gap", "box-shadow", "opacity",
  "width", "height", "min-width", "min-height",
  "display", "flex-direction", "grid-template-columns", "text-align",
];
const SIDES = ["top", "right", "bottom", "left"];

/** Runs in the page: one record per matched element. */
function readElements(els, { stage, props, sides }) {
  return els.map((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const styles = {};
    for (const p of props) styles[p] = cs.getPropertyValue(p);
    const border = {};
    for (const s of sides) {
      border[s] = {
        width: cs.getPropertyValue(`border-${s}-width`),
        style: cs.getPropertyValue(`border-${s}-style`),
        color: cs.getPropertyValue(`border-${s}-color`),
      };
    }
    const text = (el.innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute("role"),
      aria: el.getAttribute("aria-label"),
      text: text.length > 90 ? text.slice(0, 90) + "…" : text,
      box: {
        x: +(r.left - stage.x).toFixed(2),
        y: +(r.top - stage.y).toFixed(2),
        w: +r.width.toFixed(2),
        h: +r.height.toFixed(2),
      },
      styles,
      border,
    };
  });
}

// ---------------------------------------------------------------- part catalogue
// Locators are structural (text, role, aria, DOM position): the prototype has
// no data-testids and its inline styles are re-serialised with spaces, so
// style-substring selectors are not stable. `S` is the stage, `A` the answer
// area (the div after the prompt row, L250).

const rel = (loc, xp) => loc.locator(`xpath=${xp}`);

function sessionParts(S) {
  const header = S.locator("header").first(); // L186
  const chipRow = rel(header, "./following-sibling::div[1]"); // L216 (52px row)
  const chipInner = rel(chipRow, "./div"); // L217 (1000px, gap 10)
  const body = rel(header, "./following-sibling::div[2]"); // L228 scroll body
  const column = rel(body, "./div"); // L229 1000px column
  const footer = S.locator("footer").first(); // L630
  const wagerGroup = footer.getByRole("radiogroup", { name: "Confidence wager" }); // L642
  const timer = S.getByRole("timer"); // L195
  const banner = S.locator('[role="status"]').filter({
    has: S.page().locator("span", { hasText: /^(Nice work!|Fixed it|Almost there|Not quite|Got it|Here's the right answer)$/ }),
  }); // L615
  const bannerLabel = banner.locator("span").filter({ hasText: /^(Nice work!|Fixed it|Almost there|Not quite|Got it|Here's the right answer)$/ }).first(); // L621
  const hintKind = S.getByText(/^(Nudge|Key idea|First step)$/); // L584
  return {
    header: [header, "L186"],
    leaveButton: [S.getByRole("button", { name: "Leave session" }), "L187"],
    progressBar: [S.getByRole("progressbar"), "L189"],
    progressFill: [S.getByRole("progressbar").locator("> div"), "L189"],
    progressLabel: [header.locator("span").filter({ hasText: /^(Question|Retry) \d+ of \d+$/ }).first(), "L190"],
    stopwatch: [timer, "L195"],
    stopwatchTime: [timer.locator("> span").nth(0), "L195"],
    stopwatchPauseButton: [S.getByRole("button", { name: /^(Pause|Resume) stopwatch$/ }), "L197"],
    stopwatchHideButton: [S.getByRole("button", { name: "Hide stopwatch" }), "L201"],
    stopwatchShowButton: [S.getByRole("button", { name: "Show stopwatch" }), "L206"],
    xpValue: [header.locator("span").filter({ hasText: /^[\d,]+ XP$/ }).first(), "L209"],
    shortcutsButton: [S.getByRole("button", { name: "Keyboard shortcuts" }), "L212"],
    chipRow: [chipRow, "L216"],
    chipRowInner: [chipInner, "L217"],
    conceptChip: [chipInner.locator(":scope > span").nth(0), "L218"],
    sourceChip: [chipInner.locator(":scope > span").nth(1), "L219"],
    skippedEarlierChip: [chipInner.getByText("Skipped earlier", { exact: true }), "L220"],
    retryTag: [chipInner.getByText("Retry round", { exact: true }), "L221"],
    questionTimer: [S.locator('span[title="Time on this question"]'), "L223"],
    infoBanner: [S.locator('[role="status"]').filter({ hasText: /foundation first|Warm-up done/ }), "L231"],
    contentColumn: [column, "L229"],
    prompt: [S.locator("h2").first(), "L237"],
    howToAnswerButton: [S.getByRole("button", { name: "How to answer this question" }), "L238"],
    howToAnswerPopover: [S.getByRole("dialog", { name: "How to answer" }), "L240"],
    answerArea: [rel(S.locator("h2").first(), "./parent::div/following-sibling::div[1]"), "L250"],
    hintsHeader: [S.getByText("Hints", { exact: true }).locator("xpath=.."), "L569"],
    hintCardText: [hintKind.locator("xpath=ancestor::p[1]"), "L584"],
    hintKindLabel: [hintKind, "L584"],
    hintBadge: [hintKind.locator("xpath=ancestor::p[1]/parent::div/preceding-sibling::div[1]/span[1]"), "L580"],
    hintGuideLink: [S.getByRole("button", { name: "See in your study guide" }), "L586"],
    whyPanel: [S.locator("p").filter({ hasText: /^(Cohesin proteins hold|In anaphase)/ }).locator("xpath=.."), "L596"],
    errorBanner: [S.getByRole("alert"), "L605"],
    errorRetryButton: [S.getByRole("alert").getByRole("button", { name: "Try again" }), "L608"],
    verdictBanner: [banner, "L615"],
    verdictIcon: [banner.locator(":scope > *").first(), "L616-618"],
    verdictLabel: [bannerLabel, "L621"],
    verdictXp: [bannerLabel.locator("xpath=following-sibling::span[1]"), "L622"],
    verdictText: [bannerLabel.locator("xpath=../following-sibling::span[1]"), "L624"],
    footer: [footer, "L630"],
    hintKey: [footer.getByRole("button", { name: /^Hint/ }), "L634"],
    sourceKey: [footer.getByRole("button", { name: /^Lecture \d+, slide \d+$/ }), "L638"],
    guideKey: [footer.getByRole("button", { name: /study guide$/i }), "L639"],
    wagerPill: [wagerGroup, "L642"],
    wagerUnsure: [wagerGroup.getByRole("radio", { name: "Unsure", exact: true }), "L644"],
    wagerFairly: [wagerGroup.getByRole("radio", { name: "Fairly sure", exact: true }), "L644"],
    wagerCertain: [wagerGroup.getByRole("radio", { name: "Certain", exact: true }), "L644"],
    wagerCaption: [wagerGroup.locator("xpath=following-sibling::span[1]"), "L647"],
    skipKey: [footer.getByRole("button", { name: /^Skip/ }), "L652"],
    checkKey: [footer.getByRole("button", { name: /^Check/ }), "L659"],
    whyKey: [footer.getByRole("button", { name: /^(Why\?|Hide why)$/ }), "L663"],
    continueKey: [footer.getByRole("button", { name: /^(Continue|Try again)$/ }), "L664"],
    studyGuideDrawer: [S.getByRole("complementary", { name: "Study guide" }), "L671"],
    shortcutsPopover: [S.getByRole("dialog", { name: "Keyboard shortcuts" }), "L685"],
    leaveDialog: [S.getByRole("dialog", { name: "Leave session?" }), "L815"],
    leaveDialogKeepGoing: [S.getByRole("button", { name: "Keep going" }), "L820"],
    leaveDialogLeave: [S.getByRole("dialog", { name: "Leave session?" }).getByRole("button", { name: "Leave", exact: true }), "L819"],
    notification: [S.getByRole("status").filter({ hasText: /recommended time|Skipped\./ }), "L827"],
    floatXp: [S.locator("span").filter({ hasText: /^[+−]\d+ XP$/ }), "L210"],
  };
}

/** Controls of one question type, inside the answer area A. */
function typeParts(key, A, q) {
  const kids = (loc) => loc.locator(":scope > div");
  const common = {
    answerButtons: [A.locator("button"), "answer-area buttons"],
    answerInputs: [A.locator("input, textarea, select"), "answer-area fields"],
  };
  if (q.stem) common.stemBox = [A.getByText(q.stem, { exact: true }), "L252"];
  const groups = A.locator('[role="radiogroup"], [role="group"]');
  const groupParts = {
    optionGroups: [groups, "L295 / L265"],
    optionRows: [groups.getByRole("radio").or(groups.getByRole("checkbox")), "L296 / L266"],
    optionGroupHeads: [groups.locator("xpath=preceding-sibling::div[1]"), "L294 / L264"],
  };
  switch (key) {
    case "mc":
    case "tf":
      return { ...common, optionList: [A.getByRole("radiogroup", { name: "Answer choices" }), "L319"], optionRows: [A.getByRole("radio"), "L321"] };
    case "mc-multi":
    case "why":
    case "data":
    case "design":
    case "case":
      return { ...common, ...groupParts, ...(key === "data" ? { chart: [A.locator("figure"), "L279"], chartBars: [A.getByRole("img"), "L281"] } : {}) };
    case "passage":
      return {
        ...common, ...groupParts,
        passageFigure: [A.locator("figure"), "L257"],
        passageSentences: [A.locator("figure p > span[role=button]"), "L259"],
        passageColumn: [A.locator("figure").locator("xpath=following-sibling::div[1]"), "L261"],
      };
    case "order":
    case "order-rank": {
      const rows = A.locator(":scope > div > div");
      return { ...common, orderRows: [rows, "L335"], orderBadges: [rows.locator(":scope > span:first-child"), "L336"], orderCards: [rows.locator(":scope > div"), "L337"], moveUp: [A.getByRole("button", { name: "Move up" }), "L343"] };
    }
    case "sort":
      return { ...common, sortPool: [kids(A).nth(0).locator("button"), "L402"], sortBuckets: [kids(kids(A).nth(1)), "L407"], sortChips: [kids(kids(A).nth(1)).locator("button"), "L409"] };
    case "connect": {
      const cols = A.locator(":scope > div > div");
      return { ...common, connectColumns: [cols, "L420 / L423"], connectLeft: [cols.nth(0).locator("button"), "L421"], connectRight: [cols.nth(1).locator("button"), "L424"], connectLines: [A.locator("svg path"), "L418"] };
    }
    case "diagram":
      return { ...common, labelPool: [kids(A).nth(0).locator("button"), "L355"], diagramCanvas: [kids(A).nth(1), "L358"], diagramTargets: [kids(A).nth(1).locator("button"), "L365"] };
    case "predict":
      return { ...common, predictOptions: [kids(A).nth(0).locator("button"), "L431"], lockInButton: [A.getByRole("button", { name: "Lock in prediction" }), "L433"], predictReveal: [kids(A).nth(1), "L435"] };
    case "fill":
      return { ...common, fillSentence: [A.locator("p"), "L371"], fillInput: [A.getByRole("textbox", { name: "Missing word" }), "L371"] };
    case "short":
      return { ...common, shortInput: [A.getByRole("textbox", { name: "Your answer" }), "L376"] };
    case "explain":
      return { ...common, explainInput: [A.getByRole("textbox", { name: "Your explanation" }), "L381"], micButton: [A.getByRole("button", { name: /voice|recording/i }), "L383"], wordCount: [A.getByText(/^\d+ words?$/), "L391"], rubric: [A.getByText("Rubric", { exact: true }).locator("xpath=.."), "L394"] };
    case "scenario":
      return { ...common, scenarioInput: [A.getByRole("textbox", { name: "Your prediction" }), "L303"], micButton: [A.getByRole("button", { name: /voice|recording/i }), "L305"], wordCount: [A.getByText(/^\d+ words?$/), "L313"] };
    default:
      return laterTypeParts(key, A, common);
  }
}

/** The rest of the types: one function per half keeps each readable at a glance. */
function laterTypeParts(key, A, common) {
  const kids = (loc) => loc.locator(":scope > div");
  switch (key) {
    case "build":
      return { ...common, buildDropzone: [kids(A).nth(0), "L447"], buildTray: [kids(A).nth(1).locator("button"), "L452"] };
    case "highlight":
      return { ...common, highlightParagraph: [A.locator("p"), "L457"], highlightSentences: [A.locator("p > span").filter({ hasNotText: /^\s*$/ }), "L457"] };
    case "flaw":
      return { ...common, flawLines: [kids(A).first().locator("button"), "L462"], flawInput: [A.getByRole("textbox", { name: "Your fix" }), "L464"] };
    case "compare":
      return { ...common, compareGrid: [kids(A).first(), "L468"], compareSelects: [A.locator("select"), "L472"] };
    case "position":
      return { ...common, positionTrack: [A.locator("[data-track]"), "L478"], positionMarkers: [A.locator("[data-track] > div > div"), "L484"] };
    case "steps":
      return { ...common, stepRows: [A.locator("ol > li"), "L493"], stepInputs: [A.locator("ol input"), "L496"] };
    case "calc":
      return { ...common, calcInput: [A.getByRole("textbox", { name: "Your answer" }), "L503"], calcUnit: [A.getByRole("combobox", { name: "Units" }), "L504"], workToggle: [A.getByRole("button", { name: "Show your working" }), "L506"] };
    case "manip":
      return { ...common, manipPanel: [kids(A).first(), "L515"], manipSlider: [A.locator("input[type=range]"), "L521"] };
    case "sketch":
      return { ...common, sketchTools: [kids(A).nth(0).locator("button"), "L531"], sketchBoard: [kids(A).nth(1), "L533"], sketchCanvas: [A.locator("canvas"), "L541"] };
    case "dialogue":
      return { ...common, chatPanel: [kids(A).nth(0), "L558"], replyInput: [A.getByRole("textbox", { name: "Your reply" }), "L563"], sendButton: [A.getByRole("button", { name: "Send" }), "L563"] };
    default:
      return common;
  }
}

const START_PARTS = (S) => ({
  header: [S.locator("header").first(), "L97"],
  closeButton: [S.getByRole("button", { name: "Back to Study Hub" }), "L97"],
  courseLabel: [S.getByText("BIO 201", { exact: true }), "L101"],
  title: [S.locator("h1"), "L102"],
  metaRow: [rel(S.locator("h1"), "./following-sibling::div[1]"), "L103"],
  metaItems: [rel(S.locator("h1"), "./following-sibling::div[1]/span"), "L105"],
  questionTypesLabel: [S.getByText("Question types", { exact: true }), "L110"],
  questionTypesGrid: [rel(S.getByText("Question types", { exact: true }), "./following-sibling::div[1]"), "L111"],
  focusLabel: [S.getByText("Focus concepts", { exact: true }), "L124"],
  focusRows: [rel(S.getByText("Focus concepts", { exact: true }), "./following-sibling::div"), "L126"],
  stopwatchToggle: [S.getByRole("switch"), "L135"],
  startButton: [S.getByRole("button", { name: "Start session" }), "L139"],
});
const LOADING_PARTS = (S) => ({
  header: [S.locator("header").first(), "L148"],
  title: [S.locator("h1"), "L152"],
  progressTrack: [rel(S.getByRole("status"), "./../preceding-sibling::div[1]"), "L156"],
  statusLine: [S.getByRole("status"), "L157"],
  stepRows: [
    S.getByText("Reading Lectures 6 and 7", { exact: true }).locator("xpath=..")
      .or(S.getByText("Finding key concepts", { exact: true }).locator("xpath=.."))
      .or(S.getByText("Writing questions", { exact: true }).locator("xpath=.."))
      .or(S.getByText("Checking answers", { exact: true }).locator("xpath=..")),
    "L161",
  ],
  tip: [S.getByRole("note"), "L172"],
});
const RETRY_INTRO_PARTS = (S) => ({
  eyebrow: [S.getByText("Retry round", { exact: true }), "L706"],
  title: [S.locator("h1"), "L707"],
  blurb: [rel(S.locator("h1"), "./following-sibling::p[1]"), "L708"],
  missedList: [rel(S.locator("h1"), "./../following-sibling::div[1]"), "L710"],
  missedRows: [rel(S.locator("h1"), "./../following-sibling::div[1]/div"), "L712"],
  skipButton: [S.getByRole("button", { name: "Skip to results" }), "L721"],
  startRetryButton: [S.getByRole("button", { name: "Start retry" }), "L722"],
});
const SUMMARY_PARTS = (S) => {
  const results = S.getByRole("region", { name: "Results" });
  return {
    title: [S.locator("h1"), "L734"],
    xpTotal: [S.getByText(/^\+\d[\d,]* XP$/), "L736"],
    results: [results, "L738"],
    answerSquares: [results.getByRole("img"), "L742"],
    resultsCaption: [results.getByText(/correct · /), "L746"],
    statBlocks: [rel(results, "./div[2]/div"), "L750"],
    masteryLabel: [S.getByText("Mastery", { exact: true }), "L756"],
    masteryBars: [S.getByRole("img", { name: /mastery \d+% to \d+%/ }), "L766"],
    timeBars: [S.getByRole("img", { name: /recommended/ }), "L785"],
    footer: [S.locator("footer").first(), "L802"],
    backButton: [S.getByRole("button", { name: "Back to study hub" }), "L803"],
    runAgainButton: [S.getByRole("button", { name: "Run it again" }), "L804"],
  };
};

// ---------------------------------------------------------------- the 28 questions
// Order is the simulator's after its own reshuffle (L963: the three newest types move to Q4-Q6).
// `right`/`wrong` drive the controls to an answer the simulator's own grader marks
// correct / wrong. `force` lists verdicts the grader can never reach for that type, so
// the panel's "Outcome when you press Check" override is used instead (and recorded).

const QUESTIONS = [
  { n: 1, key: "mc", qid: "q1", src: "L865", prompt: "What holds sister chromatids together until anaphase?" },
  { n: 2, key: "order", qid: "q2", src: "L868", prompt: "Put the stages of mitosis in order." },
  { n: 3, key: "tf", qid: "q3", src: "L871", prompt: "Meiosis I separates sister chromatids." },
  { n: 4, key: "design", qid: "q26", src: "L927", prompt: "Set up a fair experiment to test it.", stem: "Research question: does drug X stop dividing cells from reaching anaphase? You have dishes of dividing cells, drug X and a microscope." },
  { n: 5, key: "passage", qid: "q27", src: "L933", prompt: "Read the passage, then answer each part." },
  { n: 6, key: "steps", qid: "q28", src: "L942", prompt: "Two carriers (Aa × Aa) have 200 offspring. How many do you expect to be aa? Work it out one step at a time." },
  { n: 7, key: "sort", qid: "q4", src: "L874", prompt: "Sort each feature: mitosis, meiosis, or both?" },
  { n: 8, key: "connect", qid: "q5", src: "L876", prompt: "Match each stage to what happens in it." },
  { n: 9, key: "diagram", qid: "q6", src: "L878", prompt: "Label this homologous pair." },
  { n: 10, key: "predict", qid: "q7", src: "L881", prompt: "A cell with 4 chromosomes goes through meiosis. Predict how many chromosomes each final cell has." },
  { n: 11, key: "fill", qid: "q8", src: "L883", prompt: "Fill in the missing word." },
  { n: 12, key: "short", qid: "q9", src: "L886", prompt: "In one sentence, how are sister chromatids different from homologous chromosomes?", force: ["wrong"] },
  { n: 13, key: "build", qid: "q10", src: "L889", prompt: "Build the sentence that describes what meiosis makes." },
  { n: 14, key: "highlight", qid: "q11", src: "L891", prompt: "Highlight the two sentences that explain why each sex cell is genetically unique." },
  { n: 15, key: "flaw", qid: "q12", src: "L893", prompt: "One line in this student's answer is wrong. Find it and type a fix." },
  { n: 16, key: "compare", qid: "q13", src: "L895", prompt: "Complete the table comparing mitosis and meiosis." },
  { n: 17, key: "position", qid: "q14", src: "L897", prompt: "Place each process on the scale by how much genetic variation it creates." },
  { n: 18, key: "calc", qid: "q15", src: "L899", prompt: "A human cell has 6.4 pg of DNA in G1. How much DNA does each cell have after meiosis II?" },
  { n: 19, key: "manip", qid: "q16", src: "L901", prompt: "Move the slider to the first point where the cells are haploid." },
  { n: 20, key: "sketch", qid: "q17", src: "L903", prompt: "Sketch how the amount of DNA in a cell changes from G1 through meiosis II.", force: ["wrong"] },
  { n: 21, key: "order-rank", qid: "q18", src: "L905", prompt: "Rank these by how much genetic variation they add in one generation, most first." },
  { n: 22, key: "explain", qid: "q19", src: "L907", prompt: "Explain in your own words why crossing over makes siblings look different from each other.", force: ["wrong"] },
  { n: 23, key: "dialogue", qid: "q20", src: "L910", prompt: "Your classmate is confused. Help them understand.", force: ["wrong"] },
  { n: 24, key: "mc-multi", qid: "q21", src: "L912", prompt: "Which of these happen in meiosis I? Select all that apply." },
  { n: 25, key: "why", qid: "q22", src: "L914", prompt: "A cell starts meiosis with 8 chromosomes. How many chromosomes does each cell have after meiosis I?" },
  { n: 26, key: "data", qid: "q23", src: "L916", prompt: "Researchers treated dividing cells with drug X and counted how many were in each stage. What does drug X most likely do?" },
  { n: 27, key: "scenario", qid: "q24", src: "L919", prompt: "Predict what happens to the sex cells this cell makes, and explain why.", stem: "A mutation stops homologous chromosomes from pairing up closely in prophase I. Everything else in meiosis works as normal." },
  { n: 28, key: "case", qid: "q25", src: "L922", prompt: "Read the case, then answer each part.", stem: "A patient's karyotype shows 47 chromosomes, with three copies of chromosome 21. Both parents have normal karyotypes." },
];
// type key (ids) -> simulator type (L948 TYPES); the two variants are named by what they are.
const TYPE_NOTE = {
  "mc-multi": "type mc with multi:true (L912), 'select all that apply'",
  "order-rank": "type order, ranking prompt (L905); the TYPES.rank UI of L553 never renders",
};

// ---------------------------------------------------------------- harness

class Harness {
  constructor(page, port) {
    this.page = page;
    this.port = port;
    this.S = page.locator("[data-capture-stage]");
    // the dark reviewer panel (L837): found by its 'Simulator' label, two divs up
    this.panelRoot = page.locator("xpath=//span[normalize-space()='Simulator']/ancestor::div[2]");
    this.states = [];
    this.unreachable = [];
    this.scope = [];
    this.failures = [];
    this.external = new Set();
    this.localMissing = new Set();
  }

  // ---- low level
  async release(ms, { expect = true } = {}) {
    const n = await this.page.evaluate((m) => window.__cap.release(m), ms);
    if (expect && n === 0) throw new Error(`no held ${ms}ms timer to release`);
    return n;
  }
  async waitHeld(ms) {
    await this.page.waitForFunction((m) => window.__cap.pending(m) > 0, ms, { timeout: 5000 });
  }
  async tick(ms, times = 1) {
    for (let i = 0; i < times; i++) {
      await this.page.evaluate((m) => window.__cap.tick(m), ms);
      await this.page.waitForTimeout(70);
    }
  }
  async panel(name, { exact = true } = {}) {
    await this.panelRoot.getByRole("button", { name, exact }).click();
  }
  async restart() {
    await this.page.evaluate(() => window.__cap.clear());
    await this.panel("Restart");
    await this.page.waitForTimeout(180);
    await this.panel("Auto (grade it)");
    const dismiss = this.S.getByRole("button", { name: "Dismiss" });
    if (await dismiss.count()) await dismiss.first().click();
  }
  async jump(q) {
    await this.panelRoot.getByRole("button", { name: new RegExp(`^Q${q.n}(?!\\d)`) }).click();
    await this.S.getByRole("progressbar").waitFor();
    await this.S.locator("h2", { hasText: q.prompt }).waitFor();
    await this.settle();
  }
  get footer() { return this.S.locator("footer").first(); }
  A() { return this.S.locator("xpath=.//h2/parent::div/following-sibling::div[1]"); }
  async wager(label) {
    await this.footer.getByRole("radio", { name: label, exact: true }).click();
  }
  async hint() {
    await this.footer.getByRole("button", { name: /^Hint/ }).click();
    await this.page.waitForTimeout(80);
  }
  async clickCheck() {
    await this.footer.getByRole("button", { name: /^Check$/ }).click();
  }
  get verdict() {
    return this.S.locator('[role="status"]').filter({
      has: this.page.locator("span", { hasText: /^(Nice work!|Fixed it|Almost there|Not quite|Got it|Here's the right answer)$/ }),
    });
  }
  async waitOutcome() {
    await this.verdict.or(this.S.getByRole("alert")).first().waitFor({ timeout: 6000 });
  }
  /** Check -> (hold 750) -> outcome. `onChecking` runs while the simulator shows "Checking…". */
  async check({ onChecking } = {}) {
    await this.clickCheck();
    await this.waitHeld(750);
    if (onChecking) await onChecking();
    await this.release(750);
    await this.waitOutcome();
    await this.settle();
  }
  async outcome(label) {
    await this.panel(label);
  }

  /** Finite animations finished, infinite ones parked at 0, text stable, fonts + images in. */
  async settle() {
    await this.page.mouse.move(1700, 4);
    await this.page.evaluate(async () => {
      document.activeElement?.blur?.();
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; }))));
      const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const finite = () =>
        document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().iterations !== Infinity && a.playState === "running");
      let last = "";
      await new Promise((r) => setTimeout(r, 90));
      // Style recalculation can start a transition a frame after the state change, so look again
      // after two frames each round, and only stop when nothing runs and the text has stopped changing.
      for (let round = 0; round < 40; round++) {
        await raf2();
        const f = finite();
        if (f.length) {
          await Promise.race([Promise.all(f.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 7000))]);
          continue;
        }
        const now = document.body.innerText;
        if (now !== last) {
          last = now;
          await new Promise((r) => setTimeout(r, 160));
          continue;
        }
        break;
      }
      for (const a of document.getAnimations()) {
        if (a.effect && a.effect.getComputedTiming().iterations === Infinity) {
          a.pause();
          a.currentTime = 0;
        }
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
  }

  // ---- stage
  async markStage() {
    const ok = await this.page.evaluate(() => {
      const el = [...document.querySelectorAll("div")].find(
        (d) => d.style.width === "1440px" && d.style.height === "900px" && d.style.transform.includes("scale"),
      );
      if (!el) return false;
      el.setAttribute("data-capture-stage", "");
      return true;
    });
    if (!ok) throw new Error("stage element (1440x900, scaled) not found");
  }
  async stageInfo() {
    const info = await this.page.evaluate(() => {
      const el = document.querySelector("[data-capture-stage]");
      const r = el.getBoundingClientRect();
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return { x: r.left, y: r.top, w: r.width, h: r.height, scaleX: m.a, scaleY: m.d, inner: [innerWidth, innerHeight] };
    });
    if (info.scaleX !== 1 || info.scaleY !== 1 || info.w !== 1440 || info.h !== 900) {
      throw new Error(`stage is not at 1:1: ${JSON.stringify(info)}`);
    }
    return info;
  }

  // ---- capture
  async cap(id, { how, src, screen, parts, measure = true }) {
    if (!wanted(id)) return;
    await this.settle();
    const stage = await this.stageInfo();
    await this.page.screenshot({ path: path.join(OUT, `${id}.png`), clip: { x: stage.x, y: stage.y, width: 1440, height: 900 } });
    const record = { id, screen, how, src, png: `${id}.png`, json: measure ? `${id}.json` : null };
    if (measure && parts) {
      const out = {};
      const absent = [];
      const errors = {};
      for (const [name, [loc, line]] of Object.entries(parts)) {
        try {
          const n = await loc.count();
          if (!n) { absent.push(name); continue; }
          const els = await loc.evaluateAll(readElements, { stage, props: STYLE_PROPS, sides: SIDES });
          out[name] = { src: line, count: els.length, elements: els };
        } catch (e) {
          errors[name] = String(e.message ?? e).split("\n")[0];
        }
      }
      fs.writeFileSync(
        path.join(OUT, `${id}.json`),
        JSON.stringify({ id, screen, how, stage: { x: stage.x, y: stage.y, scale: stage.scaleX }, viewport: stage.inner, parts: out, absent, errors }, null, 1),
      );
      record.parts = Object.keys(out).length;
      if (Object.keys(errors).length) record.partErrors = errors;
    }
    this.states.push(record);
    console.log(`  captured ${id}`);
  }
  /** kind 'unreachable': the simulator cannot show it. kind 'scope': it can, this script does not capture it. */
  skip(id, reason, src, kind = "unreachable") {
    if (!wanted(id)) return;
    (kind === "scope" ? this.scope : this.unreachable).push({ id, reason, src });
    console.log(`  ${kind === "scope" ? "not captured (scope)" : "unreachable"} ${id}: ${reason}`);
  }
}

// ---------------------------------------------------------------- answering

/** pick option i of group g in the answer area */
async function pickOpt(A, g, i, role = "radio") {
  await A.locator('[role="radiogroup"], [role="group"]').nth(g).getByRole(role).nth(i).click();
}
const kidsOf = (loc) => loc.locator(":scope > div");

async function arrange(h, target) {
  // Sequence rows: reorder with the Move up buttons (L343).
  const A = h.A();
  for (let i = 0; i < target.length; i++) {
    const rows = await A.locator(":scope > div > div > div").evaluateAll((els) => els.map((e) => e.innerText.trim().split("\n")[0]));
    let idx = rows.indexOf(target[i]);
    while (idx > i) {
      await A.getByRole("button", { name: "Move up" }).nth(idx).click();
      idx -= 1;
    }
  }
}
async function drag(h, el, toX, toY) {
  const b = await el.boundingBox();
  const page = h.page;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(toX, toY, { steps: 10 });
  await page.mouse.up();
}
async function stroke(h, canvas, pts) {
  const b = await canvas.boundingBox();
  const page = h.page;
  await page.mouse.move(b.x + pts[0][0], b.y + pts[0][1]);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) await page.mouse.move(b.x + x, b.y + y, { steps: 6 });
  await page.mouse.up();
}

/** Per type: how to give a right and a wrong answer. A = answer area locator. */
const ANSWERS = {
  mc: {
    right: async (h, A) => A.getByRole("radio", { name: "Cohesin proteins at the centromere", exact: true }).click(),
    wrong: async (h, A) => A.getByRole("radio", { name: "Spindle fibers", exact: true }).click(),
  },
  order: {
    right: async (h) => arrange(h, ["Prophase", "Metaphase", "Anaphase", "Telophase"]),
    wrong: async () => {}, // the shuffled start order has 0 of 4 in place (L868)
  },
  tf: {
    right: async (h, A) => A.getByRole("radio", { name: "False", exact: true }).click(),
    wrong: async (h, A) => A.getByRole("radio", { name: "True", exact: true }).click(),
  },
  design: {
    right: async (h, A) => { for (const [g, i] of [[0, 0], [1, 1], [2, 2], [3, 0]]) await pickOpt(A, g, i); },
    wrong: async (h, A) => { for (const [g, i] of [[0, 1], [1, 0], [2, 0], [3, 1]]) await pickOpt(A, g, i); },
  },
  passage: {
    right: async (h, A) => { await pickOpt(A, 0, 0); await pickOpt(A, 1, 1); await A.locator("figure p > span[role=button]").nth(6).click(); },
    wrong: async (h, A) => { await pickOpt(A, 0, 1); await pickOpt(A, 1, 0); await A.locator("figure p > span[role=button]").nth(0).click(); },
  },
  steps: {
    right: async (h, A) => { const t = A.locator("ol input"); await t.nth(0).fill("1/2"); await t.nth(1).fill("1/4"); await t.nth(2).fill("50"); },
    wrong: async (h, A) => { const t = A.locator("ol input"); await t.nth(0).fill("0.9"); await t.nth(1).fill("0.9"); await t.nth(2).fill("7"); },
  },
  sort: {
    right: async (h, A) => sortItems(A, [["Makes four cells", 1], ["Daughter cells match the parent", 0], ["Crossing over", 1], ["Spindle fibers pull chromosomes", 2], ["Used for growth and repair", 0]]),
    wrong: async (h, A) => sortItems(A, [["Makes four cells", 0], ["Daughter cells match the parent", 1], ["Crossing over", 0], ["Spindle fibers pull chromosomes", 0], ["Used for growth and repair", 2]]),
  },
  connect: {
    right: async (h, A) => link(A, [1, 3, 2, 0]),
    wrong: async (h, A) => link(A, [2, 0, 3, 1]),
  },
  diagram: {
    right: async (h, A) => place(A, ["Sister chromatid", "Centromere", "Homologous chromosome"]),
    wrong: async (h, A) => place(A, ["Centromere", "Homologous chromosome", "Sister chromatid"]),
  },
  predict: {
    right: async (h, A) => kidsOf(A).nth(0).locator("button").nth(1).click(),
    wrong: async (h, A) => kidsOf(A).nth(0).locator("button").nth(3).click(),
    lock: true,
  },
  fill: {
    right: async (h, A) => A.getByRole("textbox", { name: "Missing word" }).fill("prophase"),
    wrong: async (h, A) => A.getByRole("textbox", { name: "Missing word" }).fill("anaphase"),
  },
  short: {
    right: async (h, A) => A.getByRole("textbox", { name: "Your answer" }).fill("Sister chromatids are identical copies; homologs come one from each parent."),
    wrong: async (h, A) => A.getByRole("textbox", { name: "Your answer" }).fill("They are not different."),
  },
  build: {
    right: async (h, A) => build(A, ["Meiosis", "makes", "four", "haploid", "cells"]),
    wrong: async (h, A) => build(A, ["cells", "two", "diploid", "makes", "Meiosis"]),
  },
  highlight: {
    right: async (h, A) => { await A.getByText("In prophase I, crossing over swaps pieces between homologous chromosomes.", { exact: true }).click(); await A.getByText("In metaphase I, each homolog pair lines up in a random orientation.", { exact: true }).click(); },
    wrong: async (h, A) => { await A.getByText("Meiosis starts after DNA is copied.", { exact: true }).click(); await A.getByText("The nuclear envelope breaks down.", { exact: true }).click(); },
  },
  flaw: {
    right: async (h, A) => { await kidsOf(A).first().locator("button").nth(1).click(); await A.getByRole("textbox", { name: "Your fix" }).fill("Meiosis I separates homologous chromosomes."); },
    wrong: async (h, A) => { await kidsOf(A).first().locator("button").nth(0).click(); await A.getByRole("textbox", { name: "Your fix" }).fill("It starts earlier."); },
  },
  compare: {
    right: async (h, A) => compare(A, [["1", "2"], ["2", "4"], ["Same as parent", "Half of parent"], ["Yes", "No"]]),
    wrong: async (h, A) => compare(A, [["2", "1"], ["4", "2"], ["Half of parent", "Same as parent"], ["No", "Yes"]]),
  },
  position: {
    right: async (h, A) => positionTo(h, A, [0.1, 0.45, 0.85]),
    wrong: async (h, A) => positionTo(h, A, [0.9, 0.5, 0.1]),
  },
  calc: {
    right: async (h, A) => A.getByRole("textbox", { name: "Your answer" }).fill("3.2"),
    wrong: async (h, A) => A.getByRole("textbox", { name: "Your answer" }).fill("12.8"),
  },
  manip: {
    right: async (h, A) => A.locator("input[type=range]").fill("2"),
    wrong: async (h, A) => A.locator("input[type=range]").fill("3"),
  },
  sketch: {
    right: async (h, A) => {
      const c = A.locator("canvas");
      await stroke(h, c, [[60, 160], [200, 160], [350, 60]]);
      await stroke(h, c, [[350, 60], [560, 60], [600, 160], [740, 160], [780, 240], [960, 240]]);
    },
    wrong: async (h, A) => stroke(h, A.locator("canvas"), [[80, 250], [300, 230], [500, 260], [700, 220], [900, 250]]),
  },
  "order-rank": {
    right: async (h) => arrange(h, ["Crossing over", "Independent assortment", "Mutation"]),
    wrong: async () => {}, // start order has 1 of 3 in place (L905), which the grader scores wrong
  },
  explain: {
    right: async (h, A) => A.getByRole("textbox", { name: "Your explanation" }).fill("Crossing over swaps pieces of DNA between homologous chromosomes, so every egg and sperm gets a different mix of genes, and siblings come from different cells."),
    wrong: async (h, A) => A.getByRole("textbox", { name: "Your explanation" }).fill("It just happens randomly."),
  },
  dialogue: {
    right: async (h, A) => reply(h, A, "Because then the baby would get too many chromosomes."),
    wrong: async (h, A) => reply(h, A, "I am not sure, sorry."),
  },
  "mc-multi": {
    right: async (h, A) => { for (const i of [0, 2, 3]) await pickOpt(A, 0, i, "checkbox"); },
    wrong: async (h, A) => { for (const i of [1, 4]) await pickOpt(A, 0, i, "checkbox"); },
  },
  why: {
    right: async (h, A) => { await pickOpt(A, 0, 2); await pickOpt(A, 1, 1); },
    wrong: async (h, A) => { await pickOpt(A, 0, 0); await pickOpt(A, 1, 0); },
  },
  data: {
    right: async (h, A) => pickOpt(A, 0, 1),
    wrong: async (h, A) => pickOpt(A, 0, 0),
  },
  scenario: {
    right: async (h, A) => A.getByRole("textbox", { name: "Your prediction" }).fill("Without pairing, crossing over cannot happen, so there would be less variation."),
    wrong: async (h, A) => A.getByRole("textbox", { name: "Your prediction" }).fill("I really have no idea about this one at all."),
  },
  case: {
    right: async (h, A) => { await pickOpt(A, 0, 0); await pickOpt(A, 1, 2); await pickOpt(A, 2, 3); },
    wrong: async (h, A) => { await pickOpt(A, 0, 1); await pickOpt(A, 1, 0); await pickOpt(A, 2, 0); },
  },
};

async function sortItems(A, plan) {
  for (const [item, bucket] of plan) {
    await kidsOf(A).nth(0).getByRole("button", { name: item, exact: true }).click();
    // click the bucket's bottom-left padding: its middle can be covered by a chip, and a chip click removes it (L409)
    const b = kidsOf(kidsOf(A).nth(1)).nth(bucket);
    const box = await b.boundingBox();
    await b.click({ position: { x: 8, y: box.height - 8 } });
  }
}
async function link(A, pairs) {
  const cols = A.locator(":scope > div > div");
  for (let i = 0; i < pairs.length; i++) {
    await cols.nth(0).locator("button").nth(i).click();
    await cols.nth(1).locator("button").nth(pairs[i]).click();
  }
}
async function place(A, labels) {
  for (let i = 0; i < labels.length; i++) {
    await kidsOf(A).nth(0).getByRole("button", { name: labels[i], exact: true }).click();
    await kidsOf(A).nth(1).locator("button").nth(i).click();
  }
}
async function build(A, words) {
  for (const w of words) await kidsOf(A).nth(1).getByRole("button", { name: w, exact: true }).click();
}
async function compare(A, grid) {
  const rows = ["Number of divisions", "Cells produced", "Chromosome number", "Identical to parent?"];
  for (let r = 0; r < rows.length; r++) {
    await A.locator(`select[aria-label="${rows[r]} for mitosis"]`).selectOption({ label: grid[r][0] });
    await A.locator(`select[aria-label="${rows[r]} for meiosis"]`).selectOption({ label: grid[r][1] });
  }
}
async function positionTo(h, A, vs) {
  const track = await A.locator("[data-track]").boundingBox();
  for (let i = 0; i < vs.length; i++) {
    const marker = A.locator("[data-track] > div > div").nth(i);
    await drag(h, marker, track.x + ((40 + vs[i] * 920) / 1000) * track.width, track.y + 60 + i * 46);
  }
}
async function reply(h, A, text) {
  await A.getByRole("textbox", { name: "Your reply" }).fill(text);
  await A.getByRole("button", { name: "Send" }).click();
  await h.waitHeld(1100); // the classmate's "typing…" beat (L1212)
  await h.release(1100);
  await A.getByText("Okay, but what would go wrong", { exact: false }).waitFor();
}

// ---------------------------------------------------------------- flows

const SRC = {
  check: "L1111-1130 check/apply",
  jump: "L1226 jumpTo / L1542 panel 'Jump to question'",
  panel: "L837-860 reviewer panel",
};

async function sessionFlows(h) {
  const { S } = h;
  for (const q of QUESTIONS) {
    const prefix = `session-${q.key}-`;
    const base = { screen: "session" };
    const A = () => h.A();
    const parts = () => ({ ...sessionParts(S), ...typeParts(q.key, A(), q) });
    const note = TYPE_NOTE[q.key] ? ` (${TYPE_NOTE[q.key]})` : "";
    const ans = ANSWERS[q.key];
    const forced = (v) => (q.force ?? []).includes(v);
    const cap = (suffix, how, extra = {}) => h.cap(prefix + suffix, { ...base, how: how + note, src: `${q.src} (question), L186-667 (shell), ${SRC.jump}`, parts: parts(), ...extra });

    // A: default -> answered -> (checking) -> correct
    if (flowWanted(["default", "answered", "locked", "checking", "correct", "correct-why-open", "correct-study-guide-drawer"].map((x) => prefix + x))) await guarded(h, prefix, async () => {
      await h.restart();
      await h.jump(q);
      await cap("default", `Restart; panel 'Q${q.n}'; untouched`);
      await ans.right(h, A());
      if (ans.lock) {
        await h.wager("Fairly sure");
        await cap("answered", `Q${q.n}; right option picked, wager 'Fairly sure' (L1001, key 2); 'Lock in prediction' shown, Check still disabled until locked (L1069/L1075 answered())`);
        await A().getByRole("button", { name: "Lock in prediction" }).click();
        await h.waitHeld(2000);
        await cap("locked", `Q${q.n}; Lock in prediction clicked; reveal animation shown while the 2000ms auto-check (L1219) is held`);
        await h.release(2000);
        await h.waitHeld(750);
        await h.release(750);
        await h.waitOutcome();
      } else {
        await h.wager("Fairly sure");
        await cap("answered", `Q${q.n}; a right answer given, wager 'Fairly sure' picked; Check enabled`);
        if (forced("correct")) await h.outcome("Correct");
        await h.check({
          onChecking: q.n === 1 ? () => cap("checking", "Q1; right option + wager; Check pressed, the 750ms grading timer (L1118) held: 'Checking…' state") : undefined,
        });
      }
      await cap("correct", `Q${q.n}; right answer, Check; the simulator's own grader returns 'correct'`);
      if (q.n === 1) await mcExtrasCorrect(h, cap);
    });

    // B: wrong -> try again -> wrong
    if (flowWanted(["wrong-try-again", "wrong"].map((x) => prefix + x))) await guarded(h, prefix, async () => {
      await h.restart();
      await h.jump(q);
      await ans.wrong(h, A());
      await h.wager("Fairly sure");
      const f = forced("wrong");
      if (f) await h.outcome("Wrong");
      const how = f ? `Q${q.n}; a wrong answer; verdict FORCED with the panel's 'Wrong' because the grader cannot return wrong for this type (L1089-1109)` : `Q${q.n}; a wrong answer, Check; grader returns 'wrong'`;
      if (ans.lock) {
        await A().getByRole("button", { name: "Lock in prediction" }).click();
        await h.waitHeld(2000);
        await h.release(2000);
        await h.waitHeld(750);
        await h.release(750);
        await h.waitOutcome();
      } else {
        await h.check();
      }
      await cap("wrong-try-again", `${how}; attempt 1 of 2 (L1122: first miss is a 'Try again', no XP)`);
      await h.footer.getByRole("button", { name: "Try again" }).click();
      await h.page.waitForTimeout(100);
      if (ans.lock) {
        // attempt 2 of predict: Try again clears the pick and the lock (L1214); pick and lock again
        await ans.wrong(h, A());
        await A().getByRole("button", { name: "Lock in prediction" }).click();
        await h.waitHeld(2000);
        await h.release(2000);
        await h.waitHeld(750);
        await h.release(750);
        await h.waitOutcome();
        await h.settle();
      } else {
        await h.check();
      }
      await cap("wrong", `${how}; Try again, Check again: attempt 2 verdict 'Here's the right answer' with the correct answer revealed`);
    });

    // C: hint
    if (flowWanted(["hint-1", "hint-2", "hint-3"].map((x) => prefix + x))) await guarded(h, prefix, async () => {
      await h.restart();
      await h.jump(q);
      await h.hint();
      await cap("hint-1", `Q${q.n}; Hint pressed once (L1162-1168): -2 XP, wager forced to Unsure, hint card 'Nudge'`);
      if (q.n === 1) {
        await h.hint();
        await cap("hint-2", "Q1; Hint pressed twice: 'Key idea' card with 'See in your study guide' link (L585)");
        await h.hint();
        await cap("hint-3", "Q1; Hint pressed three times: 'First step', Hint disabled ('No hints left'), Skip unlocked (L1157)");
      }
    });
  }
}

/** Run one flow; a throw marks the flow failed without stopping the rest. */
async function guarded(h, prefix, fn) {
  try {
    await fn();
  } catch (e) {
    const msg = String(e.message ?? e).split("\n").slice(0, 3).join(" | ");
    const shot = `_failed-${prefix.replace(/[^a-z0-9-]/gi, "_")}${h.failures.length}.png`;
    await h.page.screenshot({ path: path.join(OUT, shot) }).catch(() => {});
    h.failures.push({ flow: prefix, error: msg, screenshot: shot });
    console.log(`  FAILED ${prefix}: ${msg}`);
  }
}

async function mcExtrasCorrect(h, cap) {
  const { S } = h;
  await h.footer.getByRole("button", { name: "Why?" }).click();
  await cap("correct-why-open", "Q1 after a correct Check; footer 'Why?' pressed (L663, L595): explanation panel open");
  await h.footer.getByRole("button", { name: "Hide why" }).click();
  await h.footer.getByRole("button", { name: "Review in study guide" }).click();
  await S.getByRole("complementary", { name: "Study guide" }).waitFor();
  await cap("correct-study-guide-drawer", "Q1 after a correct Check; 'Review in study guide' pressed (L639, L669): drawer open over the feedback state");
}

async function mcSideFlows(h) {
  const { S } = h;
  const q = QUESTIONS[0];
  const parts = () => ({ ...sessionParts(S), ...typeParts("mc", h.A(), q) });
  const base = { screen: "session", src: `L865 (question), L186-667 (shell), ${SRC.panel}`, parts: undefined };
  const cap = (id, how, extra = {}) => h.cap(id, { screen: "session", how, src: base.src, parts: parts(), ...extra });
  const mc = "session-mc-";

  if (flowWanted(["option-selected-no-wager", "wager-certain", "wager-unsure"].map((x) => mc + x))) await guarded(h, "mc-wager", async () => {
    await h.restart(); await h.jump(q);
    await h.A().getByRole("radio", { name: "Cohesin proteins at the centromere", exact: true }).click();
    await cap(mc + "option-selected-no-wager", "Q1; an option picked, no wager yet: Check stays disabled, caption 'Set before you check' (L1112, L1502)");
    await h.wager("Certain");
    await cap(mc + "wager-certain", "Q1; option + wager 'Certain' (key 3): caption '+25 / -15' (L965, L1502)");
    await h.wager("Unsure");
    await cap(mc + "wager-unsure", "Q1; option + wager 'Unsure' (key 1): caption 'No bonus, no loss'");
  });

  if (flowWanted([mc + "partial-try-again"])) await guarded(h, "mc-partial", async () => {
    await h.restart(); await h.jump(q);
    await h.outcome("Partly");
    await h.A().getByRole("radio", { name: "Spindle fibers", exact: true }).click();
    await h.wager("Fairly sure");
    await h.check();
    await cap(mc + "partial-try-again", "Q1; panel outcome 'Partly' (forced), Check: 'Almost there', attempt 1 of 2 (L1388-1389)");
  });

  if (flowWanted([mc + "correct-xp-float"])) await guarded(h, "mc-xp-float", async () => {
    await h.restart(); await h.jump(q);
    await h.A().getByRole("radio", { name: "Cohesin proteins at the centromere", exact: true }).click();
    await h.wager("Fairly sure");
    await h.clickCheck();
    await h.waitHeld(750);
    await h.release(750);
    await h.waitOutcome();
    await h.settle();
    // the "+30 XP" float (L210, qs-float 1.1s) is re-created by Check; park it mid-flight
    await h.page.evaluate(() => {
      const fl = document.getAnimations().filter((a) => a.animationName === "qs-float");
      fl.forEach((a) => { a.pause(); a.currentTime = 550; });
    });
    await cap(mc + "correct-xp-float", "Q1; right answer, Check; the +XP float parked at t=550ms of its 1100ms animation (qs-float, L25, L210)");
  });

  if (flowWanted([mc + "error-banner"])) await guarded(h, "mc-error", async () => {
    await h.restart(); await h.jump(q);
    await h.outcome("Can't check");
    await h.A().getByRole("radio", { name: "Cohesin proteins at the centromere", exact: true }).click();
    await h.wager("Fairly sure");
    await h.check();
    await cap(mc + "error-banner", "Q1; panel outcome 'Can't check', Check: red alert 'Couldn't check this answer. Your answer is saved.' with Try again (L603-611, L1116)");
  });

  if (flowWanted([mc + "skipped-toast"])) await guarded(h, "mc-skip", async () => {
    await h.restart(); await h.jump(q);
    for (let i = 0; i < 3; i++) await h.hint();
    await h.footer.getByRole("button", { name: /^Skip/ }).click();
    await S.getByRole("status").filter({ hasText: "Skipped." }).waitFor();
    await cap(mc + "skipped-toast", "Q1; 3 hints used, Skip pressed (L1155-1161): notification 'Skipped. It comes back at the end.'; the 3200ms auto-close is held");
    await S.getByRole("button", { name: "Dismiss" }).click();
  });
  if (flowWanted([mc + "skipped-earlier"])) await guarded(h, "mc-skipped-earlier", async () => {
    await h.restart(); await h.jump(q);
    for (let i = 0; i < 3; i++) await h.hint();
    await h.footer.getByRole("button", { name: /^Skip/ }).click();
    await S.getByRole("status").filter({ hasText: "Skipped." }).waitFor();
    await S.getByRole("button", { name: "Dismiss" }).click();
    // the queue changes 190ms after Skip (slideTo, L1050); wait for Q2 before jumping back
    await S.locator("h2", { hasText: "Put the stages of mitosis in order." }).waitFor();
    await h.settle();
    await h.panelRoot.getByRole("button", { name: /^Q1(?!\d)/ }).click();
    await S.getByRole("progressbar", { name: "Question 28 of 28" }).waitFor();
    await h.settle();
    await cap(mc + "skipped-earlier", "Q1 skipped (3 hints, Skip) then re-opened from the panel: it now sits at position 28 and shows the 'Skipped earlier' chip (L220, L1159)");
  });
}

async function overlayFlows(h) {
  const { S } = h;
  const q = QUESTIONS[0];
  const parts = () => ({ ...sessionParts(S), ...typeParts("mc", h.A(), q) });
  const cap = (id, how, extra = {}) => h.cap(id, { screen: "session", how, src: `L865 (question), L186-700, ${SRC.panel}`, parts: parts(), ...extra });
  const go = async () => { await h.restart(); await h.jump(q); };

  if (flowWanted("session-leave-dialog")) await guarded(h, "leave", async () => {
    await go();
    await S.getByRole("button", { name: "Leave session" }).click();
    await S.getByRole("dialog", { name: "Leave session?" }).waitFor();
    await cap("session-leave-dialog", "Q1; the X (Leave session) pressed (L187, L813-824): dialog 'Leave session?' over a dimmed stage");
  });
  if (flowWanted("session-shortcuts")) await guarded(h, "shortcuts", async () => {
    await go();
    await S.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await S.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor();
    await cap("session-shortcuts", "Q1; keyboard icon in the header pressed (L212, L684-691): shortcuts popover");
  });
  if (flowWanted("session-study-guide-drawer")) await guarded(h, "guide", async () => {
    await go();
    await h.footer.getByRole("button", { name: "Study guide" }).click();
    await S.getByRole("complementary", { name: "Study guide" }).waitFor();
    await cap("session-study-guide-drawer", "Q1; footer 'Study guide' pressed (L639, L669-681): right drawer over a dimmed stage");
  });
  if (flowWanted("session-how-to-answer")) await guarded(h, "how", async () => {
    await go();
    await S.getByRole("button", { name: "How to answer this question" }).click();
    await S.getByRole("dialog", { name: "How to answer" }).waitFor();
    await cap("session-how-to-answer", "Q1; the '?' next to the prompt pressed (L238-244): animated type preview popover (looping CSS animations parked at t=0)");
  });
  if (flowWanted("session-stopwatch-paused")) await guarded(h, "paused", async () => {
    await go();
    await S.getByRole("button", { name: "Pause stopwatch" }).click();
    await cap("session-stopwatch-paused", "Q1; stopwatch pause pressed (L197): sub-label 'Paused', play icon");
  });
  if (flowWanted("session-stopwatch-hidden")) await guarded(h, "hidden", async () => {
    await go();
    await S.getByRole("button", { name: "Hide stopwatch" }).click();
    await cap("session-stopwatch-hidden", "Q1; hide stopwatch pressed (L201): 'Show stopwatch' text button, per-question timer hidden");
  });
  if (flowWanted("session-time-up-notification")) await guarded(h, "timeup", async () => {
    await go();
    await h.panel("Jump to 5s before time's up");
    await h.tick(1000, 5);
    await S.getByRole("status").filter({ hasText: "recommended time" }).waitFor();
    await cap("session-time-up-notification", "Q1; panel 'Jump to 5s before time's up' then five 1s stopwatch ticks driven by the harness (L1009, L1448): sticky notification 'You've reached the recommended time'");
    await S.getByRole("button", { name: "Got it" }).click();
  });
}

async function frameFlows(h) {
  const { S, page } = h;
  const base = { measure: false, src: "L44-93 (embedded frames; reference only, not measured)" };
  if (flowWanted("frame-")) await guarded(h, "frames", async () => {
    await h.restart();
    await h.cap("frame-hub", { ...base, screen: "frame", how: "Restart; Study Hub frame (Study Hub v3.dc.html#11-hub-no-resume) as embedded at L46" });
    await h.panel("Quiz Builder");
    await S.getByLabel("Loading Quiz Builder").waitFor();
    await h.cap("frame-builder-loading", { ...base, screen: "frame", how: "Panel 'Quiz Builder': skeleton while the 1100ms loading timer (L1025) is held" });
    await h.release(1100);
    await page.waitForTimeout(500);
    await h.cap("frame-builder", { ...base, screen: "frame", how: "Quiz Builder frame (Quiz Launcher 7.dc.html#7-default) after the skeleton" });
    await h.panel("Quiz Setup");
    await page.waitForTimeout(500);
    await h.cap("frame-setup", { ...base, screen: "frame", how: "Panel 'Quiz Setup': Quiz Setup.dc.html#s-launcher frame (L88)" });
  });
}

async function focusFlows(h) {
  const { S, page } = h;
  const sc = (extra) => ({ screen: "focus", ...extra });

  if (flowWanted("start-")) await guarded(h, "start", async () => {
    await h.restart();
    await h.panel("Session start");
    await S.getByRole("button", { name: "Start session" }).waitFor();
    await h.cap("start-default", sc({ how: "Restart; panel 'Session start' (L1239): stopwatch toggle on, '42 min recommended'", src: "L95-144, L1487", parts: START_PARTS(S) }));
    await S.getByRole("switch").click();
    await h.cap("start-stopwatch-off", sc({ how: "Session start, stopwatch switch turned off (L135, L1443): 'Untimed'", src: "L95-144, L1444, L1487", parts: START_PARTS(S) }));
  });

  if (flowWanted("loading-")) await guarded(h, "loading", async () => {
    await h.restart();
    await h.panel("Session start");
    await S.getByRole("button", { name: "Start session" }).click();
    await page.waitForFunction(() => window.__cap.intervals(1400) > 0, null, { timeout: 5000 });
    await S.getByRole("status").waitFor();
    for (let i = 0; i <= 4; i++) {
      await h.cap(`loading-step-${i}`, sc({ how: `Start session; the 1400ms generation interval (L1036) ticked ${i}x by the harness`, src: "L146-182, L1395-1396, L1490", parts: LOADING_PARTS(S) }));
      if (i < 4) await h.tick(1400, 1);
    }
  });

  if (flowWanted("session-mc-stopwatch-off")) await guarded(h, "swoff", async () => {
    await h.restart();
    await h.panel("Session start");
    await S.getByRole("switch").click();
    await S.getByRole("button", { name: "Start session" }).click();
    await page.waitForFunction(() => window.__cap.intervals(1400) > 0, null, { timeout: 5000 });
    await h.tick(1400, 5);
    await S.getByRole("progressbar").waitFor();
    const q = QUESTIONS[0];
    await S.locator("h2", { hasText: q.prompt }).waitFor();
    await h.cap("session-mc-stopwatch-off", sc({ how: "Session start with the stopwatch off, Start session, generation ticked to completion: Q1 with no stopwatch and no per-question timer", src: "L193, L223, L1443", parts: { ...sessionParts(S), ...typeParts("mc", h.A(), q) } }));
  });

  if (flowWanted("retry-")) {
    await guarded(h, "retry-intro", async () => {
      await h.restart();
      await h.panel("Retry round");
      await S.locator("h1", { hasText: "questions to fix before you finish" }).waitFor();
      await h.cap("retry-intro", sc({ how: "Restart; panel 'Retry round' (L1243): seeded results, two misses to fix (Short answer, Worked problem)", src: "L702-726, L1134-1143", parts: RETRY_INTRO_PARTS(S) }));
    });
    const rq = { n: 12, key: "short", qid: "q9" };
    const A = () => h.A();
    const rparts = () => ({ ...sessionParts(S), ...typeParts("short", A(), rq) });
    const toRetry = async () => {
      await h.restart();
      await h.panel("Retry round");
      await S.locator("h1", { hasText: "questions to fix" }).waitFor();
      await S.getByRole("button", { name: "Start retry" }).click();
      await S.getByRole("progressbar", { name: "Retry 1 of 2" }).waitFor();
      await h.settle();
    };
    await guarded(h, "retry-question-right", async () => {
      await toRetry();
      await h.cap("retry-question-default", sc({ how: "Retry round intro (seeded session: stopwatch 38:13, XP 1,436), Start retry (L1535): retry question 1 of 2, gold progress bar, 'Retry round' tag, no wager (wager pill hidden, L1501)", src: "L216-226, L630-667, L1492, L1501", parts: rparts() }));
      await A().getByRole("textbox", { name: "Your answer" }).fill("Sister chromatids are identical copies; homologs come one from each parent.");
      await h.cap("retry-question-answered", sc({ how: "Retry question 1; short answer typed; Check enabled without a wager (L1112)", src: "L1112", parts: rparts() }));
      await h.check();
      await h.cap("retry-question-correct", sc({ how: "Retry question 1; Check: banner 'Fixed it' with +10 XP (L1123, L1388)", src: "L1123, L1388", parts: rparts() }));
    });
    await guarded(h, "retry-question-wrong", async () => {
      await toRetry();
      await A().getByRole("textbox", { name: "Your answer" }).fill("They are not different.");
      await h.outcome("Wrong");
      await h.check();
      await h.cap("retry-question-wrong", sc({ how: "Retry question 1; wrong answer, verdict forced with the panel's 'Wrong' (short answers grade partial at worst, L1108); no try-again in the retry round (L1122): 'Not quite', +0 XP", src: "L1122-1123", parts: rparts() }));
    });
    await guarded(h, "summary-with-retry", async () => {
      await toRetry();
      await A().getByRole("textbox", { name: "Your answer" }).fill("Sister chromatids are identical copies; homologs come one from each parent.");
      await h.check();
      await h.footer.getByRole("button", { name: "Continue" }).click();
      await S.getByRole("progressbar", { name: "Retry 2 of 2" }).waitFor();
      const t = A().locator("ol input");
      await t.nth(0).fill("1/2"); await t.nth(1).fill("1/4"); await t.nth(2).fill("50");
      await h.check();
      await h.footer.getByRole("button", { name: "Continue" }).click();
      await S.locator("h1", { hasText: "Session complete" }).waitFor();
      await h.cap("summary-with-retry", sc({ how: "Retry round answered (both fixed) then Continue: summary with the retry squares after the divider and '… fixed on retry' caption (L743-746, L1403-1406)", src: "L728-810", parts: SUMMARY_PARTS(S) }));
    });
  }

  if (flowWanted("summary-")) await guarded(h, "summary", async () => {
    await h.restart();
    await h.panel("Summary");
    await S.locator("h1", { hasText: "Session complete" }).waitFor();
    await page.waitForTimeout(500);
    await h.cap("summary-settled", sc({ how: "Restart; panel 'Summary' (L1244: seeded results/times), waited until the XP counter, mastery bars, time bars and confetti stopped", src: "L728-810, L1231-1235", parts: SUMMARY_PARTS(S) }));
    await h.restart();
    await h.panel("Summary");
    await S.locator("h1", { hasText: "Session complete" }).waitFor();
    // let the (real-time) XP counter finish, then rewind the falling confetti to t=1000ms
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      for (const a of document.getAnimations()) if (a.animationName === "qs-fall") { a.pause(); a.currentTime = 1000; }
    });
    await h.cap("summary-confetti-t1000", sc({ how: "Summary after the counters settled; the 70 qs-fall confetti animations (L807, seeded Math.random) rewound and parked at t=1000ms", src: "L806-808, L977", parts: SUMMARY_PARTS(S) }));
  });
}

function recordUnreachable(h) {
  h.skip("session-rank-*", "No question has type 'rank'. Q21 (q18, L905) is type 'order', so isRank (L1252, L553: the 'Why is your top choice first?' text field) and the rank grader (L1065, L1092) never render. TYPES.rank (L954) is a label with no question.", "L553, L905, L954, L1065");
  h.skip("session-streak-burst", "burstOn is hard-coded false (L1527), so the 'N in a row!' burst never shows even though state.burst is set (L1125-1129).", "L693-698, L1527");
  h.skip("session-mc-wager-chip", "hasWagerChip is hard-coded false (L1496); the wager chip in the chip row (L224) never renders.", "L224, L1496");
  h.skip("session-mc-skip-tooltip", "skipTip is never set true anywhere (initial false at L988, only read at L1521); the 'Use all 3 hints to unlock skip' tooltip (L657) cannot appear. The locked Skip shows a toast instead (L1157).", "L657, L988, L1521");
  h.skip("session-mc-needwager", "phase 'wager' (L1498, L1503 dimmed answers) is never entered: the only phases set are answer, feedback, error.", "L1498, L1503");
  h.skip("session-<type>-partial", "Only Q1 (mc) has a 'partial' state captured (session-mc-partial-try-again). The other 27 questions could be forced to 'Partly' with the panel override the same way; not captured to keep the set bounded.", "L1458", "scope");
  h.skip("session-<type>-how-to-answer", "The '?' popover renders qtype-previews.js animations; only Q1's is captured (session-how-to-answer). The 25 other previews are looping animations parked at t=0.", "L238-244, L1518", "scope");
  h.skip("session-dialogue-typing", "The classmate's typing-dots frame is not captured as its own state (the 1100ms reply is held then released before answered).", "L561, L1212", "scope");
}

// ---------------------------------------------------------------- main

async function fetchCached(url) {
  const file = path.join(CACHE, url.replace(/^https?:\/\//, "").replace(/[^a-zA-Z0-9._-]/g, "_"));
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(file, buf);
  return buf;
}

const server = await serve();
const port = server.address().port;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
await context.addInitScript(INIT_SCRIPT);
const page = await context.newPage();
const h = new Harness(page, port);
const externalLog = new Map();

await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
  const url = route.request().url();
  externalLog.set(url, (externalLog.get(url) ?? 0) + 1);
  try {
    const body = await fetchCached(url);
    await route.fulfill({ status: 200, body, headers: { "content-type": "text/javascript; charset=utf-8", "access-control-allow-origin": "*" } });
  } catch (e) {
    console.log(`  external request failed: ${url}: ${e.message}`);
    await route.abort();
  }
});
page.on("response", (r) => {
  if (r.status() >= 400 && r.url().startsWith(`http://127.0.0.1:${port}`)) h.localMissing.add(`${r.status()} ${decodeURIComponent(r.url().replace(`http://127.0.0.1:${port}`, ""))}`);
});

let exitCode = 0;
try {
  console.log(`serving ${REF} on 127.0.0.1:${port}; out ${OUT}${ONLY ? `; only ${ONLY}*` : ""}`);
  await page.goto(`http://127.0.0.1:${port}/${encodeURIComponent(PAGE_FILE)}`);
  await page.getByRole("button", { name: "Restart" }).waitFor();
  await h.markStage();
  const stage = await h.stageInfo(); // throws unless scale === 1 at 1708x924
  console.log(`stage at ${stage.x},${stage.y} ${stage.w}x${stage.h} scale ${stage.scaleX} (viewport ${stage.inner.join("x")})`);

  await frameFlows(h);
  await focusFlows(h);
  await overlayFlows(h);
  await mcSideFlows(h);
  await sessionFlows(h);
  recordUnreachable(h);
} catch (e) {
  console.error(e);
  exitCode = 2;
} finally {
  await browser.close();
  server.close();
}

const manifest = {
  tool: "frontend/e2e/design/capture-prototype.mjs",
  source: "docs/design/quiz-v2-reference/" + PAGE_FILE,
  viewport: VIEWPORT,
  stageScale: 1,
  only: ONLY ?? null,
  determinism: {
    mathRandom: "seeded",
    stopwatch: "setInterval(1000) gated; harness ticks it, so every state shows 0:00 unless a flow ticks it",
    generation: "setInterval(1400) gated; harness ticks loading steps",
    heldTimers: "750, 1100, 2000, 3200 ms one-shots held until released by the flow",
    droppedTimers: "3000 ms loading-tip rotation",
    animations: "finite awaited; infinite parked at t=0; one parked mid-flight on purpose per xp-float / confetti state",
    notRealtimeFrozen: "the XP counters (30 ms interval) run for real and are waited out until the page text is stable",
  },
  externalRequests: [...externalLog].map(([url, count]) => ({ url, count, servedFrom: "cache in <out>/_cache after first fetch" })),
  localRequestsThatFailed: [...h.localMissing],
  counts: { captured: h.states.length, unreachable: h.unreachable.length, notCapturedByScope: h.scope.length, failedFlows: h.failures.length },
  notes: [
    "Borders are declared 1.5px in the source; at deviceScaleFactor 1 Chromium computes them as 1px (it snaps border widths to whole device pixels). Compare computed values, not the source text.",
    "retry-* and summary-* states come from the panel's seeded session (L1231-1235): stopwatch 38:13, XP 1,436 in the retry header; they are not a fresh zero state.",
    "The stage has a 6px border-radius (L41); the four corners of every PNG show the dark page behind it.",
    "Question order is the simulator's reshuffled one (L963): Q4-Q6 are design, passage, worked problem.",
  ],
  states: h.states,
  unreachable: h.unreachable,
  notCapturedByScope: h.scope,
  failedFlows: h.failures,
};
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(`\ncaptured ${h.states.length} states, ${h.unreachable.length} unreachable + ${h.scope.length} scope entries, ${h.failures.length} failed flows -> ${OUT}`);
if (h.failures.length && !exitCode) exitCode = 1;
process.exit(exitCode);
