/**
 * Playwright config for the capture TOOLS in e2e/tools/: figma-capture,
 * gallery-shots and quiz-v2-report. They drive the same booted stack as the
 * browser lane and reuse its settings, but they are not journeys: they assert
 * nothing about the product and write pictures for a person or for Figma.
 * Keeping them out of `playwright.config.ts` (which collects `*.spec.ts`
 * only) means the lane's test count, its shards and its timings are journeys
 * alone.
 *
 * Run one by hand against a held stack (`make e2e-up`), from frontend/:
 *
 *   QUIZ_V2_REPORT=1 npx playwright test -c playwright.tools.config.ts quiz-v2-report
 *
 * figma-capture and gallery-shots have drivers that own the whole cycle:
 * `scripts/figma-capture.sh` and `make gallery-shots`.
 */
import { defineConfig } from "@playwright/test";

import base from "./playwright.config";

export default defineConfig({
  ...base,
  testDir: "./e2e/tools",
  testMatch: /.*\.capture\.ts/,
});
