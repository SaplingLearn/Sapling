/**
 * Shared steps and constants for the quiz journeys (#537 D2).
 *
 * Two specs drive the redesigned quiz — `quiz.spec.ts` (the four backend
 * contracts the pre-#537 journey pinned) and `quiz-journeys.spec.ts` (the
 * behaviours the redesign added). Everything they agree on lives here: the
 * seeded fixture's identifiers, the deterministic quiz's own copy, and the
 * handful of multi-step gestures both need (sign in with the disclaimer already
 * acknowledged, walk a question, tab to a control).
 *
 * DETERMINISM. The stack boots with `SAPLING_MODEL_MODE=function` and
 * `SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e` (#391/#392,
 * ADR 0019), so `/api/quiz/generate` runs the real quiz agent against the
 * scripted handler in `backend/agents/function_handlers_e2e.py`: a fixed
 * three-question quiz whose correct labels are B, C, A
 * (`E2E_QUIZ_CORRECT_LABELS`), with derived stems, option texts and
 * explanations. Every literal below is a transcription of that module —
 * `backend/tests/test_e2e_function_handlers.py` pins the Python side.
 * KEEP THE THREE IN SYNC.
 *
 * Anchoring follows docs/frontend-testids.md's `quiz` section: testids for
 * controls, visible copy for the sentences the screens promise. The one
 * exception is `ProgressDots`, whose individual dots carry no testid — the
 * rail's state is read off `.progress-dots__dot--{kind}`, which contract §3
 * declares to be that primitive's public CSS API.
 */
import { expect, type Locator, type Page } from "@playwright/test";

import { queryRaw } from "./db";

// ── The seeded concept every journey quizzes ──────────────────────────────
//
// db/seed_local_rich.py: "Recursion" for rich-user-active on CS101, seeded at
// mastery 0.25 (tier "struggling") with NO seeded mastery events, so the
// baseline event count is exactly zero after the per-test reset.
export const NODE_ID = "rich-node-cs-recursion";
export const CONCEPT_NAME = "Recursion";
export const SEEDED_MASTERY = 0.25;

/** The abstract course id + code the concept hangs off (db/seed_local_rich.py). */
export const COURSE_ID_CS = "rich-course-cs101";
export const COURSE_CODE_CS = "CS101";

/** Correct option labels, in question order — `E2E_QUIZ_CORRECT_LABELS`
 *  (correct options at indexes 1, 2, 0 → wire labels B, C, A). */
export const CORRECT_LABELS = ["B", "C", "A"] as const;

/** Every quiz is planned by the learner model (spec §13 A144), one QUESTION
 *  line per requested question, so the length is the one `preAckDisclaimer`
 *  pins in `sapling_quiz_prefs` (unless a journey pins its own). */
export const QUIZ_LENGTH = CORRECT_LABELS.length;

/** learning/params.py mirror (pinned by backend/tests/test_quiz_evidence_only.py).
 *  PKG-14b (spec §11.2): a quiz moves mastery ONLY through graded evidence —
 *  one unassisted `mc` Evidence per question through the BKT update — for every
 *  student (the quiz has no legacy path after the cutover). */
export const BKT_L0 = 0.35;
export const BKT_T = 0.15;
export const MC_G = 0.25;
export const MC_S = 0.1;
/** learning/params.py WEIGHT_SAME_SITTING (spec §13 A157): every answer on a
 *  concept after its first in one sitting counts at this weight. */
export const SAME_SITTING_WEIGHT = 0.25;

/** §3.1 correct update, `n` unassisted `mc` corrects from `before` in ONE
 *  submit: every answer is evidence, but only the last takes the learn step
 *  (spec §13 A154: one graded operation is one learning opportunity per
 *  concept; backend learning/bkt.py `learn_steps`). The answers after the
 *  first are the same sitting (spec §13 A157): each moves the belief at
 *  SAME_SITTING_WEIGHT, and a partial observation takes no learn step, so a
 *  quiz of more than one question takes none (a concept with no answer of its
 *  own in the last 3 hours, as every seeded journey concept is).
 *  A node with no `learner_state` row starts from its stored
 *  `graph_nodes.mastery_score` when that is above 0 (#866 audit K03, owner
 *  decision 2026-11-19; it replaces HANDOFF-03's "the legacy score is not a
 *  prior"), so the seeded 0.25 concept's first quiz reads `before = 0.25`; a
 *  never-studied concept (score 0) still starts from BKT_L0. */
