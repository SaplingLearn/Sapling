/**
 * The guided onboarding (flag `guided_onboarding`, on for this student only):
 * one whole walk against the real backend. The "Get to know Sapling" places
 * ask for a daily goal and show the plan, and after the save the student
 * builds a first map from one file. On the dashboard, the same flag's
 * "Getting started" card picks up where onboarding left off.
 *
 * What only a real stack can show: the flag reaching a page outside the app
 * shell, the save landing before the upload (the upload needs the
 * enrollment), the Library's upload stream running end to end for a course
 * picked at onboarding, the course's part of the real graph drawn, and the
 * goal kept where the Study hub reads it. Copy and every branch of each
 * screen are unit-tested (Onboarding.test.tsx, FirstMapStep.test.tsx).
 *
 * USER_NEW is the seeded approved account with onboarding_completed=False.
 * The upload runs in function mode: its concepts are the seam's constants.
 */
import path from "node:path";
import { queryRaw, setUserFlag } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { FRONTEND_URL, USER_NEW } from "./support/stack";

/** A rich-seed catalog course no other seed shares a code with (onboarding.spec.ts). */
const COURSE_ENG = "rich-course-eng150";
const FIXTURE_PDF = path.join(__dirname, "fixtures", "upload-journey.pdf");

test("the guided onboarding: daily goal, plan, a first map from one file, then Getting started", async ({ browser }) => {
  test.setTimeout(240_000);
  await setUserFlag("guided_onboarding", USER_NEW, "on");

  const storageState = await mintStorageState(USER_NEW, "Rich New");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const step = page.getByTestId("onboarding-step");
  const next = page.getByTestId("onboarding-continue");

  try {
    await page.goto(`${FRONTEND_URL}/onboarding`);

    // ── About you ─────────────────────────────────────────────────────────
    const name = page.getByTestId("onboarding-name");
    await expect(name).toBeVisible({ timeout: 15_000 });
    // The intro (~3 s, after the draft loads) hands the screen over; on a
    // cold stack the first test can wait a while for that load.
    await expect(next).toBeEnabled({ timeout: 15_000 });
    await name.fill("Robin");
    await next.click();

    const dob = (part: string) => page.getByTestId(`onboarding-dob-${part}`);
    await page.getByTestId("onboarding-dob").click();
    await dob("year").click();
    await dob("year-2000").click();
    await dob("month").click();
    await dob("month-6").click();
    await dob("day-15").click();
    await next.click();

    // ── School, studies, one course ──────────────────────────────────────
    await expect(step).toHaveText("Step 2 of 7: Your school");
    await page.getByTestId("onboarding-school-bu").click();
    await next.click();
    await expect(step).toHaveText("Step 3 of 7: Your studies");
    await page.getByTestId("onboarding-year").click();
    await page.getByTestId("onboarding-year-junior").click();
    await next.click();
    await expect(step).toHaveText("Step 4 of 7: Your courses");
    await page.getByTestId("onboarding-course-search").fill("eng 150");
    await page.getByTestId(`onboarding-course-result-${COURSE_ENG}`).click();
    await next.click();

    // ── Your goal: a choice is needed, and the button commits to it ──────
    await expect(step).toHaveText("Step 5 of 7: Your goal");
    await expect(next).toBeDisabled();
    await page.getByTestId("onboarding-goal-30").click();
    await expect(next).toHaveText("Commit to 30 minutes a day");
    await expect(page.getByTestId("onboarding-goal-note")).toHaveText(/^That's about 3 hours 30 minutes a week on /);
    await next.click();

    // ── The plan, then the terms ─────────────────────────────────────────
    await expect(page.getByTestId("onboarding-plan")).toBeVisible();
    await expect(next).toHaveText("Read the terms");
    await next.click();
    for (const doc of ["Terms", "Privacy"]) {
      await expect(step, doc).toHaveText("Step 6 of 7: Terms");
      await page.getByTestId("onboarding-legal-body").evaluate(el => {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event("scroll"));
      });
      await page.getByTestId("onboarding-agree").click();
      await next.click();
    }

    // ── Connect: Finish saves first ──────────────────────────────────────
    await expect(step).toHaveText("Step 7 of 7: Connect your accounts");
    const saved = page.waitForResponse(
      res => res.request().method() === "POST" && new URL(res.url()).pathname === "/api/onboarding/profile",
    );
    await next.click();
    expect((await saved).ok()).toBe(true);

    // ── The first map: one file for the course, read live, then drawn ────
    const map = page.getByTestId("onboarding-first-map");
    await expect(map).toHaveAttribute("data-state", "pick");
    // Still on onboarding: nothing leaves until the student does.
    await expect(page).toHaveURL(/\/onboarding$/);
    await page.getByTestId("onboarding-first-map-file").setInputFiles(FIXTURE_PDF);
    await expect(map).toHaveAttribute("data-state", "done", { timeout: 180_000 });
    await expect(page.getByTestId("onboarding-first-map-said")).toHaveText(/^Sapling found \d+ concepts? in /);
    await expect(page.getByTestId("onboarding-first-map-graph")).toBeVisible();
    await expect(page.getByTestId("onboarding-first-map-graph").getByTestId("graph-container")).toBeVisible();
    // Drawn, not the renderer's crash fallback (an unadapted API node has no
    // `name`, and the canvas throws on its label).
    await expect(page.getByTestId("onboarding-first-map-graph").getByTestId("graph-crash-fallback")).toHaveCount(0);

    await page.getByTestId("onboarding-first-map-continue").click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(page.getByTestId("app-shell")).toBeVisible();

    // ── Getting started: onboarding's work already ticked, the tutor next ─
    const card = page.getByTestId("dashboard-getting-started");
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("dashboard-plan")).toHaveCount(0);
    const gsStep = (id: string) => page.getByTestId(`dashboard-getting-started-step-${id}`);
    await expect(gsStep("courses")).toHaveAttribute("data-state", "done");
    // The file from the first map counts, and is celebrated once.
    await expect(gsStep("file")).toHaveAttribute("data-state", "done");
    await expect(gsStep("file")).toContainText("Your first file is in");
    await expect(gsStep("tutor")).toHaveAttribute("data-state", "next");
    await expect(gsStep("tutor").getByTestId("dashboard-getting-started-start-here")).toBeVisible();
    await expect(page.getByTestId("dashboard-getting-started-progress")).toHaveText(/^2 of [3-5] done$/);

    // ── The welcome tour: a welcome, the card, then the step to take ─────
    const tour = page.getByTestId("tour-card");
    await expect(tour).toContainText("Welcome to Sapling", { timeout: 30_000 });
    await expect(tour).toBeFocused();
    await page.getByTestId("tour-next").click();
    await expect(tour).toContainText("Your first steps");
    // Enter on the card moves on, as Next does.
    await expect(tour).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tour).toContainText("Press “Start a session”");
    await expect(page.getByTestId("tour-beacon")).toBeVisible();
    await expect(page.getByTestId("dashboard-getting-started-go")).toBeFocused();
    await page.getByTestId("dashboard-getting-started-go").click();

    // ── The step's page tour: it waits behind the tutor's notice ─────────
    await expect(page).toHaveURL(/\/learn/, { timeout: 30_000 });
    const notice = page.getByRole("button", { name: "Got it" });
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("tour")).toHaveCount(0);
    await notice.click();
    await expect(tour).toContainText("Ask about any concept", { timeout: 30_000 });
    await expect(page.getByTestId("chat-home-box-input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tour")).toHaveCount(0);

    // Back on the dashboard, the celebration has been had: only the tick
    // stays. The welcome tour has run, so it doesn't run again.
    await page.goto(`${FRONTEND_URL}/dashboard`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("tour")).toHaveCount(0);
    await expect(gsStep("file")).toHaveAttribute("data-state", "done");
    await expect(gsStep("file")).not.toContainText("Your first file is in");

    // Closed for good: today's plan takes its place, also after a reload.
    await page.getByTestId("dashboard-getting-started-close").click();
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("dashboard-plan")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("dashboard-plan")).toBeVisible({ timeout: 30_000 });
    await expect(card).toHaveCount(0);
  } finally {
    await context.close();
  }

  // ── What the database holds ────────────────────────────────────────────
  const [user] = await queryRaw("SELECT onboarding_completed FROM users WHERE id = $1", [USER_NEW]);
  expect(user.onboarding_completed).toBe(true);
  const [settings] = await queryRaw("SELECT daily_goal_minutes FROM user_settings WHERE user_id = $1", [USER_NEW]);
  expect(settings.daily_goal_minutes).toBe(30);
  // The file is the student's, filed under the course picked at onboarding.
  const docs = await queryRaw(
    `SELECT o.course_id FROM documents d JOIN course_offerings o ON o.id = d.offering_id
      WHERE d.user_id = $1 AND d.deleted_at IS NULL`,
    [USER_NEW],
  );
  expect(docs).toEqual([{ course_id: COURSE_ENG }]);
});
