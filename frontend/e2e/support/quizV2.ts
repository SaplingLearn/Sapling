/**
 * Shared steps for the quiz v2 journeys: getting one student from the hub
 * to a question, under function mode.
 *
 * Function mode serves `backend/tests/quiz_v2_fixtures.py` (one payload
 * per type), so a session built here is deterministic: the same items, the
 * same order, every run.
 */
import type { Page } from "@playwright/test";

import { queryRaw } from "./db";
import { expect } from "./fixtures";
import { FRONTEND_URL } from "./stack";

/** A generation is four model batches behind an SSE stream. */
export const GENERATE_TIMEOUT = 120_000;

/** The seeded course the rich seed gives `rich-user-active`. */
export const COURSE_ID = "rich-course-cs101";

/** One concept in that course, for a journey that needs to pick something. */
export const CONCEPT_ID = "rich-node-cs-recursion";

/**
 * The seeded concept a `label` question can be asked on in function mode:
 * "Cell Membrane", for which the function-mode handlers serve a drawn,
 * checked figure (a membrane cross-section, four parts to name). No other
 * seeded concept has one there.
 */
export const DIAGRAM_SUBJECT = { course: "rich-course-bio110", concept: "rich-node-bio-membrane" };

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

/**
 * Open the Quizzes page on the seeded student's course, with one concept as
 * the quiz's subject (the link every "Quiz me on this" button sends). The
 * green block (`quiz-v2-start-card`) is there once the plan has been read.
 */
export async function openQuizV2(
  page: Page,
  subject: { course: string; concept: string } = { course: COURSE_ID, concept: CONCEPT_ID },
): Promise<void> {
  await resetGenerationLimit();
  await page.goto(`${FRONTEND_URL}/quiz?course=${subject.course}&concept=${subject.concept}&from=hub`);
  await expect(page.getByTestId("quiz-v2-start-card")).toBeVisible({ timeout: 30_000 });
}

/**
 * Build the next quiz from exactly these types.
 *
 * The Quizzes page offers question mixes, never single types, so the choice
 * is made on the wire: the page's one `POST /sessions` is rewritten to the
 * catalog's "custom" mix with these types. Everything else about the
 * request is the page's own. Call it before `startSession`.
 */
export async function pickTypes(page: Page, keep: readonly QuizV2TypeKey[]): Promise<void> {
  // The collection only: `/sessions/{id}/start` is a POST too.
  await page.route(/\/api\/quiz\/v2\/sessions(\?|$)/, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
    await route.continue({
      postData: JSON.stringify({ ...body, preset: "custom", types: [...keep] }),
    });
  });
}

/** Open the Quizzes page's setup dialog (the green block's Adjust): the
 *  Start card (what the quiz is on, length, style), Due for review, and the
 *  ways into the Advanced panel. */
export async function openSetup(page: Page): Promise<void> {
  await page.getByTestId("quiz-v2-adjust").click();
  await expect(page.getByTestId("quiz-v2-setup")).toBeVisible();
}

/** From the Quizzes page through Building your quiz to the first question:
 *  Adjust, the length, then the setup's Start. There is nothing to confirm in
 *  between: a built quiz opens on question 1. */
export async function startSession(
  page: Page,
  length: "quick" | "standard" | "deep" = "quick",
): Promise<void> {
  await openSetup(page);
  await page.getByTestId(`quiz-v2-length-${length}`).click();
  await page.getByTestId("quiz-v2-setup-start").click();
  // Fail on the error card the moment it shows, instead of waiting out the
  // generation timeout for a question that is not coming.
  const failed = page.getByTestId("quiz-v2-error");
  await expect(page.getByTestId("quiz-v2-session").or(failed)).toBeVisible({ timeout: GENERATE_TIMEOUT });
  if (await failed.isVisible()) {
    throw new Error(`generation failed: ${(await failed.innerText()).replace(/\s+/g, " ")}`);
  }
  await expect(page.getByTestId("quiz-v2-prompt")).toBeVisible();
}

/**
 * Keep the next session on "Building your quiz" until `release()`.
 *
 * Function mode writes a quiz in well under a second, so by the time the
 * session's page asks, the quiz is usually built and the building screen is
 * never drawn. This makes the page see what a student on a real model sees:
 * the session's first read says it is still being written, and the
 * generation stream is not answered until `release()`. The stream itself is
 * the server's, replayed from its start as it is for any late reader; only
 * its timing is held. Call it before the click that starts the quiz.
 */
export async function holdBuilding(page: Page): Promise<{ release: () => void }> {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let held = true;
  // The session's own read only: `/sessions/{id}?user_id=`, not `/items`,
  // `/events` or `/start` below it.
  await page.route(/\/api\/quiz\/v2\/sessions\/[^/?]+\?/, async (route) => {
    if (!held || route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const view = (await response.json()) as {
      session: { status: string; generation_json?: Record<string, unknown> };
      items: unknown[];
    };
    view.session.status = "generating";
    view.session.generation_json = { ...(view.session.generation_json ?? {}), state: "running" };
    view.items = [];
    await route.fulfill({ response, json: view });
  });
  await page.route(/\/api\/quiz\/v2\/sessions\/[^/]+\/events/, async (route) => {
    await gate;
    await route.fallback();
  });
  return {
    release: () => {
      held = false;
      open();
    },
  };
}

/**
 * The session's one way out: the back link, last in the top bar. While a
 * session is live it is a button that opens the Leave dialog; once the
 * quiz is finished or failed it is a plain link (`leaveLink`).
 */
export const leaveButton = (page: Page) => page.getByTestId("quiz-v2-leave").getByRole("button");
export const leaveLink = (page: Page) => page.getByTestId("quiz-v2-leave").getByRole("link");

/** Which type is on screen, by its own root (`quiz-v2-{key}`); "" if none. */
export async function typeOnScreen(page: Page): Promise<QuizV2TypeKey | ""> {
  return page.evaluate((keys) => {
    for (const key of keys) {
      if (document.querySelector(`[data-testid="quiz-v2-${key}"]`)) return key;
    }
    return "";
  }, [...QUIZ_V2_TYPES]) as Promise<QuizV2TypeKey | "">;
}
