/**
 * The behaviours the #537 quiz redesign added, driven end to end.
 *
 * `quiz.spec.ts` next door pins the four BACKEND contracts (mastery, failed
 * generation, resubmit, config mirroring). This file pins what the redesign is
 * actually FOR — the things the old screen either could not do or did wrongly:
 *
 *   resume                  a quiz you walked away from is offered back, at the
 *                           question you left it on (R-3) — and Discard closes
 *                           it server-side, on every device (G4).
 *   leave-and-return        the one door out saves the attempt and comes back
 *                           to where the quiz was launched from (R-10).
 *   ask-without-abandoning  the tutor opens OVER the question instead of
 *                           navigating to /learn and throwing the attempt away
 *                           (R-6) — the single worst behaviour of the old screen.
 *   missed review           the results screen can explain a wrong answer and
 *                           start a focused re-practice (R-5).
 *   entry points            each link shape arrives in the state it promised (§6).
 *   exits                   nothing lands on /learn; every way out is deliberate
 *                           (R-10).
 *   keyboard                the whole quiz is playable without a mouse (§5 B2).
 *   stated confidence       "How sure are you?" rides each answer to the stored
 *                           response and the mastery evidence, survives a
 *                           leave-and-resume, and a skip stores none
 *                           (learning-loop spec §13 A132) — with the loop on;
 *                           with it off the quiz asks none (#866 K46).
 *
 * ── THE GENERATION BUDGET (read before adding a test) ─────────────────────
 *
 * `POST /api/quiz/generate` is rate limited per user, in-process
 * (`services/quiz_config.py::QUIZ_GENERATE_RATE_LIMIT`, enforced at
 * routes/quiz.py via `services/request_limits.check_rate_limit`). The limiter
 * is a module-level dict, so the per-test TRUNCATE + re-seed does NOT reset it
 * and the whole lane — every spec, every worker — shares ONE window that only
 * a backend restart clears.
 *
 * Production allows 8 per 300s, which the combined quiz lane blew through in
 * its first full run: D3's specs sort before this one, so the last four tests
 * here 429'd with a failure that reads as "answer options never appeared".
 * `scripts/e2e-up.sh` and `e2e.yml` now export `QUIZ_GENERATE_RATE_LIMIT=1000`
 * for the E2E stacks (#537) — a function-mode generation is a scripted
 * constant that costs nothing — so the ceiling is no longer the binding
 * constraint. Keep real generations deliberate anyway: each one is a full
 * round trip, and a stubbed `page.route` response is seconds faster. That is
 * why the four exit destinations are still asserted from the runs that already
 * reach those screens rather than from four runs of their own:
 *
 *   Back to dashboard  → the leave-and-return journey (to the concept's card)
 *                        and the ask-without-abandoning journey
 *   Done → /quiz       → the keyboard journey (route) + the Done test (query)
 *   Cancel             → its own test (quiz home only, no generation)
 *
 * Fixture constants, the function-mode contract note and the shared gestures
 * live in `support/quiz.ts`.
 */
import type { Page } from "@playwright/test";
import { DISMISSED_KEY, STORAGE_KEY } from "@/lib/quiz/session";
import type { AttemptsPage } from "@/lib/quiz/types";
import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { USER_ACTIVE } from "./support/stack";
import {
  CONCEPT_NAME,
  CONFIDENCE_LEVELS,
  CORRECT_LABELS,
  COURSE_CODE_CS,
  COURSE_ID_CS,
  GENERATE_TIMEOUT,
  NODE_ID,
  QUIZ_LENGTH,
  STREAM_TIMEOUT,
  SUBMIT_TIMEOUT,
  answerAsYouGo,
  answerAtEnd,
  appAttempts,
  expectAskReply,
  expectAskedAnswerKeepsItsCredit,
  expectQuizAskSession,
  chooseAndSubmit,
  expectLocation,
  expectOnQuestion,
  expectPathname,
  expectResults,
  explanationOf,
  focusedTestId,
  locationContaining,
  openQuizHome,
  optionTextOf,
  preAckDisclaimer,
  startQuiz,
  stemOf,
  tabUntilFocused,
  wrongLabelFor,
} from "./support/quiz";

/** The whole scripted quiz, answered correctly, in `at-end` order. */
const ALL_CORRECT = CORRECT_LABELS.map((label, i) => ({ n: i + 1, label }));

/** Where a quiz from the graph's concept card says it came from (§6,
 *  ConceptCard's Quiz: the dashboard, with that concept's card open). */
const CARD_RETURN = `/dashboard?node=${NODE_ID}`;
const CARD_ENTRY =
  `/quiz?concept=${NODE_ID}&from=dashboard&return=${encodeURIComponent(CARD_RETURN)}`;
/** …and a dashboard-sourced one (§6, Dashboard.tsx's quiz CTAs). */
const DASHBOARD_ENTRY =
  `/quiz?concept=${NODE_ID}&from=dashboard&return=${encodeURIComponent("/dashboard")}`;

/** Mirrors `lib/quiz/session.ts`'s QUEUE_COUNT / QUEUE_MAX (R-4). */
const QUEUE_COUNT = 3;
const QUEUE_MAX = 5;

/** The `mastery_tier` values `graph_service.get_recommendations` proposes. */
const DUE_TIERS = ["struggling", "learning", "unexplored"];

/** The envelope `/api/quiz/generate` ships on a 502 (services/quiz_errors.py). */
const GENERATION_FAILED_BODY = JSON.stringify({
  error: {
    code: "QUIZ_GENERATION_FAILED",
    message: "Stubbed by the E2E lane's generation budget.",
    request_id: "e2e-stubbed-generation",
  },
  detail: "Stubbed by the E2E lane's generation budget.",
  request_id: "e2e-stubbed-generation",
});

type SeedNode = {
  id: string;
  concept_name: string;
  course_id: string | null;
  mastery_score: number;
  mastery_tier: string;
  times_studied: number;
};

/**
 * The ranking quiz home renders, derived from the database rather than
 * restated as a literal.
 *
 * This is the same rule `lib/quiz/proposals.ts` mirrors from
 * `graph_service.get_recommendations` (tier ∈ struggling/learning/unexplored,
 * `mastery_score` asc, id as the tie-break, primary prefers a concept actually
 * studied). Deriving it here means the arrival-state assertions below pin the
 * MIRROR against real data — if the client rule ever drifts from the backend's,
 * these counts stop agreeing.
 */
