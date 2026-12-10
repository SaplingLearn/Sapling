/**
 * The quiz session at every supported desktop size.
 *
 * A session is a page of the app: it renders in the shell's `<main>`, under
 * the house top bar, with the side nav beside it. What has to hold from
 * 1280×720 to 2560×1440 is short to say:
 *
 *   - the question column is the same 800px, centred in the page beside
 *     the side nav, and no component in it changes size;
 *   - the action bar is stuck to the bottom of the page, the column's
 *     width, so Check (then Continue) is on screen and in the same place
 *     however short the window is;
 *   - a marked answer's verdict stands directly over those buttons, on
 *     screen with them.
 *
 * `support/viewports.ts` does the measuring: it compares every part with
 * its own size at 1440×900. No band space is checked: the session uses the
 * app's fixed steps, like every other page.
 *
 * Function mode: the items are the fixture items, not a model's.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { leaveButton, openQuizV2, pickTypes, startSession } from "./support/quizV2";
import { sweepViewports, type SweepOptions } from "./support/viewports";

const ROOT = '[data-testid="quiz-v2-root"]';
/** The shell's scrolling `<main>`: what the column is centred in and the
 *  action bar is stuck to the bottom of. */
const MAIN = "main[data-scroll-container]";
/** SessionLayout's COLUMN (`max-w-280`): the question column was widened
 *  from 800 on 2026-12-10 so a question is not squeezed into the middle. */
const COLUMN_WIDTH = 1120;

/**
 * What every state of the question screen shares.
 *
 * Layout, not components: the column and the stacks in it are as tall as
 * the page lets them be, and the action bar grows by a verdict's height.
 * Their WIDTH is asserted below.
 */
function session(page: Page, screen: string, extra: Partial<SweepOptions> = {}): SweepOptions {
  return {
    screen,
    root: ROOT,
    // No band space is read (`space` is empty); the type asks for a surface.
    surface: "session",
    frame: MAIN,
    // The action bar is stuck to the foot of the page's scroller, and on a
    // short window a marked question scrolls under it and its verdict.
    stuck: '[data-testid="quiz-v2-action-bar"]',
    flexible: ["quiz-v2-column", "quiz-v2-session", "quiz-v2-body", ...(extra.flexible ?? [])],
    centred: ['[data-testid="quiz-v2-column"]', '[data-testid="quiz-v2-action-bar"]', ...(extra.centred ?? [])],
    onScreen: [
      '[data-testid="quiz-v2-title"]',
      '[data-testid="quiz-v2-leave"]',
      '[data-testid="quiz-v2-progress"]',
      '[data-testid="quiz-v2-footer"]',
      ...(extra.onScreen ?? []),
    ],
    also: async ({ measured }) => {
      const problems: string[] = [];
      const column = measured.parts["quiz-v2-column"];
      const bar = measured.parts["quiz-v2-action-bar"];
      if (column.w !== COLUMN_WIDTH) problems.push(`the column is ${column.w}px wide, not ${COLUMN_WIDTH}`);
      if (bar.w !== COLUMN_WIDTH) problems.push(`the action bar is ${bar.w}px wide, not ${COLUMN_WIDTH}`);
      if (Math.abs(bar.x - column.x) > 0.5) problems.push("the action bar and the column do not share an edge");
      // Stuck to the bottom of the page: its foot is the scroller's foot.
      const mainBottom = await pageBottom(page);
      if (Math.abs(bar.y + bar.h - mainBottom) > 1) {
        problems.push(`the action bar ends at ${bar.y + bar.h}; the page ends at ${mainBottom}`);
      }
      if (problems.length > 0) throw new Error(problems.join("; "));
    },
  };
}

const pageBottom = (page: Page): Promise<number> =>
  page.evaluate((selector) => {
    const main = document.querySelector(selector);
    if (!main) throw new Error("no shell <main> on the page");
    return main.getBoundingClientRect().bottom;
  }, MAIN);

