/**
 * The landing page at phone width.
 *
 * Promoted from a real regression: at 390px the nav's "Get Started" wrapped
 * onto two lines and the page ran off the right edge. The page below the hero
 * is now the stacked stage (bodies/stage), whose own phone layout the unit
 * tests hold; this pins what the whole page has to hold on a phone: nothing
 * wider than the screen anywhere down it, every section in order, the nav on
 * one line, and a beta dialog that fits.
 *
 * Public surface: no auth, no DB. `test` comes from @playwright/test rather
 * than support/fixtures because there is no row to reset, and the injected
 * storageState is dropped so this is what a signed-out visitor sees.
 */
import { expect, test, type Page } from "@playwright/test";

/** iPhone 14/15 CSS viewport, with the browser's toolbars showing. */
const VW = 390;
const VH = 664;

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: VW, height: VH },
  hasTouch: true,
});

/** Settle the landing: intro overlay, hero cascade, first engine measure. */
async function openLanding(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".ld-nav-cta")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2_500);
}

test("nothing overflows the phone viewport and the nav stays on one line", async ({ page }) => {
  await openLanding(page);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(VW);

  const cta = await page.locator(".ld-nav-cta").boundingBox();
  const signIn = await page.locator(".ld-nav-signin").boundingBox();
  expect(cta).not.toBeNull();
  expect(signIn).not.toBeNull();
  // one line of 14px text with 10px padding is ~38px; a wrapped button is 60+
  expect(cta!.height).toBeLessThan(44);
  expect(cta!.x + cta!.width).toBeLessThanOrEqual(VW - 8);
  expect(signIn!.x + signIn!.width).toBeLessThanOrEqual(cta!.x);
});

/** The page's sections below the hero, in order. */
const SECTIONS = ["constellation", "loop", "dashboard", "features", "journal", "answers", "cta"];

test("the page runs act, stage and tail in order, never wider than the phone", async ({ page }) => {
  await openLanding(page);
  expect(await page.evaluate(() => [...document.querySelectorAll("section[id]")].map((s) => s.id))).toEqual(
    expect.arrayContaining(SECTIONS),
  );
  const order = await page.evaluate(
    (ids) => ids.map((id) => document.getElementById(id)!.getBoundingClientRect().top + window.scrollY),
    SECTIONS,
  );
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  // Down the whole page, a screen at a time: nothing sticks out sideways.
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += VH) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(VW);
  }
});

test("the beta dialog fits the phone and leads with the form", async ({ page }) => {
  await openLanding(page);
  await page.getByRole("button", { name: "Join the beta" }).first().click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(VW);
  expect(box!.height).toBeLessThanOrEqual(VH);
  await expect(dialog.getByLabel("Email address")).toBeInViewport();
  // the drawing-and-perks panel is tablet-and-up; on a phone the drawing
  // sits small above the form, which is the action
  await expect(page.locator(".ld-beta-left")).toBeHidden();
  await expect(page.locator(".ld-beta-right").getByTestId("waitlist-art")).toBeVisible();
  // and it all fits: the card does not scroll inside itself
  expect(
    await page.locator(".ld-betacard").evaluate((el) => el.scrollHeight > el.clientHeight + 1),
  ).toBe(false);
});