async function proposalsFromDb() {
  const rows = ((await queryRaw(
    `SELECT id, concept_name, course_id, mastery_score, mastery_tier, times_studied
       FROM graph_nodes
      WHERE user_id = $1`,
    [USER_ACTIVE],
  )) as Record<string, unknown>[]).map(r => ({
    id: String(r.id),
    concept_name: String(r.concept_name),
    course_id: r.course_id === null ? null : String(r.course_id),
    mastery_score: Number(r.mastery_score),
    mastery_tier: String(r.mastery_tier),
    times_studied: Number(r.times_studied ?? 0),
  })) as SeedNode[];

  const due = rows
    .filter(n => DUE_TIERS.includes(n.mastery_tier))
    .sort((a, b) => a.mastery_score - b.mastery_score || a.id.localeCompare(b.id));

  return {
    due,
    count: due.length,
    courseCount: new Set(due.map(n => n.course_id).filter(Boolean)).size,
    primary: due.find(n => n.times_studied > 0) ?? due[0],
    inCourse: (courseId: string) => due.filter(n => n.course_id === courseId),
  };
}

/** The rich seed's second course of the term (db/seed_local_rich.py COURSE_MATH). */
const COURSE_ID_MATH = "rich-course-math210";

/** "1 concept" / "2 concepts" — the quiz home's own count copy (homeView.ts). */
function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** The student's FSRS reviews that are due now — what the learner model's
 *  plan proposes as `due` (learning/learner_next.py: `fsrs_due_at <= now`). */
async function dueReviewsFromDb() {
  const rows = (await queryRaw(
    `SELECT ls.node_id, g.course_id
       FROM learner_state ls JOIN graph_nodes g ON g.id = ls.node_id
      WHERE ls.user_id = $1 AND ls.fsrs_due_at <= now()`,
    [USER_ACTIVE],
  )) as { node_id: string; course_id: string | null }[];
  return { count: rows.length, courseCount: new Set(rows.map(r => r.course_id).filter(Boolean)).size };
}

// ── 1. Resume ──────────────────────────────────────────────────────────────

test("resume: an unfinished quiz is offered back at the question it was left on, and Discard abandons it", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await preAckDisclaimer(page);
  await openQuizHome(page, `/quiz?concept=${NODE_ID}`);
  await startQuiz(page);

  // One answer in — recorded server-side as it happens (R-2), which is what
  // makes the strip's count come off the attempt rather than off localStorage.
  await answerAtEnd(page, [ALL_CORRECT[0]]);
  await expectOnQuestion(page, 2);

  // Walk away and come back to quiz home.
  await openQuizHome(page, "/quiz");
  const strip = page.getByTestId("quiz-resume-strip");
  await expect(strip).toBeVisible({ timeout: SUBMIT_TIMEOUT });
  await expect(strip).toContainText(
    `You left a quiz on ${CONCEPT_NAME} — 1 of ${QUIZ_LENGTH} answered`,
  );

  await page.getByTestId("quiz-resume").click();
  // Back on the FIRST UNANSWERED item, not at the start.
  await expectOnQuestion(page, 2);

  // The rail agrees: three questions, and "here" is the second one.
  // `ProgressDots` gives the dots no testids (they are a picture of the aria
  // label); its class names are the primitive's public API, contract §3.
  // Question one's ANSWERED state is deliberately not asserted here — the
  // dedicated resume test below owns that expectation.
  const rail = page.getByTestId("quiz-progress");
  await expect(rail).toHaveAttribute("aria-label", `Question 2 of ${QUIZ_LENGTH}`);
  const dots = rail.locator(".progress-dots__dot");
  await expect(dots).toHaveCount(QUIZ_LENGTH);
  await expect(dots.nth(1)).toHaveClass(/progress-dots__dot--current/);
  await expect(dots.nth(2)).toHaveClass(/progress-dots__dot--todo/);

  // ── Discard, which CLOSES the attempt server-side (G4) ────────────────────
  //
  // What proves the difference from the localStorage flag it replaced is a
  // visit with this browser's two quiz keys wiped: no dismissed entry to skip
  // and no stored session to resume from, so the strip's only remaining input
  // is `GET /attempts`. That is the other-device path.
  //
  // The POSITIVE CONTROL comes first, deliberately. "The strip is absent" is a
  // vacuous assertion on its own — a slow load, a renamed testid or a broken
  // home screen all satisfy it. Showing that the very same visit DOES offer
  // the attempt while the row is still open is what gives its absence
  // afterwards any meaning.
  await openQuizHome(page, "/quiz");
  await expect(strip).toBeVisible({ timeout: SUBMIT_TIMEOUT });

  const [{ id: attemptId }] = await appAttempts();
  expect(statusOf(await otherDeviceVisit(page), attemptId)).toBe("in_progress");
  await expect(strip).toBeVisible({ timeout: SUBMIT_TIMEOUT });

  // The DB read is synchronized to the abandon POST, not to the click: the
  // strip vanishes optimistically (`useQuizHome::discard` hides it locally
  // before the call resolves), so reading the row off the click would race
  // the write it is checking for.
  const abandoned = page.waitForResponse(
    r => r.request().method() === "POST" && /\/api\/quiz\/attempts\/[^/]+\/abandon$/.test(r.url()),
    { timeout: SUBMIT_TIMEOUT },
  );
  await page.getByTestId("quiz-resume-discard").click();
  // `toHaveCount(0)` alone would also be satisfied by a home screen that had
  // gone to skeletons, so the proposal card is what says the strip is gone
  // FROM A RENDERED SCREEN. Same generous budget as every sibling wait here:
  // the default 5s is not a deliberate deadline, just the one that happens to
  // be there.
  await expect(strip).toHaveCount(0);
  await expect(page.getByTestId("quiz-proposal")).toBeVisible({ timeout: SUBMIT_TIMEOUT });
  expect((await abandoned).status()).toBe(200);

  const attempts = await appAttempts();
  expect(attempts).toHaveLength(1);
  // Closed, not scored: a discard pays out no mastery and no XP.
  expect(attempts[0].completed_at).toBeNull();
  expect(attempts[0].abandoned_at).not.toBeNull();

  // The SERVER'S OWN WORD is what this journey exists to pin, and it is
  // asserted on the listing payload rather than on the rendered strip.
  // `discoverResumable` reaches the strip through a further `GET
  // /attempts/{id}` round trip, so in the regressed case (listing still
  // `in_progress`) the strip is merely LATE, not absent, and a count check
  // taken here would pass roughly half the time. The status assertion has no
  // such window.
  expect(statusOf(await otherDeviceVisit(page), attemptId)).toBe("abandoned");
  // Corroboration only, and retrying (`toHaveCount` polls to its timeout): a
  // strip that appeared late anyway would mean the client is offering a row
  // the server calls abandoned.
  await expect(strip).toHaveCount(0);
});

