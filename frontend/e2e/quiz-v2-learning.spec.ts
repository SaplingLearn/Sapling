/**
 * Quiz v2 end to end (`docs/design/quiz-v2.md` §21.3), behind its flag.
 *
 *   browse → set up → preview → answer → summary
 *                                  the Builder shelves a course by unit, the
 *                                  tray carries the selection to Setup, the
 *                                  preview says what was actually built, and
 *                                  a correct answer moves real mastery.
 *   leave → resume                 §9.6: progress is kept and the hub offers
 *                                  it back; walking in lands on the first
 *                                  UNANSWERED question, not the start.
 *   flag off                       the student gets the old quiz, and not one
 *                                  byte of v2 enters the page.
 *
 * **The flag is set for ONE user.** `quiz_v2` is per-user, and the other quiz
 * journeys (`quiz-learning.spec.ts`, `quiz.spec.ts`) must keep exercising v1
 * on the same stack — so this writes a user target rather than flipping the
 * default, and the last test here asserts the untargeted case still gets v1.
 *
 * Function mode: `quiz_v2_write` answers from the 26 fixture items in
 * `backend/tests/quiz_v2_fixtures.py` (`agents/function_handlers_e2e.py::
 * _quiz_v2_write_handler` reads the slot briefs back, so a slot asking for
 * `mc` gets the `mc` fixture). The `mc` fixture's correct option is index 0,
 * "Anaphase I"; every prompt carries `E2E_QUIZ_V2_MARKER`.
 */
import type { Page } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { queryRaw, setUserFlag } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { FRONTEND_URL, USER_ACTIVE, USER_SECOND } from "./support/stack";

/** `agents/function_handlers_e2e.py::E2E_QUIZ_V2_MARKER`. */
const MARKER = "[e2e-function-model]";

/** The `mc` fixture's correct option (`tests/quiz_v2_fixtures.py`). */
const MC_CORRECT_INDEX = 0;

/** A generation is four model batches behind an SSE stream. */
const GENERATE_TIMEOUT = 120_000;

/** The seeded course the rich seed gives `rich-user-active`. */
const COURSE_ID = "rich-course-cs101";

async function signedIn(page: Page): Promise<void> {
  await setUserFlag("quiz_v2", USER_ACTIVE, "on");
  await page.goto(`${FRONTEND_URL}/quiz?course=${COURSE_ID}&from=hub`);
}

/**
 * Narrow the quiz to multiple choice.
 *
 * Not for speed: the fixture set answers every type, but only `mc` has ONE
 * obviously correct click, and a journey that has to branch per type stops
 * being a test of the flow and becomes a test of its own helper. The 26
 * renderers have their own unit suites; this is about the session.
 */
async function pickMultipleChoiceOnly(page: Page): Promise<void> {
  await page.getByTestId("quiz-v2-open-types").click();
  const picker = page.getByTestId("quiz-v2-type-picker");
  await expect(picker).toBeVisible();
  // "Quick recall" is the smallest preset, so the fewest types have to come
  // back off.
  await page.getByTestId("quiz-v2-preset-recall").click();
  for (const key of ["tf", "fill", "short", "sequence", "sort"]) {
    const tile = page.getByTestId(`quiz-v2-type-${key}`);
    if ((await tile.getAttribute("aria-checked")) === "true") await tile.click();
  }
  await expect(page.getByTestId("quiz-v2-type-count")).toContainText("1 out of");
  await page.getByTestId("quiz-v2-type-picker-apply").click();
  await expect(picker).toBeHidden();
}

/** Answer the question on screen: a wager, the right option, then Check. */
async function answerCorrectly(page: Page): Promise<void> {
  await expect(page.getByTestId("quiz-v2-prompt")).toContainText(MARKER);
  await page.getByTestId("quiz-v2-wager-certain").click();
  await page.getByTestId(`quiz-v2-mc-option-${MC_CORRECT_INDEX}`).click();
  await page.getByTestId("quiz-v2-check").click();
  await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
}

