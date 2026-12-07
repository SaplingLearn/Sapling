/**
 * Quiz v2 at every supported screen size (docs/design/quiz-v2-takeover.md §7).
 *
 * The design is drawn at 1440×900. The rule for the other ten sizes is one
 * line: **a component never changes size; only the space around it does.**
 * `support/viewports.ts` checks that rule against the screen's own
 * measurements at the design size; this file says which screens, which of
 * their parts are layout rather than components, and what the space that
 * does change must measure.
 *
 * The session is the screen where it matters most: its header and footer
 * are fixed bands, the question scrolls between them, and Check has to be
 * on screen however short the window is. So the session is swept in every
 * state that changes what is in those bands: a fresh question, one ready to
 * check, one marked, the key card open, the leave dialog open.
 *
 * Function mode: the items are the fixture items, not a model's.
 */
import type { Page } from "@playwright/test";

import { heightBand, widthBand } from "../src/lib/screenBands";

import { expect, test } from "./support/fixtures";
import { openQuizV2, openSetup, pickTypes, startSession } from "./support/quizV2";
import { sweepViewports, type SweepOptions } from "./support/viewports";

const SESSION = '[data-testid="quiz-v2-session"]';

/** The footer key (`Raised size="lg"`): the bands are built around it. */
const KEY = 40;
/** The space above and below it at the design size: header, footer. */
const HEADER_PAD = 10;
const FOOTER_PAD = 18;
/** Between the header's three cells at the design size (the footer's is `--column-gap`). */
const HEADER_GAP = 28;

/**
 * What every session state shares.
 *
 * Layout, not components: the session itself and its two bands are as wide
 * as the window, and the bands' height is a key plus band space (asserted
 * below, so "flexible" here does not mean unchecked). The progress bar is
 * the header's elastic middle cell. The column is as tall as the scrolling
 * middle it sits in; its WIDTH is the design's 1000, asserted below.
 */
function session(screen: string, extra: Partial<SweepOptions> = {}): SweepOptions {
  return {
    screen,
    root: SESSION,
    surface: "session",
    flexible: [
      "quiz-v2-session",
      "quiz-v2-header",
      "quiz-v2-footer",
      "quiz-v2-progress",
      "quiz-v2-column",
      // A stack of the prompt and the answer, `--stack-gap` apart: its
      // height carries band space, the two things in it do not.
      "quiz-v2-question",
      ...(extra.flexible ?? []),
    ],
    centred: ['[data-testid="quiz-v2-column"]', '[data-testid="quiz-v2-meta"]', ...(extra.centred ?? [])],
    onScreen: ['[data-testid="quiz-v2-header"]', '[data-testid="quiz-v2-footer"]', ...(extra.onScreen ?? [])],
    space: [
      { what: "the header's left inset", selector: '[data-testid="quiz-v2-header"]', property: "paddingLeft", want: (b) => b.pagePadX },
      { what: "the header's right inset", selector: '[data-testid="quiz-v2-header"]', property: "paddingRight", want: (b) => b.pagePadX },
      {
        what: "the gap between the header's cells",
        selector: '[data-testid="quiz-v2-header"]',
        property: "columnGap",
        want: (_band, at) => Math.round(HEADER_GAP * widthBand(at.width).scale),
      },
      { what: "the footer's left inset", selector: '[data-testid="quiz-v2-footer"]', property: "paddingLeft", want: (b) => b.pagePadX },
      { what: "the footer's right inset", selector: '[data-testid="quiz-v2-footer"]', property: "paddingRight", want: (b) => b.pagePadX },
      { what: "the gap between the footer's groups", selector: '[data-testid="quiz-v2-footer"]', property: "columnGap", want: (b) => b.columnGap },
      { what: "the gap down the question column", selector: '[data-testid="quiz-v2-column"]', property: "rowGap", want: (b) => b.stackGap },
      { what: "the space under the question column", selector: '[data-testid="quiz-v2-column"]', property: "paddingBottom", want: (b) => b.pagePadY },
      ...(extra.space ?? []),
    ],
    also: async ({ height, measured }) => {
      const y = heightBand(height).scale;
      const header = measured.parts["quiz-v2-header"];
      const footer = measured.parts["quiz-v2-footer"];
      const column = measured.parts["quiz-v2-column"];
      const problems: string[] = [];
      const wantHeader = KEY + 2 * Math.round(HEADER_PAD * y);
      const wantFooter = KEY + 2 * Math.round(FOOTER_PAD * y);
      if (header.h !== wantHeader) problems.push(`the header is ${header.h}px tall; this band's is ${wantHeader}`);
      if (footer.h !== wantFooter) problems.push(`the footer is ${footer.h}px tall; this band's is ${wantFooter}`);
      if (header.y !== 0 || header.w !== measured.vw) problems.push("the header does not span the top of the window");
      if (footer.y + footer.h !== measured.vh || footer.w !== measured.vw) {
        problems.push("the footer does not span the bottom of the window");
      }
      if (column.w !== 1000) problems.push(`the question column is ${column.w}px wide, not 1000`);
      if (problems.length > 0) throw new Error(problems.join("; "));
    },
  };
}