/** The status the SERVER reports for one attempt on a listing page. */
function statusOf(listing: AttemptsPage, attemptId: string): string | undefined {
  return listing.attempts.find(a => a.quiz_id === attemptId)?.status;
}

/**
 * Reload quiz home as if this were a machine that had never seen the attempt:
 * both quiz localStorage keys gone, so only `GET /attempts` can put anything on
 * the resume strip. Returns that listing's payload — the deterministic thing to
 * assert on, since every rendered consequence of it is a round trip further on.
 *
 * The keys, the payload type and the navigation all come from the app
 * (`@/lib/quiz/session`, `@/lib/quiz/types`, `support/quiz::openQuizHome`;
 * precedent for the `@/lib` imports: quiz-errors.spec.ts). Hardcoded literals
 * left this leg free to go VACUOUS on a rename — a renamed storage key clears
 * nothing, this browser keeps its local record, and the strip's absence
 * afterwards stops meaning anything.
 */
async function otherDeviceVisit(page: Page): Promise<AttemptsPage> {
  await page.evaluate(
    ([dismissedKey, sessionKey]) => {
      window.localStorage.removeItem(dismissedKey);
      window.localStorage.removeItem(sessionKey);
    },
    [DISMISSED_KEY, STORAGE_KEY],
  );
  const listing = page.waitForResponse(
    r => r.request().method() === "GET" && r.url().includes("/api/quiz/attempts?"),
    { timeout: SUBMIT_TIMEOUT },
  );
  await openQuizHome(page);
  return (await (await listing).json()) as AttemptsPage;
}

/**
 * REGRESSION GUARD — a resumed quiz used to forget everything the server does
 * not store. Fixed by `c3580e95` (#537 A2); this rode in as `test.fixme` and
 * is now live. The diagnosis is kept because it is what the test is watching.
 *
 * R-3 makes localStorage the only home for the half of a session the backend
 * has never heard of: the verdicts (the resume payload carries `is_correct`
 * but no `correct_index` and no explanation), the scope and queue, and the
 * ORIGIN. `machine.ts::resumeFrom` reads all of it off the stored record.
 *
 * The record used to be gone by the time Resume was pressed. Mounting quiz
 * home starts a fresh `home`-phase session, and `useQuizSession`'s config
 * effect applies `SET_CONFIG` as soon as `GET /api/quiz/config` resolves;
 * `apply` persists every accepted event, and `session.ts::persistSession`
 * CLEARED storage for any phase outside the live set — `home` included. So the
 * first thing quiz home did was delete the resume record it was about to
 * offer. `persistSession` now saves or does nothing; only SUBMITTED and EXIT
 * clear (§4).
 *
 * What never broke (and is asserted green above) is everything the server
 * knows: the attempt is found through `GET /api/quiz/attempts`, the strip
 * counts the recorded responses, and Resume lands on the first unanswered
 * question. What was lost is invisible until you look for it — which is what
 * this test does, on the two symptoms that are actually observable:
 *
 *   1. the rail shows question one as unanswered (no verdict came back);
 *   2. the origin falls back to the URL, so a quiz launched from the
 *      dashboard exits to the nav fallback instead.
 *
 * Symptom 2 is MASKED on a quiz from the concept card, because the nav
 * fallback (`exits.ts::returnToSource` → `/dashboard?node=<conceptId>`)
 * happens to produce the same label and the same destination the card entry
 * would have. A plain dashboard entry (return `/dashboard`) is the case that
 * tells them apart, which is why this test uses one.
 */
test(
  "#537: a resumed quiz restores the verdicts and the origin it was left with",
  async ({ page }) => {
    test.setTimeout(180_000);
    await preAckDisclaimer(page);
    await openQuizHome(page, DASHBOARD_ENTRY);
    await startQuiz(page);
    await answerAtEnd(page, [ALL_CORRECT[0]]);
    await expectOnQuestion(page, 2);

    await openQuizHome(page, "/quiz");
    await page.getByTestId("quiz-resume").click();
    await expectOnQuestion(page, 2);

    // 1. The verdict for question one came back with the session, so the rail
    //    can say it is answered.
    const dots = page.getByTestId("quiz-progress").locator(".progress-dots__dot");
    await expect(dots.nth(0)).toHaveClass(/progress-dots__dot--done/);

    // 2. …and so did the origin.
    await answerAtEnd(page, ALL_CORRECT.slice(1));
    await expectResults(page);
    const back = page.getByTestId("quiz-back-to-source");
    await expect(back).toHaveText("Back to dashboard");
    await back.click();
    await expectLocation(page, "/dashboard");
  },
);

// ── 2. Leave and return ────────────────────────────────────────────────────

test("leave-and-return: leaving saves the attempt, lands on the entry source, and the quiz can be finished from there", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await preAckDisclaimer(page);

  await openQuizHome(page, CARD_ENTRY);
  await startQuiz(page);
  await answerAtEnd(page, [ALL_CORRECT[0]]);
  await expectOnQuestion(page, 2);

  // The ONE door out of a live attempt.
  await page.getByTestId("quiz-leave").click();
  const dialog = page.getByTestId("quiz-leave-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    "Your answers so far are saved. You can pick it up again from Quiz home.",
  );
  await page.getByTestId("quiz-leave-confirm").click();

  // Back where the link came from — the concept's card, open (§6/C1).
  await expectLocation(page, CARD_RETURN);
  const card = page.getByTestId("stage-concept-card");
  await expect(card.getByTestId("tree-node-action-quiz")).toBeVisible({
    timeout: SUBMIT_TIMEOUT,
  });
  await expect(card.getByRole("heading", { name: CONCEPT_NAME })).toBeVisible();

  // Return through quiz home (arriving as plain nav) and pick it back up.
  await openQuizHome(page, "/quiz");
  await page.getByTestId("quiz-resume").click();
  await expectOnQuestion(page, 2);
  await answerAtEnd(page, ALL_CORRECT.slice(1));
  await expectResults(page);

  // This run also carries the "Back to dashboard" EXIT (R-10) to the concept
  // that was quizzed. NOTE it does not prove the card ORIGIN survived the
  // round trip — the nav fallback produces the identical label and
  // destination. The dashboard-entry resume test above owns that distinction.
  const backToSource = page.getByTestId("quiz-back-to-source");
  await expect(backToSource).toHaveText("Back to dashboard");
  await backToSource.click();
  await expectLocation(page, CARD_RETURN);

  const attempts = await appAttempts();
  expect(attempts).toHaveLength(1);
  expect(attempts[0].completed_at).not.toBeNull();
  expect(Number(attempts[0].total)).toBe(QUIZ_LENGTH);
});

