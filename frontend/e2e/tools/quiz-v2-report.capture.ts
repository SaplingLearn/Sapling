/**
 * Pictures of every quiz screen and every question type, for a person to
 * look at. Not a test: it asserts nothing about the design, and it is
 * skipped unless it is asked for.
 *
 *   QUIZ_V2_REPORT=1 npx playwright test -c playwright.tools.config.ts quiz-v2-report
 *
 * It lives in e2e/tools/, outside the browser lane: `playwright.config.ts`
 * never collects it, so it is not counted or sharded as a journey.
 *
 * It writes full-page PNGs to `e2e/results/quiz-v2-report/<viewport>/`
 * (git-ignored; `QUIZ_V2_REPORT_DIR` moves it) at two sizes, a desktop
 * (1366x768) and a phone (390x844), named `NNN-<screen>-<state>.png`:
 *
 *   000-009  the quiz home and its Advanced panel
 *   010-033  a session, state by state
 *   034-039  its error states
 *   040-...  every question type: unanswered, marked right, marked wrong
 *
 * "Full page" means the whole scrolling page, so nothing is under the
 * action bar. Where a state is taller than the window, the window as a
 * student first sees it is kept beside it in `<viewport>/fold/`. The last
 * test lays the pictures out as contact sheets in `sheets/`, twelve to a
 * sheet, each under its file name, and `notes.txt` lists anything that
 * stuck out of the window sideways.
 *
 * Function mode: the questions are the fixture questions, not a model's.
 * Four types cannot be planned there (`quiz-v2-types.spec.ts` says why);
 * those are drawn by handing the page the renderers' own fixtures
 * (`types/houseContract.fixtures.json`) in place of a served question, and
 * a verdict in place of the server's. Everything else is the real server.
 */
import fs from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import fixtures from "../../src/components/quizV2/types/houseContract.fixtures.json";

import { expect, test } from "../support/fixtures";
import {
  COURSE_ID,
  DIAGRAM_SUBJECT,
  GENERATE_TIMEOUT,
  QUIZ_V2_TYPES,
  type QuizV2TypeKey,
  holdBuilding,
  leaveButton,
  openQuizV2,
  openSetup,
  pickTypes,
  startSession,
  typeOnScreen,
} from "../support/quizV2";
import { answerQuestion } from "../support/quizV2Answers";
import { FRONTEND_URL } from "../support/stack";

const OUT = path.resolve(process.env.QUIZ_V2_REPORT_DIR ?? path.join(__dirname, "../results/quiz-v2-report"));

type Viewport = { name: string; width: number; height: number };

const VIEWPORTS: readonly Viewport[] = [
  { name: "desktop", width: 1366, height: 768 },
  { name: "phone", width: 390, height: 844 },
];

/** The narrowest phone we lay out for. Only the Advanced panel is taken at
 *  it (003 to 008): its two-up controls are what a narrow window breaks. */
const NARROW: Viewport = { name: "phone-320", width: 320, height: 568 };
const WITH_NARROW: readonly Viewport[] = [...VIEWPORTS, NARROW];

/** `agents/function_handlers_e2e.py`: the grader cannot decide this one. */
const GRADER_UNSURE = "E2E_GRADER_UNSURE";

// ── taking a picture ────────────────────────────────────────────────────────

/** How much of the page is below the window: the tallest scroller's overflow. */
const below = (page: Page): Promise<number> =>
  page.evaluate(() => {
    let most = 0;
    for (const el of [document.scrollingElement, ...document.querySelectorAll("*")]) {
      if (!(el instanceof HTMLElement)) continue;
      if (el !== document.scrollingElement) {
        const flow = getComputedStyle(el).overflowY;
        if (flow !== "auto" && flow !== "scroll") continue;
      }
      if (el.clientHeight === 0) continue;
      most = Math.max(most, el.scrollHeight - el.clientHeight);
    }
    return most;
  });