async function mcSession(page: Page): Promise<void> {
  await openQuizV2(page);
  await openSetup(page);
  await pickTypes(page, ["mc"]);
  await startSession(page);
}

test.describe("quiz v2: every supported screen size", () => {
  test("the session keeps every component its size, and Check on screen", async ({ page }) => {
    test.setTimeout(240_000);
    await mcSession(page);

    // A fresh question: nothing chosen, Check dark.
    await sweepViewports(page, session("the session, a fresh question", {
      onScreen: ['[data-testid="quiz-v2-check"]', '[data-testid="quiz-v2-hint"]', '[data-testid="quiz-v2-skip"]'],
    }));

    // The key card, which hangs off the header.
    await page.getByTestId("quiz-v2-shortcuts-toggle").click();
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeVisible();
    await sweepViewports(page, session("the session, the key card open", {
      onScreen: ['[data-testid="quiz-v2-shortcuts"]'],
    }));
    await page.getByTestId("quiz-v2-shortcuts-toggle").click();
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeHidden();

    // Ready to check: a wager and an answer.
    await page.getByTestId("quiz-v2-wager-certain").click();
    await page.getByTestId("quiz-v2-option-0").click();
    await sweepViewports(page, session("the session, ready to check", {
      onScreen: ['[data-testid="quiz-v2-check"]', '[data-testid="quiz-v2-wager"]'],
    }));

    // The leave dialog, over the question.
    await page.getByTestId("quiz-v2-leave").click();
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeVisible();
    await sweepViewports(page, {
      screen: "the leave dialog",
      root: '[data-testid="quiz-v2-leave-dialog"]',
      surface: "session",
      centred: ['[role="dialog"]:has([data-testid="quiz-v2-leave-dialog"])'],
      onScreen: ['[data-testid="quiz-v2-leave-stay"]', '[data-testid="quiz-v2-leave-confirm"]'],
      // On screen is not on top. The dialog once opened UNDER the session
      // (a layer above the shared dialog's default), where its box
      // measured perfectly and nothing in it could be pressed.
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

    // Marked: the verdict in a row of its own above the footer, on screen
    // however short the window is, and Continue where Check was.
    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
    const marked: Partial<SweepOptions> = {
      // The row is as wide as the window; the banner in it is the column's 1000.
      flexible: ["quiz-v2-banner-row"],
      centred: ['[data-testid="quiz-v2-feedback"]'],
      onScreen: ['[data-testid="quiz-v2-feedback"]', '[data-testid="quiz-v2-next"]', '[data-testid="quiz-v2-why-open"]'],
      space: [
        { what: "the verdict row's left inset", selector: '[data-testid="quiz-v2-banner-row"]', property: "paddingLeft", want: (b) => b.pagePadX },
        { what: "the verdict row's right inset", selector: '[data-testid="quiz-v2-banner-row"]', property: "paddingRight", want: (b) => b.pagePadX },
      ],
    };
    await sweepViewports(page, session("the session, an answer marked", marked));

    // "Why?" open: the box is under the answer, in the scrolling column.
    await page.getByTestId("quiz-v2-why-open").click();
    await expect(page.getByTestId("quiz-v2-why-panel")).toBeVisible();
    await sweepViewports(page, session("the session, why open", marked));
  });
});
