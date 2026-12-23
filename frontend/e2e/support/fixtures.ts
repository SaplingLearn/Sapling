/**
 * Fixture-extended `test` for the E2E lane (#385). Specs import { test,
 * expect } from here — never from @playwright/test directly — so every test
 * automatically gets DB isolation: TRUNCATE mutable tables + restore the
 * rich seed baseline BEFORE the test runs (support/db.ts). Reset-before
 * (not after) means a crashed or interrupted run can never leak state into
 * the next one — the same posture as the #397 pytest integration fixtures.
 *
 * `page` is Playwright's own page, plus the live view's frames while a cycle
 * runs with one (support/liveFrames.ts; inert otherwise). Overriding `page`
 * rather than adding an auto fixture keeps a test that never asks for a page
 * from opening one.
 */
import { test as base, expect } from "@playwright/test";

import { resetDb } from "./db";
import { startLiveFrames } from "./liveFrames";

export const test = base.extend<{ dbReset: void }>({
  dbReset: [
    async ({}, use) => {
      await resetDb();
      await use();
    },
    { auto: true },
  ],
  // `provide`, not `use`: react-hooks would read a `use` call in a function
  // named `page` as a hook.
  page: async ({ page }, provide) => {
    const stopFrames = await startLiveFrames(page);
    await provide(page);
    await stopFrames();
  },
});

export { expect };
