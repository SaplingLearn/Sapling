/**
 * The guided onboarding (flag `guided_onboarding`, on for this student only):
 * one whole walk against the real backend. Setup has nothing extra in it: no
 * explainer, goal or plan screen and no step after Finish. On the dashboard
 * the same flag's "Getting started" card takes over: one pointer at its next
 * step, then each step's page with a short tour.
 *
 * What only a real stack can show: the flag reaching a page outside the app
 * shell (six chapters, the courses straight on to the terms), the Library's
 * upload stream running end to end under the tour for a course picked at
 * onboarding, the tour waiting for it and going back to the dashboard, and
 * the card ticking itself from what the upload saved. Copy and every branch
 * are unit-tested (Onboarding.test.tsx, GettingStarted.test.tsx,
 * components/tour/*.test.*).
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

test("the guided onboarding: a short setup, then Getting started shows the way: a file, the tutor, the calendar", async ({ browser }) => {
  test.setTimeout(300_000);
  await setUserFlag("guided_onboarding", USER_NEW, "on");

  const storageState = await mintStorageState(USER_NEW, "Rich New");
  const context = await browser.newContext({ storageState, viewport: { width: 1440, height: 900 } });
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
    // Six chapters, not seven: the flag is in before the first screen is.
    await expect(step).toHaveText("Step 1 of 6: About you");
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
    await expect(step).toHaveText("Step 2 of 6: Your school");
    await page.getByTestId("onboarding-school-bu").click();
    await next.click();
    await expect(step).toHaveText("Step 3 of 6: Your studies");
    await page.getByTestId("onboarding-year").click();
    await page.getByTestId("onboarding-year-junior").click();
    await next.click();
    await expect(step).toHaveText("Step 4 of 6: Your courses");
    await page.getByTestId("onboarding-course-search").fill("eng 150");
    await page.getByTestId(`onboarding-course-result-${COURSE_ENG}`).click();
    await next.click();

    // ── Straight on to the terms: no explainer, goal or plan screen ──────
    for (const doc of ["Terms", "Privacy"]) {
      await expect(step, doc).toHaveText("Step 5 of 6: Terms");
      await page.getByTestId("onboarding-legal-body").evaluate(el => {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event("scroll"));
      });
      await page.getByTestId("onboarding-agree").click();
      await next.click();
    }

    // ── Connect: Finish saves and goes into the app, as the classic flow ─
    await expect(step).toHaveText("Step 6 of 6: Connect your accounts");
    await expect(next).toHaveText("Finish");
    const saved = page.waitForResponse(
      res => res.request().method() === "POST" && new URL(res.url()).pathname === "/api/onboarding/profile",
    );
    await next.click();
    expect((await saved).ok()).toBe(true);
    // No step after the save: the outro, then the dashboard.
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(page.getByTestId("app-shell")).toBeVisible();

    // ── Getting started: four stops, the file first; courses are not one ─
    const card = page.getByTestId("dashboard-getting-started");
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("dashboard-plan")).toHaveCount(0);
    const gsStep = (id: string) => page.getByTestId(`dashboard-getting-started-step-${id}`);
    const progress = page.getByTestId("dashboard-getting-started-progress");
    const go = page.getByTestId("dashboard-getting-started-go");
    // Chosen at setup: not listed, and not counted as progress.
    await expect(gsStep("courses")).toHaveCount(0);
    await expect(gsStep("quiz")).toHaveCount(0);
    await expect(progress).toHaveText("0 of 4 done");
    await expect(gsStep("file")).toHaveAttribute("data-state", "next");
    await expect(gsStep("file").getByTestId("dashboard-getting-started-start-here")).toBeVisible();
    await expect(gsStep("tutor")).toHaveAttribute("data-state", "todo");
    await expect(gsStep("study")).toHaveAttribute("data-state", "todo");
    await expect(gsStep("study")).toContainText("Practice in Study");
    await expect(gsStep("deadlines")).toHaveAttribute("data-state", "todo");
    await expect(gsStep("deadlines")).toContainText("Check your deadlines");

    // ── By itself: one pointer at that step, not the three-step welcome ──
    const tour = page.getByTestId("tour");
    const tourCard = page.getByTestId("tour-card");
    await expect(tourCard.getByRole("heading")).toHaveText("Start here", { timeout: 30_000 });
    await expect(tour).toHaveAttribute("data-tour-step", "go");
    await expect(tourCard).toContainText("Press “Go to Library”. We'll show you the rest on the next page.");
    await expect(tourCard).not.toContainText("Welcome to Sapling");
    await expect(page.getByTestId("tour-skip")).toHaveText("Not now");
    await expect(page.getByTestId("tour-progress")).toHaveCount(0);
    await expect(page.getByTestId("tour-next")).toHaveCount(0);
    await expect(page.getByTestId("tour-beacon")).toBeVisible();
    await expect(go).toBeFocused();
    await go.click();

    // ── The Library tour: the upload, then back to the map ───────────────
    await expect(page).toHaveURL(/\/library/, { timeout: 30_000 });
    const heading = tourCard.getByRole("heading");
    await expect(heading).toHaveText("Add your first file", { timeout: 30_000 });
    await page.getByTestId("library-upload").click();
    await expect(heading).toHaveText("Choose a file");
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("library-upload-documents").click();
    await (await chooser).setFiles(FIXTURE_PDF);

    const where = page.getByTestId("library-upload-where");
    await expect(where).toHaveAttribute("data-upload", "pick", { timeout: 30_000 });
    // One course: the student picks it, unless the dialog already has (then
    // the tour passes over that step).
    await expect(tour).toHaveAttribute("data-tour-step", /^(course|confirm)$/, { timeout: 30_000 });
    if ((await tour.getAttribute("data-tour-step")) === "course") {
      await where.getByRole("radiogroup").getByRole("radio").first().click();
    }
    await expect(heading).toHaveText("Upload it");
    await page.getByTestId("library-upload-confirm").click();

    // While the file is read the tour waits, without ending and without a
    // card; once it is in, the last step points at Done.
    const done = page.getByTestId("library-upload-done");
    await expect(where).toHaveAttribute("data-upload", "done", { timeout: 240_000 });
    await expect(heading).toHaveText("Your file is in", { timeout: 15_000 });
    await expect(tour).toHaveAttribute("data-tour-step", "done");
    await expect(tour).toHaveAttribute("data-phase", "shown");
    await expect(tourCard).toContainText("Sapling read it and added its concepts to your map. Press Done to see them.");
    await expect(page.getByTestId("tour-beacon")).toBeVisible();
    await expect(done).toBeEnabled();
    await expect(done).toBeFocused();
    await done.click();

    // Done closes the dialog, ends the tour and goes back to the dashboard.
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(tour).toHaveCount(0);
    await expect(card).toBeVisible({ timeout: 30_000 });
    // The file counts, and is celebrated once; the tutor is next.
    await expect(gsStep("file")).toHaveAttribute("data-state", "done", { timeout: 30_000 });
    await expect(gsStep("file")).toContainText("Your first file is in");
    await expect(progress).toHaveText("1 of 4 done");
    await expect(gsStep("tutor")).toHaveAttribute("data-state", "next");
    // The pointer has run: it doesn't come back by itself.
    await page.waitForTimeout(1_500);
    await expect(tour).toHaveCount(0);

    // ── "Show me around": the whole welcome, only when asked for ─────────
    await page.getByTestId("dashboard-getting-started-tour").click();
    await expect(tourCard).toContainText("Welcome to Sapling", { timeout: 30_000 });
    await expect(tour).toHaveAttribute("data-center", "");
    await expect(tourCard).toBeFocused();
    await expect(page.getByTestId("tour-next")).toHaveText("Show me around");
    await page.getByTestId("tour-next").click();
    await expect(tourCard).toContainText("Your first steps");
    // Enter on the card moves on, as Next does.
    await expect(tourCard).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tourCard).toContainText("Press “Start a session”");
    await expect(page.getByTestId("tour-beacon")).toBeVisible();
    await expect(go).toBeFocused();
    await go.click();

    // ── The tutor's tour: it waits behind the tutor's notice ─────────────
    await expect(page).toHaveURL(/\/learn/, { timeout: 30_000 });
    const notice = page.getByRole("button", { name: "Got it" });
    await expect(notice).toBeVisible({ timeout: 30_000 });
    await expect(tour).toHaveCount(0);
    await notice.click();
    await expect(tourCard).toContainText("Ask about any concept", { timeout: 30_000 });
    // It asks for a question, and doesn't say to send one: it ends at the first key.
    await expect(tourCard).toContainText(
      "Type what you want to learn, like a topic from this week's lecture. The tutor teaches it one question at a time.",
    );
    await expect(tourCard).not.toContainText("send it");
    await expect(page.getByTestId("chat-home-box-input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(tour).toHaveCount(0);

    // Back on the dashboard, the celebration has been had: only the tick stays.
    await page.goto(`${FRONTEND_URL}/dashboard`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(tour).toHaveCount(0);
    await expect(gsStep("file")).toHaveAttribute("data-state", "done");
    await expect(gsStep("file")).not.toContainText("Your first file is in");

    // ── The deadlines stop is a look: opening the Calendar from it is it ─
    await expect(gsStep("deadlines")).toHaveAttribute("data-state", "todo");
    await gsStep("deadlines").getByRole("button").click();
    await expect(page).toHaveURL(/\/calendar/, { timeout: 30_000 });
    // Whichever tour this calendar calls for (the file may or may not have
    // put dates on it): one of the three it can open with.
    await expect(heading).toHaveText(
      /^(Import your syllabus|Your syllabus dates are in|Your deadlines are here)$/,
      { timeout: 30_000 },
    );
    await page.keyboard.press("Escape");
    await expect(tour).toHaveCount(0);
    await page.goto(`${FRONTEND_URL}/dashboard`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(gsStep("deadlines")).toHaveAttribute("data-state", "done");
    await expect(gsStep("deadlines")).toContainText("You've seen your calendar.");
    await expect(progress).toHaveText("2 of 4 done");

    // Closed for good: today's plan takes its place, also after a reload.
    await page.getByTestId("dashboard-getting-started-close").click();
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("dashboard-plan")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("dashboard-plan")).toBeVisible({ timeout: 30_000 });
    await expect(card).toHaveCount(0);

    // ── Settings brings it back: the card, and the pointer with it ───────
    await page.goto(`${FRONTEND_URL}/settings?tab=preferences`);
    const again = page.getByTestId("settings-getting-started-show");
    await expect(again).toHaveText("Show again", { timeout: 30_000 });
    await again.click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("dashboard-plan")).toHaveCount(0);
    // As it first showed: the file still ticked (that is the student's data)
    // and celebrated again, the Calendar to be looked at again.
    await expect(gsStep("file")).toHaveAttribute("data-state", "done");
    await expect(gsStep("file")).toContainText("Your first file is in");
    await expect(gsStep("deadlines")).not.toHaveAttribute("data-state", "done");
    await expect(heading).toHaveText("Start here", { timeout: 30_000 });
    await expect(tour).toHaveAttribute("data-tour-step", "go");
    await page.getByTestId("tour-skip").click();
    await expect(tour).toHaveCount(0);
  } finally {
    await context.close();
  }

  // ── What the database holds ────────────────────────────────────────────
  const [user] = await queryRaw("SELECT onboarding_completed FROM users WHERE id = $1", [USER_NEW]);
  expect(user.onboarding_completed).toBe(true);
  // The file is the student's, filed under the course picked at onboarding.
  const docs = await queryRaw(
    `SELECT o.course_id FROM documents d JOIN course_offerings o ON o.id = d.offering_id
      WHERE d.user_id = $1 AND d.deleted_at IS NULL`,
    [USER_NEW],
  );
  expect(docs).toEqual([{ course_id: COURSE_ENG }]);
});
