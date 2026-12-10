/**
 * The Tutor's screens share one layout (Chat.dc.html), and a session follows
 * the design's anatomy:
 *
 *  - one side gutter on every Tutor screen (owner, 2026-12-01): the home, the
 *    chat log and the composer all keep `--tutor-gutter`
 *    — 48px at ≥lg, 32px below lg, 16px below md (`learn/tutor/gutter.ts`,
 *    `tutor.module.css` `.shell`); a session's slim bar keeps the boards'
 *    `.sb-bar` padding (10px, boards 3 and 11); the course page has its own
 *    (`COURSE_GUTTER`: 12% of the page's width, 24px to 213px);
 *  - the Tutor sidebar's New plan, New chat and search stay put while its
 *    lists scroll;
 *  - on a phone the home fits and the sidebar is a drawer;
 *  - a plan session (boards 3, 4, 13) has the plan's own sidebar in place of
 *    the Tutor's: today's concepts are its rows, the current one marked; it
 *    folds to a rail while an artifact is open beside the session; and the
 *    artifacts pane's map fits its frame.
 *
 * Geometry, deliberately: these are the sizes the design fixes, so a stray
 * padding that moves one screen's edge off the others fails here rather than
 * being spotted by eye.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { idkThroughCheckIn, passQuickGuess, startTyped } from "./support/tutor";

/** Sub-pixel slack: layout rounds fractional CSS pixels. */
const SLACK = 1;

/** The gutter by width: 48px at ≥1024 (lg), 32px at ≥768 (md), else 16px. */
/** The chat's reading column: 46rem (ChatPanel `CHAT_COLUMN`). */
const CHAT_MEASURE = 736;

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
    // the home: its header and its body (inside the centred block that glides
    // as a whole, so they are its children); it is shown once the starts loaded
    await expect(page.getByTestId("chat-home")).not.toHaveAttribute("aria-busy", "true");
    for (const h of await page.getByTestId("chat-home").locator(":scope > * > *").evaluateAll(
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
    // the head is the left column's, so it starts one gutter in from the page's edge
    const pageBox = await page.getByTestId("chat-course").boundingBox();
    const headBox = await page.getByTestId("chat-course-head").boundingBox();
    expect(Math.abs(headBox!.x - pageBox!.x - courseGutter)).toBeLessThanOrEqual(SLACK);
    await expectNoHorizontalOverflow(page);

    // a chat asked on the course page: the bar, the log and the composer
    await startTyped(page, "What should I review first?");
    await expect(page.getByTestId("loop-phase")).not.toHaveAttribute("data-session-id", "");
    await expect(page.getByTestId("tutor-messages")).toBeVisible();
    // the session's slim bar keeps the boards' own `.sb-bar` padding (10px), not the gutter
    expect(Math.abs((await paddingLeft(page, "tutor-topbar")) - 10)).toBeLessThanOrEqual(SLACK);
    // the log and the composer: side padding of a third of (width − 46rem)
    // (ChatPanel's CHAT_COLUMN), never less than the gutter
    const column = (el: Element, [g, m]: number[]) => Math.max(g, (el.getBoundingClientRect().width - m) / 3);
    const messages = page.getByTestId("tutor-messages");
    expect(Math.abs((await paddingLeft(page, "tutor-messages")) - (await messages.evaluate(column, [gutter, CHAT_MEASURE])))).toBeLessThanOrEqual(SLACK);
    // the composer: no band now (a card floats in it), but it keeps the column's side padding, so the card lines up with the log
    const composerBar = page.getByTestId("tutor-composer");
    expect(Math.abs((await composerBar.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))) - (await composerBar.evaluate(column, [gutter, CHAT_MEASURE])))).toBeLessThanOrEqual(SLACK);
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
// scrolling the sidebar's lists carried New session and the search away. New
// plan, New chat and the search stay pinned while the lists scroll.
test("a sidebar longer than the window: New plan, New chat and the search stay put while the lists scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 420 });
  await page.goto("/learn");
  await expect(page.getByTestId("chat-home")).toBeVisible();
  const side = page.getByTestId("tutor-sidebar");
  // the lists: Courses, Plans and Chats (the head above them is fixed)
  const scroller = side.locator(":scope > div").filter({ has: page.getByTestId("tutor-side-chats") });
  expect(await scroller.evaluate((e) => e.scrollHeight > e.clientHeight), "the lists overflow the window").toBe(true);
  const tops = async () => Promise.all(
    [page.getByTestId("tutor-side-new-plan"), page.getByTestId("tutor-side-new-chat"), page.getByTestId("tutor-session-search")].map((l) => l.evaluate((e) => e.getBoundingClientRect().top)),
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

// The loop student: its course's concepts have check items, so a plan session
// runs its check-in and proposes a plan (the default student's plan concepts
// have none left: "Nothing to plan right now").
test("a plan session: the plan's sidebar and its concepts, folded beside an artifact, tutor turns, a map that fits the pane", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ storageState: await mintStorageState(USER_LOOP, "Lou Loop"), viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => localStorage.setItem("sapling_disclaimer_ack", "true"));
  const page = await context.newPage();
  try {
    await page.goto("/learn");
    await expect(page.getByTestId("chat-home")).toBeVisible();
    // New plan (the sidebar's), made as offered, and its session 1
    await page.getByTestId("tutor-side-new-plan").click();
    await expect(page.getByTestId("new-plan")).toBeVisible();
    await page.getByTestId("new-plan-create-start").click();
    const phase = page.getByTestId("loop-phase");
    await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
    await expect(page.getByTestId("tutor-topbar")).toHaveAttribute("data-kind", "plan");
    await idkThroughCheckIn(page, 12);
    await expect(phase).toHaveAttribute("data-phase", "plan", { timeout: 20_000 });
    // the plan's own sidebar, not the Tutor's: today's concepts are its rows
    const side = page.getByTestId("plan-sidebar");
    await expect(side).toHaveAttribute("data-folded", "false");
    await expect(page.getByTestId("tutor-sidebar")).toHaveCount(0);
    await expect(side.locator('[data-testid^="tutor-plan-pill-"]').first()).toBeVisible();
    // its card in the chat opens the plan in the pane (the pane opens only when
    // asked for), and the sidebar folds to a rail while it is open
    const pane = page.getByTestId("artifact-pane");
    await expect(pane).toHaveCount(0);
    await page.getByTestId("artifact-card-plan").click();
    await expect(pane.getByTestId("artifact-plan")).toBeVisible();
    await expect(side).toHaveAttribute("data-folded", "true");

    await page.getByTestId("loop-plan-approve").click();
    await expect(phase).toHaveAttribute("data-phase", "teach");
    await passQuickGuess(page);
    // the concept being taught is the current row
    await expect(side.locator('[data-testid^="tutor-plan-pill-"][aria-current="step"]')).toHaveCount(1);

    // the tutor's turns are in the conversation, and the actions under the
    // latest one (Check me, Explain it another way) are quiet icon+text, one height
    await expect(page.getByTestId("tutor-messages").getByTestId("tutor-turn").first()).toBeVisible();
    const actions = await page.getByTestId("tutor-messages").getByTestId("loop-turn-actions").locator("button:visible").evaluateAll(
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
  } finally {
    await context.close();
  }
});