// ── 3. Ask about this, without abandoning the attempt ──────────────────────

test("ask-without-abandoning: the tutor opens over the question, streams, closes, and the quiz finishes intact", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await preAckDisclaimer(page);
  // Entered from the dashboard, so this run also carries the "Back to
  // dashboard" exit at the end (R-10).
  await openQuizHome(page, DASHBOARD_ENTRY);

  // "Ask about this" needs a verdict, so this runs in as-you-go — chosen the
  // way a student would, through the Adjust dialog, which starts in one press.
  await page.getByTestId("quiz-adjust").click();
  const adjust = page.getByTestId("quiz-adjust-dialog");
  await expect(adjust).toBeVisible();
  await page.getByTestId("quiz-seg-feedback-as-you-go").click();
  await expect(adjust).toContainText(
    "After each answer you'll see whether it was right and which answer was correct, before moving on.",
  );
  await page.getByTestId("quiz-adjust-start").click();
  await expect(page.getByTestId("quiz-answer-options")).toBeVisible({
    timeout: GENERATE_TIMEOUT,
  });
  await expectOnQuestion(page, 1);

  // Get it wrong on purpose.
  const chosen = wrongLabelFor(1);
  const correct = CORRECT_LABELS[0];
  await chooseAndSubmit(page, chosen);
  const verdict = page.getByTestId("quiz-review-verdict");
  await expect(verdict).toContainText(`Not quite — the answer is ${correct}.`, {
    timeout: SUBMIT_TIMEOUT,
  });
  await expect(verdict).toContainText(explanationOf(1, correct));

  await page.getByTestId("quiz-ask").click();
  const sheet = page.getByTestId("quiz-ask-panel");
  await expect(sheet).toBeVisible();

  // The seed IS the contract with the tutor (R-6): the stem, both answers and
  // the explanation, composed on screen and sent as the first message.
  const seed = page.getByTestId("quiz-ask-seed");
  await expect(seed).toContainText(stemOf(1));
  await expect(seed).toContainText(`You chose ${chosen} ·`);
  await expect(seed).toContainText(optionTextOf(1, chosen));
  await expect(seed).toContainText(`The answer is ${correct} ·`);
  await expect(seed).toContainText(optionTextOf(1, correct));
  await expect(seed).toContainText(explanationOf(1, correct));

  // The streamed reply, byte-for-byte the function-mode constant: the loop
  // opener's turn.
  await expectAskReply(sheet, STREAM_TIMEOUT);
  // Spec §13 A99: a quiz-ask session (help recorded; teach, no probe).
  const askedHash = await expectQuizAskSession(USER_ACTIVE);

  await page.getByTestId("quiz-ask-panel-close").click();
  await expect(sheet).toHaveCount(0);

  // THE POINT: the question is exactly as it was left — same item, same
  // choice, same verdict. The old screen navigated away and lost all of it.
  await expectOnQuestion(page, 1);
  await expect(verdict).toContainText(`Not quite — the answer is ${correct}.`);
  await expect(page.getByTestId(`quiz-answer-option-${chosen}`)).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // …and the attempt finishes normally from there.
  await page.getByTestId("quiz-next").click();
  await answerAsYouGo(page, 2, CORRECT_LABELS[1], "Correct");
  await answerAsYouGo(page, 3, CORRECT_LABELS[2], "Correct");
  await expectResults(page);
  await expect(page.getByTestId("quiz-results-score")).toHaveText(
    `${QUIZ_LENGTH - 1} of ${QUIZ_LENGTH} correct`,
    { timeout: SUBMIT_TIMEOUT },
  );

  const attempts = await appAttempts();
  expect(attempts).toHaveLength(1);
  expect(attempts[0].completed_at).not.toBeNull();
  expect(Number(attempts[0].score)).toBe(QUIZ_LENGTH - 1);
  // …and the asked question's evidence keeps its credit: the Ask came after the answer was locked (A99, #866 K20).
  await expectAskedAnswerKeepsItsCredit(NODE_ID, askedHash);

  // The dashboard exit (R-10): a quiz reached from the dashboard says so, and
  // goes back there rather than to the nav fallback — or, as before #537, to /learn.
  const back = page.getByTestId("quiz-back-to-source");
  await expect(back).toHaveText("Back to dashboard");
  await back.click();
  await expectLocation(page, "/dashboard");
});

// ── 4. The missed-question review ──────────────────────────────────────────

