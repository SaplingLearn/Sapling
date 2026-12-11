/**
 * The quiz v2 session for a student who uses no mouse, and under axe.
 *
 * Two tests. The first never touches the pointer: it reaches an option
 * with Tab, answers, wagers, checks and continues with the keys the key
 * card lists, and opens and closes each thing that sits over the question.
 * What it asserts is what a keyboard student needs and a mouse test cannot
 * show: that focus can get there, that the key does the thing, and that
 * focus is somewhere sensible afterwards.
 *
 * The second runs axe (WCAG 2.0 and 2.1, A and AA; `support/a11y.ts`) on
 * every state of the session that draws something new: a fresh question,
 * each panel, the leave dialog, a ready answer, and each verdict.
 *
 * Reduced motion is the motion spec's (`quiz-v2-motion.spec.ts`).
 * Function mode: the items are the fixture items, not a model's.
 */
import type { Page } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { expect, test } from "./support/fixtures";
import { leaveButton, openQuizV2, pickTypes, startSession } from "./support/quizV2";

async function mcSession(page: Page): Promise<void> {
  await openQuizV2(page);
  await pickTypes(page, ["mc"]);
  await startSession(page);
}

/** The test id of whatever has focus, or of the nearest thing around it. */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => document.activeElement?.closest("[data-testid]")?.getAttribute("data-testid") ?? "");

/** Tab until focus is on `testid`; fail if a full lap never reaches it. */
async function tabTo(page: Page, testid: string): Promise<void> {
  const seen: string[] = [];
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press("Tab");
    const here = await focused(page);
    if (here === testid) return;
    seen.push(here);
  }
  throw new Error(`Tab never reached ${testid}; it went ${seen.join(" > ")}`);
}

test.describe("quiz v2: the session without a mouse, and under axe", () => {
  test("a question is answered, checked and passed with the keyboard alone", async ({ page }) => {
    test.setTimeout(180_000);
    await mcSession(page);

    // Tab reaches the options: one stop for the group, on its first row.
    await tabTo(page, "quiz-v2-option-0");
    // Space chooses; the arrows move the choice.
    await page.keyboard.press("Space");
    await expect(page.getByTestId("quiz-v2-option-0")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("quiz-v2-option-1")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("quiz-v2-option-0")).toHaveAttribute("aria-checked", "true");

    // A number is the wager and nothing else: focus is in the options, and
    // 2 must not also choose option B.
    await page.keyboard.press("2");
    await expect(page.getByTestId("quiz-v2-wager-fairly")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("quiz-v2-option-0")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("quiz-v2-option-1")).toHaveAttribute("aria-checked", "false");
    // ...and it can be changed until Check.
    await page.keyboard.press("3");
    await expect(page.getByTestId("quiz-v2-wager-certain")).toHaveAttribute("aria-checked", "true");

    // `?` is the key card; Escape closes it from wherever focus is.
    await page.keyboard.press("?");
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeHidden();

    // The how-to is a button; Enter on it opens it, Escape closes it.
    await page.getByTestId("quiz-v2-how-to").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("quiz-v2-how-to-popover")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("quiz-v2-how-to-popover")).toBeHidden();

    // Leave (the back link, last in the top bar): the dialog opens with
    // focus on the safe key, holds it, and Escape gives focus back to the
    // button that opened it.
    await leaveButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeVisible();
    // (Polled: the dialog moves focus a frame after it is shown.)
    await expect.poll(() => focused(page), { message: "focus opens on Keep going" }).toBe("quiz-v2-leave-stay");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const held = await page.evaluate(
      () => document.activeElement?.closest('[role="dialog"]')?.querySelector('[data-testid="quiz-v2-leave-dialog"]') != null,
    );
    expect(held, "Tab stays inside the leave dialog").toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeHidden();
    await expect(leaveButton(page), "focus returns to the way out").toBeFocused();

    // Enter checks, from an option.
    await page.getByTestId("quiz-v2-option-0").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
    await expect(page.getByTestId("quiz-v2-verdict")).toBeVisible();

    // Enter again is Continue.
    await expect(page.getByTestId("quiz-v2-progress").getByRole("progressbar")).toHaveAttribute("aria-label", /^Question 1 of/);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("quiz-v2-progress").getByRole("progressbar")).toHaveAttribute("aria-label", /^Question 2 of/);
    await expect(page.getByTestId("quiz-v2-feedback")).toBeHidden();

    // The second question is "select all that apply": the arrows only
    // move focus there, and Space ticks the row focus is on.
    // Its "Select all that apply." line is drawn only when the prompt does
    // not already say it; either way it is there, naming the group.
    await expect(page.getByTestId("quiz-v2-mc-multi")).toBeAttached();
    await expect(page.getByRole("group", { name: "Select all that apply." })).toBeVisible();
    await tabTo(page, "quiz-v2-option-0");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("quiz-v2-option-1")).toBeFocused();
    await expect(page.getByTestId("quiz-v2-option-1")).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Space");
    await expect(page.getByTestId("quiz-v2-option-1")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("quiz-v2-option-0")).toHaveAttribute("aria-checked", "false");

    // A miss: Enter is Try again, and focus goes back to the question so
    // the next key press is an answer and not a button in the bar.
    await page.keyboard.press("3");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("quiz-v2-try-again")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("quiz-v2-feedback")).toBeHidden();
    const inQuestion = await page.evaluate(
      () => document.activeElement?.closest('[data-testid="quiz-v2-question"]') != null,
    );
    expect(inQuestion, "after Try again, focus is in the question").toBe(true);
  });

  test("axe finds nothing in any state of the session", async ({ page }) => {
    test.setTimeout(240_000);
    await mcSession(page);
    await expectAccessible(page, "quiz v2 session: a fresh question");

    await page.getByTestId("quiz-v2-how-to").click();
    await expect(page.getByTestId("quiz-v2-how-to-popover")).toBeVisible();
    await expectAccessible(page, "quiz v2 session: how to answer");
    await page.keyboard.press("Escape");

    await page.getByTestId("quiz-v2-shortcuts-toggle").click();
    await expect(page.getByTestId("quiz-v2-shortcuts")).toBeVisible();
    await expectAccessible(page, "quiz v2 session: the key card");
    await page.keyboard.press("Escape");

    await leaveButton(page).click();
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeVisible();
    await expectAccessible(page, "quiz v2 session: the leave dialog");
    await page.getByTestId("quiz-v2-leave-stay").click();
    await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeHidden();

    await page.getByTestId("quiz-v2-option-0").click();
    await page.getByTestId("quiz-v2-wager-certain").click();
    await expectAccessible(page, "quiz v2 session: ready to check");

    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
    await expectAccessible(page, "quiz v2 session: marked correct");

    await page.getByTestId("quiz-v2-why-open").click();
    await expect(page.getByTestId("quiz-v2-why-panel")).toBeVisible();
    await expectAccessible(page, "quiz v2 session: why open");

    await page.getByTestId("quiz-v2-next").click();
    await expect(page.getByTestId("quiz-v2-feedback")).toBeHidden();
    await page.getByTestId("quiz-v2-option-1").click();
    await page.getByTestId("quiz-v2-wager-certain").click();
    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-try-again")).toBeVisible();
    await expectAccessible(page, "quiz v2 session: a first miss");

    await page.getByTestId("quiz-v2-try-again").click();
    await page.getByTestId("quiz-v2-option-2").click();
    await page.getByTestId("quiz-v2-check").click();
    await expect(page.getByTestId("quiz-v2-next")).toBeVisible();
    await expectAccessible(page, "quiz v2 session: marked wrong");
  });
});