export function bktAfterCorrect(before: number, n: number): number {
  let p = before;
  for (let i = 0; i < n; i++) {
    const post = (p * (1 - MC_S)) / (p * (1 - MC_S) + (1 - p) * MC_G);
    const weight = i === 0 ? 1 : SAME_SITTING_WEIGHT;
    const moved = p + weight * (post - p);
    p = i === n - 1 && weight === 1 ? moved + (1 - moved) * BKT_T : moved;
  }
  return p;
}

/** learning/params.py STUDENT_CONFIDENCE_LEVELS mirror (pinned by
 *  backend/tests/test_quiz_confidence_lint.py): the value a stated confidence
 *  label is stored as, in `quiz_responses.confidence` and on the evidence
 *  (`node_mastery_events.student_confidence`) — learning-loop spec §13 A132. */
export const CONFIDENCE_LEVELS = { guessing: 0.2, fairly_sure: 0.55, sure: 0.85 } as const;

/** A wrong label for question `n` — any option that isn't the marked one. */
export function wrongLabelFor(n: number): string {
  return CORRECT_LABELS[n - 1] === "A" ? "B" : "A";
}

// ── The planned quiz's own copy ───────────────────────────────────────────
//
// backend/agents/function_handlers_e2e.py::_e2e_planned answers every planned
// multiple-choice slot: E2E_PLANNED_STEM (its tail names the concept the plan
// posed), E2E_CHECK_ITEM_FINAL_ANSWER at the slot's correct label among the
// E2E_CHECK_ITEM_OPTIONS distractors, and E2E_PLANNED_EXPLANATION.

/** Question `n`'s stem, up to the concept tag (`toContainText` matches it). */
export const stemOf = (n: number) => `E2E planned question ${n} [e2e-function-model]`;

/** E2E_CHECK_ITEM_FINAL_ANSWER, then the distractors in their order. */
const PLANNED_CORRECT = "The size of each parameter update step";
const PLANNED_DISTRACTORS = ["The number of iterations to run", "The value of the loss", "The sign of the gradient"];

export const optionTextOf = (n: number, label: string) => {
  const at = "ABCD".indexOf(label);
  const correctAt = "ABCD".indexOf(CORRECT_LABELS[(n - 1) % CORRECT_LABELS.length]);
  if (at === correctAt) return PLANNED_CORRECT;
  return PLANNED_DISTRACTORS[at < correctAt ? at : at - 1];
};

/** E2E_PLANNED_EXPLANATION: one explanation for every planned question. */
export const explanationOf = (_n: number, _label: string) =>
  "Scripted planned fixture: the learning rate sets the size of each update step.";

/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_TUTOR_REPLY — the
 *  loop tutor's rendered turn (learn-loop.spec.ts asserts the same constant). */
export const LOOP_TUTOR_REPLY =
  "Key idea: [e2e-function-model] A recursive function needs a base case it is guaranteed to reach.\n\n" +
  "Try writing the base case for factorial before anything else.\n\n" +
  "Which input should stop the recursion?";

/** The quiz "Ask about this" sheet's streamed reply: /api/learn/start-session/stream
 *  delegates to the loop opener. */
export const ASK_PANEL_REPLY = LOOP_TUTOR_REPLY;

/** Its last paragraph. The loop turn renders as separate paragraphs (split on
 *  a blank line), so a whole-reply getByText cannot match one element; the last
 *  paragraph is one rendered block and can be counted per reply. */
export const ASK_PANEL_REPLY_TAIL = ASK_PANEL_REPLY.split("\n\n").at(-1) as string;