async function mcSession(page: Page): Promise<void> {
  await openQuizV2(page);
  await pickTypes(page, ["mc"]);
  await startSession(page);
}

test.describe("quiz v2: every supported screen size", () => {
  test("the session keeps every component its size, and the primary action on screen", async ({ page }) => {
    test.setTimeout(240_000);
    await mcSession(page);

    // In the shell, not over it: the side nav is still there.
    await expect(page.locator("[data-app-sidenav]")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-root")).toHaveAttribute("data-screen", "session");

    // A fresh question: nothing chosen, Check dark.
    await sweepViewports(page, session(page, "the session, a fresh question", {
      onScreen: [
        '[data-testid="quiz-v2-prompt"]',
        '[data-testid="quiz-v2-check"]',
        '[data-testid="quiz-v2-hint"]',
        '[data-testid="quiz-v2-skip"]',
        '[data-testid="quiz-v2-wager"]',
      ],
    }));

    // The key card, which hangs off the top bar.
    await page.getByTestId("quiz-v2-shortcuts-toggle").click();
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeVisible();
    await sweepViewports(page, session(page, "the session, the key card open"));
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeInViewport();
    await page.getByTestId("quiz-v2-shortcuts-toggle").click();
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeHidden();

    // Ready to check: a wager and an answer.
    await page.getByTestId("quiz-v2-wager-certain").click();
    await page.getByTestId("quiz-v2-option-0").click();
    await sweepViewports(page, session(page, "the session, ready to check", {
      onScreen: ['[data-testid="quiz-v2-check"]', '[data-testid="quiz-v2-wager"]'],
    }));

    // The leave dialog, over the question.
    await leaveButton(page).click();
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeVisible();
    await sweepViewports(page, {
      screen: "the leave dialog",
      root: '[data-testid="quiz-v2-leave-dialog"]',
      surface: "session",
      onScreen: ['[data-testid="quiz-v2-leave-stay"]', '[data-testid="quiz-v2-leave-confirm"]'],
      // On screen is not on top: a dialog under another layer measures
      // perfectly and cannot be pressed.
      also: async () => {
        for (const key of ["quiz-v2-leave-stay", "quiz-v2-leave-confirm"]) {
          const onTop = await page.getByTestId(key).evaluate((el) => {
            const box = el.getBoundingClientRect();
            const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            return hit !== null && el.contains(hit);
          });
          if (!onTop) throw new Error(`${key} is covered: the dialog is under something`);
        }
      },
    });
    await page.getByTestId("quiz-v2-leave-stay").click();
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeHidden();

    // Marked: the verdict directly over the buttons, inside the same bar,
    // on screen however short the window is, and Continue where Check was.
    const check = await page.getByTestId("quiz-v2-check").boundingBox();
    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
    const next = await page.getByTestId("quiz-v2-next").boundingBox();
    expect(check && next && Math.abs(check.x + check.width - (next.x + next.width)), "Continue ends where Check ended").toBeLessThanOrEqual(1);
    expect(check && next && Math.abs(check.y - next.y), "Continue is on Check's line").toBeLessThanOrEqual(1);
    const marked: Partial<SweepOptions> = {
      flexible: ["quiz-v2-action-bar"],
      onScreen: ['[data-testid="quiz-v2-feedback"]', '[data-testid="quiz-v2-next"]', '[data-testid="quiz-v2-why-open"]'],
    };
    await sweepViewports(page, session(page, "the session, an answer marked", marked));

    // "Why?" open: the panel is in the column under the question and
    // scrolls with it; the verdict and Continue stay put.
    await page.getByTestId("quiz-v2-why-open").click();
    await expect(page.getByTestId("quiz-v2-why-panel")).toBeVisible();
    for (const [width, height] of [[1280, 720], [1366, 768], [1920, 1080]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId("quiz-v2-next"), `Continue at ${width}x${height}`).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("quiz-v2-feedback"), `the verdict at ${width}x${height}`).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("quiz-v2-why-panel"), `why at ${width}x${height}`).toBeInViewport();
    }
  });
});