test("missed review: the results screen explains the wrong answer and asks for a focused re-practice", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await preAckDisclaimer(page);
  await openQuizHome(page, `/quiz?concept=${NODE_ID}`);
  await startQuiz(page);

  const chosen = wrongLabelFor(1);
  const correct = CORRECT_LABELS[0];
  const submitResponse = page.waitForResponse(
    r => r.url().includes("/api/quiz/submit") && r.request().method() === "POST",
  );
  await answerAtEnd(page, [
    { n: 1, label: chosen },
    ALL_CORRECT[1],
    ALL_CORRECT[2],
  ]);
  await expectResults(page);
  await expect(page.getByTestId("quiz-results-score")).toHaveText(
    `${QUIZ_LENGTH - 1} of ${QUIZ_LENGTH} correct`,
    { timeout: SUBMIT_TIMEOUT },
  );
  // Not a clean sweep, so no "nothing to review" line.
  await expect(page.getByTestId("quiz-results-perfect")).toHaveCount(0);

  // The row's testid suffix is `SubmitResult.results[].question_id`, which only
  // the wire knows — read it off the response rather than guessing, which also
  // pins `MissedList.buildMissedItems`' string/number join.
  const scored = (await (await submitResponse).json()) as {
    results: { question_id: string; correct: boolean }[];
  };
  const missedIds = scored.results.filter(r => !r.correct).map(r => String(r.question_id));
  expect(missedIds).toHaveLength(1);
  const questionId = missedIds[0];

  const list = page.getByTestId("quiz-missed-list");
  await expect(list).toContainText("One to look at");
  const item = page.getByTestId(`quiz-missed-${questionId}`);
  await expect(item).toContainText(stemOf(1));
  await expect(item).toContainText(`You chose ${chosen} · the answer is ${correct}`);

  // The explanation is a disclosure — present in the DOM (so `aria-controls`
  // never dangles) but hidden until asked for.
  const explain = page.getByTestId(`quiz-missed-explain-${questionId}`);
  const explanation = item.locator(`#quiz-missed-explanation-${questionId}`);
  await expect(explain).toHaveText("Show explanation");
  await expect(explain).toHaveAttribute("aria-expanded", "false");
  await expect(explanation).toBeHidden();
  await explain.click();
  await expect(explain).toHaveText("Hide explanation");
  await expect(explain).toHaveAttribute("aria-expanded", "true");
  await expect(explanation).toHaveText(explanationOf(1, correct));
  await explain.click();
  await expect(explanation).toBeHidden();

  // The same tutor sheet the question screen opens, seeded from this row.
  await page.getByTestId(`quiz-missed-ask-${questionId}`).click();
  const sheet = page.getByTestId("quiz-ask-panel");
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId("quiz-ask-seed")).toContainText(stemOf(1));
  await expect(page.getByTestId("quiz-ask-seed")).toContainText(`You chose ${chosen} ·`);
  await page.getByTestId("quiz-ask-panel-close").click();
  await expect(sheet).toHaveCount(0);

  // R-5 / G5: "practice the one you missed" is a NEW attempt on the same
  // concept, one question, same difficulty — and it NAMES the attempt just
  // finished, so the backend re-serves the item that was actually missed
  // rather than writing a new one (#537 G5). What the client asks for is the
  // whole of the contract here; that the server honours it is the journey
  // below, which lets the route answer for real.
  //
  // The request is stubbed rather than served: the assertion is on the request
  // the client makes, which is where R-5 actually lives, and the stubbed 502
  // then exercises the mapped-copy path on the way out. (The E2E stacks raise
  // the generate limiter — see the header — so this is hermeticity, not budget.)
  const [sourceAttempt] = await appAttempts();
  await page.route("**/api/quiz/generate", route =>
    route.fulfill({
      status: 502,
      contentType: "application/json",
      body: GENERATION_FAILED_BODY,
    }),
  );
  const generateRequest = page.waitForRequest(
    r => r.url().includes("/api/quiz/generate") && r.method() === "POST",
  );
  const practise = page.getByTestId("quiz-practise-missed");
  await expect(practise).toHaveText("Practise the one you missed");
  await practise.click();
  const body = (await generateRequest).postDataJSON() as {
    concept_node_id: string;
    num_questions: number;
    difficulty: string;
    source_attempt_id?: string;
  };
  expect(body.concept_node_id).toBe(NODE_ID);
  expect(body.num_questions).toBe(1);
  expect(body.difficulty).toBe("medium");
  expect(body.source_attempt_id).toBe(sourceAttempt.id);
  // #546 deleted include_answer_key from the route: the server never returns a
  // key, so there is nothing to ask for and the client must not send it.
  expect(body).not.toHaveProperty("include_answer_key");
  // Hashes are internal — the client never sees one, so it must never send one.
  expect(body).not.toHaveProperty("missed_question_hashes");

  await expect(page.getByTestId("quiz-error")).toBeVisible({ timeout: GENERATE_TIMEOUT });
  await expect(page.getByTestId("quiz-error")).toContainText(
    "We couldn't put a quiz together for this concept right now. Try again in a moment.",
  );
  // The stub really did stand in for the route: no second attempt row exists.
  expect(await appAttempts()).toHaveLength(1);
});

test("missed review: the re-practice serves the SAME question back and says so (G5)", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await preAckDisclaimer(page);
  await openQuizHome(page, `/quiz?concept=${NODE_ID}`);
  await startQuiz(page);

  // Miss question 2 and nothing else, so the item that comes back is
  // identifiable by its stem rather than by being the only question there is.
  await answerAtEnd(page, [
    ALL_CORRECT[0],
    { n: 2, label: wrongLabelFor(2) },
    ALL_CORRECT[2],
  ]);
  await expectResults(page);
  await expect(page.getByTestId("quiz-results-score")).toHaveText(
    `${QUIZ_LENGTH - 1} of ${QUIZ_LENGTH} correct`,
    { timeout: SUBMIT_TIMEOUT },
  );

  // Served for real this time: G5 makes no model call for a recovered item, so
  // this costs a round trip and no generation at all.
  await page.getByTestId("quiz-practise-missed").click();
  await expect(page.getByTestId("quiz-answer-options")).toBeVisible({
    timeout: GENERATE_TIMEOUT,
  });
  // THE assertion: the practice quiz is question 2 again — the one that was
  // missed — not a freshly written question, and not question 1.
  await expectOnQuestion(page, 2);
  await expect(page.getByTestId("quiz-panel")).not.toContainText(stemOf(1));

  await chooseAndSubmit(page, CORRECT_LABELS[1]);
  await expectResults(page);
  await expect(page.getByTestId("quiz-results-score")).toHaveText("1 of 1 correct", {
    timeout: SUBMIT_TIMEOUT,
  });
  // And the copy tells the truth about what it just did.
  await expect(page.getByTestId("quiz-results")).toContainText("The ones you missed, again");
  // #866 K40: question 2 already counted toward the mastery in the first quiz
  // (a question counts once a day, spec §13 A100), so this round moved nothing,
  // and the results say that rather than "grew". Since the loop flags went
  // (046208b13) the learner model's block is always on the results, and it is
  // what says so; K40's own note stands down rather than say it twice
  // (QuizResults.tsx::unchangedNote).
  const learning = page.getByTestId("quiz-results-learning");
  await expect(learning.getByTestId("quiz-results-no-change")).toHaveText(
    "No skill meter moved this time. Each question counts toward your meters once a day, and only if it passed its checks.",
  );
  await expect(learning.getByTestId("quiz-results-change")).toHaveCount(0);
  await expect(page.getByTestId("quiz-results-unchanged")).toHaveCount(0);
  await expect(page.getByTestId("quiz-results-graph")).toHaveAttribute("aria-label", /node stayed at \d+% mastery$/);

  // Two real attempts: the practice run is a first-class attempt of its own,
  // scored and stored, not a replay of the first.
  const attempts = await appAttempts();
  expect(attempts).toHaveLength(2);
  expect(Number(attempts[1].total)).toBe(1);
  expect(attempts[1].completed_at).not.toBeNull();
});

