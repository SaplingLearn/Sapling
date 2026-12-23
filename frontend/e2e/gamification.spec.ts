/**
 * Journey: earning XP moves the Achievements hero (Task 17, closing out the
 * gamification/XP/achievements plan). The leaderboard and activity tabs left
 * the screen in the achievements redesign.
 *
 * Unlike upload.spec.ts, this journey doesn't drive the action
 * that earns XP through the UI — there is no single "do a thing, get XP"
 * control to click, and every real earning path (session/quiz/upload/notes)
 * already has its own journey. Instead it mints XP directly the way the app
 * does, via support/db.ts::awardXp (a port of
 * backend/services/xp_service.py::award_xp), and asserts the READ side:
 * the hero's total XP goes up.
 *
 * USER_ACTIVE is the storageState session every spec starts from
 * (global-setup.ts) — the same seeded user awardXp grants to here.
 */
import { awardXp } from "./support/db";
import { expect, test } from "./support/fixtures";
import { USER_ACTIVE } from "./support/stack";

test("earning XP moves the Achievements hero", async ({ page }) => {
  await page.goto("/achievements");
  await expect(page.getByTestId("gamification-hero")).toBeVisible();
  const before = Number(await page.getByTestId("gamification-total-xp").innerText());

  await awardXp(USER_ACTIVE, "quiz_completed", "quiz", "e2e-quiz-1");
  await page.reload();

  await expect
    .poll(async () => Number(await page.getByTestId("gamification-total-xp").innerText()))
    .toBeGreaterThan(before);
});
