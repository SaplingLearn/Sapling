/**
 * Quiz v2 end to end (`docs/design/quiz-v2.md` §21.3).
 *
 *   pick → answer                  the quiz home's Advanced panel lists a
 *                                  course by unit, the built quiz opens on
 *                                  question 1, and a correct answer is
 *                                  stored and graded. (Mastery is the
 *                                  learning-system branch's: this one
 *                                  stubs that seam, see the test.)
 *   leave → resume                 §9.6: progress is kept and the hub offers
 *                                  it back; walking in lands on the first
 *                                  UNANSWERED question, not the start.
 *
 * Function mode: `quiz_v2_write` answers from the 26 fixture items in
 * `backend/tests/quiz_v2_fixtures.py` (`agents/function_handlers_e2e.py::
 * _quiz_v2_write_handler` reads the slot briefs back, so a slot asking for
 * `mc` gets the `mc` fixture). The `mc` fixture's correct option is index 0,
 * "Anaphase I"; every prompt carries `E2E_QUIZ_V2_MARKER`.
 */
import type { Page } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { markQuizV2ItemsCourseMaterial, queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { openSetup, pickTypes } from "./support/quizV2";
import { FRONTEND_URL, USER_ACTIVE } from "./support/stack";

/** `agents/function_handlers_e2e.py::E2E_QUIZ_V2_MARKER`. */
const MARKER = "[e2e-function-model]";

/** The `mc` fixture's correct option (`tests/quiz_v2_fixtures.py`). */
const MC_CORRECT_INDEX = 0;

/** A generation is four model batches behind an SSE stream. */
const GENERATE_TIMEOUT = 120_000;

/** The seeded course the rich seed gives `rich-user-active`. */
const COURSE_ID = "rich-course-cs101";

async function signedIn(page: Page): Promise<void> {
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
const pickMultipleChoiceOnly = (page: Page) => pickTypes(page, ["mc"]);

/** Answer the question on screen: a wager, the right option, then Check. */
async function answerCorrectly(page: Page): Promise<void> {
  await expect(page.getByTestId("quiz-v2-prompt")).toContainText(MARKER);
  await page.getByTestId("quiz-v2-wager-certain").click();
  await page.getByTestId(`quiz-v2-option-${MC_CORRECT_INDEX}`).click();
  await page.getByTestId("quiz-v2-check").click();
  await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
}

test.describe("quiz v2", () => {
  test("a student picks a concept, builds, answers, and the answer is stored and graded", async ({ page }) => {
    await signedIn(page);

    // ── the Quizzes page: a Study list page, in the app shell ──────────
    await expect(page.getByTestId("quiz-v2-start-card")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-scores")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-history")).toBeVisible();
    await expectAccessible(page, "quiz v2 home");

    // ── Adjust: the setup, with what is due for review ──────────────────
    await openSetup(page);
    await expect(page.getByTestId("quiz-v2-due-card")).toBeVisible();
    await expectAccessible(page, "quiz v2 setup");

    // ── Advanced: the course's concepts, and how the quiz will run ──────
    await page.getByTestId("quiz-v2-advanced-open").click();
    const concept = page.getByTestId("quiz-v2-advanced-concept-rich-node-cs-recursion");
    await expect(concept).toBeVisible();
    // Nothing ticked yet, so there is nothing to start.
    await expect(page.getByTestId("quiz-v2-advanced-start")).toBeDisabled();
    await concept.click();
    await expect(concept).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("quiz-v2-advanced-count")).toContainText("1 selected");
    await page.getByTestId("quiz-v2-advanced-length-quick").click();
    await expectAccessible(page, "quiz v2 advanced");
    await pickMultipleChoiceOnly(page);
    await page.getByTestId("quiz-v2-advanced-start").click();

    // ── Building your quiz, then question 1 (§6.1) ──────────────────────
    // No screen in between: the quiz starts when its first question exists.
    await expect(page.getByTestId("quiz-v2-session")).toBeVisible({ timeout: GENERATE_TIMEOUT });
    await expect(page.getByTestId("quiz-v2-progress")).toBeVisible();

    // Nothing is measured until they answer.
    const beforeAnswer = await queryRaw(
      "select count(*)::int as n from quiz_v2_item_responses r "
      + "join quiz_v2_items i on i.id = r.item_id "
      + "join quiz_v2_sessions s on s.id = i.session_id where s.user_id = $1",
      [USER_ACTIVE],
    );
    expect(beforeAnswer[0].n).toBe(0);

    // The function-mode writer's items are practice-only (unverified,
    // ungrounded) and rightly move nothing; store what a real generation
    // over course material stores.
    await markQuizV2ItemsCourseMaterial(USER_ACTIVE);

    // ── the session ─────────────────────────────────────────────────────
    await answerCorrectly(page);
    await expect(page.getByTestId("quiz-v2-verdict")).toContainText(/nice work/i);
    await expectAccessible(page, "quiz v2 feedback");

    // The answer is stored: one graded response.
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
    // The learning system is connected (`services/quiz_v2/wire.py`
    // `LEARNING_SYSTEM = True`, #1015): the answer reached
    // `apply_graph_update`, so the journal has a row for the concept, the
    // row names the question type it came from (A162), and "Why?" shows
    // the concept's mastery line instead of the "did not count" note.
    expect(events[0].n).toBeGreaterThan(0);
    const surfaces = await queryRaw(
      "select distinct surface_type from node_mastery_events "
      + "where node_id = $1 and surface_type is not null",
      ["rich-node-cs-recursion"],
    );
    expect(surfaces.map((row) => row.surface_type)).toEqual(["mc"]);
    await page.getByTestId("quiz-v2-why-open").click();
    await expect(page.getByTestId("quiz-v2-why-panel")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-mastery")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-unmoved")).toHaveCount(0);
  });

  test("leaving keeps the session, and the Quizzes page offers it back (§9.6)", async ({ page }) => {
    // The link every "Quiz me on this" button sends: the home opens on it.
    await page.goto(
      `${FRONTEND_URL}/quiz?course=${COURSE_ID}&concept=rich-node-cs-recursion&from=hub`,
    );
    await expect(page.getByTestId("quiz-v2-start-card")).toContainText("Recursion");
    await openSetup(page);
    await expect(page.getByTestId("quiz-v2-subject")).toContainText("Recursion");
    await page.getByTestId("quiz-v2-length-quick").click();
    await pickMultipleChoiceOnly(page);
    await page.getByTestId("quiz-v2-setup-start").click();
    await expect(page.getByTestId("quiz-v2-session")).toBeVisible({
      timeout: GENERATE_TIMEOUT,
    });
    await answerCorrectly(page);
    await page.getByTestId("quiz-v2-next").click();

    // Leave (the back link, last in the top bar): the dialog says the fact
    // that stops a student worrying.
    await page.getByTestId("quiz-v2-leave").getByRole("button").click();
    const dialog = page.getByTestId("quiz-v2-leave-dialog");
    await expect(dialog).toContainText("Your progress is saved");
    await page.getByTestId("quiz-v2-leave-confirm").click();
    // Back where the quiz was opened from.
    await page.waitForURL(/\/study(\?|$)/);

    // Polled: Leave navigates without waiting for its POST (§9.6, by
    // design), so the row can still say `in_progress` for a moment after
    // the hub has opened.
    await expect
      .poll(async () => {
        const rows = await queryRaw(
          "select status from quiz_v2_sessions where user_id = $1 order by created_at desc limit 1",
          [USER_ACTIVE],
        );
        return rows[0]?.status;
      })
      .toBe("abandoned");

    // The Quizzes page offers it back, and says how far in they got (the
    // Study hub itself no longer does, owner 2026-12-10).
    await page.goto(`${FRONTEND_URL}/quiz?course=${COURSE_ID}&from=hub`);
    const card = page.getByTestId("quiz-v2-resume-card");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("quiz-v2-resume-progress")).toContainText("Question 2 of");
    await page.getByTestId("quiz-v2-resume").click();

    // A resume walks straight back into the question.
    await expect(page.getByTestId("quiz-v2-session")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-prompt")).toContainText(MARKER);
  });

  test("the hub's Up next skips the quiz home and lands on question 1 (§9.1)", async ({ page }) => {
    // What `useToolNav.quizHref` builds: a concept, a return path and
    // `start=1`. The student already chose on the hub.
    await page.goto(
      `${FRONTEND_URL}/quiz?concept=rich-node-cs-recursion&from=link`
      + `&return=%2Fstudy%3Fcourse%3D${COURSE_ID}&start=1`,
    );
    await expect(page.getByTestId("quiz-v2-session")).toBeVisible({
      timeout: GENERATE_TIMEOUT,
    });
    // It was never shown the quiz home.
    await expect(page.getByTestId("quiz-v2-start-card")).toBeHidden();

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
});
