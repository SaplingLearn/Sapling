/**
 * Pictures of every session state at three window sizes, for a person to
 * look at. Not a test: it asserts nothing about the design, and it is
 * skipped unless it is asked for.
 *
 *   QUIZ_V2_REPORT=1 npx playwright test e2e/quiz-v2-report.spec.ts
 *
 * It writes `e2e/results/quiz-v2-report/<state>-<width>x<height>.png`
 * (git-ignored) at 1366x768, 1536x864 and 1920x1080.
 *
 * Function mode: the questions are the fixture questions, not a model's.
 */
import fs from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { leaveButton, openQuizV2, pickTypes, startSession } from "./support/quizV2";
import { settle } from "./support/viewports";

const OUT = path.resolve(__dirname, "results/quiz-v2-report");
const SIZES = [
  { width: 1366, height: 768 },
  { width: 1536, height: 864 },
  { width: 1920, height: 1080 },
];

async function mcSession(page: Page): Promise<void> {
  await openQuizV2(page);
  await pickTypes(page, ["mc"]);
  await startSession(page);
}

test.describe("quiz v2: report pictures", () => {
  test.skip(!process.env.QUIZ_V2_REPORT, "report pictures only: set QUIZ_V2_REPORT=1");

  for (const size of SIZES) {
    test(`sizes: every session state at ${size.width}x${size.height}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize(size);
      await mcSession(page);
      const dir = OUT;
      fs.mkdirSync(dir, { recursive: true });
      const shot = async (state: string) => {
        await page.mouse.move(4, size.height / 2);
        await settle(page);
        await page.screenshot({ path: path.join(dir, `${state}-${size.width}x${size.height}.png`) });
      };

      await shot("01-fresh");
      await page.getByTestId("quiz-v2-how-to").click();
      await expect(page.getByTestId("quiz-v2-how-to-popover")).toBeVisible();
      await shot("02-how-to");
      await page.keyboard.press("Escape");
      await page.getByTestId("quiz-v2-shortcuts-toggle").click();
      await expect(page.getByTestId("quiz-v2-shortcuts")).toBeVisible();
      await shot("03-key-card");
      await page.keyboard.press("Escape");
      await leaveButton(page).click();
      await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeVisible();
      await shot("04-leave-dialog");
      await page.getByTestId("quiz-v2-leave-stay").click();
      await expect(page.getByTestId("quiz-v2-leave-dialog")).toBeHidden();

      await page.getByTestId("quiz-v2-option-0").click();
      await page.getByTestId("quiz-v2-wager-certain").click();
      await shot("05-ready-to-check");
      await page.getByTestId("quiz-v2-check").click();
      await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
      await shot("06-correct");
      await page.getByTestId("quiz-v2-why-open").click();
      await expect(page.getByTestId("quiz-v2-why-panel")).toBeVisible();
      await shot("07-why-open");

      await page.getByTestId("quiz-v2-next").click();
      await expect(page.getByTestId("quiz-v2-feedback")).toBeHidden();
      await page.getByTestId("quiz-v2-option-1").click();
      await page.getByTestId("quiz-v2-wager-certain").click();
      await page.getByTestId("quiz-v2-check").click();
      await expect(page.getByTestId("quiz-v2-try-again")).toBeVisible();
      await shot("08-first-miss");
      await page.getByTestId("quiz-v2-try-again").click();
      await page.getByTestId("quiz-v2-option-2").click();
      await page.getByTestId("quiz-v2-check").click();
      await expect(page.getByTestId("quiz-v2-next")).toBeVisible();
      await shot("09-wrong");
    });
  }
});
