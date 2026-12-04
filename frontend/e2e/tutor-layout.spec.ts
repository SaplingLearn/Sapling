/**
 * The Tutor's screens share one layout (Chat.dc.html), and a session follows
 * the design's anatomy:
 *
 *  - one side gutter on every Tutor screen (owner, 2026-12-01): the home, the
 *    session header, the chat log and the composer all keep `--tutor-gutter`
 *    — 48px at ≥lg, 32px below lg, 16px below md (`learn/tutor/gutter.ts`,
 *    `tutor.module.css` `.shell`); the course page has its own
 *    (`COURSE_GUTTER`: 12% of the page's width, 24px to 213px);
 *  - the sidebar's New session and search stay put while its lists scroll;
 *  - on a phone the home fits and the sidebar is a drawer;
 *  - a session's stepper follows the loop's phase, the plan is the header's
 *    pills and the pane's plan, and the artifacts pane's map fits its frame.
 *
 * Geometry, deliberately: these are the sizes the design fixes, so a stray
 * padding that moves one screen's edge off the others fails here rather than
 * being spotted by eye.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { startTyped } from "./support/tutor";

/** Sub-pixel slack: layout rounds fractional CSS pixels. */
const SLACK = 1;

/** The gutter by width: 48px at ≥1024 (lg), 32px at ≥768 (md), else 16px. */
const gutterAt = (width: number) => (width >= 1024 ? 48 : width >= 768 ? 32 : 16);

async function paddingLeft(page: Page, testId: string): Promise<number> {
  return page.getByTestId(testId).first().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(SLACK);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sapling_disclaimer_ack", "true");
  });
});

