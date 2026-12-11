/**
 * /card, the launch QR card's landing (backend services/promo_cards,
 * routes/promo_card.py), under both states of the waitlist gate
 * (`open_access`, backend services/open_access.py).
 *
 * Closed access (the default): a live card is the way in without the
 * waitlist. Open access: anyone gets in, and a card still approves the
 * account outright, so it keeps access when the gate closes again.
 *
 * Google itself cannot be driven headlessly, so the signed-out journeys stop
 * at the hand-off (/auth/start?card=, intercepted); what the OAuth callback
 * does with the card is pinned in backend tests/test_promo_cards.py for both
 * gate states. Signed-in journeys claim for real against the database.
 *
 * Every state is screenshotted at a desktop and a phone size (a QR scan opens
 * a phone browser) and attached to the report. With CARD_SHOTS_DIR set, the
 * PNGs are also written there:
 *
 *   CARD_SHOTS_DIR=$PWD/.e2e/card-shots scripts/e2e-cycle.sh -- \
 *     bash -c 'cd frontend && npx playwright test e2e/card.spec.ts'
 */
import fs from "node:fs";
import path from "node:path";

import type { Browser, BrowserContext, Page, TestInfo } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { createPromoCard, insertAccountInGateState, queryRaw, setFlagDefault } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { FRONTEND_URL, USER_ACTIVE } from "./support/stack";

/** The bare /card link stands for this code (frontend lib/signinStart.ts). */
const LAUNCH = "launch-card";
const SHOTS_DIR = process.env.CARD_SHOTS_DIR?.trim();

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;

/** A context signed in as `userId`, or signed out with `null`. Reduced
 * motion, so the card's fade-in never photographs half done. */
async function openContext(browser: Browser, userId: string | null): Promise<BrowserContext> {
  const storageState = userId
    ? await mintStorageState(userId, userId === USER_ACTIVE ? "Rich Active" : "Card Tester")
    : { cookies: [], origins: [] };
  return browser.newContext({ storageState, reducedMotion: "reduce", baseURL: FRONTEND_URL });
}

/** The state's screenshots, desktop and phone, plus an axe scan of it. */
async function capture(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(size.width - 2, 2);
    await page.waitForTimeout(250);
    const file = `card-${name}-${size.name}.png`;
    const shot = await page.screenshot({ fullPage: true });
    await testInfo.attach(file, { body: shot, contentType: "image/png" });
    if (SHOTS_DIR) {
      fs.mkdirSync(SHOTS_DIR, { recursive: true });
      fs.writeFileSync(path.join(SHOTS_DIR, file), shot);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expectAccessible(page, `/card ${name}`);
}

/** Stop the Google hand-off at /auth/start and say where it was going. */
async function interceptSignIn(page: Page): Promise<() => URL | null> {
  let started: URL | null = null;
  await page.route("**/auth/start**", async (route) => {
    started = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: "text/html", body: "<title>Google</title>" });
  });
  return () => started;
}

async function claimsOf(userId: string) {
  return queryRaw("select premium, tier from promo_card_claims where user_id = $1", [userId]);
}

async function accountOf(userId: string) {
  const [row] = await queryRaw("select is_approved, open_access_at from users where id = $1", [userId]);
  return row;
}

/** Signed out: the live card offers one Google button, and the sign-in
 * carries the card's code. Same under either gate. */
async function signedOutJourney(browser: Browser, testInfo: TestInfo, gate: "closed" | "open") {
  await createPromoCard(LAUNCH, { premiumSlots: 100, premiumClaimed: 58 });
  const ctx = await openContext(browser, null);
  const page = await ctx.newPage();
  const startedAt = await interceptSignIn(page);
  await page.goto("/card");

  await expect(page.getByTestId("card-signin")).toBeVisible();
  await expect(page.getByRole("heading", { name: "You're invited" })).toBeVisible();
  await expect(page.getByTestId("card-slots-left")).toHaveText("42");
  await capture(page, testInfo, `${gate}-signed-out`);

  await page.getByTestId("card-signin-button").click();
  await expect.poll(() => startedAt()?.searchParams.get("card")).toBe(LAUNCH);
  expect(await page.evaluate(() => sessionStorage.getItem("sapling_post_signin_path"))).toBe("/card");
  await ctx.close();
}