// ── 5. Entry points ────────────────────────────────────────────────────────

test("entry points: each link shape arrives in the state it promised", async ({ page }) => {
  test.setTimeout(180_000);
  const ranking = await proposalsFromDb();
  expect(ranking.count, "the rich seed has concepts worth proposing").toBeGreaterThan(0);

  await preAckDisclaimer(page);

  // (a) The graph's concept card — driven through the real page and the real
  //     link, so the card's Quiz href is under test too (§6).
  await page.goto(`/dashboard?node=${NODE_ID}`);
  await page.getByTestId("stage-concept-card").getByTestId("tree-node-action-quiz").click();
  const arrived = new URLSearchParams(
    (await locationContaining(page, `concept=${NODE_ID}`)).split("?")[1] ?? "",
  );
  expect(arrived.get("from")).toBe("dashboard");
  expect(arrived.get("return")).toBe(CARD_RETURN);
  let proposal = page.getByTestId("quiz-proposal");
  await expect(proposal).toBeVisible({ timeout: SUBMIT_TIMEOUT });
  await expect(proposal).toContainText(CONCEPT_NAME);

  // (b) A tree link (an old one: the page is gone, #950) still names its
  //     origin on a deep-linked concept.
  await openQuizHome(page, `/quiz?concept=${NODE_ID}&from=tree`);
  await expect(page.getByTestId("quiz-proposal")).toContainText("From your tree");

  // (c) A course — practise it, as a queue (R-4).
  const csDue = ranking.inCourse(COURSE_ID_CS);
  expect(csDue.length, "CS101 has concepts due").toBeGreaterThan(0);
  await openQuizHome(page, `/quiz?course=${COURSE_ID_CS}&from=dashboard`);
  proposal = page.getByTestId("quiz-proposal");
  await expect(proposal).toContainText(`Practice ${COURSE_CODE_CS}`);
  const queued = Math.min(csDue.length, QUEUE_MAX);
  await expect(proposal).toContainText(`${queued} ${queued === 1 ? "concept" : "concepts"} to practice`);
  await expect(proposal).toContainText(`${QUEUE_COUNT} questions each`);

  // (e) A note.
  await openQuizHome(page, `/quiz?concept=${NODE_ID}&from=notes&note=rich-note-cs-1`);
  proposal = page.getByTestId("quiz-proposal");
  await expect(proposal).toContainText(CONCEPT_NAME);
  await expect(proposal).toContainText("From your note");

  // (f) Plain nav — no target, so the ranked primary is the offer. Since the
  //     loop flags went (046208b13) the ranking is the learner model's plan
  //     (`GET /api/quiz/plan`, lib/quiz/proposals.ts::rankFromPlan: its first
  //     concept that is one of the student's nodes), no longer the mastery-tier
  //     rule `proposalsFromDb` mirrors. Since #849 the card has no "Ready for
  //     you" eyebrow: the suggestion is the card without "← Back to the
  //     suggestion", which only a pick shows.
  const planResponse = await page.request.get(`/api/quiz/plan?user_id=${USER_ACTIVE}`);
  expect(planResponse.ok()).toBe(true);
  const nodeIds = new Set((await queryRaw(
    "SELECT id FROM graph_nodes WHERE user_id = $1",
    [USER_ACTIVE],
  ) as { id: string }[]).map(r => r.id));
  const planned = ((await planResponse.json()) as { concepts: { node_id: string; concept_name: string }[] })
    .concepts.find(c => nodeIds.has(c.node_id));
  expect(planned, "the plan proposes one of the student's concepts").toBeTruthy();
  await openQuizHome(page, "/quiz");
  await expect(page.getByTestId("quiz-proposal")).toContainText(planned!.concept_name);
  await expect(page.getByTestId("quiz-pick-reset")).toHaveCount(0);

  // (d) Existing dashboard-origin due-review links remain supported. Since the
  //     loop flags went (046208b13) the learner model plans every quiz home,
  //     and "due" is an FSRS review (lib/learningCopy.ts), not a mastery tier:
  //     the rich seed's student has none, so a concept in each of two of the
  //     term's courses is made due here. Last, because a due review leads the
  //     plan and would move (f)'s suggestion.
  const dueSeed = [COURSE_ID_CS, COURSE_ID_MATH]
    .map(course => ranking.due.find(n => n.course_id === course))
    .filter((n): n is SeedNode => Boolean(n));
  expect(dueSeed.length, "a concept to make due in CS101 and in MATH210").toBe(2);
  for (const [i, node] of dueSeed.entries()) {
    // p_known = the node's own mastery: the learn_loop oracle's mirror holds.
    await queryRaw(
      `INSERT INTO learner_state (user_id, node_id, p_known, fsrs_d, fsrs_s, fsrs_last_review_at, fsrs_due_at)
       SELECT $1, id, mastery_score, 5, 10, now() - interval '12 days', now() - make_interval(days => $3::int)
         FROM graph_nodes WHERE id = $2
       ON CONFLICT (user_id, node_id) DO UPDATE
         SET fsrs_d = 5, fsrs_s = 10, fsrs_last_review_at = EXCLUDED.fsrs_last_review_at,
             fsrs_due_at = EXCLUDED.fsrs_due_at`,
      [USER_ACTIVE, node.id, i + 1],
    );
  }
  const due = await dueReviewsFromDb();
  await openQuizHome(page, "/quiz?scope=due&from=dashboard");
  proposal = page.getByTestId("quiz-proposal");
  await expect(proposal).toContainText("Review everything due");
  await expect(proposal).toContainText(
    `${plural(due.count, "concept")} across ${plural(due.courseCount, "course")}, ` +
      `starting with the ${Math.min(due.count, QUEUE_MAX)} most overdue`,
  );
});

// ── 6. Exits ───────────────────────────────────────────────────────────────
//
// The three destinations ride on the runs that already reach them (one
// journey per destination keeps the lane short): "Back to dashboard" on
// leave-and-return and ask-without-abandoning, and "Done → /quiz" on the
// keyboard pass. Quiz home itself has no Cancel since #849 (it duplicated the
// sidebar), so leaving a quiz you never started is the sidebar's job, whatever
// the entry source.