for (const width of [1440, 900]) {
  test(`one side gutter on every Tutor screen at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const gutter = gutterAt(width);
    await page.goto("/learn");
    await expect(page.getByTestId("chat-home")).toBeVisible();
    // the home: its header and its scrolling body
    for (const h of await page.getByTestId("chat-home").locator(":scope > *").evaluateAll(
      (els) => els.map((e) => parseFloat(getComputedStyle(e).paddingLeft)),
    )) {
      expect(Math.abs(h - gutter)).toBeLessThanOrEqual(SLACK);
    }
    await expectNoHorizontalOverflow(page);

    // the course page's head
    const course = page.locator('[data-testid^="tutor-course-"]').first();
    if (!(await course.isVisible())) await page.getByTestId("tutor-sidebar-show").first().click();
    await course.click();
    await expect(page.getByTestId("chat-course")).toBeVisible();
    // COURSE_GUTTER: 12% of the page's width, at least 24px, at most 213px
    const pageWidth = await page.getByTestId("chat-course").evaluate((el) => el.clientWidth);
    const courseGutter = Math.min(Math.max(24, pageWidth * 0.12), 640 / 3);
    expect(Math.abs((await paddingLeft(page, "chat-course-head")) - courseGutter)).toBeLessThanOrEqual(SLACK);
    await expectNoHorizontalOverflow(page);

    // a session: the header, the log and the composer
    await startTyped(page);
    await expect(page.getByTestId("loop-phase")).not.toHaveAttribute("data-session-id", "");
    await expect(page.getByTestId("tutor-messages")).toBeVisible();
    expect(Math.abs((await paddingLeft(page, "tutor-topbar")) - gutter)).toBeLessThanOrEqual(SLACK);
    expect(Math.abs((await paddingLeft(page, "tutor-messages")) - gutter)).toBeLessThanOrEqual(SLACK);
    const composerBar = page.getByTestId("tutor-input").locator("xpath=../..");
    expect(Math.abs((await composerBar.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))) - gutter)).toBeLessThanOrEqual(SLACK);
    // the composer lines up with the log's content
    const [logLeft, composerLeft] = await Promise.all([
      page.getByTestId("tutor-messages").evaluate((el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)),
      composerBar.evaluate((el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)),
    ]);
    expect(Math.abs(logLeft - composerLeft)).toBeLessThanOrEqual(SLACK);
    await expectNoHorizontalOverflow(page);
  });
}

// PR #866 review: with more courses and sessions than the window holds,
// scrolling the sidebar's lists carried New session and the search away. They
// stay pinned while the lists scroll.
test("a sidebar longer than the window: New session and the search stay put while the lists scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 420 });
  await page.goto("/learn");
  await expect(page.getByTestId("chat-home")).toBeVisible();
  const side = page.getByTestId("tutor-sidebar");
  // the lists (the head above them and the Review footer below are fixed)
  const scroller = side.locator(":scope > div").filter({ has: page.getByTestId("loop-session-picker") });
  expect(await scroller.evaluate((e) => e.scrollHeight > e.clientHeight), "the lists overflow the window").toBe(true);
  const tops = async () => Promise.all(
    [page.getByTestId("loop-new-session"), page.getByTestId("tutor-session-search")].map((l) => l.evaluate((e) => e.getBoundingClientRect().top)),
  );
  const before = await tops();
  await scroller.evaluate((e) => { e.scrollTop = e.scrollHeight; });
  const after = await tops();
  for (const [i, top] of before.entries()) expect(Math.abs(after[i] - top)).toBeLessThanOrEqual(SLACK);
});

test("phone: the Tutor home fits without horizontal scroll, and the sidebar is a drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/learn");
  await expect(page.getByTestId("chat-home")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  // the sidebar opens as a drawer over everything, its head (Tutor, Hide) in view
  await page.getByTestId("tutor-sidebar-show").first().click();
  await expect(page.getByTestId("tutor-sidebar-hide")).toBeInViewport();
  await page.getByTestId("tutor-sidebar-hide").click();
  await expect(page.getByTestId("tutor-sidebar")).toHaveCount(0);
});

/** The stepper's step for each loop phase (Chat.dc.html's header). */
const STEP_FOR_PHASE: Record<string, string> = {
  probe: "Check-in",
  plan: "Plan",
  teach: "Learn",
  check: "Learn",
  feedback: "Learn",
  close: "Wrap-up",
};

/** The stepper agrees with the loop's phase: the current step, the passed ones before it. */
async function expectStepperAt(page: Page) {
  const phase = (await page.getByTestId("loop-phase").getAttribute("data-phase"))!;
  const stepper = page.getByTestId("tutor-phase-stepper");
  await expect(stepper).toBeVisible();
  expect(await stepper.evaluate((el) => el.tagName)).toBe("OL");
  await expect(stepper.locator("li")).toHaveCount(4);
  const current = stepper.locator('li[aria-current="step"]');
  await expect(current).toHaveCount(1);
  await expect(current).toContainText(STEP_FOR_PHASE[phase]);
  const at = ["Check-in", "Plan", "Learn", "Wrap-up"].indexOf(STEP_FOR_PHASE[phase]);
  await expect(stepper.locator('li[data-state="done"]')).toHaveCount(at);
}

test("a session: the stepper follows the phase, the plan's pills and pane, tutor turns, a map that fits the pane", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/learn");
  await startTyped(page);
  const phase = page.getByTestId("loop-phase");
  // the seeded student's course has no check-in items left: the session opens on its plan
  await expect(phase).toHaveAttribute("data-phase", "plan");
  await expectStepperAt(page);
  // the plan's concepts are the header's pills; its card in the chat opens it
  // in the pane (the pane opens only when asked for)
  await expect(page.locator('[data-testid^="tutor-plan-pill-"]').first()).toBeVisible();
  const pane = page.getByTestId("artifact-pane");
  await expect(pane).toHaveCount(0);
  await page.getByTestId("artifact-card-plan").click();
  await expect(pane.getByTestId("artifact-plan")).toBeVisible();

  await page.getByTestId("loop-plan-approve").click();
  await expect(phase).toHaveAttribute("data-phase", "teach");
  await expect(page.getByTestId("loop-check-me")).toBeVisible({ timeout: 30_000 });
  await expectStepperAt(page);

  // the tutor's turns are in the conversation, and the actions under the
  // latest one are the design's small buttons, one height
  await expect(page.getByTestId("tutor-messages").getByTestId("tutor-turn").first()).toBeVisible();
  const actions = await page.getByTestId("chat-footer").locator("button:visible").evaluateAll(
    (els) => els.map((e) => e.getBoundingClientRect().height),
  );
  expect(actions.length).toBeGreaterThan(0);
  for (const h of actions) expect(Math.abs(h - actions[0])).toBeLessThanOrEqual(SLACK);

  // The pane's map (All artifacts → the map) is drawn in mastery colours, with
  // nothing over its nodes, and every node and caption inside it.
  await pane.getByTestId("artifact-pane-back").click();
  await pane.getByTestId("artifact-row-map").click();
  const map = pane.getByTestId("graph-container");
  await expect(map).toBeVisible();
  await expect(pane.locator('svg[data-color-mode="mastery"]')).toHaveCount(1);
  await expect(pane.getByTestId("graph-color-toggle")).toHaveCount(0);
  await expect(pane.getByTestId("graph-zoom-controls")).toHaveCount(0);
  await expect
    .poll(async () => {
      const box = (await map.boundingBox())!;
      const parts = await map.locator('[data-testid="graph-node"] :is(text, [data-testid="graph-node-circle"])').evaluateAll(
        (els) => els.map((e) => {
          const r = e.getBoundingClientRect();
          return [r.left, r.top, r.right, r.bottom];
        }),
      );
      return parts.length > 0 && parts.every(([l, t, r, b]) =>
        l >= box.x - SLACK && t >= box.y - SLACK && r <= box.x + box.width + SLACK && b <= box.y + box.height + SLACK);
    })
    .toBe(true);
  await expectNoHorizontalOverflow(page);
});
