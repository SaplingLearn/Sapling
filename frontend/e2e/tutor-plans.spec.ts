/**
 * Tutor plans (docs/design/tutor-plans-ui.md, boards 1, 2, 9 and 10): a plan
 * is made on New plan, shows on the course page and on Plans, and its
 * session 1 starts a real tutor session that belongs to it.
 *
 * The loop student is the one whose concepts have check-in questions, so the
 * session runs check-in → plan → teach → wrap-up for real. The seed has no
 * exam ahead, so the journey adds one to the student's CS 101 enrollment; it
 * is the pre-selected "Studying for" target. Each screen gets an a11y scan;
 * set PLAN_SHOTS=<dir> to also save screenshots. Opening a plan (a Plans card's
 * Open, its row in the Tutor sidebar) goes straight into its next session.
 */
import type { Page, Route } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { idkThroughCheckIn } from "./support/tutor";

const COURSE = "rich-course-cs101";
const JOURNEY_TIMEOUT_MS = 120_000;

const shot = async (page: Page, name: string) => {
  const dir = process.env.PLAN_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test.describe("Tutor plans", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("a plan made on New plan shows on the course page and Plans, and session 1 starts", async ({ browser }) => {
    const enrollments = await queryRaw(
      `SELECT e.id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id
        WHERE e.user_id = $1 AND o.course_id = $2`,
      [USER_LOOP, COURSE],
    );
    for (const e of enrollments) {
      await queryRaw(
        `INSERT INTO assignments (id, enrollment_id, title, due_date, assignment_type) VALUES ($1, $2, 'Midterm 2', $3, 'exam')`,
        [`plan-exam-${e.id}`, e.id, isoIn(6)],
      );
    }
    const context = await browser.newContext({
      storageState: await mintStorageState(USER_LOOP, "Lou Loop"),
      viewport: { width: 1440, height: 900 },
    });
    // the AI-disclosure modal is acknowledged (it would cover the page)
    await context.addInitScript(() => localStorage.setItem("sapling_disclaimer_ack", "true"));
    const page = await context.newPage();
    try {
      // the course page: no plan yet
      await page.goto("/learn");
      await page.getByTestId(`tutor-course-${COURSE}`).click();
      await expect(page.getByTestId("chat-course")).toBeVisible();
      await expect(page.getByTestId("plan-empty")).toBeVisible();
      await expect(page.getByTestId("chat-course-files")).toBeVisible();
      await shot(page, "1-course-empty");
      await expectAccessible(page, "the course page with no plan");

      // New plan: pre-filled, the exam first
      await page.getByTestId("plan-empty-new").click();
      await expect(page.getByTestId("new-plan")).toBeVisible();
      await expect(page.getByTestId("new-plan-targets").getByRole("radio", { checked: true })).toContainText("Midterm 2");
      // no outline names the new exam, so the calendar does: the first exam
      // covers every concept added by its day, all picked, with no "pick them"
      // note (owner, 2026-12-11, reversing 2026-12-06's empty pick; 368e876d1)
      await expect(page.getByTestId("new-plan-clear-all")).toBeVisible();
      await expect(page.getByTestId("new-plan-select-all")).toHaveCount(0);
      for (const id of ["new-plan-unlinked", "new-plan-pick-one"]) await expect(page.getByTestId(id)).toHaveCount(0);
      await expect(page.getByTestId("new-plan-create-start")).toBeEnabled();
      await expect(page.getByTestId("new-plan-session-1")).toBeVisible();
      // the practice exam is last; no session shows a length (none is timed)
      const exam = page.getByTestId("new-plan-session-4");
      await expect(exam).toContainText("practice exam");
      await expect(page.getByTestId("new-plan-preview")).not.toContainText(/\d+ min/);
      // no bar of its own (the Tutor sidebar beside it navigates)
      for (const id of ["new-plan-back", "new-plan-chat"]) await expect(page.getByTestId(id)).toHaveCount(0);
      await shot(page, "2-new-plan");
      await expectAccessible(page, "New plan");

      // make it and start session 1
      await page.getByTestId("new-plan-create-start").click();
      const phase = page.getByTestId("loop-phase");
      await expect(phase).toHaveAttribute("data-session-id", /.+/);
      const sessionId = await phase.getAttribute("data-session-id");
      await expect(page.getByTestId("tutor-messages")).not.toBeEmpty();

      const plans = await queryRaw(`SELECT id, status, target_title, concept_ids FROM plans WHERE user_id = $1`, [USER_LOOP]);
      expect(plans).toHaveLength(1);
      expect(plans[0]).toMatchObject({ status: "active", target_title: "Midterm 2" });
      // the exam's pre-pick is the plan: every concept of the course the student has
      const nodes = await queryRaw(
        `SELECT id FROM graph_nodes WHERE user_id = $1 AND course_id = $2 AND mastery_tier IS DISTINCT FROM 'subject_root'`,
        [USER_LOOP, COURSE],
      );
      expect([...(plans[0].concept_ids as string[])].sort()).toEqual(nodes.map((n) => n.id as string).sort());
      const rows = await queryRaw(
        `SELECT idx, session_id FROM plan_sessions WHERE plan_id = $1 ORDER BY idx`, [plans[0].id],
      );
      expect(rows.length).toBeGreaterThan(1);
      expect(rows[0]).toMatchObject({ idx: 1, session_id: sessionId });
      // the stored exam is that sample: some of the plan's concepts, never more
      const [stored] = await queryRaw(
        `SELECT p.concept_ids AS plan, s.concept_ids AS exam FROM plans p JOIN plan_sessions s ON s.plan_id = p.id
          WHERE p.id = $1 AND s.kind = 'practice_exam'`, [plans[0].id],
      );
      const [planIds, examIds] = [stored.plan as string[], stored.exam as string[]];
      expect(examIds.length).toBeGreaterThan(0);
      expect(examIds.every((id) => planIds.includes(id))).toBe(true);
      const [session] = await queryRaw(`SELECT plan_id, loop_state->>'plan_id' AS state_plan FROM sessions WHERE id = $1`, [sessionId]);
      expect(session).toMatchObject({ plan_id: plans[0].id, state_plan: plans[0].id });

      // a plan session (boards 3, 13): the plan's own sidebar in place of the
      // Tutor's, titled with the plan; the bar is a breadcrumb, "<course> ›
      // <plan>" (owner, 2026-12-06), the session its h1 for the screen reader
      // only ("Session 1 of N"), and no Plan pill
      await expect(page.getByTestId("tutor-topbar")).toHaveAttribute("data-kind", "plan");
      await expect(page.getByTestId("tutor-session-title")).toHaveText(/^Session 1 of \d+$/);
      await expect(page.getByTestId("tutor-session-kind")).toHaveCount(0);
      await expect(page.getByTestId("tutor-crumb-course")).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]')).toHaveText("Midterm 2");
      await expect(page.getByTestId("plan-sidebar")).toBeVisible();
      await expect(page.getByTestId("plan-sidebar")).toHaveAttribute("data-folded", "false");
      await expect(page.getByTestId("plan-sidebar-session-1")).toHaveAttribute("aria-current", "step");
      await expect(page.getByTestId("tutor-sidebar")).toHaveCount(0);

      // session 1 starts with its check-in, then Today's plan (board 2) in its pane
      await expect(phase).toHaveAttribute("data-phase", "probe");
      await idkThroughCheckIn(page, 12);
      await expect(phase).toHaveAttribute("data-phase", "plan", { timeout: 20_000 });
      await expect(page.getByTestId("loop-plan-approve")).toBeVisible();
      await page.getByTestId("artifact-card-plan").click();
      await expect(page.getByTestId("artifact-plan")).toBeVisible();
      // with an artifact open beside the session, the plan's sidebar folds to a rail (board 4)
      await expect(page.getByTestId("plan-sidebar")).toHaveAttribute("data-folded", "true");
      await shot(page, "3-session-1");

      // the course page (the bar's course crumb): session 1 is open, so it is continued, not started again
      await page.getByTestId("tutor-crumb-course").click();
      await expect(page.getByTestId("plan-card")).toBeVisible();
      await expect(page.getByTestId("plan-title")).toContainText("Midterm 2");
      await expect(page.getByTestId("plan-start")).toHaveText(/Continue session 1/);
      // Start / Continue is the card's one way in; New plan is the sidebar's, chats are in the sidebar
      for (const id of ["plan-see-today", "plan-edit", "plan-all", "plan-new", "chat-course-all-chats"]) {
        await expect(page.getByTestId(id)).toHaveCount(0);
      }
      await shot(page, "4-course-plan");
      await expectAccessible(page, "the course page with a plan");

      // continue it, start teaching and wrap it up: session 2 is next
      await page.getByTestId("plan-start").click();
      await expect(phase).toHaveAttribute("data-session-id", sessionId!);
      await page.getByTestId("loop-plan-approve").click();
      await expect(phase).toHaveAttribute("data-phase", "teach");
      await page.getByTestId("loop-close-button").click();
      await expect(phase).toHaveAttribute("data-phase", "close", { timeout: 30_000 });
      await expect.poll(async () => (await queryRaw(
        `SELECT finished_at IS NOT NULL AS done FROM plan_sessions WHERE plan_id = $1 AND idx = 1`, [plans[0].id],
      ))[0]?.done).toBe(true);
      // the wrapped-up session gets the bar a reopened one shows: which session
      // is done, and on to the plan's next (no composer, no second way on)
      await expect(page.getByTestId("tutor-composer")).toHaveCount(0);
      await expect(page.getByTestId("loop-readonly-lede")).toHaveText("Session 1 of Midterm 2, done.");
      await expect(page.getByTestId("loop-readonly-new-session")).toHaveText("Start session 2");
      await page.getByTestId("tutor-crumb-course").click();
      await expect(page.getByTestId("plan-start")).toHaveText(/Start session 2/);
      await expect(page.getByTestId("plan-today-chip")).toContainText("session 2 of");
      await shot(page, "4b-course-session-2");
      // the Tutor sidebar (board 14) lists it under Plans
      await expect(page.getByTestId("tutor-sidebar").getByTestId(`tutor-side-plan-${plans[0].id}`)).toContainText("Midterm 2");
      const tutorSideW = (await page.getByTestId("tutor-sidebar").boundingBox())!.width;

      // Plans: it is in progress
      await page.getByTestId("tutor-side-plans-all").click();
      await expect(page.getByTestId("plans-page")).toBeVisible();
      await expect(page.getByTestId(`plans-active-${plans[0].id}`)).toBeVisible();
      await expect(page.getByTestId(`plans-segments-${plans[0].id}`)).toContainText("Session 2 of");
      await expect(page.getByTestId("plans-back")).toHaveCount(0);
      await expect(page.getByTestId("plans-new")).toBeVisible();
      await shot(page, "5-plans");
      await expectAccessible(page, "Plans");

      // a plan's Open goes straight into it: session 2 starts, in the plan's own sidebar
      await page.getByTestId(`plans-open-${plans[0].id}`).click();
      await expect(page.getByTestId("plan-sidebar")).toBeVisible();
      await expect(phase).not.toHaveAttribute("data-session-id", sessionId!);
      await expect(page.getByTestId("tutor-session-title")).toContainText("Session 2 of");
      const session2 = await phase.getAttribute("data-session-id");
      expect((await queryRaw(`SELECT session_id FROM plan_sessions WHERE plan_id = $1 AND idx = 2`, [plans[0].id]))[0]?.session_id).toBe(session2);

      // every session row in the plan sidebar opens something (owner, 2026-12-05):
      // a finished one its conversation, read-only, and the bar says which session it is
      const side = page.getByTestId("plan-sidebar");
      await shot(page, "12-plan-session-2-sidebar");
      await page.getByTestId("plan-sidebar-open-1").click();
      await expect(page.getByTestId("loop-readonly-transcript")).toBeVisible();
      await expect(page.getByTestId("plan-sidebar-session-1")).toHaveAttribute("data-view", "transcript");
      await expect(page.getByTestId("tutor-session-title")).toContainText("Session 1 of");
      await expect(page.getByTestId("loop-readonly-new-session")).toHaveText("Back to session 2");
      await shot(page, "13-finished-session-opened");
      await page.getByTestId("loop-readonly-new-session").click();
      await expect(phase).toHaveAttribute("data-session-id", session2!);
      await expect(page.getByTestId("plan-sidebar-session-2")).toHaveAttribute("data-view", "live");
      // a later one shows what it covers, with an early start
      const later = side.locator('[data-state="todo"] button').first();
      if (await later.count()) {
        const testId = (await later.getAttribute("data-testid"))!;
        const n = testId.slice("plan-sidebar-open-".length);
        await later.click();
        await expect(page.getByTestId(`plan-sidebar-session-${n}`)).toHaveAttribute("data-view", "preview");
        await expect(page.getByTestId(`plan-sidebar-start-${n}`)).toHaveText(`Start session ${n} now`);
        await shot(page, "14-later-session-preview");
        await page.getByTestId("plan-sidebar-open-2").click(); // today's row: back to it
        await expect(page.getByTestId("plan-sidebar-session-2")).toHaveAttribute("data-view", "live");
      }
      // clicking between sessions (owner, 2026-12-06: the bug): while a finished
      // session loads, the plan sidebar stays with its row raised (it fell back to
      // the Tutor sidebar beside an empty chat for as long as the load took), and a
      // later session raised over its transcript does not come back with it
      const RESUME = "**/api/learn/sessions/*/resume";
      const slow = async (route: Route) => { await new Promise((done) => setTimeout(done, 1_500)); await route.continue(); };
      await page.route(RESUME, slow);
      const loading = page.waitForRequest(RESUME);
      await page.getByTestId("plan-sidebar-open-1").click();
      await loading;
      expect(await page.getByTestId("tutor-sidebar").count()).toBe(0);
      expect(await page.getByTestId("tutor-input").count()).toBe(0);
      expect(await page.getByTestId("plan-sidebar-session-1").getAttribute("data-view")).toBe("transcript");
      await expect(page.getByTestId("loop-readonly-transcript")).toBeVisible();
      await page.unroute(RESUME, slow);
      const laterRow = side.locator('[data-state="todo"] button').first();
      if (await laterRow.count()) {
        const n = (await laterRow.getAttribute("data-testid"))!.slice("plan-sidebar-open-".length);
        await laterRow.click();
        await expect(page.getByTestId(`plan-sidebar-session-${n}`)).toHaveAttribute("data-view", "preview");
        await page.getByTestId("plan-sidebar-open-2").click();
        await expect(phase).toHaveAttribute("data-session-id", session2!);
        await page.getByTestId("plan-sidebar-open-1").click();
        await expect(page.getByTestId("loop-readonly-transcript")).toBeVisible();
        await expect(page.getByTestId("plan-sidebar-session-1")).toHaveAttribute("data-view", "transcript");
        await expect(page.getByTestId(`plan-sidebar-session-${n}`)).toHaveAttribute("data-state", "todo");
      }
      await page.getByTestId("loop-readonly-new-session").click(); // Back to session 2
      await expect(phase).toHaveAttribute("data-session-id", session2!);
      await expect(page.getByTestId("plan-sidebar-session-2")).toHaveAttribute("data-view", "live");
      // the plan sidebar is the Tutor sidebar's width, and not resizable (owner, 2026-12-06)
      await expect(page.getByTestId("plan-sidebar-resize")).toHaveCount(0);
      await expect.poll(async () => (await side.boundingBox())!.width).toBe(tutorSideW);
      await expect.poll(async () => (await page.getByTestId("tutor-side-switch").boundingBox())!.width).toBe(tutorSideW);
      // folded to a rail while an artifact is open: the back icon stays, named
      await page.getByTestId("tutor-panel-toggle").click();
      await expect(side).toHaveAttribute("data-folded", "true");
      await expect(page.getByTestId("plan-sidebar-back")).toHaveAccessibleName("Back to Tutor");
      await expect(page.getByTestId("tutor-session-title")).toHaveText(/^Session 2 of \d+$/);
      await shot(page, "16-plan-sidebar-rail");
      await page.getByTestId("tutor-panel-toggle").click();
      await expect(side).toHaveAttribute("data-folded", "false");

      // so does its row in the Tutor sidebar (from the course page): session 2 is open, so it resumes
      await page.getByTestId("tutor-crumb-course").click();
      await expect(page.getByTestId("chat-course")).toBeVisible();
      // the one Show sidebar: in the main column's corner, the same on the course page and the home
      await page.getByTestId("tutor-sidebar-hide").click();
      const show = page.getByTestId("tutor-sidebar-show");
      await expect(show).toHaveAttribute("data-placement", "corner");
      await expect(show).toHaveAccessibleName("Show sidebar");
      const courseBox = (await show.boundingBox())!;
      await shot(page, "17-course-sidebar-hidden");
      await show.click();
      await page.getByTestId("tutor-side-new-chat").click();
      await expect(page.getByTestId("chat-home")).toBeVisible();
      await page.getByTestId("tutor-sidebar-hide").click();
      const homeBox = (await show.boundingBox())!;
      expect(Math.abs(homeBox.x - courseBox.x) + Math.abs(homeBox.y - courseBox.y)).toBeLessThanOrEqual(1);
      await shot(page, "18-home-sidebar-hidden");
      await show.click();
      await page.getByTestId(`tutor-side-plan-${plans[0].id}`).click();
      await expect(page.getByTestId("plan-sidebar")).toBeVisible();
      await expect(phase).toHaveAttribute("data-session-id", session2!);
      // the plan sidebar's "‹ Tutor" goes to the Tutor's home (owner, 2026-12-06)
      await page.getByTestId("plan-sidebar-back").click();
      await expect(page.getByTestId("chat-home")).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