test("exits: quiz home has no Cancel of its own; the sidebar leaves it", async ({ page }) => {
  test.setTimeout(120_000);
  await preAckDisclaimer(page);

  await openQuizHome(page, CARD_ENTRY);
  await expect(page.getByTestId("quiz-proposal")).toBeVisible({ timeout: SUBMIT_TIMEOUT });
  await expect(page.getByTestId("quiz-cancel")).toHaveCount(0);

  await openQuizHome(page, "/quiz");
  await expect(page.getByTestId("quiz-proposal")).toBeVisible({ timeout: SUBMIT_TIMEOUT });
  await expect(page.getByTestId("quiz-cancel")).toHaveCount(0);
  await page.getByTestId("nav-link-dashboard").click();
  await expectLocation(page, "/dashboard");
});

// ── 7. Keyboard only ───────────────────────────────────────────────────────

test("keyboard: the whole quiz is playable without a mouse", async ({ page }) => {
  test.setTimeout(180_000);
  await preAckDisclaimer(page);
  await openQuizHome(page, `/quiz?concept=${NODE_ID}`);

  // Start is reachable by Tab and activates on Enter.
  await tabUntilFocused(page, "quiz-start");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("quiz-answer-options")).toBeVisible({
    timeout: GENERATE_TIMEOUT,
  });
  await expectOnQuestion(page, 1);
  // The question screen takes focus itself, which is what makes the shortcuts
  // audible before the student has clicked anything.
  await expect.poll(() => focusedTestId(page), { timeout: SUBMIT_TIMEOUT }).toBe("quiz-panel");

  // Escape is the leave door, and "Keep going" is the focused default.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("quiz-leave-dialog")).toBeVisible();
  await expect
    .poll(() => focusedTestId(page), { timeout: SUBMIT_TIMEOUT })
    .toBe("quiz-leave-cancel");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("quiz-leave-dialog")).toHaveCount(0);
  // …and it hands the keyboard back to the quiz.
  await expect.poll(() => focusedTestId(page), { timeout: SUBMIT_TIMEOUT }).toBe("quiz-panel");

  // 1–6 choose, Enter submits. The correct labels B, C, A are options 2, 3, 1.
  const digits = ["2", "3", "1"];
  for (let i = 0; i < QUIZ_LENGTH; i++) {
    await expectOnQuestion(page, i + 1);
    await page.keyboard.press(digits[i]);
    await expect(page.getByTestId(`quiz-answer-option-${CORRECT_LABELS[i]}`)).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await page.keyboard.press("Enter");
  }

  // at-end mode, so the last Enter scores the attempt outright.
  await expectResults(page);
  await expect(page.getByTestId("quiz-results-score")).toHaveText(
    `${QUIZ_LENGTH} of ${QUIZ_LENGTH} correct`,
    { timeout: SUBMIT_TIMEOUT },
  );

  // This run also carries the "Done" exit (R-10): back to quiz home, with no
  // stale results underneath. The ROUTE is asserted here; that the deep link's
  // query is dropped with it is a separate claim, owned by the test below.
  await tabUntilFocused(page, "quiz-done");
  await page.keyboard.press("Enter");
  await expectPathname(page, "/quiz");
  await expect(page.getByTestId("quiz-home")).toBeVisible();
  await expect(page.getByTestId("quiz-results")).toHaveCount(0);
});

/**
 * REGRESSION GUARD — "Done" used to leave the deep link behind. It took three
 * attempts, and each one failed HERE, on this lane, in a different way; the two
 * assertions below are one per failure mode, which is why both are kept.
 *
 * R-10 is "Done → `/quiz`".
 *
 *  1. `router.push("/quiz")` — no movement. `/quiz?concept=<id>` → `/quiz` is
 *     route-tree-identical (only client-side search params differ), which App
 *     Router resolves to a no-op and never commits.
 *  2. `router.replace(...)` (`c3580e95`) — no movement either, same reason.
 *  3. `window.history.replaceState(window.history.state, …)` (`4a80da2d`) —
 *     URL clean, CARD still pinned to the finished concept. Next patches the
 *     History API and bails out of its own hook on its own state:
 *
 *         if (data?.__NA || data?._N) return originalReplaceState(data, _, url)
 *
 *     (`next/dist/client/components/app-router.js`, 16.2.9 — the guard that
 *     stops Next's internal navigations looping.) `window.history.state` is the
 *     state Next itself wrote, `__NA: true` and all, so the address bar moved
 *     while `applyUrlFromHistoryPushReplace(url)` never ran and
 *     `useSearchParams()` kept returning `?concept=`. `QuizScreen:49-50` derives
 *     `entry` from `searchParams.toString()`, so the card stayed on the concept
 *     just finished.
 *  4. `window.history.replaceState(null, …)` (`4048a793`) — green, both halves.
 *     `copyNextJsInternalHistoryState` copies `__NA` and
 *     `__PRIVATE_NEXTJS_INTERNALS_TREE` off the current entry itself, so passing
 *     null preserves exactly what passing the live state was trying to preserve
 *     by hand — and the router sync runs.
 *
 * So: assert the URL (fails for #1-#2) AND the card (fails for #3). A future
 * regression in either half is then named rather than guessed at.
 *
 * ON COMPARING THE CARD TO THE DATABASE — two assertions were tried here and
 * both were unsound, so they are written down rather than repeated. A 3/3 run
 * moves the quizzed concept's mastery AND its `times_studied`, and the ranking
 * rule on both sides (`proposals.ts::primaryOf`, this file's `proposalsFromDb`)
 * is "weakest STUDIED concept, else weakest overall". So:
 *
 *   - reading the ranking BEFORE the quiz compares the screen against a
 *     snapshot the quiz has since invalidated;
 *   - "the card is not the concept just finished" is false by design — once
 *     the student studies it, that concept legitimately becomes the primary;
 *   - reading the ranking after the quiz but WITHOUT a reload compares fresh
 *     DB rows against a screen still rendering the graph copy it fetched at
 *     mount, before the quiz.
 *
 * The reload settles all three: it remounts, so both sides rank the same rows.
 */
