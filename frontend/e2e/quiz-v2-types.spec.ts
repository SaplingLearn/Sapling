/**
 * Every one of the 26 quiz v2 types, answered with its own controls and
 * graded by the real server (one test per type).
 *
 * The renderers have unit suites and they pass; that proves a component
 * draws, not that the answer a student makes with it is one the server
 * accepts. Five bugs on this branch were exactly that (a shape the server's
 * model refused). So each test asks for a session of ONE type, answers the
 * first question RIGHT and the second WRONG through `support/quizV2Answers`,
 * and checks, for each: the answer POST is a 200, the card is marked, and
 * the stored row's outcome is the one the server returned.
 *
 * Function mode serves `backend/tests/quiz_v2_fixtures.py`, whose `right`
 * and `wrong` answers `quizV2Answers.ts` reproduces. AI-graded types
 * (`explain`, `scenario`, `dialogue`, and the written parts of `flaw` and
 * `case`) go to the `grader` handler in `agents/function_handlers_e2e.py`,
 * which credits an answer only if it carries `E2E_GRADER_CORRECT`; the
 * drivers' right answers to those carry it, so every type's right answer
 * is stored `correct`.
 */
import type { Page, Response } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import {
  DIAGRAM_SUBJECT,
  QUIZ_V2_TYPES,
  type QuizV2TypeKey,
  openQuizV2,
  pickTypes,
  startSession,
  typeOnScreen,
} from "./support/quizV2";
import { answerQuestion, type Verdict } from "./support/quizV2Answers";
import { USER_ACTIVE } from "./support/stack";

/** Console messages that are the dev server's, not the app's. Listed on
 *  purpose: anything else fails the test. */
const KNOWN_CONSOLE_NOISE: RegExp[] = [
  /\[Fast Refresh\]/,
  /Download the React DevTools/,
  // The v1 quiz resume probe (`GET /api/quiz/attempts/<seeded id>`) answers
  // 409 for the seeded student when a quiz route mounts; not a v2 request.
  /status of 409 .*\/api\/quiz\/attempts\//,
];

interface Posted {
  status: number;
  itemId: string;
  request: string;
  body: string;
  json: Record<string, unknown>;
}

const ANSWER_URL = /\/api\/quiz\/v2\/items\/([^/]+)\/answer/;

function isAnswer(response: Response): boolean {
  return response.request().method() === "POST" && ANSWER_URL.test(response.url());
}

/** Check, and return what the answer POST said. The wager is already set. */
async function check(page: Page): Promise<Posted> {
  const posted = page.waitForResponse(isAnswer);
  await page.getByTestId("quiz-v2-check").click();
  const response = await posted;
  const body = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(body) as Record<string, unknown>;
  } catch {
    // a non-JSON body is reported as it is
  }
  return {
    status: response.status(),
    itemId: ANSWER_URL.exec(response.url())?.[1] ?? "",
    request: response.request().postData() ?? "",
    body,
    json,
  };
}

async function storedOutcome(itemId: string): Promise<string[]> {
  const rows = await queryRaw(
    `SELECT r.outcome
       FROM quiz_v2_item_responses r
       JOIN quiz_v2_items i ON i.id = r.item_id
       JOIN quiz_v2_sessions s ON s.id = i.session_id
      WHERE s.user_id = $1 AND r.item_id = $2
      ORDER BY r.answered_at`,
    [USER_ACTIVE, itemId],
  );
  return rows.map((row) => String(row.outcome));
}

function describe(posted: Posted): string {
  return `request ${posted.request} -> ${posted.status} ${posted.body}`;
}

/**
 * The session length each type needs. Long-form types (`passage`, `design`,
 * `scenario`, `case`, `explain`, `dialogue`, `steps`) are capped at 30% of a
 * session by the planner (`catalog.LONG_FORM_MAX_SHARE`), which is ONE item
 * in a Quick session of 5 and so cannot give a second question; Standard
 * (12) gives three.
 */
const LONG_FORM = new Set<QuizV2TypeKey>(["passage", "design", "scenario", "case", "explain", "dialogue", "steps"]);

/**
 * Types a session holds ONE of, so each is asked in a session with `mc`
 * beside it, walked to, and answered once; the right and the wrong answer
 * are separate tests (the repeat guard would drop the fixture's one item
 * from a second session in one test).
 *
 * `dialogue` is capped by `MAX_DIALOGUE_PER_SESSION`. `label` is one per
 * concept per session: a concept has one figure, so a second label slot on
 * it is given to another chosen type, and a label-only session ends
 * `not_enough_items`.
 */
const ONE_PER_SESSION = new Set<QuizV2TypeKey>(["dialogue", "label"]);

/**
 * Types no function-mode session can contain, whatever the student picks.
 *
 * The planner refuses each of these unless the concept's material has what
 * the type needs (`fit.py::_never`: `calc` and `steps` want a quantitative
 * course, `passage` and `highlight` enough prose), and that is read off the
 * retrieved course chunks. Function mode retrieves nothing (no embeddings),
 * so the material is empty, generation answers "no question of that type
 * fits", and there is no question to answer here. Marked `fixme`, not
 * removed: each is a real test on a stack with retrieval.
 *
 * `label` needs a diagram, and is reachable: see `SUBJECT`.
 */
const UNREACHABLE = new Set<QuizV2TypeKey>(["highlight", "calc", "steps", "passage"]);

/**
 * The concept a type is asked on, where the default one cannot carry it.
 * `label` is planned only for a concept with a figure to draw, and in
 * function mode that is the rich seed's "Cell Membrane" (a drawn membrane
 * cross-section with four parts to name).
 */