test.describe("closed access (waitlist on)", () => {
  test.beforeEach(async () => {
    await setFlagDefault("open_access", "off");
  });

  test("signed out: the bare /card offers the card sign-in", async ({ browser }, testInfo) => {
    await signedOutJourney(browser, testInfo, "closed");
  });

  test("an unknown or turned-off card says it isn't active", async ({ browser }, testInfo) => {
    await createPromoCard("TurnedOff12345", { active: false });
    const ctx = await openContext(browser, null);
    const page = await ctx.newPage();

    await page.goto("/card?c=TurnedOff12345");
    await expect(page.getByTestId("card-invalid")).toBeVisible();
    await expect(page.getByTestId("card-signin-button")).toHaveCount(0);
    await capture(page, testInfo, "closed-invalid");

    // No card at all on the bare link (nothing set up yet) reads the same.
    await page.goto("/card");
    await expect(page.getByTestId("card-invalid")).toBeVisible();
    await ctx.close();
  });

  test("an approved student claims and gets Pro, once", async ({ browser }, testInfo) => {
    await createPromoCard(LAUNCH, { tier: "pro" });
    const ctx = await openContext(browser, USER_ACTIVE);
    const page = await ctx.newPage();

    await page.goto("/card");
    await expect(page.getByTestId("card-premium")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pro is on" })).toBeVisible();
    expect(await claimsOf(USER_ACTIVE)).toEqual([{ premium: true, tier: "pro" }]);
    const [plan] = await queryRaw("select tier from user_ai_plans where user_id = $1", [USER_ACTIVE]);
    expect(plan?.tier).toBe("pro");
    await capture(page, testInfo, "closed-claimed-pro");

    // Coming back reads the same answer and takes no second spot.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Pro is on" })).toBeVisible();
    const [card] = await queryRaw("select premium_claimed from promo_cards");
    expect(card.premium_claimed).toBe(1);

    await page.getByTestId("card-open-app").click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await ctx.close();
  });

  test("after the premium spots are gone the card still lets them in", async ({ browser }, testInfo) => {
    await createPromoCard(LAUNCH, { premiumSlots: 50, premiumClaimed: 50 });
    const ctx = await openContext(browser, USER_ACTIVE);
    const page = await ctx.newPage();

    await page.goto("/card");
    await expect(page.getByTestId("card-no-premium")).toContainText("spots have been claimed");
    expect(await claimsOf(USER_ACTIVE)).toEqual([{ premium: false, tier: null }]);
    await capture(page, testInfo, "closed-spots-gone");
    await ctx.close();
  });

  test("a waitlisted account that is signed in is offered the card sign-in, not an error", async ({ browser }, testInfo) => {
    // Came in while the gate was open, now waiting again: /me works, the claim 403s.
    await createPromoCard(LAUNCH);
    const userId = await insertAccountInGateState("90000000000000000001", "open_gate");
    const ctx = await openContext(browser, userId);
    const page = await ctx.newPage();
    const startedAt = await interceptSignIn(page);

    await page.goto("/card");
    await expect(page.getByTestId("card-signin")).toBeVisible();
    await expect(page.getByTestId("card-error")).toHaveCount(0);
    expect(await claimsOf(userId)).toEqual([]);
    expect((await accountOf(userId)).is_approved).toBe(false);
    await capture(page, testInfo, "closed-waitlisted-signed-in");

    // Signing in with the card is what approves it (the OAuth callback).
    await page.getByTestId("card-signin-button").click();
    await expect.poll(() => startedAt()?.searchParams.get("card")).toBe(LAUNCH);
    await ctx.close();
  });
});

test.describe("open access (waitlist lifted)", () => {
  test.beforeEach(async () => {
    await setFlagDefault("open_access", "on");
  });

  test("signed out: the bare /card offers the card sign-in", async ({ browser }, testInfo) => {
    await signedOutJourney(browser, testInfo, "open");
  });

  test("an open-gate account claims, is approved, and keeps access when the gate closes", async ({ browser }, testInfo) => {
    await createPromoCard(LAUNCH, { tier: "pro" });
    const userId = await insertAccountInGateState("90000000000000000002", "open_gate");
    const ctx = await openContext(browser, userId);
    const page = await ctx.newPage();

    await page.goto("/card");
    await expect(page.getByRole("heading", { name: "Pro is on" })).toBeVisible();
    expect(await claimsOf(userId)).toEqual([{ premium: true, tier: "pro" }]);
    expect((await accountOf(userId)).is_approved).toBe(true);
    await capture(page, testInfo, "open-claimed-pro");

    // Close the gate: the card's approval holds.
    await setFlagDefault("open_access", "off");
    const me = await page.request.get("/api/auth/me");
    expect(me.ok()).toBeTruthy();
    expect((await me.json()).is_approved).toBe(true);
    await page.goto("/dashboard");
    await expect(page).not.toHaveURL(/\/pending/);
    await ctx.close();
  });

  test("an account an admin removed is not let back in by the card", async ({ browser }, testInfo) => {
    await createPromoCard(LAUNCH);
    const userId = await insertAccountInGateState("90000000000000000003", "removed");
    const ctx = await openContext(browser, userId);
    const page = await ctx.newPage();

    await page.goto("/card");
    await expect(page.getByTestId("card-signin")).toBeVisible();
    await expect(page.getByTestId("card-error")).toHaveCount(0);
    expect(await claimsOf(userId)).toEqual([]);
    expect((await accountOf(userId)).is_approved).toBe(false);
    await capture(page, testInfo, "open-removed-account");
    await ctx.close();
  });
});