/** Every paragraph of the Ask reply is on the sheet. */
export async function expectAskReply(sheet: Locator, timeout: number): Promise<void> {
  for (const paragraph of ASK_PANEL_REPLY.split("\n\n")) {
    await expect(sheet).toContainText(paragraph, { timeout });
  }
}

/** Must match backend/services/quiz_ask.py::QUIZ_ASK_HELP_RUNG (=
 *  learning/params.py RUNG_NO_CREDIT_MIN; pinned by tests/test_quiz_ask_session.py):
 *  the help a quiz-ask session records on the question it is about (spec §13 A99). */
export const QUIZ_ASK_HELP_RUNG = 4;

/**
 * Spec §13 A99, asserted on the database after the "Ask about this" sheet has
 * streamed its reply: the sheet's session is a `quiz_ask` one — exactly one
 * help row (source `quiz`, the reveal rung) for this student on the asked
 * question — and the session row materialised in `teach` (no probe: the
 * follow-up chat would otherwise 409).
 * Returns the asked question's hash.
 */
export async function expectQuizAskSession(userId: string, timeout = 10_000): Promise<string> {
  let rows: Record<string, unknown>[] = [];
  await expect
    .poll(async () => {
      rows = await queryRaw(
        `SELECT question_hash, rung, session_id
           FROM learning_reveals
          WHERE user_id = $1 AND kind = 'help' AND source = 'quiz'`,
        [userId],
      );
      return rows.length;
    }, { timeout })
    .toBe(1);
  expect(Number(rows[0].rung)).toBe(QUIZ_ASK_HELP_RUNG);
  const session = await queryRaw(
    `SELECT loop_state->>'phase' AS phase, loop_state->>'origin' AS origin
       FROM sessions WHERE id = $1 AND user_id = $2`,
    [rows[0].session_id, userId],
  );
  expect(session).toHaveLength(1);
  expect(session[0]).toEqual({ phase: "teach", origin: "quiz_ask" });
  return String(rows[0].question_hash);
}

/**
 * Spec §13 A99 as amended by #866 K20 (owner decision 2026-11-19): "Ask about
 * this" opens only on an answer already locked, so help asked AFTER it does
 * not floor that answer — its evidence row (one per question, the A100 claim)
 * keeps full credit (max_rung 0). The help row itself is
 * recorded at QUIZ_ASK_HELP_RUNG (`expectQuizAskSession`), so a later answer to the same
 * question is floored.
 */
export async function expectAskedAnswerKeepsItsCredit(nodeId: string, questionHash: string): Promise<void> {
  const rows = await queryRaw(
    `SELECT max_rung FROM node_mastery_events
      WHERE node_id = $1 AND event_type = 'evidence' AND question_hash = $2`,
    [nodeId, questionHash],
  );
  expect(rows).toHaveLength(1);
  expect(Number(rows[0].max_rung)).toBe(0);
}

// ── Timeouts ──────────────────────────────────────────────────────────────
//
// Generation runs the real agent plus a best-effort RAG grounding read below
// the model seam; submission runs the synchronous mastery write. Both are
// generous CEILINGS on locator waits, never sleeps — nothing here polls a
// clock.
export const GENERATE_TIMEOUT = 60_000;
export const SUBMIT_TIMEOUT = 30_000;
/** The tutor stream is paced at 150ms/chunk by the seam (#356). */
export const STREAM_TIMEOUT = 30_000;

// ── Gestures ──────────────────────────────────────────────────────────────

/**
 * Model a returning browser that has already seen the AI disclosure.
 *
 * `DisclaimerModal` is a fixed overlay over every authed screen for a browser
 * that has never acknowledged it, and it swallows the clicks these journeys
 * make. It is unrelated chrome, not part of any quiz behaviour — the same
 * pre-ack the pre-#537 quiz journey used.
 */