const SUBJECT: Partial<Record<QuizV2TypeKey, { course: string; concept: string }>> = {
  label: DIAGRAM_SUBJECT,
};

interface Seen {
  consoleErrors: string[];
  badResponses: string[];
}

function watch(page: Page): Seen {
  const seen: Seen = { consoleErrors: [], badResponses: [] };
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const where = `${message.text()} (${message.location().url})`;
    if (!KNOWN_CONSOLE_NOISE.some((noise) => noise.test(where))) seen.consoleErrors.push(where);
  });
  page.on("pageerror", (error) => seen.consoleErrors.push(`pageerror: ${error.message}`));
  page.on("response", (response) => {
    if (/\/api\/quiz\/v2\//.test(response.url()) && response.status() >= 400) {
      seen.badResponses.push(`${response.request().method()} ${response.url()} -> ${response.status()}`);
    }
  });
  return seen;
}

/** Answer the question on screen, wager, Check; assert what the server did. */
async function answerAndCheck(page: Page, key: QuizV2TypeKey, verdict: Verdict): Promise<Posted> {
  await expect(page.getByTestId(`quiz-v2-${key}`), `a ${key} question is on screen`).toBeVisible();
  await answerQuestion(page, key, verdict);
  await page.getByTestId("quiz-v2-wager-certain").click();
  await expect(page.getByTestId("quiz-v2-check"), `Check lit after a ${verdict} answer and a wager`).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
  const posted = await check(page);
  expect(posted.status, describe(posted)).toBe(200);
  await expect(page.getByTestId("quiz-v2-feedback")).toBeVisible();
  const rows = await storedOutcome(posted.itemId);
  expect(rows, describe(posted)).toHaveLength(1);
  expect(rows[0], `stored outcome vs the response: ${describe(posted)}`).toBe(posted.json.outcome);
  if (verdict === "right") expect(rows[0], describe(posted)).toBe("correct");
  else expect(rows[0], describe(posted)).not.toBe("correct");
  return posted;
}

/** Move past a marked question: Continue, or (when the server offers one
 *  retry) Try again is the only control, so the question is skipped by
 *  answering through it is not needed here: a RIGHT answer is final. */
async function next(page: Page): Promise<void> {
  await page.getByTestId("quiz-v2-next").click();
  await expect(page.getByTestId("quiz-v2-feedback")).toBeHidden();
}

/** Walk a mixed session to the first question of `key`, answering others
 *  right with their own controls. */
async function walkTo(page: Page, key: QuizV2TypeKey): Promise<void> {
  for (let guard = 0; guard < 12; guard += 1) {
    await expect(page.getByTestId("quiz-v2-prompt")).toBeVisible();
    const here = await typeOnScreen(page);
    if (here === key) return;
    if (here === "") throw new Error(`no known type on screen while walking to ${key}`);
    await answerAndCheck(page, here, "right");
    await next(page);
  }
  throw new Error(`${key} never appeared in the session`);
}

async function open(page: Page, types: QuizV2TypeKey[], length: "quick" | "standard"): Promise<void> {
  await openQuizV2(page, SUBJECT[types[0]]);
  await pickTypes(page, types);
  await startSession(page, length);
}

for (const key of QUIZ_V2_TYPES) {
  const verdicts: Verdict[][] = ONE_PER_SESSION.has(key) ? [["right"], ["wrong"]] : [["right", "wrong"]];
  for (const sequence of verdicts) {
    const label = ONE_PER_SESSION.has(key) ? ` (${sequence[0]} answer)` : "";
    const run = UNREACHABLE.has(key) ? test.fixme : test;
    run(`${key}${label}: answered ${sequence.join(" then ")} with its own controls, graded by the server`, async ({ page }) => {
      test.setTimeout(240_000);
      const seen = watch(page);

      if (ONE_PER_SESSION.has(key)) {
        await open(page, [key, "mc"], "standard");
        await walkTo(page, key);
      } else {
        await open(page, [key], LONG_FORM.has(key) ? "standard" : "quick");
      }

      const first = await answerAndCheck(page, key, sequence[0]);
      if (sequence.length > 1) {
        await next(page);
        await expect(page.getByTestId(`quiz-v2-${key}`), `the second question is a ${key}`).toBeVisible();
        const second = await answerAndCheck(page, key, sequence[1]);
        expect(second.itemId, "the second question is a different item").not.toBe(first.itemId);
      }

      expect(seen.badResponses, "unexpected /api/quiz/v2 responses >= 400").toEqual([]);
      expect(seen.consoleErrors, "browser console errors").toEqual([]);
    });
  }
}

/**
 * `sketch` can also be answered without a pointer, by stating the shape
 * ("Or say what shape it has"). The server accepts `step|curve|line` and
 * the renderer offers those three. Each chip is a test: two that the server
 * refused used to be offered, and only pressing each one shows that.
 */
for (const shape of ["line", "step", "curve"]) {
  test(`sketch (stated shape ${shape}): the chip's answer is accepted by the server`, async ({ page }) => {
    test.setTimeout(240_000);
    const seen = watch(page);
    await open(page, ["sketch"], "quick");
    await expect(page.getByTestId("quiz-v2-sketch")).toBeVisible();
    await page.getByTestId(`quiz-v2-sketch-shape-${shape}`).click();
    await page.getByTestId("quiz-v2-wager-certain").click();
    await expect(page.getByTestId("quiz-v2-check")).not.toHaveAttribute("aria-disabled", "true");
    const posted = await check(page);
    expect(posted.status, describe(posted)).toBe(200);
    expect(seen.badResponses, "unexpected /api/quiz/v2 responses >= 400").toEqual([]);
  });
}