/** What sticks out of the window sideways, by test id. */
const sideways = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    const doc = document.scrollingElement as HTMLElement;
    if (doc.scrollWidth > doc.clientWidth + 1) out.push(`the page scrolls sideways by ${doc.scrollWidth - doc.clientWidth}px`);
    const main = document.querySelector<HTMLElement>("main[data-scroll-container]");
    if (main && main.scrollWidth > main.clientWidth + 1) {
      out.push(`<main> scrolls sideways by ${main.scrollWidth - main.clientWidth}px`);
    }
    for (const el of document.querySelectorAll("[data-testid]")) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.right > window.innerWidth + 1 || box.left < -1) {
        out.push(`${el.getAttribute("data-testid")} spans ${Math.round(box.left)}..${Math.round(box.right)} of ${window.innerWidth}`);
      }
    }
    return [...new Set(out)];
  });

function note(line: string): void {
  fs.mkdirSync(OUT, { recursive: true });
  fs.appendFileSync(path.join(OUT, "notes.txt"), `${line}\n`);
}

/**
 * Let what is moving come to rest, then two frames for layout.
 *
 * `support/viewports.ts::settle` with a limit: an animation that never
 * finishes (a paused one, a very long one) must not hold a picture up. It
 * answers with the ones it gave up on, which is worth a line in the notes.
 */
const settle = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    const stuck = new Set(running);
    await Promise.race([
      Promise.all(running.map((a) => a.finished.catch(() => undefined).then(() => stuck.delete(a)))),
      new Promise((done) => setTimeout(done, 1500)),
    ]);
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    return [...stuck].map((a) => {
      const target = (a.effect as KeyframeEffect | null)?.target;
      const where = target?.closest("[data-testid]")?.getAttribute("data-testid") ?? target?.tagName ?? "?";
      const name = (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.constructor.name;
      return `${name} on ${where} (${a.playState})`;
    });
  });

/**
 * One state, photographed at every size. The page is left at the desktop
 * size, where the journey goes on.
 */