export async function preAckDisclaimer(page: Page): Promise<void> {
  await page.addInitScript((length) => {
    window.localStorage.setItem("sapling_disclaimer_ack", "true");
    // The planned quiz asks for as many questions as the prefs say (the
    // server's default is five): pin the journeys' three, unless a journey
    // already pinned its own.
    if (window.localStorage.getItem("sapling_quiz_prefs") === null) {
      window.localStorage.setItem("sapling_quiz_prefs", JSON.stringify({ count: length, feedback: "at-end" }));
    }
  }, QUIZ_LENGTH);
}

/** Land on quiz home with its proposal card resolved (the graph, the course
 *  list and the attempt history all have to arrive before the card exists). */
export async function openQuizHome(page: Page, url = "/quiz"): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("quiz-proposal")).toBeVisible({ timeout: SUBMIT_TIMEOUT });
}

/**
 * Press the card's Start and wait for the first question.
 *
 * The stem assertion is a LOUD MODE GUARD: the planned fixture's text proves
 * the backend booted in function mode. A stack accidentally in `real` mode
 * would serve a live-Gemini quiz and fail HERE with a clear signal, rather
 * than three steps later on a coin-flip verdict.
 */
export async function startQuiz(page: Page): Promise<void> {
  const start = page.getByTestId("quiz-start");
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.getByTestId("quiz-answer-options")).toBeVisible({
    timeout: GENERATE_TIMEOUT,
  });
  await expectOnQuestion(page, 1);
}

/** The question screen is showing question `n` of the planned quiz. */
export async function expectOnQuestion(page: Page, n: number): Promise<void> {
  await expect(page.getByTestId("quiz-panel")).toContainText(stemOf(n), {
    timeout: GENERATE_TIMEOUT,
  });
}

/** Choose an option and press the footer's primary (Submit). */
export async function chooseAndSubmit(page: Page, label: string): Promise<void> {
  await page.getByTestId(`quiz-answer-option-${label}`).click();
  await page.getByTestId("quiz-submit-answer").click();
}

/**
 * Walk the whole scripted quiz in `at-end` mode (the default feedback mode).
 *
 * `steps` is 1-based question number → the label to choose, so a resumed quiz
 * can start part-way through. Each step re-asserts which question is on screen
 * BEFORE choosing, which is what makes the walk race-free without a sleep: the
 * previous `/answer` round trip is still in flight until the next stem renders.
 *
 * In `at-end` there is no per-question reveal and no "See results" press —
 * recording the LAST answer transitions straight to `submitting`
 * (machine.ts::advanceAfterAnswer). The caller waits on the results screen.
 */
export async function answerAtEnd(
  page: Page,
  steps: { n: number; label: string }[],
): Promise<void> {
  for (const { n, label } of steps) {
    await expectOnQuestion(page, n);
    await chooseAndSubmit(page, label);
  }
}

/** One question in `as-you-go` mode: choose, submit, read the verdict, move on. */
export async function answerAsYouGo(
  page: Page,
  n: number,
  label: string,
  verdict: string,
): Promise<void> {
  await expectOnQuestion(page, n);
  await chooseAndSubmit(page, label);
  await expect(page.getByTestId("quiz-review-verdict")).toContainText(verdict, {
    timeout: SUBMIT_TIMEOUT,
  });
  await page.getByTestId("quiz-next").click();
}

/** Wait for the scored results screen. */
export async function expectResults(page: Page): Promise<void> {
  await expect(page.getByTestId("quiz-results")).toBeVisible({ timeout: SUBMIT_TIMEOUT });
}

// ── Navigation ────────────────────────────────────────────────────────────

/** `pathname + search` as the RENDERER sees it. */
function locationOf(page: Page): Promise<string> {
  return page
    .evaluate(() => window.location.pathname + window.location.search)
    .catch(() => "");
}

