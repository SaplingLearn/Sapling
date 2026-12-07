/**
 * The pictures a slice report needs (brief §8, "What to send Jack"). Not a
 * test: it asserts nothing about the design, and it is skipped unless it is
 * asked for.
 *
 *   QUIZ_V2_REPORT=1 npx playwright test e2e/quiz-v2-report.spec.ts
 *
 * It writes, under `e2e/design/out/` (git-ignored):
 *   - `sizes/<state>-<width>x<height>.png`: every session state at the three
 *     sizes the report shows (1366x768, 1536x864, 1920x1080);
 *   - a video of the motion sequence at 1440x900, which
 *     `node e2e/design/record-motion.mjs` then puts beside the prototype's
 *     recording of the same sequence (`motion/index.html`).
 *
 * The paired design/app screenshots are `quiz-v2-design.spec.ts` and
 * `node e2e/design/pair.mjs`.
 *
 * Function mode: the questions are the fixture questions, not a model's.
 */
import fs from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { openQuizV2, openSetup, pickTypes, startSession } from "./support/quizV2";
import { settle } from "./support/viewports";

const OUT = path.resolve(__dirname, "design/out");
const SIZES = [
  { width: 1366, height: 768 },
  { width: 1536, height: 864 },
  { width: 1920, height: 1080 },
];

async function mcSession(page: Page): Promise<void> {
  await openQuizV2(page);
  await openSetup(page);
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
      const dir = path.join(OUT, "sizes");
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
      await page.getByTestId("quiz-v2-leave").click();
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

  test.describe("motion", () => {
    test.use({ viewport: { width: 1440, height: 900 }, video: { mode: "on", size: { width: 1440, height: 900 } } });

    // The sequence `e2e/design/record-motion.mjs` plays in the prototype,
    // with the same pauses, so the two recordings can be watched together.
    test("motion: the sequence the prototype recording plays", async ({ page }) => {
      test.setTimeout(180_000);
      await mcSession(page);
      const wait = (ms: number) => page.waitForTimeout(ms);

      await wait(900);
      await page.getByTestId("quiz-v2-option-0").click();
      await wait(400);
      await page.getByTestId("quiz-v2-wager-certain").click();
      await wait(400);
      await page.getByTestId("quiz-v2-check").click();
      await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
      await wait(1500);
      await page.getByTestId("quiz-v2-next").click();
      await wait(1500);

      await page.getByTestId("quiz-v2-option-1").click();
      await wait(400);
      await page.getByTestId("quiz-v2-wager-certain").click();
      await wait(400);
      await page.getByTestId("quiz-v2-check").click();
      await expect(page.getByTestId("quiz-v2-try-again")).toBeVisible();
      await wait(1500);
      await page.getByTestId("quiz-v2-try-again").click();
      await wait(1000);

      await page.getByTestId("quiz-v2-leave").click();
      await wait(900);
      await page.keyboard.press("Escape");
      await wait(500);
      await page.getByTestId("quiz-v2-shortcuts-toggle").click();
      await wait(900);
      await page.keyboard.press("Escape");
      await wait(500);
      await page.getByTestId("quiz-v2-how-to").click();
      await wait(900);
      await page.keyboard.press("Escape");
      await wait(500);
    });
  });
});
