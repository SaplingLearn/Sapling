/**
 * Playwright harness for the browser E2E lane (#385).
 *
 * Lives in frontend/ (not the repo root) because Playwright is a frontend
 * devDependency: `npx playwright test` run from frontend/ resolves the local
 * binary, node_modules, and TS setup without any root-level tooling. Specs
 * live in frontend/e2e/ per the issue layout.
 *
 * The config points at an ALREADY-BOOTED stack — an E2E cycle (#384,
 * scripts/e2e-cycle.sh / `make e2e-up`) owns the boot contract (a slot's
 * Supabase → migrate → seed → uvicorn → test-profile Next build;
 * e2e/support/stack.ts finds the slot). There is deliberately no `webServer`
 * block: booting servers here would duplicate (and drift from) #384's
 * scripts. global-setup health-checks the stack instead and fails with the
 * exact fix ("run `make e2e-up`") when it is down.
 *
 * Determinism: the test-profile build bakes NEXT_PUBLIC_TEST_MODE=1 (#383) —
 * seeded PRNG, frozen clock at 2026-03-11T12:00:00Z. Local-time-rendered copy
 * (the dashboard greeting, calendar "today") depends on the browser timezone,
 * so `timezoneId` is pinned below (America/New_York — BU context): frozen
 * noon UTC renders as 8:00 AM Eastern ("Good morning").
 */
import { defineConfig, devices } from "@playwright/test";

import { STORAGE_STATE } from "./e2e/global-setup";
import { FRONTEND_URL } from "./e2e/support/stack";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,

  // Serial within a stack (#385): the per-test TRUNCATE + re-seed isolation
  // (support/db.ts) assumes a single writer against the one local database.
  // Parallelism comes from whole stacks instead: `make e2e SHARDS=N` runs
  // `--shard=i/N` of this config in N slots at once (scripts/e2e-shards.sh).
  fullyParallel: false,
  workers: 1,

  // Twice Playwright's 30 s default, because inner waits here go up to 30 s
  // (generation and submit round trips) and the auto `resetDb` fixture spends
  // part of the budget before a test body starts. An inner wait equal to the
  // whole test budget can never elapse: a slow boot turns a diagnosable
  // "locator never appeared" into an undiagnosable whole-test timeout. Tests
  // that need longer still raise their own with `test.setTimeout`.
  timeout: 60_000,

  // No retries: a test that passes only on a retry is a flake to fix at the
  // root (#388), and the pre-merge slot run is the gate.
  retries: 0,

  // The live view's reporter rides along when a cycle runs with one
  // (E2E_LIVE_DIR, scripts/e2e-live/); a CLI --reporter replaces both.
  reporter: process.env.E2E_LIVE_DIR ? [["list"], ["./e2e/support/live-reporter.ts"]] : "list",

  globalSetup: "./e2e/global-setup.ts",

  use: {
    baseURL: FRONTEND_URL,
    // The authed session minted by global-setup via POST /api/auth/test-login
    // (#381). Specs import the fixture-extended `test` from
    // e2e/support/fixtures.ts, which layers per-test DB isolation on top.
    storageState: STORAGE_STATE,
    // Debuggability on failure only — keeps green runs fast and artifact-free.
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
    // Pin the timezone so the frozen test-mode clock renders identical local
    // times everywhere (see header). Locale pinned for the same reason.
    timezoneId: "America/New_York",
    locale: "en-US",
  },

  projects: [
    // Chromium only for now (#385) — install via `npx playwright install chromium`.
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
});