/**
 * Wait for the browser to be at exactly `expected` (`pathname + search`).
 *
 * Deliberately NOT `page.waitForURL`: the quiz exits are `router.push` calls,
 * and a push to the route the student is ALREADY on lands so fast that the
 * navigation event can fire between `click()` returning and `waitForURL`
 * attaching its listener — after which it waits forever (its own default
 * timeout is 0, so the failure is a whole test timeout with no diagnosis).
 * `Done` → `/quiz` from `/quiz?concept=…` hit exactly that. Polling
 * `window.location` is event-independent, and a mismatch reports the URL the
 * browser is actually on.
 */
export async function expectLocation(
  page: Page,
  expected: string,
  timeout = 20_000,
): Promise<void> {
  await expect
    .poll(() => locationOf(page), { timeout, message: `expected to land on ${expected}` })
    .toBe(expected);
}

/** Like `expectLocation`, but only about the route — used where the query
 *  string is a separate (and currently unmet) claim. */
export async function expectPathname(
  page: Page,
  expected: string,
  timeout = 20_000,
): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => window.location.pathname).catch(() => ""), {
      timeout,
      message: `expected to land on the ${expected} route`,
    })
    .toBe(expected);
}

/** Wait until the browser's `pathname + search` contains `fragment`, then hand
 *  back the whole thing so the caller can pick the query apart. */
export async function locationContaining(
  page: Page,
  fragment: string,
  timeout = 20_000,
): Promise<string> {
  await expect
    .poll(() => locationOf(page), {
      timeout,
      message: `expected the URL to contain ${fragment}`,
    })
    .toContain(fragment);
  return locationOf(page);
}

// ── Keyboard ──────────────────────────────────────────────────────────────

/** The `data-testid` of whatever currently holds focus, or null. */
export function focusedTestId(page: Page): Promise<string | null> {
  return page.evaluate(
    () => (document.activeElement as HTMLElement | null)?.dataset.testid ?? null,
  );
}

/**
 * Tab forward until `testid` holds focus.
 *
 * A bounded walk rather than a fixed press count: the assertion is "this
 * control is REACHABLE from the keyboard", and pinning the exact number of tab
 * stops would turn every nav or header change into a quiz failure. Throws with
 * the focus trail when the budget runs out, so a genuinely unreachable control
 * fails loudly.
 */
export async function tabUntilFocused(page: Page, testid: string, max = 60): Promise<void> {
  const trail: (string | null)[] = [];
  for (let i = 0; i < max; i++) {
    if ((await focusedTestId(page)) === testid) return;
    await page.keyboard.press("Tab");
    trail.push(await focusedTestId(page));
  }
  throw new Error(
    `Tab never reached [data-testid="${testid}"] within ${max} presses. ` +
      `Focus trail: ${JSON.stringify(trail)}`,
  );
}

// ── Database readbacks ────────────────────────────────────────────────────

/**
 * The attempt rows THIS journey created on a node.
 *
 * The rich seed also carries a completed baseline attempt on Recursion
 * (`rich-qa-cs-recursion-1`). Seeded ids are namespaced `rich-*` and the route
 * mints uuid4 ids, so the NOT LIKE filter isolates the app-written rows.
 */
export async function appAttempts(nodeId = NODE_ID) {
  // `status` is DERIVED by the route (`routes/quiz.py::_attempt_status`), not a
  // column — the storage-level truth is the two timestamps.
  return (await queryRaw(
    `SELECT id, score, total, difficulty, completed_at, abandoned_at
       FROM quiz_attempts
      WHERE concept_node_id = $1 AND id NOT LIKE 'rich-%'
      ORDER BY created_at`,
    [nodeId],
  )) as {
    id: string;
    score: number | null;
    total: number | null;
    difficulty: string;
    completed_at: string | null;
    abandoned_at: string | null;
  }[];
}

/** `graph_nodes.mastery_score` for one node, as a number. */
export async function masteryOf(nodeId = NODE_ID): Promise<number> {
  const rows = await queryRaw("SELECT mastery_score FROM graph_nodes WHERE id = $1", [nodeId]);
  expect(rows, `graph_nodes row for ${nodeId}`).toHaveLength(1);
  return Number(rows[0].mastery_score);
}