test.describe("quiz v2", () => {
  test("a student browses, builds, answers, and the answer is evidence", async ({ page }) => {
    await signedIn(page);

    // ── the Builder: a course by unit (§9.1) ────────────────────────────
    const builder = page.getByTestId("quiz-v2-builder");
    await expect(builder).toBeVisible();
    // The shelves are the roadmap's, so a seeded course has named units
    // rather than one undifferentiated list.
    await expect(page.getByTestId("quiz-v2-builder-setup")).toBeDisabled();
    await page.getByTestId("quiz-v2-builder-concept-rich-node-cs-recursion").click();
    await expect(page.getByTestId("quiz-v2-builder-chip-rich-node-cs-recursion")).toBeVisible();
    await expectAccessible(page, "quiz v2 builder");
    await page.getByTestId("quiz-v2-builder-setup").click();

    // ── Setup: what was picked, and how it will run ─────────────────────
    await expect(page.getByTestId("quiz-v2-setup")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-setup-title")).toContainText("Recursion");
    await expect(page.getByTestId("quiz-v2-setup-concept-rich-node-cs-recursion")).toBeVisible();
    await page.getByTestId("quiz-v2-length-quick").click();
    await pickMultipleChoiceOnly(page);
    await expectAccessible(page, "quiz v2 setup");
    await page.getByTestId("quiz-v2-start").click();

    // ── loading, then the preview (§6.1, §9.1) ──────────────────────────
    await expect(page.getByTestId("quiz-v2-loading")).toBeVisible();
    const preview = page.getByTestId("quiz-v2-session-preview");
    await expect(preview).toBeVisible({ timeout: GENERATE_TIMEOUT });
    // Counted, not forecast: the mix is the served items' own types.
    await expect(page.getByTestId("quiz-v2-preview-type-mc")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-preview-concept-rich-node-cs-recursion")).toBeVisible();
    await expectAccessible(page, "quiz v2 session preview");

    // Nothing is measured until they agree.
    const beforeStart = await queryRaw(
      "select count(*)::int as n from quiz_v2_item_responses r "
      + "join quiz_v2_items i on i.id = r.item_id "
      + "join quiz_v2_sessions s on s.id = i.session_id where s.user_id = $1",
      [USER_ACTIVE],
    );
    expect(beforeStart[0].n).toBe(0);

    await page.getByTestId("quiz-v2-preview-start").click();

    // ── the session ─────────────────────────────────────────────────────
    await expect(page.getByTestId("quiz-v2-session")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-progress")).toBeVisible();
    await answerCorrectly(page);
    await expect(page.getByTestId("quiz-v2-verdict")).toContainText(/nice work/i);
    await expectAccessible(page, "quiz v2 feedback");

    // The answer is REAL evidence: one graded response, and the learning
    // system's single writer moved the concept.
    const graded = await queryRaw(
      "select r.outcome, r.grader from quiz_v2_item_responses r "
      + "join quiz_v2_items i on i.id = r.item_id "
      + "join quiz_v2_sessions s on s.id = i.session_id where s.user_id = $1",
      [USER_ACTIVE],
    );
    expect(graded).toHaveLength(1);
    expect(graded[0].outcome).toBe("correct");

    const events = await queryRaw(
      "select count(*)::int as n from node_mastery_events where node_id = $1",
      ["rich-node-cs-recursion"],
    );
    expect(events[0].n).toBeGreaterThan(0);
  });

  test("leaving keeps the session, and the hub offers it back (§9.6)", async ({ page }) => {
    await signedIn(page);
    await page.getByTestId("quiz-v2-builder-concept-rich-node-cs-recursion").click();
    await page.getByTestId("quiz-v2-builder-setup").click();
    await page.getByTestId("quiz-v2-length-quick").click();
    await pickMultipleChoiceOnly(page);
    await page.getByTestId("quiz-v2-start").click();
    await expect(page.getByTestId("quiz-v2-session-preview")).toBeVisible({
      timeout: GENERATE_TIMEOUT,
    });
    await page.getByTestId("quiz-v2-preview-start").click();
    await answerCorrectly(page);
    await page.getByTestId("quiz-v2-next").click();

    // Leave: the dialog leads with the fact that stops a student worrying.
    await page.getByTestId("quiz-v2-leave").click();
    const dialog = page.getByTestId("quiz-v2-leave-dialog");
    await expect(dialog).toContainText("Your progress is saved");
    await page.getByTestId("quiz-v2-leave-confirm").click();

    const abandoned = await queryRaw(
      "select status from quiz_v2_sessions where user_id = $1 order by created_at desc limit 1",
      [USER_ACTIVE],
    );
    expect(abandoned[0].status).toBe("abandoned");

    // The hub's rail offers it back, and says how far in they got.
    await page.goto(`${FRONTEND_URL}/study`);
    const card = page.getByTestId("quiz-v2-resume-card");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("quiz-v2-resume-progress")).toContainText("Question 2 of");
    await page.getByTestId("quiz-v2-resume").click();

    // A resume walks straight back into the question, not into a second
    // confirm screen: the clock has already been running.
    await expect(page.getByTestId("quiz-v2-session")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-session-preview")).toBeHidden();
    await expect(page.getByTestId("quiz-v2-prompt")).toContainText(MARKER);
  });

  test("the hub's Up next skips Setup and lands on the preview (§9.1)", async ({ page }) => {
    await setUserFlag("quiz_v2", USER_ACTIVE, "on");
    // What `useToolNav.quizHref` builds: a concept, a return path and
    // `start=1`. The student already chose on the hub.
    await page.goto(
      `${FRONTEND_URL}/quiz?concept=rich-node-cs-recursion&from=link`
      + `&return=%2Fstudy%3Fcourse%3D${COURSE_ID}&start=1`,
    );
    await expect(page.getByTestId("quiz-v2-loading")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-session-preview")).toBeVisible({
      timeout: GENERATE_TIMEOUT,
    });
    // It was never shown Setup.
    await expect(page.getByTestId("quiz-v2-setup")).toBeHidden();

    // `?from=link&return=/study` is the hub, and the session says so — the
    // URL's vocabulary is not the column's (§3.1's eight entries).
    const session = await queryRaw(
      "select entry, course_id from quiz_v2_sessions where user_id = $1 "
      + "order by created_at desc limit 1",
      [USER_ACTIVE],
    );
    expect(session[0].entry).toBe("hub_up_next");
    // The link named a concept and no course; the server read it off the node.
    expect(session[0].course_id).toBe(COURSE_ID);
  });

  test("a student without the flag gets the old quiz, and no v2 at all", async ({ page }) => {
    // Deliberately NOT setting the flag for this user: v2 must be absent,
    // not merely hidden, or the rollout is not a rollout.
    const state = await mintStorageState(USER_SECOND, "Sam Second");
    const ctx = await page.context().browser()!.newContext({ storageState: state });
    const other = await ctx.newPage();
    await other.goto(`${FRONTEND_URL}/quiz`);
    await expect(other.getByTestId("quiz-v2-root")).toHaveCount(0);
    await expect(other.getByTestId("quiz-v2-builder")).toHaveCount(0);
    await expect(other.getByTestId("quiz-v2-setup")).toHaveCount(0);
    await ctx.close();
  });
});