async function snap(page: Page, name: string, viewports: readonly Viewport[] = VIEWPORTS): Promise<void> {
  for (const viewport of viewports) {
    const dir = path.join(OUT, viewport.name);
    fs.mkdirSync(path.join(dir, "fold"), { recursive: true });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    // Off every control, so nothing is drawn hovered.
    await page.mouse.move(viewport.width - 2, 2);
    for (const stuck of await settle(page)) note(`${viewport.name}/${name}: still moving after 1.5s: ${stuck}`);
    for (const problem of await sideways(page)) note(`${viewport.name}/${name}: ${problem}`);

    let height: number = viewport.height;
    let extra = await below(page);
    if (extra > 0) await page.screenshot({ path: path.join(dir, "fold", `${name}.png`) });
    for (let pass = 0; pass < 4 && extra > 0; pass += 1) {
      height += extra;
      await page.setViewportSize({ width: viewport.width, height });
      await settle(page);
      const left = await below(page);
      // A box that scrolls at a fixed height (a long verdict) never empties.
      if (left >= extra) break;
      extra = left;
    }
    await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
  await settle(page);
}

/** `snap` with the picture's number counted for the caller. */
function shooter(page: Page, from: number, viewports: readonly Viewport[] = VIEWPORTS) {
  let n = from;
  return async (name: string): Promise<void> => {
    await snap(page, `${String(n).padStart(3, "0")}-${name}`, viewports);
    n += 1;
  };
}

// ── answering ───────────────────────────────────────────────────────────────

const id = (page: Page, testid: string) => page.getByTestId(testid);

/** The question on screen is the "select all that apply" kind of `mc`. */
const isMulti = async (page: Page): Promise<boolean> => (await id(page, "quiz-v2-mc-multi").count()) > 0;

/** `mc`, either kind: the fixtures' right ([0], or [0, 2]) or wrong ([1]). */
async function answerMc(page: Page, right: boolean): Promise<void> {
  if (!right) return id(page, "quiz-v2-option-1").click();
  await id(page, "quiz-v2-option-0").click();
  if (await isMulti(page)) await id(page, "quiz-v2-option-2").click();
}

async function answer(page: Page, key: QuizV2TypeKey, right: boolean): Promise<void> {
  if (key === "mc") return answerMc(page, right);
  return answerQuestion(page, key, right ? "right" : "wrong");
}

async function check(page: Page): Promise<void> {
  await id(page, "quiz-v2-check").click();
  await expect(id(page, "quiz-v2-feedback")).toBeVisible();
}

/** Answer, wager and Check once. */
async function mark(page: Page, key: QuizV2TypeKey, right: boolean): Promise<void> {
  await answer(page, key, right);
  // A hint fixes the wager, and the retry round asks for none.
  const certain = id(page, "quiz-v2-wager-certain");
  if ((await certain.isVisible()) && (await certain.isEnabled())) await certain.click();
  await check(page);
}

/** Answer wrong until the answer is final: a first miss offers one retry. */
async function markWrong(page: Page, key: QuizV2TypeKey): Promise<void> {
  await mark(page, key, false);
  const again = id(page, "quiz-v2-try-again");
  if (!(await again.isVisible())) return;
  await again.click();
  await expect(id(page, "quiz-v2-feedback")).toBeHidden();
  await mark(page, key, false);
  await expect(id(page, "quiz-v2-next")).toBeVisible();
}

async function next(page: Page): Promise<void> {
  await id(page, "quiz-v2-next").click();
  await expect(id(page, "quiz-v2-feedback")).toBeHidden();
}

/** Take hints until `total` are showing. */
async function takeHints(page: Page, total: number): Promise<void> {
  const shown = id(page, "quiz-v2-hints").locator("li");
  for (let n = (await shown.count()) + 1; n <= total; n += 1) {
    // The first hint is asked from the Hint button; the rest from the open
    // card ("Another hint"), because a second press on Hint closes the card.
    await id(page, n === 1 ? "quiz-v2-hint" : "quiz-v2-hint-next").click();
    await expect(shown).toHaveCount(n);
  }
}

async function open(
  page: Page,
  types: readonly QuizV2TypeKey[],
  length: "quick" | "standard" = "quick",
  subject?: { course: string; concept: string },
): Promise<void> {
  await openQuizV2(page, subject);
  await pickTypes(page, types);
  await startSession(page, length);
}

// ── which picture is which ──────────────────────────────────────────────────

/** Long-form types are capped at 30% of a session: one in a Quick five. */
const LONG_FORM = new Set<QuizV2TypeKey>(["passage", "design", "scenario", "case", "explain", "dialogue", "steps"]);

/** Types a session holds one of (`dialogue` by its cap, `label` because a
 *  concept has one figure): asked beside `mc`, in a session per verdict. */
const ONE_PER_SESSION = new Set<QuizV2TypeKey>(["dialogue", "label"]);
/** Not plannable in function mode: drawn from the renderers' fixtures. */
const BY_FIXTURE: readonly QuizV2TypeKey[] = ["calc", "steps", "passage", "highlight"];
/** A type with a second way of being asked at the 2nd, 5th and 8th slot. */
const VARIANT: Partial<Record<QuizV2TypeKey, string>> = { mc: "mc-multi", sequence: "sequence-rank" };

const TYPE_FROM = 40;
const numberOf = (key: QuizV2TypeKey): number => TYPE_FROM + 3 * QUIZ_V2_TYPES.indexOf(key);
const VARIANT_FROM = TYPE_FROM + 3 * QUIZ_V2_TYPES.length;
const variantNumber = (key: QuizV2TypeKey): number => VARIANT_FROM + 3 * Object.keys(VARIANT).indexOf(key);

/** What the verdict says under a fixture-drawn type: the fixture's own key, in words. */
const EXPLANATION: Partial<Record<QuizV2TypeKey, string>> = {
  calc: "Each division halves the DNA per cell: 6.4 pg, then 3.2 pg, then 1.6 pg.",
  steps: "Each division halves the DNA per cell: 3.2 pg after meiosis I, 1.6 pg after meiosis II.",
  passage: "The first division halves the chromosome number, and the passage places crossing over at the chiasmata.",
  highlight: "Independent assortment is the second sentence: each pair is decided on its own.",
};

test.describe("quiz v2: report pictures", () => {
  test.skip(!process.env.QUIZ_V2_REPORT, "report pictures only: set QUIZ_V2_REPORT=1");

  // ── the quiz home ─────────────────────────────────────────────────────────

  test("home: loading, loaded, no concepts, and the Advanced panel in each mode", async ({ page }) => {
    test.setTimeout(240_000);
    const shot = shooter(page, 0);
    const home = `${FRONTEND_URL}/quiz?course=${COURSE_ID}&from=hub`;

    // Loading: the home's own read, held.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/quiz\/v2\/setup\?/, async (route) => {
      await gate;
      await route.fallback();
    });
    await page.goto(home);
    await expect(id(page, "quiz-v2-home-loading")).toBeVisible({ timeout: 30_000 });
    await shot("home-loading");
    release();
    await expect(id(page, "quiz-v2-start-card")).toBeVisible({ timeout: 30_000 });
    await expect(id(page, "quiz-v2-history")).toBeVisible();
    await expect(id(page, "quiz-v2-history-loading")).toBeHidden();
    await shot("home-loaded-new-student");
    // 002 is the home with a history and a quiz in progress: the session
    // journey takes it, once it has made both.

    // The setup dialog (Adjust), with Due for review read.
    await openSetup(page);
    await expect(id(page, "quiz-v2-due-loading")).toBeHidden();
    await shooter(page, 9, WITH_NARROW)("home-setup");

    // The Advanced panel, in each of its two modes.
    await id(page, "quiz-v2-advanced-open").click();
    await expect(id(page, "quiz-v2-advanced")).toBeVisible();
    const advanced = shooter(page, 3, WITH_NARROW);
    await advanced("home-advanced-pick-empty");
    await id(page, "quiz-v2-advanced-concept-rich-node-cs-recursion").click();
    await id(page, "quiz-v2-advanced-length-quick").click();
    await advanced("home-advanced-pick-chosen");
    // Cancel goes back to the setup, where Copy an exam opens the other mode.
    await id(page, "quiz-v2-advanced-cancel").click();
    await id(page, "quiz-v2-twin-open").click();
    await expect(id(page, "quiz-v2-twin-files").or(id(page, "quiz-v2-files-empty"))).toBeVisible();
    await advanced("home-advanced-twin");
    const firstFile = page.locator('[data-testid^="quiz-v2-twin-file-"]').first();
    if (await firstFile.isVisible()) {
      await firstFile.click();
      await advanced("home-advanced-twin-file-chosen");
    }
    await id(page, "quiz-v2-advanced-cancel").click();

    // A course with no concepts: the same read, answered with none.
    await page.unroute(/\/api\/quiz\/v2\/setup\?/);
    await page.route(/\/api\/quiz\/v2\/setup\?/, async (route) => {
      const response = await route.fetch();
      const setup = (await response.json()) as { concepts: unknown[]; chosen?: unknown[] };
      await route.fulfill({ response, json: { ...setup, concepts: [], chosen: [] } });
    });
    await page.goto(home);
    await expect(id(page, "quiz-v2-start-card")).toBeVisible({ timeout: 30_000 });
    await expect(id(page, "quiz-v2-history-loading")).toBeHidden();
    await shooter(page, 7, WITH_NARROW)("home-empty-no-concepts");
    await openSetup(page);
    await id(page, "quiz-v2-advanced-open").click();
    await expect(id(page, "quiz-v2-advanced")).toBeVisible();
    await shooter(page, 8, WITH_NARROW)("home-advanced-no-concepts");
  });

  // ── a session, state by state ─────────────────────────────────────────────

  test("session: opening to summary, and the home it leaves behind", async ({ page }) => {
    test.setTimeout(480_000);
    const shot = shooter(page, 10);

    // Opening, then Building: each held until it has been photographed.
    await openQuizV2(page);
    await pickTypes(page, ["mc"]);
    const building = await holdBuilding(page);
    let openView: () => void = () => undefined;
    const viewGate = new Promise<void>((resolve) => {
      openView = resolve;
    });
    await page.route(/\/api\/quiz\/v2\/sessions\/[^/?]+\?/, async (route) => {
      await viewGate;
      await route.fallback();
    });
    await openSetup(page);
    await id(page, "quiz-v2-length-quick").click();
    await id(page, "quiz-v2-setup-start").click();
    await expect(page.locator('[data-testid="quiz-v2-root"][data-screen="opening"]')).toBeVisible({ timeout: 30_000 });
    await shot("session-opening");
    openView();
    await expect(id(page, "quiz-v2-loading")).toBeVisible();
    await shot("session-building");
    building.release();
    await expect(id(page, "quiz-v2-session")).toBeVisible({ timeout: GENERATE_TIMEOUT });
    await expect(id(page, "quiz-v2-prompt")).toBeVisible();

    // Question 1: everything that can be opened over an unanswered question.
    await shot("session-question-unanswered");
    await id(page, "quiz-v2-how-to").click();
    await expect(id(page, "quiz-v2-how-to-popover")).toBeVisible();
    await shot("session-how-to");
    await page.keyboard.press("Escape");
    await id(page, "quiz-v2-shortcuts-toggle").click();
    await expect(id(page, "quiz-v2-shortcuts")).toBeVisible();
    await shot("session-shortcuts");
    await page.keyboard.press("Escape");
    // No button on the question screen (2026-12-10): G opens the guide.
    await page.keyboard.press("g");
    await expect(id(page, "quiz-v2-guide")).toBeVisible();
    await expect(id(page, "quiz-v2-guide-loading")).toBeHidden();
    await shot("session-study-guide");
    await page.keyboard.press("Escape");
    await expect(id(page, "quiz-v2-guide")).toBeHidden();
    await leaveButton(page).click();
    await expect(id(page, "quiz-v2-leave-dialog")).toBeVisible();
    await shot("session-leave-dialog");
    await id(page, "quiz-v2-leave-stay").click();
    await expect(id(page, "quiz-v2-leave-dialog")).toBeHidden();
    // A dark control still takes the press, and says why in the app's toast.
    // (A locked Skip stays silent since 2026-12-10; an unready Check says why.)
    await id(page, "quiz-v2-check").click({ force: true });
    const refused = page.getByRole("status").filter({ hasText: "Answer the question first." });
    await expect(refused).toBeVisible();
    await shot("session-check-refused-toast");
    await refused.getByRole("button", { name: "Dismiss notification" }).click();

    // Answered and wagered, then marked right, then "Why?".
    await answerMc(page, true);
    await id(page, "quiz-v2-wager-certain").click();
    await shot("session-answered-wager-chosen");
    await check(page);
    await shot("session-verdict-right");
    await id(page, "quiz-v2-why-open").click();
    await expect(id(page, "quiz-v2-why-panel")).toBeVisible();
    await shot("session-why-open-right");
    await next(page);

    // Question 2: hints, a first miss with Try again, then the final miss.
    await takeHints(page, 1);
    await shot("session-hint-one");
    await takeHints(page, 3);
    await shot("session-hints-all-skip-unlocked");
    await answerMc(page, false);
    await check(page);
    await expect(id(page, "quiz-v2-try-again")).toBeVisible();
    await shot("session-wrong-try-again");
    await id(page, "quiz-v2-try-again").click();
    await expect(id(page, "quiz-v2-feedback")).toBeHidden();
    await answerMc(page, false);
    await check(page);
    await expect(id(page, "quiz-v2-next")).toBeVisible();
    await shot("session-wrong-final");
    await id(page, "quiz-v2-why-open").click();
    await expect(id(page, "quiz-v2-why-panel")).toBeVisible();
    await shot("session-why-open-wrong");
    await next(page);

    // Question 3 is skipped (three hints open Skip), and comes back last.
    await takeHints(page, 3);
    await id(page, "quiz-v2-skip").click();
    // (Still "Question 3": the skipped one is now the last of the five.)
    await expect(id(page, "quiz-v2-hints")).toBeHidden();
    await mark(page, "mc", true);
    await next(page);
    await mark(page, "mc", true);
    await next(page);
    await expect(id(page, "quiz-v2-returning")).toBeVisible();
    await shot("session-skipped-question-returns");
    await mark(page, "mc", true);
    await shot("session-last-question-finish");
    await id(page, "quiz-v2-next").click();

    // The retry round: the missed question, asked again.
    const summary = id(page, "quiz-v2-summary");
    await expect(id(page, "quiz-v2-check").or(summary)).toBeVisible({ timeout: GENERATE_TIMEOUT });
    if (await summary.isVisible()) {
      note("the retry round never came: the session went from the last question to the summary");
    } else {
      await shot("session-retry-round-question");
      await answerMc(page, true);
      await check(page);
      await shot("session-retry-round-verdict");
      // One missed question, so one retry; a longer round is walked the same way.
      for (let guard = 0; guard < 6; guard += 1) {
        await id(page, "quiz-v2-next").click();
        await expect(summary.or(id(page, "quiz-v2-check"))).toBeVisible({ timeout: 20_000 });
        if (await summary.isVisible()) break;
        await answerMc(page, true);
        await check(page);
      }
    }
    await expect(summary).toBeVisible({ timeout: 20_000 });
    await shot("session-summary");

    // A second quiz, left after one answer: the home now has a history and
    // a quiz to pick up.
    await openQuizV2(page);
    await pickTypes(page, ["mc"]);
    await startSession(page);
    await mark(page, "mc", true);
    await next(page);
    await leaveButton(page).click();
    await id(page, "quiz-v2-leave-confirm").click();
    await page.waitForURL(/\/study(\?|$)/);
    await page.goto(`${FRONTEND_URL}/quiz?course=${COURSE_ID}&from=hub`);
    await expect(id(page, "quiz-v2-start-card")).toBeVisible({ timeout: 30_000 });
    await expect(id(page, "quiz-v2-resume-card")).toBeVisible();
    await shooter(page, 2)("home-loaded-history-and-resume");
  });

  test("session: the error states", async ({ page }) => {
    test.setTimeout(240_000);
    const shot = shooter(page, 34);

    // A quiz that is not there.
    await page.goto(`${FRONTEND_URL}/quiz/session/not-a-quiz?course=${COURSE_ID}&from=hub`);
    await expect(id(page, "quiz-v2-error")).toBeVisible({ timeout: 30_000 });
    await shot("session-error-not-found");

    // A quiz that could not be built: the generation stream ends in an error.
    await openQuizV2(page);
    await pickTypes(page, ["mc"]);
    await holdBuilding(page);
    await page.route(/\/api\/quiz\/v2\/sessions\/[^/]+\/events/, (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'data: {"event":"error","code":"QUIZ_V2_GENERATION_FAILED","retryable":true}\n\n',
      }),
    );
    await openSetup(page);
    await id(page, "quiz-v2-length-quick").click();
    await id(page, "quiz-v2-setup-start").click();
    await expect(id(page, "quiz-v2-error")).toBeVisible({ timeout: 30_000 });
    await shot("session-error-could-not-build");
    await page.unroute(/\/api\/quiz\/v2\/sessions\/[^/]+\/events/);
    await page.unroute(/\/api\/quiz\/v2\/sessions\/[^/?]+\?/);

    // An answer that could not be checked: the request never arrives.
    await open(page, ["mc"]);
    await page.route(/\/api\/quiz\/v2\/items\/[^/]+\/answer/, (route) => route.abort());
    await answerMc(page, true);
    await id(page, "quiz-v2-wager-certain").click();
    await id(page, "quiz-v2-check").click();
    await expect(id(page, "quiz-v2-check-failed")).toBeVisible({ timeout: 30_000 });
    await shot("session-check-failed");
    await page.unroute(/\/api\/quiz\/v2\/items\/[^/]+\/answer/);

    // "We couldn't check this one": the grader could not decide, and the
    // student marks it themselves.
    await open(page, ["short"]);
    await id(page, "quiz-v2-short-input").fill(`Crossing over. ${GRADER_UNSURE}`);
    await id(page, "quiz-v2-wager-certain").click();
    await check(page);
    if (await id(page, "quiz-v2-self-assess").isVisible()) await shot("session-ungraded-self-assess");
    else note("no self-assess state: a short answer with the grader's unsure token was graded anyway");
  });

  // ── every question type ───────────────────────────────────────────────────

  for (const key of QUIZ_V2_TYPES) {
    if (BY_FIXTURE.includes(key)) continue;
    const variant = VARIANT[key];

    test(`type ${key}: unanswered, marked right, marked wrong`, async ({ page }) => {
      test.setTimeout(300_000);
      const shot = shooter(page, numberOf(key));
      const subject = key === "label" ? DIAGRAM_SUBJECT : undefined;

      if (ONE_PER_SESSION.has(key)) {
        // One per session, beside `mc`; and one session cannot ask it twice.
        for (const right of [true, false]) {
          await open(page, [key, "mc"], "standard", subject);
          for (let guard = 0; guard < 12 && (await typeOnScreen(page)) !== key; guard += 1) {
            await mark(page, "mc", true);
            await next(page);
            await expect(id(page, "quiz-v2-prompt")).toBeVisible();
          }
          await expect(id(page, `quiz-v2-${key}`)).toBeVisible();
          if (right) {
            await shot(`type-${key}-unanswered`);
            await mark(page, key, true);
            await shot(`type-${key}-final-right`);
          } else {
            await markWrong(page, key);
            await shot(`type-${key}-final-wrong`);
          }
        }
        return;
      }

      await open(page, [key], LONG_FORM.has(key) ? "standard" : "quick", subject);
      await expect(id(page, `quiz-v2-${key}`)).toBeVisible();
      await shot(`type-${key}-unanswered`);
      await mark(page, key, true);
      await shot(`type-${key}-final-right`);
      await next(page);

      if (!variant) {
        await markWrong(page, key);
        await shot(`type-${key}-final-wrong`);
        return;
      }

      // The 2nd and 5th questions are the type's other way of being asked.
      const other = shooter(page, variantNumber(key));
      await other(`type-${variant}-unanswered`);
      await mark(page, key, true);
      await other(`type-${variant}-final-right`);
      await next(page);
      await markWrong(page, key);
      await shot(`type-${key}-final-wrong`);
      await next(page);
      await mark(page, key, true);
      await next(page);
      await markWrong(page, key);
      await other(`type-${variant}-final-wrong`);
    });
  }

  for (const key of BY_FIXTURE) {
    test(`type ${key} (from the renderers' fixture): unanswered, marked right, marked wrong`, async ({ page }) => {
      test.setTimeout(300_000);
      const shot = shooter(page, numberOf(key));
      const fixture = (fixtures.items as Record<string, { payload: Record<string, unknown>; key: Record<string, unknown> }>)[key];
      /** What the next Check is to be marked as. */
      let wanted: "correct" | "wrong" = "correct";
      /** The served question each id really is: a `mc`, one or many. */
      const multi = new Map<string, boolean>();

      // The session's questions, redrawn as this type. Both reads carry them.
      await page.route(/\/api\/quiz\/v2\/sessions\/[^/?]+(\/items)?\?/, async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const response = await route.fetch();
        const body = (await response.json()) as { items?: Record<string, unknown>[] };
        for (const item of body.items ?? []) {
          multi.set(String(item.id), (item.payload as { multi?: boolean } | undefined)?.multi === true);
          item.type = key;
          item.variant = null;
          item.payload = fixture.payload;
        }
        await route.fulfill({ response, json: body });
      });
      // The draft autosave and the answer reach the server as the `mc`
      // answer the stored question can take; the verdict that comes back is
      // rewritten to this type's key and the outcome asked for.
      await page.route(/\/api\/quiz\/v2\/sessions\/[^/]+\/progress/, async (route) => {
        const sent = route.request().postDataJSON() as Record<string, unknown>;
        await route.continue({ postData: JSON.stringify({ ...sent, draft: { selected: [0] } }) });
      });
      await page.route(/\/api\/quiz\/v2\/items\/([^/]+)\/answer/, async (route) => {
        const sent = route.request().postDataJSON() as Record<string, unknown>;
        const itemId = /\/items\/([^/]+)\/answer/.exec(route.request().url())?.[1] ?? "";
        const selected = multi.get(itemId) ? [0, 2] : [0];
        const response = await route.fetch({ postData: JSON.stringify({ ...sent, answer: { selected } }) });
        const result = (await response.json()) as Record<string, unknown>;
        await route.fulfill({
          response,
          json: {
            ...result,
            outcome: wanted,
            credit: wanted === "correct" ? 1 : 0,
            feedback: { verdict: wanted, explanation: EXPLANATION[key] ?? "", parts: [], misconception: null },
            key: fixture.key,
            can_try_again: false,
          },
        });
      });

      await open(page, ["mc"]);
      await expect(id(page, `quiz-v2-${key}`)).toBeVisible();
      await shot(`type-${key}-unanswered`);
      await mark(page, key, true);
      await shot(`type-${key}-final-right`);
      await next(page);
      wanted = "wrong";
      await mark(page, key, false);
      await shot(`type-${key}-final-wrong`);
    });
  }

  // ── the contact sheets ────────────────────────────────────────────────────

  test("sheets: every picture, twelve to a sheet", async ({ page }) => {
    test.setTimeout(600_000);
    const sheets = path.join(OUT, "sheets");
    fs.rmSync(sheets, { recursive: true, force: true });
    fs.mkdirSync(sheets, { recursive: true });
    for (const viewport of WITH_NARROW) {
      const dir = path.join(OUT, viewport.name);
      if (!fs.existsSync(dir)) continue;
      const files = fs.readdirSync(dir).filter((file) => file.endsWith(".png")).sort();
      // A desktop picture is wide and a phone's is narrow: four across, or six.
      const across = viewport.name === "desktop" ? 4 : 6;
      const cell = viewport.name === "desktop" ? 470 : 300;
      for (let from = 0, n = 1; from < files.length; from += 12, n += 1) {
        const cells = files.slice(from, from + 12).map((file) => {
          const data = fs.readFileSync(path.join(dir, file)).toString("base64");
          return `<figure><figcaption>${viewport.name}/${file}</figcaption><img src="data:image/png;base64,${data}"></figure>`;
        });
        await page.setViewportSize({ width: across * (cell + 16) + 16, height: 800 });
        await page.setContent(
          `<style>
             body { margin: 0; padding: 16px 0 16px 16px; background: #d9d9d9; font: 600 12px/1.3 ui-monospace, monospace; color: #111; }
             main { display: grid; grid-template-columns: repeat(${across}, ${cell}px); gap: 16px; align-items: start; }
             figure { margin: 0; }
             figcaption { padding: 0 0 4px; overflow-wrap: anywhere; }
             img { display: block; width: ${cell}px; border: 1px solid #888; }
           </style><main>${cells.join("")}</main>`,
        );
        await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode().catch(() => undefined))));
        await page.screenshot({
          path: path.join(sheets, `${viewport.name}-${String(n).padStart(2, "0")}.png`),
          fullPage: true,
        });
      }
    }
  });
});
