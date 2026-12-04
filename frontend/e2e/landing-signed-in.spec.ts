/**
 * Journey — a signed-in student who opens the landing goes straight into the app.
 *
 * Bug: the session cookie lasts seven days and survives a browser restart,
 * but `/` never looked at it. A returning student saw the landing's
 * "Sign In", clicked it, and went through Google again for a session they
 * already held — it read as "Sapling signs me out every time".
 *
 * Fix (frontend/src/middleware.ts `landingForSignedIn`): the middleware now
 * runs on `/`. A verified session that /api/auth/me confirms for an approved
 * account is redirected to /dashboard (or /onboarding if it is unfinished)
 * before the landing renders. With no cookie the middleware makes no backend
 * call and the landing renders as before — the second test pins that a
 * signed-out visitor is untouched.
 */
import { expect, test } from "./support/fixtures";

test("a signed-in student who opens the landing lands on the dashboard", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId("app-shell")).toBeVisible();
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the landing stays, with its Sign In", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("signin-trigger")).toHaveText("Sign In", { timeout: 30_000 });
  });
});
