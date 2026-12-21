/**
 * The wrap-up of a plan session (owner, 2026-12-06: "Wrap up" in CS101 ›
 * Midterm 2 left a live-looking composer, said "The full summary is below."
 * over no summary, and piled the lesson's notes under the lesson). The
 * wrap-up is ONE tutor turn; the read-only bar a reopened session shows stands
 * where the composer was, with the way on; the lesson's notes are gone; and the
 * lead never promises a summary card that is not on screen.
 *
 * The owner's case is set up on the real stack with three routes: `/plan`
 * leaves out the check-in pairs (as a session past its plan has none: no
 * summary artifact), "Check me" reports practice run out on a concept and a
 * goal whose prerequisite the session cannot name (the lesson's notes), and
 * the close reports nothing measured (no question answered).
 */
import type { Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { idkThroughCheckIn } from "./support/tutor";

const COURSE = "rich-course-cs101";
const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Past the segment's quick guess (No idea), to the teaching turn and Check me. */
async function toTeaching(page: Page) {
  const noIdea = page.getByTestId("loop-prequestion-no-idea");
  const checkMe = page.getByTestId("loop-check-me");
  await expect(noIdea.or(checkMe).first()).toBeVisible({ timeout: 30_000 });
  if (await noIdea.isVisible()) await noIdea.click();
  await expect(checkMe).toBeEnabled({ timeout: 30_000 });
}

test("a plan session's wrap-up: one turn, the read-only bar, no lesson notes, no summary promised that is not there", async ({ browser }) => {
  test.setTimeout(120_000);
  const enrollments = await queryRaw(
    `SELECT e.id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id WHERE e.user_id = $1 AND o.course_id = $2`,
    [USER_LOOP, COURSE]);
  for (const e of enrollments) {
    await queryRaw(`INSERT INTO assignments (id, enrollment_id, title, due_date, assignment_type) VALUES ($1, $2, 'Midterm 2', $3, 'exam')`,
      [`wrapup-exam-${e.id}`, e.id, isoIn(6)]);
  }
  const context = await browser.newContext({ storageState: await mintStorageState(USER_LOOP, "Lou Loop"), viewport: { width: 1280, height: 860 } });
  await context.addInitScript(() => localStorage.setItem("sapling_disclaimer_ack", "true"));
  const page = await context.newPage();
  try {
    const [node] = await queryRaw(`SELECT id FROM graph_nodes WHERE user_id = $1 AND course_id = $2 ORDER BY concept_name LIMIT 1`, [USER_LOOP, COURSE]);
    await page.route("**/api/learn/loop/plan?*", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), starting: [] } });
    });
    await page.goto("/learn");
    await page.getByTestId(`tutor-course-${COURSE}`).click();
    await page.getByTestId("plan-empty-new").click();
    // the exam pre-picks the concepts it covers (by date, 368e876d1): nothing to pick
    await expect(page.getByTestId("new-plan-clear-all")).toBeVisible();
    await page.getByTestId("new-plan-create-start").click();
    const phase = page.getByTestId("loop-phase");
    await expect(phase).toHaveAttribute("data-phase", "probe", { timeout: 30_000 });
    await idkThroughCheckIn(page, 12);
    await expect(phase).toHaveAttribute("data-phase", "plan", { timeout: 20_000 });
    await page.getByTestId("loop-plan-approve").click();
    await toTeaching(page);
    // the lesson's notes, said under its last turn: practice ran out on a
    // concept; a goal whose prerequisite the session cannot name says nothing
    await page.route("**/api/learn/loop/check/next", (route) => route.fulfill({ json: {
      phase: "teach", check: null, practice_unavailable_node_ids: [node.id],
      goal_progress: { status: "needs_more_practice", target_node_ids: [], remaining_target_node_ids: [], unresolved_prerequisite_ids: ["no-such-node"], attempted_node_ids: [] },
    } }));
    await page.getByTestId("loop-check-me").click();
    await expect(page.getByTestId("loop-practice-unavailable")).toBeVisible();
    await expect(page.getByTestId("loop-goal-progress")).toHaveCount(0);
    await page.unroute("**/api/learn/loop/check/next");
    await expect(page.getByTestId("tutor-composer")).toBeVisible();

    // nothing answered: the close measured nothing
    await page.route("**/api/learn/loop/close", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({ response: res, json: { ...body, close: { ...body.close, concepts: [], if_then: "" } } });
    });
    await page.getByTestId("loop-close-button").click();
    await expect(phase).toHaveAttribute("data-phase", "close", { timeout: 30_000 });

    // one turn: its lead says why nothing moved, and no "below" without a card
    const wrap = page.getByTestId("loop-wrapup-v2");
    await expect(page.getByTestId("loop-close-summary")).toHaveText(
      "You didn't answer any questions this session, so your progress stays where it was.");
    await expect(page.getByTestId("artifact-card-summary")).toHaveCount(0);
    await expect(page.getByTestId("loop-close-headline")).toBeFocused();
    // the lesson's notes are not lines of the wrap-up
    await expect(page.getByTestId("tutor-note")).toHaveCount(0);
    // the rating, asked once, in main's boxes; the turn has no way on of its own
    await expect(page.getByTestId("loop-close-rating")).toHaveCount(1);
    await expect(wrap.getByRole("button")).toHaveCount(4);
    // the composer is gone: the read-only bar, with the plan's next session
    await expect(page.getByTestId("tutor-composer")).toHaveCount(0);
    const bar = page.getByTestId("tutor-readonly-footer");
    await expect(bar).toContainText("Read-only");
    await expect(page.getByTestId("loop-readonly-lede")).toHaveText("Session 1 of Midterm 2, done.");
    await expect(page.getByTestId("loop-readonly-new-session")).toHaveText("Start session 2");
    await page.getByTestId("loop-close-rating-3").click();
    await expect(page.getByTestId("loop-close-rating-sent")).toBeVisible();

    // the plan's sidebar folded to its rail (an artifact open beside the
    // session) shows its marks only: no clipped text at its edge
    await page.getByTestId("tutor-panel-toggle").click();
    const side = page.getByTestId("plan-sidebar");
    await expect(side).toHaveAttribute("data-folded", "true");
    await expect(side).toHaveText("");

    // on to the plan's next session from the bar
    await page.getByTestId("loop-readonly-new-session").click();
    await expect(page.getByTestId("tutor-session-title")).toHaveText(/^Session 2 of \d+$/, { timeout: 30_000 });
  } finally {
    await context.close();
  }
});