test("#537: Done drops the deep link and returns a clean quiz home", async ({ page }) => {
  test.setTimeout(180_000);
  await preAckDisclaimer(page);
  await openQuizHome(page, `/quiz?concept=${NODE_ID}`);
  await startQuiz(page);
  await answerAtEnd(page, ALL_CORRECT);
  await expectResults(page);

  await page.getByTestId("quiz-done").click();
  await expectLocation(page, "/quiz");
  await expect(page.getByTestId("quiz-home")).toBeVisible();
  await expect(page.getByTestId("quiz-results")).toHaveCount(0);

  // Then RELOAD, which is the harm the deep link actually did: home used to
  // come back on the finished concept because the query was still in the URL.
  // It is also the only honest place to compare the card against the database —
  // a reload remounts, so home re-fetches the graph and both sides then rank
  // the SAME rows. (Without it they cannot agree: home is still showing the
  // copy it fetched before the quiz, where nothing was studied yet, while the
  // DB now has `times_studied = 1` on the concept just finished. Both use the
  // same rule — `primaryOf` / this file's mirror, "weakest studied, else
  // weakest" — so the disagreement is purely which snapshot each one read.)
  await page.reload();
  await expectLocation(page, "/quiz");
  const ranking = await proposalsFromDb();
  await expect(page.getByTestId("quiz-proposal")).toContainText(ranking.primary.concept_name, {
    timeout: SUBMIT_TIMEOUT,
  });
  await expect(page.getByTestId("quiz-results")).toHaveCount(0);
});

// ── 8. Stated confidence (learning-loop spec §13 A132) ─────────────────────

/** True for the POST that records one quiz answer. */
function isAnswerPost(request: { method(): string; url(): string }): boolean {
  return request.method() === "POST"
    && /^\/api\/quiz\/attempts\/[^/]+\/answer$/.test(new URL(request.url()).pathname);
}

test("stated confidence: a level rides its answer to the response and the evidence, survives leave-and-resume, and a skip stores none", async ({
  page,
}) => {
  test.setTimeout(180_000);
  let answerPosts = 0;
  page.on("request", request => {
    if (isAnswerPost(request)) answerPosts += 1;
  });
  await preAckDisclaimer(page);
  await openQuizHome(page, CARD_ENTRY);
  await startQuiz(page);

  // ── Q1: "Sure", chosen with the mouse; nothing is chosen for the student ──
  const level = (name: keyof typeof CONFIDENCE_LEVELS) => page.getByTestId(`quiz-confidence-${name}`);
  await expect(page.getByTestId("quiz-confidence")).toBeVisible();
  for (const name of Object.keys(CONFIDENCE_LEVELS) as (keyof typeof CONFIDENCE_LEVELS)[]) {
    await expect(level(name)).toHaveAttribute("aria-checked", "false");
  }
  await level("sure").click();
  await expect(level("sure")).toHaveAttribute("aria-checked", "true");
  // Choosing makes no request: the level rides the answer.
  expect(answerPosts).toBe(0);
  const first = page.waitForRequest(isAnswerPost);
  await chooseAndSubmit(page, CORRECT_LABELS[0]);
  expect((await first).postDataJSON()).toMatchObject({ question_index: 0, confidence: "sure" });

  // ── Q2: "Guessing", chosen from the keyboard (A127 (b)) ───────────────────
  await expectOnQuestion(page, 2);
  // A new question starts with no level.
  await expect(level("sure")).toHaveAttribute("aria-checked", "false");
  // One tab stop: the first level while none is chosen; the arrows move AND choose.
  await tabUntilFocused(page, "quiz-confidence-guessing");
  await page.keyboard.press("ArrowRight");
  await expect(level("fairly_sure")).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => focusedTestId(page)).toBe("quiz-confidence-fairly_sure");
  await page.keyboard.press("ArrowLeft");
  await expect(level("guessing")).toHaveAttribute("aria-checked", "true");
  // Enter on a level chooses it — it is not the footer's submit there.
  await page.keyboard.press("Enter");
  await expect(level("guessing")).toHaveAttribute("aria-checked", "true");
  await expectOnQuestion(page, 2);
  expect(answerPosts).toBe(1);

  // ── Leave before answering it, and come back ──────────────────────────────
  await page.getByTestId("quiz-leave").click();
  await page.getByTestId("quiz-leave-confirm").click();
  await expectLocation(page, CARD_RETURN);
  await openQuizHome(page, "/quiz");
  await page.getByTestId("quiz-resume").click();
  await expectOnQuestion(page, 2);
  // The unsent choice came back with the session the browser saved.
  await expect(level("guessing")).toHaveAttribute("aria-checked", "true");
  const second = page.waitForRequest(isAnswerPost);
  await chooseAndSubmit(page, wrongLabelFor(2));
  expect((await second).postDataJSON()).toMatchObject({ question_index: 1, confidence: "guessing" });

  // ── Q3: skipped — no key on the wire, and Submit never waited on it ───────
  await expectOnQuestion(page, 3);
  const third = page.waitForRequest(isAnswerPost);
  await chooseAndSubmit(page, CORRECT_LABELS[2]);
  const thirdBody = (await third).postDataJSON() as Record<string, unknown>;
  expect(thirdBody.question_index).toBe(2);
  expect("confidence" in thirdBody).toBe(false);
  await expectResults(page);
  await expect(page.getByTestId("quiz-results-score")).toHaveText(`2 of ${QUIZ_LENGTH} correct`, {
    timeout: SUBMIT_TIMEOUT,
  });

  // ── The stored floats: the response rows (real) and the evidence (double) ─
  const [{ id: attemptId }] = await appAttempts();
  const responses = await queryRaw(
    "SELECT question_index, confidence FROM quiz_responses WHERE attempt_id = $1 ORDER BY question_index",
    [attemptId],
  );
  expect(responses).toHaveLength(QUIZ_LENGTH);
  expect(Number(responses[0].confidence)).toBeCloseTo(CONFIDENCE_LEVELS.sure, 6);
  expect(Number(responses[1].confidence)).toBeCloseTo(CONFIDENCE_LEVELS.guessing, 6);
  expect(responses[2].confidence).toBeNull();

  // The student's stated confidence, beside — never instead of — the
  // grader's `confidence`, and the exact level, not a float4 neighbour of it.
  const evidence = await queryRaw(
    `SELECT correct, student_confidence, confidence
       FROM node_mastery_events
      WHERE node_id = $1 AND event_type = 'evidence'
      ORDER BY created_at, evidence_seq`,
    [NODE_ID],
  );
  expect(evidence).toHaveLength(QUIZ_LENGTH);
  expect(evidence.map(e => e.correct)).toEqual([true, false, true]);
  expect(evidence.map(e => (e.student_confidence === null ? null : Number(e.student_confidence)))).toEqual([
    CONFIDENCE_LEVELS.sure,
    CONFIDENCE_LEVELS.guessing,
    null,
  ]);
  for (const e of evidence) expect(e.confidence).toBeNull();
});
