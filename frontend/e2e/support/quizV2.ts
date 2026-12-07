/**
 * Shared steps for the quiz v2 journeys: getting one student from the hub
 * to a question, under function mode.
 *
 * Function mode serves `backend/tests/quiz_v2_fixtures.py` (one payload
 * per type), so a session built here is deterministic: the same items, the
 * same order, every run.
 */
import type { Page } from "@playwright/test";

import { queryRaw, setUserFlag } from "./db";
import { expect } from "./fixtures";
import { FRONTEND_URL, USER_ACTIVE } from "./stack";

/** A generation is four model batches behind an SSE stream. */
export const GENERATE_TIMEOUT = 120_000;

/** The seeded course the rich seed gives `rich-user-active`. */
export const COURSE_ID = "rich-course-cs101";

/** One concept in that course, for a journey that needs to pick something. */
export const CONCEPT_ID = "rich-node-cs-recursion";

/**
 * The 26 keys, from the catalog (`backend/services/quiz_v2/catalog.py`).
 * Written out rather than read from `/config`: a list fetched from the
 * thing under test would shrink with it in silence.
 */
export const QUIZ_V2_TYPES = [
  "mc", "tf", "fill", "short", "explain", "connect", "compare", "flaw",
  "dialogue", "label", "sequence", "sketch", "sort", "highlight", "position",
  "calc", "manip", "predict", "build", "data", "scenario", "why", "case",
  "passage", "design", "steps",
] as const;

export type QuizV2TypeKey = (typeof QUIZ_V2_TYPES)[number];

/**
 * Keep the generation limit (20 sessions a day per student) in Postgres.
 *
 * By default the limiter is a per-process counter nothing in a test can
 * reset, and a suite that builds a session per type (26) outruns it. The
 * `stateless_rate_limit` flag moves the same limit into `rate_limit_hits`,
 * which the per-test reset truncates, so every test starts with a full
 * allowance. The limit itself is unchanged and still applies within a test.
 */
export async function resetGenerationLimit(): Promise<void> {
  await queryRaw(
    `INSERT INTO feature_flags (key, default_variant) VALUES ('stateless_rate_limit', 'on')
     ON CONFLICT (key) DO UPDATE SET default_variant = 'on'`,
  );
}

/** Turn the flag on for the seeded student and open their course's quiz. */
export async function openQuizV2(page: Page): Promise<void> {
  await resetGenerationLimit();
  await setUserFlag("quiz_v2", USER_ACTIVE, "on");
  await page.goto(`${FRONTEND_URL}/quiz?course=${COURSE_ID}&from=hub`);
  await expect(page.getByTestId("quiz-v2-builder")).toBeVisible({ timeout: 30_000 });
}

/** From the Builder to Setup, with one concept in the tray. */
export async function openSetup(page: Page): Promise<void> {
  await page.getByTestId(`quiz-v2-builder-concept-${CONCEPT_ID}`).click();
  await expect(page.getByTestId(`quiz-v2-builder-chip-${CONCEPT_ID}`)).toBeVisible();
  // The click unmounts the Builder, button included. When that lands
  // between Playwright's click and its own post-click check, the click has
  // worked and Playwright goes back to waiting for a button that is gone;
  // so the wait that matters is for Setup, and the click's is kept short.
  await page.getByTestId("quiz-v2-builder-setup").click({ timeout: 10_000 }).catch(() => undefined);
  await expect(page.getByTestId("quiz-v2-setup")).toBeVisible();
}

/** In Setup's type picker, leave exactly these types on. */
export async function pickTypes(page: Page, keep: readonly QuizV2TypeKey[]): Promise<void> {
  await page.getByTestId("quiz-v2-open-types").click();
  const picker = page.getByTestId("quiz-v2-type-picker");
  await expect(picker).toBeVisible();
  for (const key of QUIZ_V2_TYPES) {
    const tile = page.getByTestId(`quiz-v2-type-${key}`);
    const on = (await tile.getAttribute("aria-checked")) === "true";
    if (on !== keep.includes(key)) await tile.click();
  }
  await expect(page.getByTestId("quiz-v2-type-count")).toContainText(`${keep.length} out of`);
  await page.getByTestId("quiz-v2-type-picker-apply").click();
  await expect(picker).toBeHidden();
}

/** From Setup through loading and the preview to the first question. */
export async function startSession(
  page: Page,
  length: "quick" | "standard" | "deep" | "exam" = "quick",
): Promise<void> {
  await page.getByTestId(`quiz-v2-length-${length}`).click();
  await page.getByTestId("quiz-v2-start").click();
  // Fail on the error card the moment it shows, instead of waiting out the
  // generation timeout for a preview that is not coming.
  const failed = page.getByTestId("quiz-v2-error");
  await expect(page.getByTestId("quiz-v2-session-preview").or(failed)).toBeVisible({ timeout: GENERATE_TIMEOUT });
  if (await failed.isVisible()) {
    throw new Error(`generation failed: ${(await failed.innerText()).replace(/\s+/g, " ")}`);
  }
  await page.getByTestId("quiz-v2-preview-start").click();
  await expect(page.getByTestId("quiz-v2-session")).toBeVisible();
  await expect(page.getByTestId("quiz-v2-prompt")).toBeVisible();
}

/** Which type is on screen, by its own root (`quiz-v2-{key}`); "" if none. */
export async function typeOnScreen(page: Page): Promise<QuizV2TypeKey | ""> {
  return page.evaluate((keys) => {
    for (const key of keys) {
      if (document.querySelector(`[data-testid="quiz-v2-${key}"]`)) return key;
    }
    return "";
  }, [...QUIZ_V2_TYPES]) as Promise<QuizV2TypeKey | "">;
}
