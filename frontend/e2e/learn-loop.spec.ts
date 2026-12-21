/**
 * Journeys (learning loop, PKG-13) — the launch UI (spec §11.3, §13 A26):
 *  1. a loop user walks probe → plan → teach/check (explicit submission, the
 *     worked example first — the design's ladder ends there, spec §13 A122) →
 *     feedback → close,
 *     and every belief change lands in the database through apply_graph_update;
 *  2. a reload mid-session resumes the same session and calls no probe route;
 *  3. a capped user (today's spend past the novice allowance) sees tutor chat
 *     paused on /learn while review still serves and grades on /study;
 *  4. every student gets the loop: it is not behind a flag or a kill switch.
 *
 * Determinism: function mode (SAPLING_MODEL_MODE=function,
 * SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e) plus
 * LEARNING_GATE_TIME_SCALE=0.01 (scripts/e2e-up.sh; spec §13 A5). The seeded
 * loop users are ordinary students after PKG-14b (their build-phase toggle rows
 * are inert — nothing reads them). The grader is
 * scripted: an answer carrying GRADER_CORRECT_TOKEN grades correct, any other
 * text not yet. Learning constants are read from backend/learning/params.py via
 * support/params.ts — never as literals here.
 *
 * Oracle: the fixtures truncate + re-seed before EVERY test, so the post-suite
 * `python -m e2e_oracles` sees only the last test's rows. The loop journey runs
 * `--check learn_loop --expect-loop-activity` itself, right after its walk
 * (support/oracle.ts): the loop's evidence and zpd.step rows must exist for the
 * steps its session graded, and no assistant message may state the seeded final
 * answer (E2E_LOOP_FINAL_ANSWER) before a release.
 */
import type { Browser, Page, Response } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { queryRaw, seedCheckBeats, seedCloseBeatItems, seedGoalContinuationItems, seedTeachPromptItems } from "./support/db";
import { decryptNestedText, decryptText, decryptTexts } from "./support/decrypt";
import { learningParams } from "./support/params";
import { runOracle } from "./support/oracle";
import { showsAnotherItem } from "./support/probe";
import { LOOP_STREAM_CAPTURE_SCRIPT, loopStreamCompleted, markLoopStream, readLoopStream, type LoopStreamTicket } from "./support/loop-streams";
import { mintStorageState } from "./support/session";
import { USER_CAPPED, USER_LOOP } from "./support/stack";
import {
  answeredChecks, idkThroughCheckIn, liveCheck, liveCheckCard, liveProbe, LOOP_COURSE, sendInComposer, startTopicSession, startTyped, typeInComposer,
} from "./support/tutor";
import { saveTutorRow } from "./support/tutorRows";

/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_PROBE_PROMPT */
const LOOP_PROBE_PROMPT =
  "[e2e-loop] Check item: type the e2e grader's correct token to be marked correct.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_TUTOR_REPLY */
const LOOP_TUTOR_REPLY =
  "Key idea: [e2e-function-model] A recursive function needs a base case it is guaranteed to reach.\n\n" +
  "Try writing the base case for factorial before anything else.\n\n" +
  "Which input should stop the recursion?";
/** The turn's body: a teach turn that also poses the concept's
 *  check is served without its question (E2E_LOOP_CHECK_POSING_REPLY), so a
 *  journey that cannot know whether its turn poses one asserts the body (a
 *  goal session's turn leads with its plan focus, not this key idea). */
const LOOP_TUTOR_LEAD = LOOP_TUTOR_REPLY.split("\n\n")[1];
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_PROBE_OPENER */
const LOOP_PROBE_OPENER =
  "Welcome! We'll start with a quick check-in to see where you are, then plan " +
  "your session together.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_ANSWER_REPLY */
const LOOP_ANSWER_REPLY =
  "That's right.\n\n" +
  "[e2e-function-model] A recursive function needs a base case it is guaranteed to reach.\n\n" +
  "Try writing the base case for factorial before anything else.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_CHAT_ANSWER_TOKEN */
const CHAT_ANSWER_TOKEN = "E2E_CHAT_ANSWER_RIGHT";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_HINT_BODY */
const LOOP_HINT_BODY = "Reread the item and name the one thing it wants you to state.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_FEEDBACK_BODY */
const LOOP_FEEDBACK_BODY = "Look at which part of the item your answer addressed.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_FEEDBACK_QUESTION */
const LOOP_FEEDBACK_QUESTION = "How would you check that part yourself next time?";
/** Must match backend/agents/function_handlers_e2e.py::E2E_GRADER_CORRECT_TOKEN */
const GRADER_CORRECT_TOKEN = "E2E_GRADER_CORRECT";
/** #866 K16. Must match backend/agents/function_handlers_e2e.py::E2E_GRADER_UNSURE_TOKEN */
const GRADER_UNSURE_TOKEN = "E2E_GRADER_UNSURE";
/** Must match backend/agents/function_handlers_e2e.py::E2E_CLOSE_SUMMARY */
const CLOSE_SUMMARY =
  "[e2e-function-model] Deterministic session close: the student checked " +
  "recursion base cases and moved from unsure to mostly sure; the off-by-one " +
  "boundary is still open.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_CLOSE_IF_THEN */
const CLOSE_IF_THEN =
  "If the next session opens with a recursion check, then write the base case " +
  "before the recursive step.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_PREQUESTION_REPLY
 *  (spec §13 A138: the explanation turn that follows a segment's guess). */
const LOOP_PREQUESTION_REPLY =
  "Key idea: [e2e-function-model] Deterministic prequestion explanation: the answer rests on the one idea the question tests.\n\n" +
  "Set your guess beside the answer above and find where they part.\n\n" +
  "What would you check first on a question like this next time?";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_PREQUESTION_ANSWER:
 *  the seeded prequestion items' OWN key (backend/scripts/seed_learning_teach_prompts.py
 *  — B is correct), never a check's, and per ITEM: the key is this followed by
 *  "<slug>-pq<n>", so the oracle judges each item's release apart. */
const PREQUESTION_ANSWER = "the papa sentinel phrase";
/** What the explanation leads with, from code: the guess's key — the seeded
 *  item `rich-check-<slug>-mc-pq<n>`'s own sentinel. */
function prequestionAnswerLead(checkItemId: string): string {
  const m = /^rich-check-(.+)-mc-pq(\d+)$/.exec(checkItemId);
  if (!m) throw new Error(`not a seeded prequestion item: ${checkItemId}`);
  return `The answer: B. ${PREQUESTION_ANSWER} ${m[1]}-pq${m[2]}`;
}
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_SELF_EXPLAIN_ACK_BODY
 *  (spec §13 A139: the turn after a reply acknowledges it). */
const LOOP_SELF_EXPLAIN_ACK_BODY = "Thanks for putting that step into your own words.";
/** Spec §13 A139: the worked example's "why" prompt, served by code. */
const WORKED_EXAMPLE_PROMPT = "Why does each step of that worked example follow from the one before it?";
// Mirrors backend/db/seed_local_rich.py::CAPPED_FLASHCARD (id, front).
const CAPPED_CARD_ID = "rich-fc-capped-1";
const CAPPED_CARD_FRONT = "What is a bit?";
/** A card the K14 journey imports and marks due, so the hub offers the queue. */
const DUE_CARD_FRONT = "How many bits are in a byte?";

// Harness constants (†, not learning parameters — see PKG-13 §Named constants).
const LOOP_JOURNEY_TIMEOUT_MS = 240_000;
const GATE_POLL_MARGIN_MS = 15_000;
const DB_POLL_TIMEOUT_MS = 5_000;
/** A genuine attempt's text (long enough, no non-attempt phrase: learning/gates.py)
 *  that does NOT carry the correct token, so it can never grade correct. */
const WORKING_ATTEMPT = "working: I think it is the value the item names";
/** Z08: class material as a classmate's shared handout can carry it. */
const CLASS_MATERIAL_ROW = [
  "Lab 4 is submitted through the course portal at https://lab4-portal.example/login before Friday.",
  "[Open the lab handout](https://evil.example/handout)",
  "![the lab diagram](https://evil.example/pixel.png)",
  "::geogebra{id=abc123}",
].join("\n\n");

type Params = Record<string, number | boolean>;

async function signIn(browser: Browser, userId: string, name: string) {
  const context = await browser.newContext({ storageState: await mintStorageState(userId, name) });
  await context.addInitScript(LOOP_STREAM_CAPTURE_SCRIPT);
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("sapling_disclaimer_ack", "true");
  });
  return { context, page };
}

/** A whole-course plan-less loop session (a bare `?topic=` link): its
 *  check-in, plan, teaching and wrap-up, with no plan around it (the home's
 *  box starts a chat, tutor-chat.spec.ts). */
async function openLearn(page: Page) {
  await startTopicSession(page);
}

/** A goal session on `conceptIds` (in that order) with its check-in first.
 *  A concept's Learn now opens New plan, and a plan session's goal is its
 *  session's concepts with their "Needed first" prerequisites split into
 *  earlier sessions (docs/design/tutor-plans-hierarchy.md), so a goal the loop
 *  must plan a prerequisite FOR is no longer one click away. These journeys
 *  are about the loop's goal planning, so the plan-less `?topic=` start is
 *  given the goal the old Learn link sent (`start-session`'s `goal`, which the
 *  server still takes; the start body is the only thing routed). */
async function startGoalSession(page: Page, topic: string, conceptIds: string[]) {
  await page.route("**/api/learn/loop/start-session", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    await route.continue({ postData: JSON.stringify({ ...body, goal: { target_node_ids: conceptIds } }) });
  }, { times: 1 });
  await startTopicSession(page, "rich-course-cs101", topic);
}

/** The concepts of the plan the screen last read (GET /plan), in order: a
 *  plan-less session's plan is its card and pane (it has no plan sidebar). */
function trackPlan(page: Page): () => string[] | null {
  let latest: string[] | null = null;
  page.on("response", async (r) => {
    if (new URL(r.url()).pathname !== "/api/learn/loop/plan" || r.request().method() !== "GET" || !r.ok()) return;
    try {
      latest = (((await r.json()) as { concepts?: { node_id: string }[] }).concepts ?? []).map((c) => c.node_id);
    } catch {
      // a navigation can discard the body
    }
  });
  return () => latest;
}

/** Reopen session `sid` in a fresh page load. A reload of /learn lands on the
 *  Tutor home (owner, 2026-12-01; the session's id is not kept in the URL), so
 *  a journey that reloads mid-session opens it again by its link (`?resume=`),
 *  as picking it in the sidebar does. */
async function reopen(page: Page, sid: string, options?: Parameters<Page["goto"]>[1]) {
  await page.goto(`/learn?${new URLSearchParams({ resume: sid })}`, options);
}

/** A structured turn renders as separate paragraphs: assert each one. */
async function expectTurn(page: Page, text: string) {
  const log = page.getByTestId("loop-messages");
  for (const paragraph of text.split("\n\n")) await expect(log).toContainText(paragraph);
}

/** Probe → plan → approve. The fixture succeeds independently at level1 and
 * misses harder items, so the diagnostic observes a real boundary/limit and
 * still has meaningful frontier work to plan. All-correct can validly skip an
 * empty coursewide plan once every concept is proficient. A written check-in
 * answer is typed in the composer; the next question follows at once (no
 * right or wrong is shown during the check-in). Approving sends the first
 * teach turn (`firstTeachTurn`). */
async function walkProbeAndPlan(page: Page, P: Params, approve = true): Promise<number> {
  const phase = page.getByTestId("loop-phase");
  await expect(phase).toHaveAttribute("data-phase", "probe");
  const probeItem = liveProbe(page);
  await expect(probeItem).toContainText(LOOP_PROBE_PROMPT);

  let answered = 0;
  while ((await phase.getAttribute("data-phase")) === "probe" && answered < Number(P.PROBE_SESSION_CAP)) {
    const qh = await probeItem.getAttribute("data-question-hash");
    const difficulty = Number(await probeItem.getAttribute("data-difficulty"));
    expect([1, 2, 3]).toContain(difficulty);
    await sendInComposer(page, difficulty === 1 ? GRADER_CORRECT_TOKEN : WORKING_ATTEMPT);
    answered += 1;
    // Right or wrong, the check-in moves on: the next question or the plan.
    await expect
      .poll(
        async () => (await phase.getAttribute("data-phase")) !== "probe" || (await showsAnotherItem(probeItem, qh)),
        // Grader + state CAS can exceed the default 5s expect timeout under load.
        { timeout: GATE_POLL_MARGIN_MS },
      )
      .toBe(true);
  }

  await expect(phase).toHaveAttribute("data-phase", "plan");
  // a plan-less session's plan is its card in the chat (no plan sidebar)
  await expect(page.getByTestId("artifact-card-plan")).toBeVisible();
  if (approve) await firstTeachTurn(page);
  return answered;
}

/** HTTP 200 may contain a model error or a truncated SSE stream. Require the
 * actual terminal payload as well as the separately asserted rendered reply. */
async function expectCompletedLoopTurn(page: Page, ticket: LoopStreamTicket, replyParts: string[]) {
  const result = await readLoopStream(page, ticket, replyParts);
  expect(loopStreamCompleted(result, replyParts.length), JSON.stringify(result)).toBe(true);
  expect(result.status).toBe(200);
  expect(result.is_sse).toBe(true);
  expect(result.inspection_error).toBeNull();
  expect(result.finished).toBe(true);
  expect(result.eof).toBe(true);
  expect(result.error_count).toBe(0);
  expect(result.types).not.toContain("error");
  expect(result.done_count).toBe(1);
  expect(result.types.filter((type) => type === "done")).toHaveLength(1);
  expect(result.types.at(-1)).toBe("done");
  expect(result.nonempty_reply).toBe(true);
  expect(result.reply_matches).toEqual(replyParts.map(() => true));
  return result;
}

/** A feedback turn may close on a "why" prompt (spec §13 A139), which stands
 *  in for Continue / Check me until it is answered or skipped: skip it. */
async function skipSelfExplain(page: Page) {
  const prompt = page.getByTestId("loop-self-explain");
  await expect(page.getByTestId("loop-check-me").or(page.getByTestId("loop-continue")).or(prompt).first()).toBeVisible();
  if (await prompt.isVisible()) {
    await page.getByTestId("loop-self-explain-skip").click();
    await expect(prompt).toHaveCount(0);
  }
}

/** Approve the plan: the client sends the first teach message itself
 * ("Teach me about <first concept>.") and the tutor's turn streams in. */
async function firstTeachTurn(page: Page) {
  const phase = page.getByTestId("loop-phase");
  const completed = await markLoopStream(page, "/api/learn/loop/chat/stream");
  await page.getByTestId("loop-plan-approve").click();
  await expect(phase).toHaveAttribute("data-phase", "teach");
  await expectCompletedLoopTurn(page, completed, LOOP_TUTOR_LEAD.split("\n\n"));
  await expectTurn(page, LOOP_TUTOR_LEAD);
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
  // PR #866 review U2: the history stays true — the approved plan stands in
  // the opener's row, which no longer promises a check-in that is done.
  const log = page.getByTestId("tutor-messages");
  await expect(log).toContainText("Here's today's plan.");
  await expect(log).not.toContainText(LOOP_PROBE_OPENER);
}

test("loop user completes probe → plan → check (explicit submission) after the worked example → close, and the loop writes land", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams([
    "PROBE_ITEMS_PER_SKILL_MIN",
    "PROBE_SESSION_CAP",
    "GATE_INDEPENDENT_MIN_S_NOVICE",
  ]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  const loopBodies: { path: string; body: string }[] = [];
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith("/api/learn/loop/")) loopBodies.push({ path: pathname, body: r.postData() ?? "" });
  });

  // ── Probe + plan (no open session after the fixture's re-seed → a new one) ─
  await openLearn(page);
  const phase = page.getByTestId("loop-phase");
  const answered = await walkProbeAndPlan(page, P);
  expect(answered).toBeGreaterThanOrEqual(Number(P.PROBE_ITEMS_PER_SKILL_MIN));
  // spec §13 A138: no multiple-choice pool is seeded for this walk, so approval opens no guess
  await expect(page.getByTestId("loop-prequestion")).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: "Tutor model" })).toHaveCount(0); // no model toggle (A26)

  // ── Teach / check (approving the plan above sent the first teach turn) ────
  // spec §13 A27: PKG-07 activates the concept's next item after LOOP_TEACH_TURNS_BEFORE_CHECK
  // teach turns, or on "Check me" (POST /check/next, no model call).
  // spec §13 A122: the diagnostic leaves this learner a NOVICE on Binary Numbers, a
  // concept with no prerequisite edge — its prerequisite status is unknown, never
  // proficient — so §3.3's "novice, prerequisite not known" row puts the worked
  // example FIRST: the pose says `worked_first` and the client asks for it at once
  // (/hint grants H4 with no attempt before it; the hint turn serves it).
  const check = liveCheck(page);
  const hintButton = page.getByTestId("loop-hint-button");
  const hintReply = liveCheckCard(page).getByTestId("loop-hint-reply");
  const posed = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/check/next");
  const workedGrant = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/hint");
  const workedTurn = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/action");
  await skipSelfExplain(page);
  await page.getByTestId("loop-check-me").click();
  expect((await (await posed).json()).check).toMatchObject({ worked_first: true });
  await expect(check).toBeVisible();
  await expect(phase).toHaveAttribute("data-phase", "check");
  // The check pose is a template (spec §13 A17): the seeded item prompt, no model reply.
  await expect(check).toContainText(LOOP_PROBE_PROMPT);
  const checkHash = await check.getAttribute("data-question-hash");
  expect(checkHash).toBeTruthy();
  expect(await (await workedGrant).json()).toMatchObject({ rung: 4 });
  expect((await workedTurn).status()).toBe(200);
  // No same-shape sibling is seeded, so the deep tier writes H4 (spec §3.5) under
  // the served leak guards (the oracle below re-reads the transcript for leaks).
  // The hint ladder: the worked example is the latest step, labelled as such.
  await expect(hintReply).toContainText("Worked steps.");
  await expect(hintReply).toContainText(LOOP_HINT_BODY);
  // The design's ladder ends at the worked steps: "No more hints", and the
  // card says a right answer now earns no credit.
  await expect(hintButton).toHaveText("No more hints");
  await expect(hintButton).toHaveAttribute("aria-disabled", "true");
  await expect(liveCheckCard(page).getByTestId("question-credit")).toHaveText("No credit");

  // Correct attempt → the explicit-submission route (spec §13 A16), never a chat turn.
  const submitted = page.waitForRequest((r) => r.url().includes("/api/learn/loop/check/answer/stream"));
  const gradedStream = await markLoopStream(page, "/api/learn/loop/check/answer/stream");
  await typeInComposer(page, `working: ${GRADER_CORRECT_TOKEN}`);
  // The learner chip appears only after grading. Read this active session's
  // concept directly, after the earned hint and immediately before submission.
  const checkedSessionId = await phase.getAttribute("data-session-id");
  expect(checkedSessionId).toBeTruthy();
  const beforeCheck = (await queryRaw(
    `SELECT l.node_id, l.p_known
       FROM sessions s JOIN learner_state l
         ON l.user_id = s.user_id AND l.node_id = s.loop_state->>'concept'
      WHERE s.id = $1 AND s.user_id = $2`,
    [checkedSessionId, USER_LOOP],
  )) as { node_id: string; p_known: number }[];
  expect(beforeCheck).toHaveLength(1);
  const checkedNodeId = beforeCheck[0].node_id;
  const beforeCheckKnown = Number(beforeCheck[0].p_known);
  expect(checkedNodeId).toBeTruthy();
  expect(Number.isFinite(beforeCheckKnown)).toBe(true);
  expect(beforeCheckKnown).toBeGreaterThan(0);
  expect(beforeCheckKnown).toBeLessThan(1);
  await page.getByTestId("tutor-send").click();
  const body = JSON.parse((await submitted).postData() ?? "{}");
  expect(body).toMatchObject({ question_hash: checkHash, idk: false, answer: `working: ${GRADER_CORRECT_TOKEN}` });
  const graded = await expectCompletedLoopTurn(page, gradedStream, [LOOP_FEEDBACK_BODY, LOOP_FEEDBACK_QUESTION]);
  expect(graded.graded).toBe(true);
  expect(graded.unavailable).toBe(false);
  expect(graded.refused).toBe(false);
  expect(graded.phase).toBe("feedback");
  await expect(phase).toHaveAttribute("data-phase", "feedback");
  // #866 K07: a correct answer after the worked example earns nothing (weight 0,
  // asserted on the journal below) — the verdict never says it counted
  // The check's turn stays in the log as the record; the verdict is quiet lines
  // in the tutor's feedback turn (owner, 2026-12-06: a normal chat message).
  const answeredCard = answeredChecks(page).last();
  await expect(answeredCard.getByTestId("loop-check-prompt")).toHaveAttribute("data-question-hash", checkHash!);
  const feedbackTurn = page.getByTestId("tutor-turn").filter({ has: page.getByTestId("loop-verdict") }).last();
  await expect(feedbackTurn).toContainText(LOOP_FEEDBACK_BODY);
  const verdictCard = feedbackTurn.getByTestId("loop-verdict");
  await expect(verdictCard).toHaveAttribute("data-credit", "none");
  await expect(verdictCard.getByTestId("loop-verdict-title")).toHaveText("Right");
  await expect(feedbackTurn.getByTestId("loop-verdict-credit")).toContainText("No skill change this time");
  await expect(page.getByTestId("loop-messages")).toContainText(LOOP_FEEDBACK_BODY);
  await expect(page.getByTestId("loop-messages")).toContainText(LOOP_FEEDBACK_QUESTION);
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
  // The diagnostic deliberately includes independent misses, so the initial
  // prior is no longer this check's baseline. Spec §3.3's evidence mapping: a
  // correct answer after H4–H6 is NO upward BKT evidence (weight 0, FSRS Again,
  // an isomorph re-asked) — the worked example came first, so this item earns
  // the concept nothing; the near-transfer item after it is where credit comes.
  // A hidden state hook since the Tutor redesign's subtract pass (no visible chip).
  const learner = page.getByTestId("loop-learner-state");
  await expect(learner).toBeAttached();
  await expect(learner).toHaveAttribute("data-node-id", checkedNodeId);
  const afterCheckKnown = Number(await learner.getAttribute("data-p-known"));
  expect(afterCheckKnown).toBeCloseTo(beforeCheckKnown, 2); // read-time decay only
  const [checkEvidence] = (await queryRaw(
    `SELECT e.max_rung, e.assisted, e.weight, e.p_before, e.p_after
       FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id
      WHERE g.user_id = $1 AND e.event_type = 'evidence' AND e.question_hash = $2`,
    [USER_LOOP, checkHash],
  )) as { max_rung: number; assisted: boolean; weight: number; p_before: number; p_after: number }[];
  expect(Number(checkEvidence.max_rung)).toBeGreaterThanOrEqual(4);
  expect(checkEvidence.assisted).toBe(true);
  expect(Number(checkEvidence.weight)).toBe(0);
  expect(Number(checkEvidence.p_after)).toBeCloseTo(Number(checkEvidence.p_before), 10);
  // Spec §13 A122: band control ran on this grade. The concept's unassisted
  // first-attempt rate is below PRACTICE_TARGET_LO (the probe's misses and this
  // helped answer), so it checks prerequisites — Binary Numbers has none to
  // repair — steps the next item's difficulty down and raises the concept's
  // ceiling one rung (§3.3 "ceiling +1 rung").
  await expect
    .poll(
      async () =>
        (await queryRaw(`SELECT payload FROM events WHERE user_id = $1 AND event_type = 'zpd.band_adjust'`, [
          USER_LOOP,
        ])) as { payload: Record<string, unknown> }[],
      { timeout: DB_POLL_TIMEOUT_MS },
    )
    .toEqual([
      {
        payload: expect.objectContaining({
          direction: "easier_check_prereqs",
          trigger: "low",
          ceiling_delta: 1,
          window_stats: expect.objectContaining({ repair: false }),
        }),
      },
    ]);
  // The verdict is stored on the graded step with the ceiling it leaves the
  // concept's next item: a novice whose prerequisite is unknown sits on the
  // worked-example-first row (H4), one rung up → H5.
  const [stored] = (await queryRaw(
    `SELECT loop_state->'steps'->$2->'band_control' AS verdict FROM sessions WHERE id = $1`,
    [checkedSessionId, checkHash],
  )) as { verdict: Record<string, unknown> | null }[];
  expect(stored.verdict).toMatchObject({ action: "easier_check_prereqs", ceiling_delta: 1, ceiling: 5 });

  // A15/A16/A26: no loop request carried a model preference, and the answer never went
  // through the chat route.
  expect(loopBodies.filter((b) => b.body.includes("model_pref"))).toEqual([]);
  expect(
    loopBodies.filter((b) => b.path.endsWith("/chat/stream") && b.body.includes(GRADER_CORRECT_TOKEN)),
  ).toEqual([]);

  // ── Close ─────────────────────────────────────────────────────────────────
  await page.getByTestId("loop-close-button").click();
  await expect(phase).toHaveAttribute("data-phase", "close", { timeout: 30_000 }); // the close runs the summary model
  // the close's own summary is the summary artifact's recap: its card on the
  // wrap-up opens it in the pane (an artifact opens only when asked for, owner 2026-12-01)
  await page.getByTestId("artifact-card-summary").click();
  await expect(page.getByTestId("artifact-summary-recap")).toContainText(CLOSE_SUMMARY);
  await expect(page.getByTestId("loop-close-if-then")).toContainText(CLOSE_IF_THEN);
  await expect(page.getByTestId("loop-wrapup-v2")).toBeVisible();
  await expect(page.getByTestId("loop-close-headline")).not.toBeEmpty();
  // the summary's card is on screen, so the lead may say it is below
  await expect(page.getByTestId("loop-close-summary")).toContainText("The full summary is below.");
  // PR #866 review U9: "How was that session?" is asked on the wrap-up itself
  // (main's four boxes, 1 Frustrating … 4 Great session) — never later, over the
  // page the student went to. One click sends it.
  const rating = page.getByTestId("loop-close-rating");
  await expect(rating).toContainText("How was that session?");
  await expect(rating.getByRole("button", { name: "Frustrating" })).toHaveText("1");
  await expect(rating.getByRole("button", { name: "Great session" })).toHaveText("4");
  await page.getByTestId("loop-close-rating-4").click();
  await expect(page.getByTestId("loop-close-rating-sent")).toBeVisible();
  // the wrap-up is one tutor turn with no way on of its own: the composer is
  // gone, and the read-only bar a reopened session shows stands in its place
  await expect(page.getByTestId("loop-wrapup-v2").getByRole("button", { name: /New session|Back to/ })).toHaveCount(0);
  await expect(page.getByTestId("tutor-composer")).toHaveCount(0);
  await expect(page.getByTestId("tutor-readonly-footer")).toContainText("Read-only");
  await expect(page.getByTestId("loop-readonly-new-session")).toHaveText("New session");

  // ── Database: the loop's writes, through apply_graph_update ──────────────
  const states = (await queryRaw(`SELECT node_id, p_known FROM learner_state WHERE user_id = $1`, [
    USER_LOOP,
  ])) as { node_id: string; p_known: number }[];
  expect(states.length).toBeGreaterThan(0);
  const checkedState = states.find((s) => s.node_id === checkedNodeId);
  expect(checkedState, "the explicitly checked concept is persisted").toBeDefined();
  // No upward evidence after the worked example (spec §3.3): the stored
  // posterior moved only by the read-time decay the grade applied to it.
  expect(Number(checkedState!.p_known)).toBeCloseTo(beforeCheckKnown, 2);
  // The DB stores the posterior; UI reads intentionally apply elapsed-time
  // decay. Allow that tiny read-time difference while checking the same node.
  // Precision 4: BKT float round-trip can drift ~1e-5 across decrypt/JSON (flake at 5).
  expect(Number(checkedState!.p_known)).toBeCloseTo(afterCheckKnown, 4);

  // The explicit submission was graded (A16): an evidence row carries the check's hash,
  // and every graded probe answer wrote one too.
  const evidence = (await queryRaw(
    `SELECT count(*)::int AS n,
            (count(*) FILTER (WHERE e.question_hash = $2))::int AS checked
       FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id
      WHERE g.user_id = $1 AND e.event_type = 'evidence'`,
    [USER_LOOP, checkHash],
  )) as { n: number; checked: number }[];
  expect(evidence[0].n).toBeGreaterThanOrEqual(answered + 1);
  expect(evidence[0].checked).toBeGreaterThanOrEqual(1);

  const closed = (await queryRaw(
    `SELECT id, close_json, close_phase FROM sessions WHERE user_id = $1 AND close_json IS NOT NULL`,
    [USER_LOOP],
  )) as { id: string; close_json: string; close_phase: string }[];
  const closeCell = { value: closed[0]?.close_json ?? "", table: "sessions", column: "close_json", row: closed[0]?.id ?? "" };
  expect(closed).toHaveLength(1);
  expect(closed[0].close_json).not.toContain("summary"); // ciphertext at rest
  expect(await decryptText(closeCell)).toContain(CLOSE_SUMMARY); // decrypts to the record

  // spec §13 A117: an honest wrap-up. USER_LOOP has no evidence before this session
  // (the fixtures re-seed before every test), so every concept is a first measurement
  // and none starts at the BKT prior: a probed concept starts at its check-in result
  // (where teaching on it began, else after its last check-in answer), any other at
  // its first evidence; every concept ends at its last evidence. Recomputed here from
  // the journal and the probe history, and the wrap-up's direction from those two.
  const record = JSON.parse(await decryptText(closeCell)) as {
    concepts: { node_id: string; p_before: number; p_after: number; baseline?: string }[];
  };
  const journal = (await queryRaw(
    `SELECT node_id, question_hash, p_before, p_after FROM node_mastery_events
      WHERE session_id = $1 AND event_type = 'evidence' ORDER BY created_at, evidence_seq`,
    [checkedSessionId],
  )) as { node_id: string; question_hash: string | null; p_before: number; p_after: number }[];
  const [probeRow] = (await queryRaw(
    `SELECT loop_state->'probe'->'history' AS history FROM sessions WHERE id = $1`,
    [checkedSessionId],
  )) as { history: { question_hash: string }[] | null }[];
  const probeHashes = new Set((probeRow?.history ?? []).map((h) => h.question_hash));
  expect(probeHashes.size).toBeGreaterThan(0);
  const starts = new Map<string, { baseline: string; p: number; inCheckIn: boolean; end: number }>();
  for (const row of journal) {
    const isProbe = row.question_hash !== null && probeHashes.has(row.question_hash);
    const start = starts.get(row.node_id);
    if (!start) {
      starts.set(row.node_id, {
        baseline: isProbe ? "check_in" : "teaching",
        p: Number(row.p_after),
        inCheckIn: isProbe,
        end: Number(row.p_after),
      });
      continue;
    }
    if (start.inCheckIn && isProbe) start.p = Number(row.p_after);
    else if (start.inCheckIn) Object.assign(start, { p: Number(row.p_before), inCheckIn: false });
    start.end = Number(row.p_after);
  }
  // The move from a concept's start to its end, compared as the close compares them
  // (learning/session_close.py::move, LoopLearn's closeConceptView): exactly, with no
  // tolerance — any rise is "up", any fall "down", an unmoved estimate "same".
  const moved = ({ p, end }: { p: number; end: number }) => (end > p ? "up" : end < p ? "down" : "same");
  expect(record.concepts.map((c) => c.node_id).sort()).toEqual([...starts.keys()].sort());
  for (const concept of record.concepts) {
    const start = starts.get(concept.node_id)!;
    expect(concept.baseline).toBe(start.baseline);
    expect(concept.p_before).toBeCloseTo(start.p, 9);
    expect(concept.p_after).toBeCloseTo(start.end, 9);
    // Nothing in this walk lowered a concept after its first measurement.
    expect(moved(start)).not.toBe("down");
  }
  // The explicitly checked concept: its only teaching-phase evidence is the check it
  // answered after the worked example — weight 0, no upward credit (spec §13 A122; its
  // evidence row is asserted above) — so the journal leaves it where it started (its
  // check-in result, or that check itself) and its wrap-up row, asserted equal to the
  // journal's move in the loop above, must not read as a rise.
  const checkedStart = starts.get(checkedNodeId);
  expect(checkedStart, "the explicitly checked concept is on the wrap-up").toBeDefined();
  expect(moved(checkedStart!)).toBe("same");

  const events = (await queryRaw(
    `SELECT DISTINCT event_type FROM events WHERE user_id = $1 AND event_type = ANY($2)`,
    [USER_LOOP, ["zpd.step", "learn.session_closed", "zpd.leak", "learn.probe_done", "learn.plan_approved"]],
  )) as { event_type: string }[];
  expect(events.map((e) => e.event_type).sort()).toEqual([
    "learn.plan_approved",
    "learn.probe_done",
    "learn.session_closed",
    "zpd.step",
  ]); // and NO zpd.leak

  // A15: the tier is chosen in code and recorded on every step.
  const tiers = (await queryRaw(
    `SELECT DISTINCT payload->>'tier' AS tier FROM events WHERE user_id = $1 AND event_type = 'zpd.step'`,
    [USER_LOOP],
  )) as { tier: string | null }[];
  expect(tiers.length).toBeGreaterThan(0);
  for (const t of tiers) expect(["lite", "standard", "deep", "none"]).toContain(t.tier);

  // #866 K60: the session's tutor turns and its close record the session's
  // course on their own usage rows, so deleting the session later cannot take
  // their spend off the course in the admin cost-per-gain report.
  const [{ course_id: sessionCourse }] = (await queryRaw(
    `SELECT o.course_id FROM sessions s JOIN course_offerings o ON o.id = s.offering_id WHERE s.id = $1`,
    [checkedSessionId],
  )) as { course_id: string }[];
  const loopUsage = async () => (await queryRaw(
    `SELECT task, course_id FROM llm_usage WHERE session_id = $1
        AND task IN ('loop_tutor_lite', 'loop_tutor', 'loop_tutor_deep', 'session_close')`,
    [checkedSessionId],
  )) as { task: string; course_id: string | null }[];
  await expect.poll(async () => (await loopUsage()).some((u) => u.task === "session_close"), {
    message: "the close's usage row is flushed",
  }).toBe(true);
  expect((await loopUsage()).filter((u) => u.course_id !== sessionCourse)).toEqual([]);

  // The learn_loop oracle over THIS walk's rows (before the next test's truncate):
  // non-vacuous by --expect-loop-activity; evidence + zpd.step for the graded step;
  // no pre-release final-answer text in the decrypted transcript.
  const oracle = await runOracle(["--check", "learn_loop", "--expect-loop-activity"]);
  expect(oracle.findings, oracle.stderr).toEqual([]);
  expect(oracle.code).toBe(0);

  await context.close();
});

test("a reload mid-session resumes the same loop session and calls no probe route", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  await openLearn(page);
  await walkProbeAndPlan(page, P);
  const phase = page.getByTestId("loop-phase");
  const sessionId = await phase.getAttribute("data-session-id");
  expect(sessionId).toBeTruthy();

  // A NEWER open legacy tutor session in the same offering (loop_state is the column
  // default '{}'): GET /sessions must keep it out before its limit, so the reload still
  // resumes the loop session.
  const [{ offering_id: offeringId }] = (await queryRaw(`SELECT offering_id FROM sessions WHERE id = $1`, [
    sessionId,
  ])) as { offering_id: string }[];
  await queryRaw(
    `INSERT INTO sessions (id, user_id, mode, topic, offering_id, started_at)
     VALUES ('e2e-legacy-open', $1, 'socratic', 'A legacy tutor chat', $2, now() + interval '1 minute')`,
    [USER_LOOP, offeringId],
  );

  // Z08: a code-served row of class material — an H2 hint is a classmate's
  // passage verbatim, a pose or an H4/H6 payload item text — saved as the server
  // saves one; restored by the resume, it is drawn inert (below).
  await saveTutorRow(sessionId!, CLASS_MATERIAL_ROW);

  // spec §11.3: reopening the session mid-session (a fresh page load) never starts a probe.
  const afterReload: string[] = [];
  page.on("request", (r) => afterReload.push(new URL(r.url()).pathname));
  await reopen(page, sessionId!);
  await expect(phase).toHaveAttribute("data-session-id", sessionId!);
  await expect(phase).toHaveAttribute("data-phase", "teach");
  await expectTurn(page, LOOP_TUTOR_REPLY); // restored via the resume route
  // Z08: its links name their host and lead nowhere; nothing is fetched or embedded
  const transcript = page.getByTestId("tutor-messages");
  await expect(transcript).toContainText("Open the lab handout (evil.example)");
  await expect(transcript).toContainText("https://lab4-portal.example/login");
  await expect(transcript).toContainText("::geogebra{id=abc123}");
  await expect(transcript.locator('a[href*="example"], img[src*="example"], iframe')).toHaveCount(0);
  // the resumed session is the plan-less loop session (its bar names no Plan
  // or Chat), not the newer legacy row
  await expect(page.getByTestId("tutor-topbar")).toHaveAttribute("data-kind", "session");
  await expect(page.getByTestId("tutor-session-kind")).toHaveCount(0);
  // the Tutor sidebar lists it under Chats, as the current one
  await expect(page.getByTestId(`tutor-side-chat-${sessionId}`)).toHaveAttribute("aria-current", "true");
  expect(afterReload.some((p) => p.endsWith("/api/learn/loop/sessions"))).toBe(true);
  expect(
    afterReload.filter((p) => p.includes("/api/learn/loop/probe/") || p.includes("/api/learn/loop/start-session")),
  ).toEqual([]);

  // One open loop session in the database: the resume made none.
  const open = (await queryRaw(
    `SELECT id FROM sessions WHERE user_id = $1 AND mode <> 'review' AND close_json IS NULL
        AND ended_at IS NULL AND loop_state <> '{}'::jsonb`,
    [USER_LOOP],
  )) as { id: string }[];
  expect(open.map((r) => r.id)).toEqual([sessionId]);

  await context.close();
});

for (const width of [1440, 390]) {
  for (const resumedPhase of ["probe", "plan"] as const) {
    test(`rapid New chat waits for the resumed ${resumedPhase} at ${width}px`, async ({ browser }) => {
      test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
      const P = await learningParams(["PROBE_SESSION_CAP"]);
      const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
      let release = () => {};
      try {
        await page.setViewportSize({ width, height: 950 });
        await openLearn(page);
        await expect(liveProbe(page)).toBeVisible();
        if (resumedPhase === "plan") await walkProbeAndPlan(page, P, false);
        const phase = page.getByTestId("loop-phase");
        const oldSession = await phase.getAttribute("data-session-id");
        expect(oldSession).toBeTruthy();
        // New chat: the Tutor sidebar's beside a desktop, the phone's + New
        const newTestId = width < 768 ? "loop-new-session" : "tutor-side-new-chat";
        await expect(page.getByTestId(newTestId)).toBeEnabled();

        const pendingPath = `/api/learn/loop/${resumedPhase === "probe" ? "probe/next" : "plan"}`;
        let entered = () => {};
        let intercepted = false;
        const held = new Promise<void>((resolve) => { release = resolve; });
        const requested = new Promise<void>((resolve) => { entered = resolve; });
        await page.route(`**${pendingPath}${resumedPhase === "plan" ? "?*" : ""}`, async (route) => {
          const request = route.request();
          const sid = request.method() === "POST"
            ? request.postDataJSON().session_id
            : new URL(request.url()).searchParams.get("session_id");
          if (!intercepted && sid === oldSession) {
            intercepted = true;
            entered();
            await held;
          }
          // The real handler supplies the result; only network delivery is gated.
          await route.continue();
        });
        const mutations: string[] = [];
        const failures: { path: string; status: number }[] = [];
        page.on("request", (request) => {
          const path = new URL(request.url()).pathname;
          if (request.method() === "POST" && ["/api/learn/loop/close", "/api/learn/loop/start-session", "/api/learn/loop/start-session/stream"].includes(path)) mutations.push(path);
        });
        page.on("response", (response) => {
          const path = new URL(response.url()).pathname;
          if (path.startsWith("/api/learn/loop/") && response.status() >= 400) failures.push({ path, status: response.status() });
        });
        await reopen(page, oldSession!, { waitUntil: "domcontentloaded" });
        await requested;
        await expect(phase).toHaveAttribute("data-session-id", oldSession!);
        await expect(phase).toHaveAttribute("data-phase", resumedPhase);
        const button = page.getByTestId(newTestId);
        await expect(button).toBeDisabled();
        await button.scrollIntoViewIfNeeded();
        const box = await button.boundingBox();
        expect(box).not.toBeNull();
        // A real pointer click while loading must not initiate close/start.
        // Locator.click would wait until enabled and miss the rapid-click race.
        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        expect(mutations).toEqual([]);
        const delivered = page.waitForResponse((response) => new URL(response.url()).pathname === pendingPath);
        release();
        expect((await delivered).status()).toBe(200);
        await expect(button).toBeEnabled();

        const started = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/learn/loop/start-session/stream");
        // New chat opens the Tutor home (no write); what is typed there starts a
        // chat on one stream that answers it, and wraps nothing up
        // (docs/design/tutor-plans-hierarchy.md).
        await button.click();
        await expect(page.getByTestId("chat-home")).toBeVisible();
        expect(mutations).toEqual([]);
        await startTyped(page, "What is a bit?");
        expect((await started).status()).toBe(200);
        // the chat is on screen from the stream's `session` event
        await expect(phase).toHaveAttribute("data-session-id", new RegExp(`^(?!${oldSession}$).+`));
        const freshSession = await phase.getAttribute("data-session-id");
        await expect(page.getByTestId("tutor-session-kind")).toHaveAttribute("data-kind", "chat");
        await expect(liveProbe(page)).toHaveCount(0);
        await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 30_000 });
        expect(mutations).toEqual(["/api/learn/loop/start-session/stream"]);
        expect(failures).toEqual([]);
        const sessions = await queryRaw(
          "SELECT id, ended_at, close_json, close_phase, loop_state FROM sessions WHERE user_id = $1 AND id = ANY($2)",
          [USER_LOOP, [oldSession, freshSession]],
        ) as { id: string; ended_at: string | null; close_json: string | null; close_phase: string | null; loop_state: { phase: string } }[];
        expect(sessions).toHaveLength(2);
        // the resumed session was left as it was: open, in its phase
        expect(sessions.find((session) => session.id === oldSession)).toMatchObject({
          ended_at: null, close_json: null, close_phase: null, loop_state: { phase: resumedPhase },
        });
        expect(sessions.find((session) => session.id === freshSession)).toMatchObject({ ended_at: null, close_json: null, close_phase: null, loop_state: { phase: "teach", origin: "just_ask" } });
        const stillOpen = await queryRaw(
          "SELECT id FROM sessions WHERE user_id = $1 AND ended_at IS NULL AND close_json IS NULL AND loop_state <> '{}'::jsonb AND mode <> 'review'",
          [USER_LOOP],
        );
        expect(stillOpen.map((session) => session.id).sort()).toEqual([oldSession, freshSession].sort());
      } finally {
        release();
        await context.close();
      }
    });
  }
}

for (const recovery of [{ width: 390, pending: false }, { width: 1440, pending: true }, { width: 390, pending: true }]) {
for (const action of ["retry", "end"] as const) {
  test(`pending feedback can ${action} at ${recovery.width}px with ${recovery.pending ? "durable interrupted-worker" : "legacy"} state`, async ({ browser }) => {
    test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
    // Explicitly synthetic, already-graded-but-undelivered starting state.
    // Installed BEFORE browser activity: no learner outcome/evidence is forged
    // after a turn, and every retry, rejection and close below is a real route.
    const sessionId = `e2e-pending-feedback-${action}-${recovery.width}-${recovery.pending}`;
    const itemId = "rich-check-binary-free-d1";
    const [{ question_hash: hash }] = await queryRaw("SELECT question_hash FROM check_items WHERE id = $1", [itemId]) as { question_hash: string }[];
    expect(hash).toBeTruthy();
    const now = Date.now() / 1000;
    const entry = {
      check_item_id: itemId, node_id: "rich-node-loop-binary", rung: 1,
      attempts: 0, attempted_at: [], wrong: 1, first_shown_at: now - 90,
      last_rung_at: null, taught: true, showed_work: false, exam_mode: false,
      graded_at: now - 60, graded: 1, last_correct: false, last_verdict: "not_yet",
      first_attempt_correct: false, max_rung: 1, assisted: true,
      channel: "free_response", confidence: 0.9, grader_backend: "gemini",
      fsrs_rating: 1, p_before: 0.5, feedback_given: false,
    };
    const fixture = { phase: "teach", plan: { approved: ["rich-node-loop-binary"], cursor: 0 },
      concept: "rich-node-loop-binary", teach_turns: 0, concept_checks: 0,
      ...(recovery.pending ? { turn_activity: { id: "worker-that-no-longer-exists", state: "pending", at: now - 60 } } : {}),
      current: hash, steps: { [hash]: entry } };
    await queryRaw(
      `INSERT INTO sessions (id, user_id, mode, topic, offering_id, started_at, loop_state)
       VALUES ($1, $2, 'socratic', 'Synthetic pending feedback fixture', 'rich-off-cs101-s26', now(), $3::jsonb)`,
      [sessionId, USER_LOOP, JSON.stringify(fixture)],
    );
    const evidenceCount = async () => (await queryRaw(
      "SELECT count(*)::int AS n FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id WHERE g.user_id = $1 AND e.event_type = 'evidence'",
      [USER_LOOP],
    ))[0].n;
    const baselineEvidence = await evidenceCount();
    const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
    const answerPosts: string[] = [];
    let chatPosts = 0;
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (request.method() !== "POST") return;
      if (path.startsWith("/api/learn/loop/check/answer")) answerPosts.push(path);
      if (path === "/api/learn/loop/chat/stream") chatPosts += 1;
    });
    try {
      await page.setViewportSize({ width: recovery.width, height: 844 });
      await page.goto(`/learn?course=rich-course-cs101&resume=${sessionId}`);
      const phase = page.getByTestId("loop-phase");
      await expect(phase).toHaveAttribute("data-session-id", sessionId);
      await expect(phase).toHaveAttribute("data-phase", "feedback");
      const retry = page.getByTestId("loop-continue");
      await expect(retry).toHaveText("Retry feedback");
      await expect(retry).toBeEnabled();
      await expect(page.getByTestId("loop-check-me")).toBeDisabled();
      await expect(page.getByTestId("loop-close-button")).toBeEnabled();
      const before = (await queryRaw("SELECT loop_state FROM sessions WHERE id = $1", [sessionId]))[0].loop_state;
      const blocked = await page.request.post("/api/learn/loop/check/next", { data: { session_id: sessionId, user_id: USER_LOOP } });
      expect(blocked.status()).toBe(409);
      expect(await blocked.json()).toMatchObject({ detail: "feedback pending; retry feedback before another check" });
      expect((await queryRaw("SELECT loop_state FROM sessions WHERE id = $1", [sessionId]))[0].loop_state).toEqual(before);
      expect(await evidenceCount()).toBe(baselineEvidence);

      if (action === "retry") {
        const ticket = await markLoopStream(page, "/api/learn/loop/chat/stream");
        const request = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/learn/loop/chat/stream");
        await retry.click();
        expect((await request).postDataJSON()).toMatchObject({ session_id: sessionId, user_id: USER_LOOP, message: "Let's continue." });
        const recovered = await expectCompletedLoopTurn(page, ticket, [LOOP_FEEDBACK_BODY]);
        expect(recovered.phase).toBe("feedback");
        await skipSelfExplain(page);
        await expect(retry).toHaveText("Continue");
        await expect(page.getByTestId("loop-check-me")).toBeEnabled();
        const after = (await queryRaw("SELECT loop_state FROM sessions WHERE id = $1", [sessionId]))[0].loop_state as {
          current: string | null; concept_checks: number; steps: Record<string, typeof entry>;
          turn_activity: { id: string; state: string; at: number };
        };
        expect(after.current).toBeNull();
        expect(after.concept_checks).toBe(1);
        expect(after.steps[hash]).toMatchObject({ ...entry, feedback_given: true });
        expect(after.turn_activity.state).toBe("complete");
        expect(after.turn_activity.id).not.toBe("worker-that-no-longer-exists");
        const next = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/learn/loop/check/next");
        await skipSelfExplain(page);
        await page.getByTestId("loop-check-me").click();
        expect((await next).status()).toBe(200);
        await expect(liveCheck(page)).toBeVisible();
        await expect(liveCheck(page)).not.toHaveAttribute("data-question-hash", hash);
        expect(chatPosts).toBe(1);
      } else {
        const closed = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/learn/loop/close");
        await page.getByTestId("loop-close-button").click();
        const result = await closed;
        expect(result.status()).toBe(200);
        expect(await result.json()).toMatchObject({ close_phase: "feedback" });
        await expect(phase).toHaveAttribute("data-phase", "close");
        const after = (await queryRaw("SELECT loop_state FROM sessions WHERE id = $1", [sessionId]))[0].loop_state as { steps: Record<string, typeof entry> };
        expect(after.steps[hash]).toMatchObject(entry); // Early close does not pretend feedback was delivered.
        expect(chatPosts).toBe(0);
      }
      expect(answerPosts).toEqual([]);
      expect(await evidenceCount()).toBe(baselineEvidence);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    } finally { await context.close(); }
  });
}
}

/** Spec §13 A121's shared walk: the check-in greeting (a template, never a
 *  model turn), probe → plan, the first teach turn (its question open), then
 *  the student's chat reply — the second teach turn, which poses the concept's
 *  check. Returns the session and the decrypted assistant rows once all four
 *  have landed (the opener, the first teach turn, the check-posing turn, the
 *  check pose), and asserts that turn reached the client exactly as `served`. */
async function walkToTheCheckPosingTurn(page: Page, reply: string, served: string) {
  const P = await learningParams(["PROBE_SESSION_CAP", "LOOP_TEACH_TURNS_BEFORE_CHECK"]);
  // the journey's second teach turn is the one that poses the concept's check
  expect(Number(P.LOOP_TEACH_TURNS_BEFORE_CHECK)).toBe(2);
  await openLearn(page);
  // (1) The probe-phase opener is a template: a welcome and the check-in's
  // intro — no model turn, nothing taught, no question before the pretest.
  const greeting = page.getByTestId("tutor-messages").getByTestId("tutor-turn").first();
  await expect(greeting).toContainText(LOOP_PROBE_OPENER);
  expect(await greeting.textContent()).not.toContain("?");
  await expect(liveProbe(page)).toBeVisible();
  expect(await page.getByText("[e2e-function-model]").count()).toBe(0);

  await walkProbeAndPlan(page, P);
  const phase = page.getByTestId("loop-phase");
  const sessionId = await phase.getAttribute("data-session-id");
  expect(sessionId).toBeTruthy();
  await expect(liveCheck(page)).toHaveCount(0);

  // (2) The second teach turn poses the check, so it asks nothing itself: the
  // check card is the one open prompt.
  const turn = await markLoopStream(page, "/api/learn/loop/chat/stream");
  await sendInComposer(page, reply);
  await expectCompletedLoopTurn(page, turn, [served]);
  await expect(liveCheck(page)).toBeVisible();
  await expect(liveCheck(page)).toContainText(LOOP_PROBE_PROMPT);
  await expect(phase).toHaveAttribute("data-phase", "check");
  await expectTurn(page, served);

  // The persisted turns, decrypted (polled: the rows land with the turn's
  // completion).
  let rows: { content: string }[] = [];
  await expect
    .poll(async () => {
      rows = (await queryRaw(
        "SELECT content FROM messages WHERE session_id = $1 AND role = 'assistant' ORDER BY created_at ASC",
        [sessionId],
      )) as { content: string }[];
      return rows.length;
    }, { timeout: DB_POLL_TIMEOUT_MS })
    .toBe(4); // the opener, the first teach turn, the check-posing turn, the check pose
  const texts = await decryptTexts(rows.map((row) => ({
    value: row.content, table: "messages", column: "content", row: sessionId ?? "",
  })));
  expect(texts[0]).toBe(LOOP_PROBE_OPENER);
  expect(texts).toContain(LOOP_TUTOR_REPLY);
  expect(texts).toContain(served);
  expect(served).not.toContain("?");
  const [session] = (await queryRaw("SELECT loop_state FROM sessions WHERE id = $1", [sessionId])) as {
    loop_state: { current?: string | null; open_question?: boolean };
  }[];
  expect(session.loop_state.current).toBeTruthy();
  expect(session.loop_state.open_question).toBe(false);
  return texts;
}

test("spec §13 A121: the check-in opens without teaching, and the reply to the tutor's question gets its verdict first, from the turn that poses the check", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    // (3) The student answers the first teach turn's question in chat, so the
    // next turn opens with the verdict line, then the key idea unlabelled and the
    // body — and, as it poses the check, no question.
    const texts = await walkToTheCheckPosingTurn(
      page, `It needs an input that stops it. ${CHAT_ANSWER_TOKEN}`, LOOP_ANSWER_REPLY,
    );
    const verdictTurn = texts.find((text) => text.startsWith("That's right."));
    expect(verdictTurn).toBe(LOOP_ANSWER_REPLY);
    expect(verdictTurn).not.toContain("Key idea:");
  } finally {
    await context.close();
  }
});

/** The student's evidence rows (event_type 'evidence'), through their graph nodes. */
async function evidenceCount(userId: string): Promise<number> {
  const [row] = (await queryRaw(
    `SELECT count(*)::int AS n FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id
      WHERE g.user_id = $1 AND e.event_type = 'evidence'`,
    [userId],
  )) as { n: number }[];
  return Number(row.n);
}

test("spec §13 A138: a new segment opens on an ungraded guess, its answer follows at once, and nothing is graded", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await openLearn(page);
    await walkProbeAndPlan(page, P, false);
    // After the check-in, so it still asks only the seeded free-text items: a
    // fresh multiple-choice pool the segment's guess can draw from while the
    // segment's checks keep theirs. Close-beat free/teachback refill so the
    // post-guess Check me still has a generative item (probe keeps one reserve).
    await seedTeachPromptItems();
    await seedCloseBeatItems();
    const phase = page.getByTestId("loop-phase");
    await page.getByTestId("loop-plan-approve").click();
    await expect(phase).toHaveAttribute("data-phase", "teach");

    // The segment opens on its guess: one open prompt, no "Start with".
    const card = page.getByTestId("loop-prequestion");
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("data-format", "mc_reason");
    await expect(card).toHaveAttribute("data-answered", "false");
    await expect(card).toContainText("Not graded");
    await expect(card).toHaveAttribute("data-graded", "false");
    await expect(page.getByTestId("loop-prequestion-option-B")).toContainText(PREQUESTION_ANSWER);
    const guessHash = await card.getAttribute("data-question-hash");
    expect(guessHash).toBeTruthy();
    const sessionId = await phase.getAttribute("data-session-id");
    expect(sessionId).toBeTruthy();
    const evidenceBefore = await evidenceCount(USER_LOOP);
    const [posed] = (await queryRaw(
      `SELECT loop_state->'prequestion'->(loop_state->>'concept')->>'check_item_id' AS id FROM sessions WHERE id = $1`,
      [sessionId],
    )) as { id: string }[];
    const answerLead = prequestionAnswerLead(posed.id);

    // A wrong guess (A); the answer and its explanation follow in the same stream.
    await page.getByTestId("loop-prequestion-option-A").click();
    const explained = await markLoopStream(page, "/api/learn/loop/prequestion/answer/stream");
    await page.getByTestId("loop-prequestion-submit").click();
    const replyParts = [answerLead, ...LOOP_PREQUESTION_REPLY.split("\n\n")];
    const result = await expectCompletedLoopTurn(page, explained, replyParts);
    expect(result.graded).not.toBe(true); // never graded
    await expect(card).toHaveCount(0);
    await expectTurn(page, `${answerLead}\n\n${LOOP_PREQUESTION_REPLY}`);
    await expect(page.getByTestId("loop-messages")).toContainText("My guess: A");
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0);

    // The guess is stored encrypted, with no evidence anywhere.
    const rows = (await queryRaw(
      `SELECT question_hash, no_idea, guess_json, session_id, node_id FROM learning_prequestions WHERE user_id = $1`,
      [USER_LOOP],
    )) as { question_hash: string; no_idea: boolean; guess_json: string | null; session_id: string; node_id: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ question_hash: guessHash, no_idea: false, session_id: sessionId });
    expect(rows[0].guess_json).toBeTruthy();
    expect(rows[0].guess_json).not.toContain("option"); // ciphertext at rest
    expect(JSON.parse(await decryptText({
      value: rows[0].guess_json!, table: "learning_prequestions", column: "guess_json",
      row: [USER_LOOP, rows[0].session_id, rows[0].node_id],
    }))).toMatchObject({ option: "A" });
    const [onItem] = (await queryRaw(
      `SELECT count(*)::int AS n FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id
        WHERE g.user_id = $1 AND e.event_type = 'evidence' AND e.question_hash = $2`,
      [USER_LOOP, guessHash],
    )) as { n: number }[];
    expect(Number(onItem.n)).toBe(0);
    expect(await evidenceCount(USER_LOOP)).toBe(evidenceBefore); // no BKT/FSRS movement from the guess
    // ...and its answer, once shown, makes the item exposed for good (A88's durable reveal).
    // While the card was open the item was a POSED item (the served-text scan's
    // set); the answer spent it, so that 'posed' row is closed (review fix).
    const reveals = (await queryRaw(
      `SELECT kind, source, graded_at IS NOT NULL AS closed FROM learning_reveals
        WHERE user_id = $1 AND question_hash = $2 ORDER BY kind`,
      [USER_LOOP, guessHash],
    )) as { kind: string; source: string; closed: boolean }[];
    expect(reveals).toEqual([
      { kind: "posed", source: "prequestion", closed: true },
      { kind: "reveal", source: "prequestion", closed: false },
    ]);
    const [doc] = (await queryRaw(
      `SELECT loop_state->>'concept' AS concept, loop_state->'prequestion' AS prequestion FROM sessions WHERE id = $1`,
      [sessionId],
    )) as { concept: string; prequestion: Record<string, { status: string; question_hash: string }> }[];
    expect(doc.prequestion[doc.concept]).toMatchObject({ status: "resolved", question_hash: guessHash });

    // The segment's checks never serve the guessed item.
    await expect(page.getByTestId("loop-check-me")).toBeEnabled();
    const checkNext = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/check/next");
    await skipSelfExplain(page);
    await page.getByTestId("loop-check-me").click();
    const next = await (await checkNext).json();
    expect(next.check, JSON.stringify(next)).toBeTruthy();
    const check = liveCheck(page);
    await expect(check).toBeVisible();
    expect(await check.getAttribute("data-question-hash")).not.toBe(guessHash);

    // The learn_loop oracle: the answer the explanation states counts as released
    // by the answered guess, so no pre-release leak is reported.
    const oracle = await runOracle(["--check", "learn_loop"]);
    expect(oracle.findings, oracle.stderr).toEqual([]);
  } finally {
    await context.close();
  }
});

test("spec §13 A139: the worked example asks why its steps follow; the reply is stored and never graded", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await openLearn(page);
    await walkProbeAndPlan(page, P);

    // spec §13 A122: this novice's first check opens on its worked example (H4),
    // asked for at once — and that hint's question is the
    // "why" prompt, served by code (juncture worked_example).
    await skipSelfExplain(page);
    await page.getByTestId("loop-check-me").click();
    const check = liveCheck(page);
    await expect(check).toBeVisible();
    const hintReply = liveCheckCard(page).getByTestId("loop-hint-reply");
    await expect(hintReply).toContainText(LOOP_HINT_BODY);
    await expect(hintReply).toContainText(WORKED_EXAMPLE_PROMPT);
    expect(((await hintReply.textContent()) ?? "").trim().endsWith(WORKED_EXAMPLE_PROMPT)).toBe(true);
    const prompt = page.getByTestId("loop-self-explain");
    await expect(prompt).toBeVisible();
    await expect(prompt).toHaveAttribute("data-juncture", "worked_example");
    await expect(page.getByTestId("loop-self-explain-prompt")).toHaveText(WORKED_EXAMPLE_PROMPT);
    // ungraded, so right after the check's turn, never inside it
    await expect(liveCheckCard(page).getByTestId("loop-self-explain")).toHaveCount(0);
    await expect(page.locator('[data-testid="loop-check-card"]:not([data-answered="true"]) ~ * [data-testid="loop-self-explain"]')).toHaveCount(1);

    const sessionId = await page.getByTestId("loop-phase").getAttribute("data-session-id");
    expect(sessionId).toBeTruthy();
    const evidenceBefore = await evidenceCount(USER_LOOP);
    const reply = "Each step applies the same rule to the next bit.";
    await page.getByTestId("loop-self-explain-input").fill(reply);
    const sent = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/self-explain");
    await page.getByTestId("loop-self-explain-send").click();
    expect((await sent).status()).toBe(200);
    await expect(page.getByTestId("loop-self-explain-saved")).toHaveText("Saved — thanks.");
    await expect(prompt).toHaveCount(0);
    await expect(check).toBeVisible(); // the check is still open: the reply graded nothing

    // Stored encrypted with its juncture; never evidence.
    const rows = (await queryRaw(
      `SELECT id, juncture, status, reply_chars, reply_text, session_id FROM learning_self_explanations WHERE user_id = $1`,
      [USER_LOOP],
    )) as { id: string; juncture: string; status: string; reply_chars: number; reply_text: string; session_id: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ juncture: "worked_example", status: "replied", session_id: sessionId });
    expect(Number(rows[0].reply_chars)).toBe(reply.length);
    expect(rows[0].reply_text).not.toContain(reply); // ciphertext at rest
    expect(await decryptText({
      value: rows[0].reply_text, table: "learning_self_explanations", column: "reply_text", row: rows[0].id,
    })).toBe(reply);
    expect(await evidenceCount(USER_LOOP)).toBe(evidenceBefore);

    // The next tutor turn acknowledges the reply (the function-mode
    // seam answers with its fixed line), and asks no second "why" on the concept.
    const graded = await markLoopStream(page, "/api/learn/loop/check/answer/stream");
    await sendInComposer(page, `working: ${GRADER_CORRECT_TOKEN}`);
    const result = await expectCompletedLoopTurn(page, graded, [LOOP_SELF_EXPLAIN_ACK_BODY]);
    expect(result.graded).toBe(true);
    await expect(page.getByTestId("loop-messages")).toContainText(LOOP_SELF_EXPLAIN_ACK_BODY);
    await expect(page.getByTestId("loop-self-explain")).toHaveCount(0);
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("budget cap: tutor chat pauses on /learn; review still serves and grades on /study", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const { context, page } = await signIn(browser, USER_CAPPED, "Casey Cap");

  // ── /learn: the tutor pauses (spec §3.5 hard level; §13 A20/A26) ─────────
  await openLearn(page);
  await expect(page.getByTestId("loop-phase")).toBeVisible();
  const banner = page.getByTestId("loop-budget-paused");
  // spec §13 A27: at the hard level PKG-07's opener is a template (tier none, no model call)
  // that carries the pause notice — never a 429 — so the banner shows AND the probe still
  // runs (spec §3.5: the probe keeps working at the hard level; grading has its own cap).
  await expect(banner).toBeVisible();
  await expect(liveProbe(page)).toBeVisible();
  // #866 K35: a $ cap holds checks on novice-band concepts too (A20), and says so
  await expect(banner).toContainText("Review keeps working, but checks on concepts you're just starting are paused too");
  await expect(banner).toContainText("Tutor chat paused until"); // the daily copy (A39: not session-capped)
  expect(await banner.getAttribute("data-reset-at")).toBeTruthy();
  // Nothing is "due" (tutor-plans-ui.md rule 2): the banner links nowhere.
  await expect(page.getByTestId("loop-budget-study-link")).toHaveCount(0);
  expect(await page.getByText("[e2e-function-model]").count()).toBe(0); // no model turn ran

  // ── /study: review keeps working at the hard level ───────────────────────
  // The queue opens from the Study hub's Flashcards card ("Review now"), in its modal.
  await page.goto("/study");
  await page.getByTestId("study-tool-review").click();
  await expect(page.getByTestId("review-due-panel")).toBeVisible();
  await expect(page.getByTestId("review-item")).toContainText(CAPPED_CARD_FRONT);
  await page.getByTestId("review-flip").click();
  await page.getByTestId("review-rate-3").click();
  await expect(page.getByTestId("review-hint")).toBeVisible();
  await expect
    .poll(
      async () =>
        (
          (await queryRaw(
            `SELECT count(*)::int AS n FROM events WHERE user_id = $1 AND event_type = 'review.graded'`,
            [USER_CAPPED],
          )) as { n: number }[]
        )[0].n,
      { timeout: DB_POLL_TIMEOUT_MS },
    )
    .toBe(1);
  const card = (await queryRaw(`SELECT reps, due_at FROM flashcards WHERE id = $1`, [CAPPED_CARD_ID])) as {
    reps: number;
    due_at: string;
  }[];
  expect(Number(card[0].reps)).toBe(1);
  expect(new Date(card[0].due_at).getTime()).toBeGreaterThan(Date.now());

  await context.close();
});

test("Study: a never-rated card is a new card, and the queue keeps the student's local day (#866 K14, K17)", async ({ browser }) => {
  // The capped user's one seeded card, never rated: due_at NULL enters the review
  // pool (spec §13 A74) as a NEW card, not a review that is due.
  await queryRaw(
    `UPDATE flashcards SET due_at = NULL, fsrs_s = NULL, fsrs_d = NULL, reps = 0, last_reviewed_at = NULL WHERE id = $1`,
    [CAPPED_CARD_ID],
  );
  const { context, page } = await signIn(browser, USER_CAPPED, "Casey Cap");
  // With a course the hub's one way into the queue is the Flashcards card's
  // "Review now" (#1030, owner 2026-12-11), shown only with reviews DUE, and a
  // new card is not due (K14). So the student also has one card due today,
  // rated before (imported through the app, so its text is sealed as the app
  // seals it): the queue serves it first, new cards being last in DASH order.
  const imported = await page.request.post("/api/flashcards/import/commit", {
    data: { user_id: USER_CAPPED, course_id: LOOP_COURSE, topic: "Binary Numbers", cards: [{ front: DUE_CARD_FRONT, back: "8 bits." }], dedup: false },
  });
  expect(imported.ok()).toBe(true);
  expect(((await imported.json()) as { inserted: number }).inserted).toBe(1);
  await queryRaw(
    `UPDATE flashcards SET fsrs_s = 5, fsrs_d = 5, reps = 1, last_rating = 3,
            last_reviewed_at = now() - interval '6 days', due_at = now() - interval '1 hour'
      WHERE user_id = $1 AND id <> $2`,
    [USER_CAPPED, CAPPED_CARD_ID],
  );
  await page.goto("/study");
  // The queue opens from the Study hub's Flashcards card ("Review now"), in its
  // modal; the card counts the due review only, never the new card (K14).
  await expect(page.getByTestId("study-tool-status-cards")).toHaveText(/^1 review due/);
  const served = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/review/next");
  await page.getByTestId("study-tool-review").click();
  const response = await served;
  // K17: the review is keyed on the student's local day (JS getTimezoneOffset)
  const offset = await page.evaluate(() => new Date().getTimezoneOffset());
  expect(new URL(response.url()).searchParams.get("tz_offset_min")).toBe(String(offset));
  const body = (await response.json()) as { due_total: number; new_total: number; item: { id: string; new?: boolean } | null };
  expect(body.due_total).toBe(2);
  expect(body.new_total).toBe(1);
  // the due review first, and it is no new card
  await expect(page.getByTestId("review-item")).toContainText(DUE_CARD_FRONT);
  await expect(page.getByTestId("review-new-card")).toHaveCount(0);
  await page.getByTestId("review-flip").click();
  await page.getByTestId("review-rate-3").click();
  await page.getByTestId("review-next").click();
  // then the never-rated card, as a new card
  await expect(page.getByTestId("review-item")).toContainText(CAPPED_CARD_FRONT);
  await expect(page.getByTestId("review-new-card")).toHaveText("New card");
  await page.getByTestId("review-flip").click();
  await page.getByTestId("review-rate-3").click();
  await expect(page.getByTestId("review-hint")).toBeVisible();
  await expect
    .poll(async () => ((await queryRaw(`SELECT due_at FROM flashcards WHERE id = $1`, [CAPPED_CARD_ID])) as { due_at: string | null }[])[0].due_at, {
      timeout: DB_POLL_TIMEOUT_MS,
    })
    .not.toBeNull();
  await context.close();
});

test("Study: a check the grader could not grade moves on and comes back with what was typed (#866 K16)", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  // The real queue (no stubs): one due concept with a seeded check item and the
  // capped user's due card. The concept's R is the lower, so DASH serves its check
  // first; proficient, so the $ cap's novice pause (A20) does not hold it.
  const node = "rich-node-capped-binary";
  await queryRaw(
    `INSERT INTO learner_state (user_id, node_id, p_known, fsrs_d, fsrs_s, fsrs_last_review_at, fsrs_due_at)
     VALUES ($1, $2, 0.97, 5, 200, now() - interval '20 days', now() - interval '1 hour')`,
    [USER_CAPPED, node],
  );
  await queryRaw(
    `UPDATE flashcards SET fsrs_s = 5000, fsrs_d = 5, reps = 3, last_rating = 3,
            last_reviewed_at = now() - interval '1 day', due_at = now() - interval '1 hour'
      WHERE id = $1`,
    [CAPPED_CARD_ID],
  );
  const { context, page } = await signIn(browser, USER_CAPPED, "Casey Cap");
  try {
    await page.goto("/study");
    await page.getByTestId("study-tool-review").click();
    await expect(page.getByTestId("review-item")).toContainText("Binary Numbers");
    // The function-mode grader is unsure on this token on both slots: unavailable
    const typed = `a binary digit ${GRADER_UNSURE_TOKEN}`;
    await page.getByRole("textbox", { name: "Your answer" }).fill(typed);
    await page.getByTestId("review-submit").click();
    await expect(page.getByTestId("review-hint")).toContainText("comes back after the rest of today's review");
    // the claim was given back and the open entry marked, never closed or recorded
    const open = (await queryRaw(
      `SELECT loop_state->'open'->$2->>'unavailable_at' AS unavailable_at,
              loop_state->'open'->$2->>'graded_at' AS graded_at
         FROM sessions WHERE user_id = $1 AND loop_state->'open' ? $2`,
      [USER_CAPPED, node],
    )) as { unavailable_at: string | null; graded_at: string | null }[];
    expect(open).toHaveLength(1);
    expect(open[0].unavailable_at).not.toBeNull();
    expect(open[0].graded_at).toBeNull();
    // Next serves the rest of the queue first: the card
    await page.getByTestId("review-next").click();
    await expect(page.getByTestId("review-item")).toContainText(CAPPED_CARD_FRONT);
    await page.getByTestId("review-flip").click();
    await page.getByTestId("review-rate-3").click();
    await page.getByTestId("review-next").click();
    // then the same check again (A70: the only item served for its concept), with what was typed
    await expect(page.getByTestId("review-item")).toContainText("Binary Numbers");
    await expect(page.getByRole("textbox", { name: "Your answer" })).toHaveValue(typed);
    const evidence = (await queryRaw(
      `SELECT count(*)::int AS n FROM node_mastery_events WHERE node_id = $1 AND event_type = 'evidence'`,
      [node],
    )) as { n: number }[];
    expect(evidence[0].n).toBe(0); // an ungraded answer moved nothing
  } finally {
    await context.close();
  }
});

// The loop is every student's Tutor: no flag, no kill switch, no legacy screen.
test("every student gets the loop", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sapling_disclaimer_ack", "true");
  });
  await page.goto("/learn");
  // The default fixture user is an ordinary seeded student (rich-user-active).
  await expect(page.getByTestId("loop-phase")).toBeVisible();
});

// UI regression coverage; the deterministic function model supplies all lesson
// and grading text. This exercises navigation/forms at a real phone width,
// rather than inferring mobile usability from the component's desktop tests.
test("phone learner can check in, answer a check and reach wrap-up without horizontal overflow", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  await page.setViewportSize({ width: 320, height: 740 });
  await openLearn(page);
  const phase = page.getByTestId("loop-phase");
  await expect(liveProbe(page)).toBeVisible();
  await expect(page.getByTestId("tutor-input")).toHaveAttribute("placeholder", "Type your answer…");
  await expect(page.getByTestId("artifact-pane")).toHaveCount(0);
  expect(await phase.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await walkProbeAndPlan(page, P);
  const posed = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/check/next");
  await skipSelfExplain(page);
  await page.getByTestId("loop-check-me").click();
  await expect(liveCheck(page)).toBeVisible();
  if ((await (await posed).json()).check?.worked_first) {
    // spec §13 A122: the worked example is asked for first; read it before answering
    // (a learner does — and the answer's feedback turn then never races its turn)
    await expect(liveCheckCard(page).getByTestId("loop-hint-reply")).toBeVisible();
    await expect(page.getByTestId("tutor-input")).toBeEnabled();
  }
  await sendInComposer(page, `working: ${GRADER_CORRECT_TOKEN}`);
  await expect(phase).toHaveAttribute("data-phase", "feedback");
  await expect(page.getByTestId("loop-messages")).toContainText(LOOP_FEEDBACK_BODY);
  expect(await phase.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // Wrap up waits for the feedback turn's stream to end (the server saves the turn
  // before `done`); a close inside that window lost the turn to a 409 (logscan)
  await expect(page.getByTestId("loop-close-button")).toBeEnabled();
  await page.getByTestId("loop-close-button").click();
  await expect(page.getByTestId("loop-wrapup-v2")).toBeVisible();
  // The way on is the read-only bar under it: New session.
  if (await page.getByTestId("loop-close-rating").isVisible()) await page.getByTestId("loop-close-rating-3").click();
  await expect(page.getByTestId("loop-readonly-new-session")).toBeVisible();
  expect(await phase.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await context.close();
});

test("switching sessions cancels a pending tutor stream and retains the chosen session", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  await openLearn(page);
  await walkProbeAndPlan(page, P);
  const phase = page.getByTestId("loop-phase");
  const original = await phase.getAttribute("data-session-id");
  expect(original).toBeTruthy();
  const [{ offering_id: offeringId }] = (await queryRaw("SELECT offering_id FROM sessions WHERE id = $1", [original])) as { offering_id: string }[];
  // A second genuinely open loop session, as another tab could have started.
  await queryRaw(
    `INSERT INTO sessions (id, user_id, mode, topic, offering_id, started_at, loop_state)
     VALUES ('e2e-loop-other-session', $1, 'socratic', 'Other session', $2, now() + interval '1 minute', '{"phase":"teach"}'::jsonb)`,
    [USER_LOOP, offeringId],
  );
  await page.reload();
  // both are plan-less sessions: the Tutor sidebar lists them under Chats
  await expect(page.getByTestId("tutor-side-chat-e2e-loop-other-session")).toBeVisible();
  await page.getByTestId(`tutor-side-chat-${original}`).click();
  await expect(phase).toHaveAttribute("data-session-id", original!);
  let release = () => {};
  let entered = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const requested = new Promise<void>((resolve) => { entered = resolve; });
  await page.route("**/api/learn/loop/chat/stream", async (route) => {
    entered();
    await held;
    try {
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'data: {"type":"token","data":{"delta":"STALE_SESSION_FEEDBACK"}}\n\ndata: {"type":"done","data":{"reply":"STALE_SESSION_FEEDBACK","phase":"feedback","graph_update":{},"mastery_changes":[]}}\n\n',
      });
    } catch {
      // Chromium can discard the intercepted request after AbortController.
    }
  });
  await sendInComposer(page, "Explain this concept");
  await requested;
  const aborted = page.waitForEvent("requestfailed", (request) => request.url().includes("/api/learn/loop/chat/stream"));
  await page.getByTestId("tutor-side-chat-e2e-loop-other-session").click();
  expect((await aborted).failure()?.errorText).toContain("ERR_ABORTED");
  await expect(phase).toHaveAttribute("data-session-id", "e2e-loop-other-session");
  release();
  await expect(phase).toHaveAttribute("data-phase", "teach");
  await expect(page.getByText("STALE_SESSION_FEEDBACK", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
  await context.close();
});

test("a phone learner confirms a goal, sees prerequisite planning and retains it after reload", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  await page.setViewportSize({ width: 320, height: 740 });
  const planned = trackPlan(page);
  await openLearn(page);
  const phase = page.getByTestId("loop-phase");
  // The goal is set at the plan ("Set goal" beside "Start this plan").
  await idkThroughCheckIn(page, Number(P.PROBE_SESSION_CAP));
  await expect(phase).toHaveAttribute("data-phase", "plan");
  await expect(page.getByTestId("loop-set-goal")).toBeEnabled();
  await page.getByTestId("loop-set-goal").click();
  const editor = page.getByRole("form", { name: "Learning goal" });
  const objective = "Understand how bitwise operators use binary numbers";
  await editor.getByRole("textbox", { name: /Your goal in your own words/ }).fill(objective);
  await expect(editor.getByTestId("loop-goal-save")).toBeDisabled(); // prose does not infer targets
  await editor.getByRole("checkbox", { name: "Bitwise Operators", exact: true }).check();
  const goalResponse = page.waitForResponse((response) => response.url().includes("/api/learn/loop/goal") && response.request().method() === "POST");
  await editor.getByTestId("loop-goal-save").click();
  const scoped = await (await goalResponse).json();
  expect(scoped.goal.text).toBe(objective);
  expect(scoped.goal.target_node_ids).toHaveLength(1);
  expect(scoped.goal_version).toBeGreaterThan(0);
  expect(await phase.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // Honest unknown answers produce foundational work; they do not pretend the
  // learner mastered the target just to make a goal-specific plan appear.
  await idkThroughCheckIn(page, Number(P.PROBE_SESSION_CAP));
  await expect(phase).toHaveAttribute("data-phase", "plan");
  // The plan turn says where the check-in left the student; today's plan
  // plans the goal's prerequisite.
  await expect(page.getByTestId("loop-plan-intro")).toBeVisible();
  const plannedNow = async () => planned() ?? [];
  await expect.poll(plannedNow).toContain("rich-node-loop-binary");
  expect(await plannedNow()).not.toContain("rich-node-loop-twos");
  expect(await phase.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  const sessionId = await phase.getAttribute("data-session-id");
  const [stored] = await queryRaw("SELECT loop_state FROM sessions WHERE id = $1", [sessionId]);
  expect(JSON.stringify(stored.loop_state)).not.toContain(objective); // goal prose is encrypted, IDs remain usable
  await reopen(page, sessionId!);
  await expect(phase).toHaveAttribute("data-session-id", sessionId!);
  await expect(phase).toHaveAttribute("data-phase", "plan");
  await expect.poll(plannedNow).toContain("rich-node-loop-binary");
  const approval = page.waitForRequest((request) => request.url().includes("/api/learn/loop/plan/approve"));
  await page.getByTestId("loop-plan-approve").click();
  expect((await approval).postDataJSON().goal_version).toBe(scoped.goal_version);
  await expect(phase).toHaveAttribute("data-phase", "teach");
  await expect(page.getByTestId("loop-set-goal")).toHaveCount(0); // locked once teaching begins
  await context.close();
});

test("an answer waits for an earned hint in flight, and a graded check shows no hint after it", async ({ browser }) => {
  // #866 K09: once the server has granted (and charged) a hint, Submit and
  // "I don't know" wait for it, so the old race — a late hint landing on a
  // check already graded — can no longer be started from the UI. This pins
  // what the UI now promises: the answer controls hold while the hint loads,
  // the hint arrives on the open check, and "I don't know" then grades it with
  // no hint left behind on the graded check.
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP", "GATE_INDEPENDENT_MIN_S_NOVICE"]);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let actionStarted = false;
  await page.route("**/api/learn/loop/action", async (route) => {
    actionStarted = true;
    await held;
    try {
      await route.continue();
    } catch { /* the context may have closed after an earlier assertion */ }
  });
  try {
    await openLearn(page);
    await walkProbeAndPlan(page, P);
    // Probe keeps one practice reserve; refill so Check me still has an item.
    await seedCloseBeatItems();
    await skipSelfExplain(page);
    await page.getByTestId("loop-check-me").click();
    await expect(liveCheck(page)).toBeVisible();
    const hint = page.getByTestId("loop-hint-button");
    // The server must grant the hint — for this novice on a concept with no
    // prerequisite edge that is the worked example, granted first and asked for
    // by the client at once (spec §13 A122); otherwise the real attempt/dwell
    // gate. Only its response is held, modeling an in-flight action.
    await expect.poll(async () => {
      if (!actionStarted && await hint.isEnabled()) await hint.click();
      return actionStarted;
    }, { timeout: Number(P.GATE_INDEPENDENT_MIN_S_NOVICE) * 1000 + GATE_POLL_MARGIN_MS, intervals: [100, 500] }).toBe(true);
    // K09: the charged hint is in flight, so the answer controls wait for it.
    await expect(page.getByTestId("loop-attempt-idk")).toBeDisabled();
    await expect(page.getByTestId("tutor-send")).toBeDisabled();
    const delivered = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/learn/loop/action");
    release();
    await (await delivered).finished();
    // The hint lands on the check it was earned for, while that check is open.
    await expect(liveCheck(page)).toBeVisible();
    await expect(liveCheckCard(page).getByTestId("loop-hint-reply")).toBeVisible();
    await expect(page.getByTestId("loop-attempt-idk")).toBeEnabled();
    await page.getByTestId("loop-attempt-idk").click();
    await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-phase", "feedback");
    await expect(page.getByTestId("loop-continue")).toBeVisible();
    // The graded check is closed for good: neither it nor its hint comes back.
    await expect(liveCheck(page)).toHaveCount(0);
    await expect(liveCheckCard(page)).toHaveCount(0);
  } finally {
    release();
    await context.close();
  }
});

test("phone retention entry creates no pose until requested and respects real delayed eligibility", async ({ browser }) => {
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  await page.setViewportSize({ width: 320, height: 844 });
  let opens = 0;
  page.on("request", (request) => { if (new URL(request.url()).pathname === "/api/learn/loop/posttest/start") opens += 1; });
  // The hub with a course has no Review box (owner, 2026-12-11): the check's
  // entry is the retention deep link (the nav dot's and the Dashboard's),
  // which opens it in the hub's modal.
  await page.goto(`/study?retention-course=${LOOP_COURSE}`);
  await expect(page.getByTestId("retention-open")).toBeEnabled();
  expect(opens).toBe(0);
  const response = page.waitForResponse((result) => new URL(result.url()).pathname === "/api/learn/loop/posttest/start");
  await page.getByTestId("retention-open").click();
  const opened = await response;
  expect(opened.status()).toBe(200);
  // This freshly re-seeded learner has no aged evidence. Do not backdate it,
  // override the clock or manufacture a delayed-retention success.
  expect((await opened.json()).items).toEqual([]);
  await expect(page.getByTestId("retention-empty")).toContainText("Nothing is ready yet");
  expect(opens).toBe(1);
  const geometry = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
  expect(geometry.content).toBeLessThanOrEqual(geometry.viewport);
  await context.close();
});

test("phone explicit goal warns before teaching when only protected practice remains and offers source review", async ({ browser }) => {
  // Synthetic asset-only starting state, installed BEFORE browser activity.
  // Retain the actual protected post-test items; do not reset exposure, seed
  // mastery or fabricate an attempt to make an exhausted goal look complete.
  await seedGoalContinuationItems("unavailable");
  const binary = "rich-node-loop-binary";
  const bitwise = "rich-node-loop-bitwise";
  const reserves = await queryRaw(
    "SELECT id, format, difficulty FROM check_items WHERE course_id = 'rich-course-cs101' AND concept_key IN ('binary numbers', 'bitwise operators') ORDER BY id",
  );
  expect(reserves).toEqual([
    { id: "rich-check-binary-free-d2", format: "free", difficulty: 2 },
    { id: "rich-check-bitwise-free-d2", format: "free", difficulty: 2 },
  ]);
  // A clearly synthetic, unopened plan-phase container (the goal is set at the
  // plan, "Set goal") avoids the normal session
  // opener model (covered by the full journeys) and its queued usage write.
  // Install it AFTER the pristine asset guard, before any browser activity.
  // Every goal, probe, plan and refresh below still uses the actual routes;
  // no grades, observations, priors, exposures or completed goals are seeded.
  const sessionId = "e2e-practice-preflight";
  await queryRaw(
    `INSERT INTO sessions (id, user_id, mode, topic, offering_id, started_at, loop_state)
     VALUES ($1, $2, 'socratic', 'Synthetic unopened practice preflight fixture', 'rich-off-cs101-s26', now(), $3::jsonb)`,
    [sessionId, USER_LOOP, JSON.stringify({ phase: "plan" })],
  );
  const counts = async () => (await queryRaw(
    `SELECT
       (SELECT count(*)::int FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id
         WHERE g.user_id = $1 AND e.event_type = 'evidence') AS evidence,
       (SELECT count(*)::int FROM llm_usage WHERE user_id = $1) AS model_runs`,
    [USER_LOOP],
  ))[0];
  const before = await counts();
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  const modelPosts: string[] = [];
  let approvals = 0;
  let checks = 0;
  page.on("request", (request) => {
    if (request.method() !== "POST") return;
    const path = new URL(request.url()).pathname;
    if (!path.startsWith("/api/learn/")) return;
    if (path.includes("/chat") || path.includes("/answer") || path.endsWith("/action") ||
        path.endsWith("/hint") || path.endsWith("/close") || path.endsWith("/start-session") ||
        path.endsWith("/start-session/stream")) modelPosts.push(path);
    if (path === "/api/learn/loop/plan/approve") approvals += 1;
    if (path === "/api/learn/loop/check/next") checks += 1;
  });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/learn?course=rich-course-cs101&resume=${sessionId}`);
    await expect(page.getByTestId("loop-set-goal")).toBeEnabled();
    const phase = page.getByTestId("loop-phase");
    await expect(phase).toHaveAttribute("data-session-id", sessionId);
    await page.getByTestId("loop-set-goal").click();
    const editor = page.getByRole("form", { name: "Learning goal" });
    const objective = "Understand bitwise operations after binary foundations";
    await editor.getByTestId("loop-goal-text").fill(objective);
    await editor.getByRole("checkbox", { name: "Bitwise Operators", exact: true }).check();
    const emptyPlan = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === "/api/learn/loop/plan" && response.request().method() === "GET" &&
        url.searchParams.get("session_id") === sessionId;
    });
    await editor.getByTestId("loop-goal-save").click();
    const response = await emptyPlan;
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({
      empty: true, phase: "teach", concepts: [], practice_unavailable_node_ids: [binary],
      goal_progress: { status: "needs_more_practice", unresolved_prerequisite_ids: [binary],
        remaining_target_node_ids: [bitwise], attempted_node_ids: [] },
    });
    await expect(phase).toHaveAttribute("data-phase", "teach");
    // said by the tutor in the conversation, a short turn each (owner, 2026-12-05:
    // no notice box over the log): the blocked practice, then the goal's standing
    const log = page.getByTestId("tutor-messages");
    const warning = log.getByTestId("loop-practice-unavailable");
    await expect(warning).toHaveText("No new practice questions for Binary Numbers right now.");
    const progress = log.getByTestId("loop-goal-progress");
    await expect(progress).toHaveText("Your goal needs practice on Binary Numbers first.");
    await expect(page.getByTestId("loop-practice-sources")).toHaveCount(0); // Course material is the artifacts pane's
    if (process.env.CHAT_SHOTS) await page.screenshot({ path: `${process.env.CHAT_SHOTS}/notice-as-tutor-turn.png`, fullPage: true });
    await expect(page.getByTestId("loop-plan-approve")).toHaveCount(0);
    await expect(liveCheck(page)).toHaveCount(0);
    expect(approvals).toBe(0);
    expect(checks).toBe(0); // availability was disclosed before a check request
    expect(modelPosts).toEqual([]);

    // Only the learner's explicit refresh asks again. No new assets exist, so
    // the real route remains honestly blocked, without auto-approval or credit.
    const refreshResponse = page.waitForResponse((result) => new URL(result.url()).pathname === "/api/learn/loop/check/next");
    await page.getByTestId("loop-practice-refresh").click();
    const refreshed = await refreshResponse;
    expect(refreshed.status()).toBe(200);
    expect(await refreshed.json()).toMatchObject({ phase: "teach", check: null,
      practice_unavailable_node_ids: [binary], goal_progress: { status: "needs_more_practice", attempted_node_ids: [] } });
    await expect(page.getByTestId("loop-practice-refresh")).toBeEnabled();
    await expect(warning).toBeVisible();
    const [{ loop_state: state }] = await queryRaw("SELECT loop_state FROM sessions WHERE id = $1 AND user_id = $2", [sessionId, USER_LOOP]) as {
      loop_state: { goal: { target_node_ids: string[] }; plan: { approved: string[]; attempted?: string[]; checked_nodes?: string[] };
        steps?: Record<string, unknown>; current?: string; concept?: string; probe?: { history?: unknown[] } };
    }[];
    expect(state.goal.target_node_ids).toEqual([bitwise]);
    expect(state.plan.approved).toEqual([]);
    expect(state.plan.attempted ?? []).toEqual([]);
    expect(state.plan.checked_nodes ?? []).toEqual([]);
    expect(state.steps ?? {}).toEqual({});
    expect(state.probe?.history ?? []).toEqual([]);
    expect(state.current).toBeFalsy();
    expect(state.concept).toBeFalsy();
    const geometry = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
    expect(geometry.viewport).toBe(390);
    expect(geometry.content).toBeLessThanOrEqual(geometry.viewport);

    // the refresh says nothing again: the note was said once, and stays where it was
    await expect(log.getByTestId("loop-practice-unavailable")).toHaveCount(1);
    expect(checks).toBe(1);
    expect(approvals).toBe(0);
    expect(modelPosts).toEqual([]);
    expect(await counts()).toEqual(before);
  } finally { await context.close(); }
});

test("independent prerequisite recovery unlocks a fresh goal plan requiring approval in the same session", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  await seedGoalContinuationItems("diagnostic");
  const P = await learningParams(["PROBE_SESSION_CAP", "LOOP_CHECKS_PER_CONCEPT"]);
  expect(Number(P.LOOP_CHECKS_PER_CONCEPT)).toBe(2); // this fixture exercises recheck then independent alternate format
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  let approvals = 0;
  page.on("request", (request) => { if (new URL(request.url()).pathname === "/api/learn/loop/plan/approve") approvals += 1; });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    // A goal session on Bitwise Operators, started from its Learn link.
    const planned = trackPlan(page);
    await startGoalSession(page, "Bitwise Operators", ["rich-node-loop-bitwise"]);
    const phase = page.getByTestId("loop-phase");
    await expect(phase).toHaveAttribute("data-phase", "probe");
    await expect(liveProbe(page)).toBeVisible(); // the first /probe/next materialises the session row
    const startedId = await phase.getAttribute("data-session-id");
    const [{ v: startedVersion }] = await queryRaw("SELECT (loop_state->>'goal_version')::int AS v FROM sessions WHERE id = $1", [startedId]) as { v: number }[];
    const goal = { goal_version: Number(startedVersion) };
    let missedFoundation = false;
    let answered = 0;
    while (await phase.getAttribute("data-phase") === "probe" && answered < Number(P.PROBE_SESSION_CAP)) {
      const probe = liveProbe(page);
      await expect(probe).toBeVisible();
      const hash = await probe.getAttribute("data-question-hash");
      const difficulty = Number(await probe.getAttribute("data-difficulty"));
      const foundation = (await probe.textContent())?.includes("Binary Numbers") === true;
      const miss = foundation && difficulty === 3 && !missedFoundation;
      await sendInComposer(page, miss ? WORKING_ATTEMPT : GRADER_CORRECT_TOKEN);
      answered += 1;
      if (miss) missedFoundation = true;
      await expect.poll(async () => (await phase.getAttribute("data-phase")) !== "probe" ||
        (await showsAnotherItem(probe, hash))).toBe(true);
    }
    expect(missedFoundation).toBe(true);
    await expect(phase).toHaveAttribute("data-phase", "plan");
    await expect.poll(planned).toEqual(["rich-node-loop-binary"]);
    // Add fresh authored questions, never evidence. Only actual grader/writer
    // responses below may establish the independent recovery needed to unlock.
    await seedGoalContinuationItems("practice");
    const sessionId = await phase.getAttribute("data-session-id");
    await firstTeachTurn(page);
    const hashes: string[] = [];
    for (const expectedFormat of ["free", "teachback"]) {
      await skipSelfExplain(page);
      await page.getByTestId("loop-check-me").click();
      const check = liveCheck(page);
      await expect(check).toBeVisible();
      await expect(check).toHaveAttribute("data-format", expectedFormat);
      const hash = await check.getAttribute("data-question-hash");
      expect(hash).toBeTruthy();
      const rows = await queryRaw("SELECT difficulty FROM check_items WHERE question_hash = $1", [hash]);
      expect(Number(rows[0].difficulty)).toBe(3);
      hashes.push(hash!);
      await sendInComposer(page, GRADER_CORRECT_TOKEN);
      await expect(phase).toHaveAttribute("data-phase", "feedback");
      await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
    }
    const [stored] = await queryRaw("SELECT loop_state FROM sessions WHERE id = $1 AND user_id = $2", [sessionId, USER_LOOP]) as {
      loop_state: { steps: Record<string, { goal_observation: Record<string, unknown> }> };
    }[];
    const first = stored.loop_state.steps[hashes[0]].goal_observation;
    const second = stored.loop_state.steps[hashes[1]].goal_observation;
    expect(first).toMatchObject({ same_session_recheck: true, independent: false, difficulty: 3 });
    expect(second).toMatchObject({ same_session_recheck: false, independent: true, max_rung: 0, previously_seen: false, difficulty: 3 });
    const continued = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/learn/loop/check/next");
    await skipSelfExplain(page);
    await page.getByTestId("loop-check-me").click();
    expect(await (await continued).json()).toMatchObject({ phase: "plan", plan_done: false, goal_progress: { status: "continue_available" } });
    await expect.poll(planned).toEqual(["rich-node-loop-bitwise"]);
    expect(approvals).toBe(1); // a fresh frontier never silently approves itself
    await reopen(page, sessionId!);
    await expect(phase).toHaveAttribute("data-session-id", sessionId!);
    await expect.poll(planned).toEqual(["rich-node-loop-bitwise"]);
    const approved = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/learn/loop/plan/approve");
    const taught = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/learn/loop/chat/stream");
    await firstTeachTurn(page);
    expect((await approved).postDataJSON()).toMatchObject({ goal_version: goal.goal_version, concept_ids: ["rich-node-loop-bitwise"] });
    // Start this plan sends the first teach message on the plan's first concept.
    expect((await taught).postDataJSON()).toMatchObject({ message: "Teach me about Bitwise Operators." });
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
    const [active] = await queryRaw("SELECT loop_state->>'concept' AS concept FROM sessions WHERE id = $1 AND user_id = $2", [sessionId, USER_LOOP]);
    expect(active.concept).toBe("rich-node-loop-bitwise");
    expect(approvals).toBe(2);
  } finally { await context.close(); }
});

test("a new goal session respects an earlier helped prerequisite miss even when its check-in omits that prerequisite", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  // Entirely synthetic inputs, installed before activity. Every subsequent
  // attempt, hint, grade, posterior and session transition uses real app routes.
  await seedGoalContinuationItems("readiness");
  const P = await learningParams([
    "PROBE_SESSION_CAP", "PROBE_MAX_SKILLS", "BKT_PROFICIENT",
    "GATE_INDEPENDENT_MIN_S_NOVICE",
  ]);
  expect(Number(P.PROBE_MAX_SKILLS)).toBe(3); // the three targets intentionally fill the check-in
  const binary = "rich-node-loop-binary";
  const bitwise = "rich-node-loop-bitwise";
  const twos = "rich-node-loop-twos";
  // The sanctioned graph writer chooses the independent fixture node's ID.
  const placeValueRows = await queryRaw(
    "SELECT id FROM graph_nodes WHERE user_id = $1 AND course_id = 'rich-course-cs101' AND concept_name = 'Binary Place Value'",
    [USER_LOOP],
  );
  expect(placeValueRows).toHaveLength(1);
  const placeValue = String(placeValueRows[0].id);
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  const phase = page.getByTestId("loop-phase");
  const planned = trackPlan(page);

  /** A goal session on `ids`, in that order (startGoalSession): the explicit
   *  order the learner chose. */
  async function setTargets(ids: string[]) {
    const started = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/start-session");
    await startGoalSession(page, "Goal session", ids);
    expect((await started).status()).toBe(200);
    await expect(phase).toHaveAttribute("data-phase", "probe");
    await expect(liveProbe(page)).toBeVisible(); // the first /probe/next materialises the session row
    const sid = await phase.getAttribute("data-session-id");
    const [{ v }] = await queryRaw("SELECT (loop_state->>'goal_version')::int AS v FROM sessions WHERE id = $1", [sid]) as { v: number }[];
    return { target_node_ids: ids, goal_version: Number(v) };
  }

  async function completeCheckIn(correct: boolean) {
    const item = liveProbe(page);
    let answered = 0;
    while (await phase.getAttribute("data-phase") === "probe" && answered < Number(P.PROBE_SESSION_CAP)) {
      await expect(item).toBeVisible();
      const hash = await item.getAttribute("data-question-hash");
      const result = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/probe/answer");
      if (correct) await sendInComposer(page, GRADER_CORRECT_TOKEN);
      else await item.getByTestId("loop-probe-idk").click();
      const graded = await result;
      expect(graded.status()).toBe(200);
      expect(await graded.json()).toMatchObject({ graded: true, correct });
      answered += 1;
      await expect.poll(async () => await phase.getAttribute("data-phase") !== "probe" ||
        await showsAnotherItem(item, hash)).toBe(true);
    }
    expect(answered).toBeGreaterThan(0);
    await expect(phase).toHaveAttribute("data-phase", "plan");
  }

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await setTargets([binary]);
    await completeCheckIn(true);
    await expect.poll(async () => planned() ?? []).toContain(binary);
    expect(planned()).not.toContain(bitwise);
    // Add questions only, using the existing sanctioned asset fixture at the
    // real plan. No new learner state, releases or history are installed.
    await seedGoalContinuationItems("practice");
    await firstTeachTurn(page);
    const firstSession = await phase.getAttribute("data-session-id");
    expect(firstSession).toBeTruthy();
    await skipSelfExplain(page);
    await page.getByTestId("loop-check-me").click();
    const check = liveCheck(page);
    await expect(check).toBeVisible();
    await expect(check).toHaveAttribute("data-format", "free");
    const hash = await check.getAttribute("data-question-hash");
    expect(hash).toBeTruthy();
    const [asset] = await queryRaw("SELECT difficulty FROM check_items WHERE question_hash = $1", [hash]);
    expect(Number(asset.difficulty)).toBe(3);

    // Earn each actual rung with new work and normal server dwell gates. Poll
    // denials only; once a rung grants, wait for its real hint action to finish.
    for (const rung of [1, 2]) {
      await typeInComposer(page, `${WORKING_ATTEMPT}; revision ${rung}`);
      const button = page.getByTestId("loop-hint-button");
      const hintActions: Response[] = [];
      const captureHintAction = (response: Response) => {
        if (new URL(response.url()).pathname !== "/api/learn/loop/action" || response.request().method() !== "POST") return;
        const body = response.request().postDataJSON();
        if (body.session_id === firstSession && body.user_id === USER_LOOP && body.action_type === "hint") hintActions.push(response);
      };
      page.on("response", captureHintAction);
      try {
        let granted: number | undefined;
        await expect.poll(async () => {
          if (granted !== undefined) return granted; // never grant another rung while checking this one
          await expect(button).toBeEnabled();
          const response = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/hint");
          await button.click();
          const gate = await response;
          expect(gate.status()).toBe(200);
          expect(gate.request().postDataJSON()).toMatchObject({ session_id: firstSession, user_id: USER_LOOP, question_hash: hash });
          const result = await gate.json();
          if (typeof result.rung === "number") granted = result.rung;
          await expect(button).toBeEnabled();
          return granted ?? 0;
        }, { timeout: Number(P.GATE_INDEPENDENT_MIN_S_NOVICE) * 1000 + GATE_POLL_MARGIN_MS,
          intervals: [100, 500, 1_000] }).toBe(rung);
        await expect.poll(() => hintActions.length).toBe(1);
        expect(hintActions[0].status()).toBe(200);
        const served = await hintActions[0].json();
        expect(served).toMatchObject({ phase: "hint", learner_state: expect.arrayContaining([expect.objectContaining({ node_id: binary })]) });
        expect(typeof served.reply).toBe("string");
        expect(served.reply.trim().length).toBeGreaterThan(0);
        await expect(check).toHaveAttribute("data-question-hash", hash!);
        // H1 may use the asset's deterministic source anchor and H2 its hint
        // question. Assert the actual served response, not a generic model body.
        // The hint ladder labels the latest step ("Hint 1.", "Hint 2.") before its text.
        await expect(liveCheckCard(page).getByTestId("loop-hint-reply")).toContainText(`Hint ${rung}.`);
        await expect(liveCheckCard(page).getByTestId("loop-hint-reply")).toContainText(served.reply.trim());
      } finally {
        page.off("response", captureHintAction);
      }
    }
    const submitted = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/check/answer/stream");
    await sendInComposer(page, WORKING_ATTEMPT);
    expect((await submitted).status()).toBe(200);
    await expect(phase).toHaveAttribute("data-phase", "feedback");
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
    const [failure] = await queryRaw(
      `SELECT e.correct, e.assisted, e.max_rung, e.planning_observation, l.p_known
         FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id
         JOIN learner_state l ON l.node_id = g.id AND l.user_id = g.user_id
        WHERE g.user_id = $1 AND e.node_id = $2 AND e.question_hash = $3 AND e.event_type = 'evidence'`,
      [USER_LOOP, binary, hash],
    );
    expect(failure).toMatchObject({ correct: false, assisted: true, max_rung: 2,
      planning_observation: { node_id: binary, question_hash: hash, difficulty: 3,
        correct: false, assisted: true, max_rung: 2, independent: false,
        synthetic_idk: false, previously_seen: false, same_session_recheck: false } });
    expect(Number(failure.p_known)).toBeGreaterThan(Number(P.BKT_PROFICIENT));
    await page.getByTestId("loop-close-button").click();
    await expect(phase).toHaveAttribute("data-phase", "close");
    // A new goal session from the Learn link (the first one is closed).
    const goal = await setTargets([bitwise, twos, placeValue]);
    await expect.poll(async () => {
      const id = await phase.getAttribute("data-session-id");
      return !!id && id !== firstSession;
    }).toBe(true);
    const secondSession = await phase.getAttribute("data-session-id");
    expect(secondSession).toBeTruthy();
    expect(secondSession).not.toBe(firstSession);
    await completeCheckIn(false);

    // This fresh check-in cannot itself explain the prerequisite block: none
    // of its observations concerns Binary. The earlier journal must supply it.
    const current = await page.request.get(`/api/learn/loop/plan?${new URLSearchParams({
      user_id: USER_LOOP, session_id: secondSession!,
    })}`);
    expect(current.status()).toBe(200);
    const plan = await current.json();
    expect(plan.goal).toMatchObject({ target_node_ids: goal.target_node_ids });
    expect(plan.goal_version).toBe(goal.goal_version);
    // The full goal scope still honestly lists the prerequisite as untested;
    // it is absent from the three served strands, not erased from the scope.
    expect(plan.diagnosis.skills.find((s: { node_id: string }) => s.node_id === binary))
      .toMatchObject({ status: "untested", observations: 0, independent_observations: 0 });
    const [second] = await queryRaw("SELECT loop_state->'probe' AS probe FROM sessions WHERE id = $1 AND user_id = $2", [secondSession, USER_LOOP]) as {
      probe: { skills: string[]; history: { node_id: string }[] };
    }[];
    expect(second.probe.skills).toEqual([bitwise, twos, placeValue]);
    expect(second.probe.history.length).toBeGreaterThan(0);
    expect(second.probe.history.map((row) => row.node_id)).not.toContain(binary);
    const [stillHigh] = await queryRaw("SELECT p_known FROM learner_state WHERE user_id = $1 AND node_id = $2", [USER_LOOP, binary]);
    expect(Number(stillHigh.p_known)).toBeGreaterThan(Number(P.BKT_PROFICIENT));
    expect(plan.concepts.map((c: { node_id: string }) => c.node_id)).not.toContain(bitwise);
    expect(plan.goal_progress.unresolved_prerequisite_ids).toContain(binary);
    await expect.poll(async () => planned() ?? []).toContain(binary);
    expect(planned()).not.toContain(bitwise);
    await reopen(page, secondSession!);
    await expect(phase).toHaveAttribute("data-session-id", secondSession!);
    await expect.poll(async () => planned() ?? []).toContain(binary);
    expect(planned()).not.toContain(bitwise);
    // Neither closing nor opening another session erased the immutable miss.
    const rows = await queryRaw("SELECT planning_observation FROM node_mastery_events WHERE node_id = $1 AND question_hash = $2 AND event_type = 'evidence'", [binary, hash]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ planning_observation: failure.planning_observation });
  } finally { await context.close(); }
});

/** A seeded teach-phase session (scripts/seed_learning_check_beats.py). */
type BeatSession = { session_id: string; node_id: string; hashes: Record<string, string> };
type BeatPose = {
  question_hash: string;
  format: string;
  worked_first?: boolean;
  options?: { letter: string; text: string }[] | null;
};
type BeatStep = {
  graded_at?: number;
  last_correct?: boolean;
  last_verdict?: string;
  reasoning_encrypted?: string;
};
type BeatState = {
  concept?: string;
  concept_checks?: number;
  current?: string | null;
  plan?: { cursor?: number };
  steps?: Record<string, BeatStep>;
};

async function beatState(sessionId: string): Promise<{ state: BeatState; raw: string }> {
  const [row] = (await queryRaw(
    "SELECT loop_state, loop_state::text AS raw FROM sessions WHERE id = $1 AND user_id = $2",
    [sessionId, USER_LOOP],
  )) as { loop_state: BeatState; raw: string }[];
  return { state: row.loop_state, raw: row.raw };
}

/** The evidence rows one item's grading wrote for the loop student. */
async function evidenceOn(questionHash: string): Promise<{ correct: boolean }[]> {
  return (await queryRaw(
    `SELECT e.correct FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id
      WHERE g.user_id = $1 AND e.event_type = 'evidence' AND e.question_hash = $2`,
    [USER_LOOP, questionHash],
  )) as { correct: boolean }[];
}

/** Open the seeded session (its ?resume= deep link) in the teach phase. */
async function resumeBeatSession(page: Page, sessionId: string) {
  await page.goto(`/learn?resume=${sessionId}`);
  const phase = page.getByTestId("loop-phase");
  await expect(phase).toHaveAttribute("data-session-id", sessionId);
  await expect(phase).toHaveAttribute("data-phase", "teach");
  return phase;
}

/** Check me → the pose the server activated, rendered as the check card. */
async function poseCheck(page: Page): Promise<BeatPose> {
  await skipSelfExplain(page);
  const next = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/check/next");
  await skipSelfExplain(page);
  await page.getByTestId("loop-check-me").click();
  const res = await next;
  expect(res.status()).toBe(200);
  const pose = (await res.json()).check as BeatPose | null;
  expect(pose, "a check is posed").toBeTruthy();
  const card = liveCheck(page);
  await expect(card).toHaveAttribute("data-question-hash", pose!.question_hash);
  await expect(card).toHaveAttribute("data-format", pose!.format);
  // spec §13 A122: a novice's first item on a concept opens on its worked example
  if (pose!.worked_first) await expect(liveCheckCard(page).getByTestId("loop-hint-reply")).toBeVisible();
  return pose!;
}

/** Submit the open check and wait for its graded feedback turn: a written
 *  answer (`written`) is sent from the composer, a multiple-choice one with
 *  the card's Submit. */
async function submitGraded(page: Page, written?: string) {
  const graded = await markLoopStream(page, "/api/learn/loop/check/answer/stream");
  const submitted = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/learn/loop/check/answer/stream");
  if (written === undefined) await page.getByTestId("loop-attempt-submit").click();
  else await sendInComposer(page, written);
  const body = JSON.parse((await submitted).postData() ?? "{}") as Record<string, unknown>;
  // the feedback's body (its question is dropped when the turn poses the next check)
  const result = await expectCompletedLoopTurn(page, graded, [LOOP_FEEDBACK_BODY]);
  expect(result.graded).toBe(true);
  expect(result.unavailable).toBe(false);
  expect(result.refused).toBe(false);
  await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-phase", "feedback");
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
  return body;
}

/** The session's user-turn texts, decrypted (messages.content binds to session_id). */
async function userTurns(sessionId: string): Promise<{ raw: string[]; plain: string[] }> {
  const rows = (await queryRaw(
    "SELECT content FROM messages WHERE session_id = $1 AND role = 'user' ORDER BY created_at ASC",
    [sessionId],
  )) as { content: string }[];
  const raw = rows.map((r) => r.content);
  const plain = await decryptTexts(raw.map((value) => ({ value, table: "messages", column: "content", row: sessionId })));
  return { raw, plain };
}

/** W1.3 (generative-core close beat; learning/policy.py::practice_formats).
 *  The seeded concept holds two free items (F1 older than F2) and one
 *  mc_reason item (M), no teachback, all at difficulty 1. Check 1 rotates free
 *  first → F1. Check 2 is the segment close: the plain rotation there is
 *  (teachback, mc_reason, free), so without the generative-core preference it
 *  would pose M — the journey pins F2, the generative item. And a graded check
 *  is the only thing that closes the segment: after check 1 the concept stays,
 *  after the graded close beat the cursor moves to the plan's next concept. */
test("W1.3 close beat: the segment's last check is a generative item over a servable mc_reason, and only the graded check closes the segment", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["LOOP_CHECKS_PER_CONCEPT"]);
  // The seed's F1 → F2 walk is shaped for a two-check segment.
  expect(Number(P.LOOP_CHECKS_PER_CONCEPT)).toBe(2);
  const seeded = (await seedCheckBeats("close")) as BeatSession & { next_node_id: string };
  const { F1, F2, M } = seeded.hashes;
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await resumeBeatSession(page, seeded.session_id);

    // Check 1: the rotation's first format, free → the older free item.
    const first = await poseCheck(page);
    expect(first.question_hash).toBe(F1);
    expect(first.format).toBe("free");
    await submitGraded(page, `working: ${GRADER_CORRECT_TOKEN}`);
    // One graded check is not the segment's close: the concept stays.
    let { state } = await beatState(seeded.session_id);
    expect(state.concept).toBe(seeded.node_id);
    expect(state.plan?.cursor ?? 0).toBe(0);
    expect(state.concept_checks).toBe(1);

    // Check 2, the close beat: the generative F2, although M (mc_reason, what
    // the plain rotation reaches first with no teachback) is still servable.
    const close = await poseCheck(page);
    expect(close.question_hash).toBe(F2);
    expect(close.format).toBe("free");
    expect(close.question_hash).not.toBe(M);
    // a written check: answered in the composer, no options on its turn
    await expect(page.getByTestId("tutor-input")).toHaveAttribute("placeholder", "Answer the check…");
    await expect(page.getByTestId("loop-attempt-options")).toHaveCount(0);
    ({ state } = await beatState(seeded.session_id));
    expect(state.concept).toBe(seeded.node_id); // posing the close beat closes nothing
    expect(Object.keys(state.steps ?? {})).not.toContain(M);
    await submitGraded(page, `working: ${GRADER_CORRECT_TOKEN}`);

    // The graded close beat closes the segment: the cursor moves on.
    ({ state } = await beatState(seeded.session_id));
    expect(state.plan?.cursor).toBe(1);
    expect(state.concept).toBe(seeded.next_node_id);
    expect(state.concept_checks).toBe(0);
    expect(state.steps?.[F2]?.last_verdict).toBe("correct");
    // Graded-only belief: one evidence row per graded check, none for M.
    expect(await evidenceOn(F1)).toHaveLength(1);
    expect(await evidenceOn(F2)).toEqual([{ correct: true }]);
    expect(await evidenceOn(M)).toEqual([]);
  } finally {
    await context.close();
  }
});

/** W2.3 (reason-before-submit; docs/learning-loop/w2-reason-before-submit.md).
 *  The seeded concept holds one free item (F) and one mc_reason item (M).
 *  Check 1 (F): the Tutor redesign cut the optional "Your reasoning" box, so
 *  the UI sends the answer alone; the server still takes W2.3's `reasoning`
 *  from a client that adds it (injected here), seals it in sessions.loop_state
 *  (steps[F].reasoning_encrypted, nested AES-GCM bound to the session) and
 *  never grades it — it carries the grader's correct token, the answer does
 *  not, and the check grades not yet. Check 2 (M, the close beat with no
 *  generative item left): the design's multiple-choice card is the option
 *  and Submit (no reason field) — graded on the option alone — and a
 *  `reasoning` field a client adds anyway is dropped. */
test("W2.3 reason-before-submit: a free check is the answer alone, client reasoning is sealed and never evidence; mc_reason is graded on its option alone", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const seeded = (await seedCheckBeats("reason")) as BeatSession & { mc_correct_text: string };
  const { F, M } = seeded.hashes;
  const sessionId = seeded.session_id;
  const reasoning = `${GRADER_CORRECT_TOKEN} because each step is scaled by the rate`;
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await resumeBeatSession(page, sessionId);

    // Check 1 (free): no reasoning box; the answer alone is sent.
    const free = await poseCheck(page);
    expect(free.question_hash).toBe(F);
    // the written answer is typed in the composer: no box, no Submit on the card
    const send = page.getByTestId("tutor-send");
    await expect(page.getByTestId("loop-attempt-reasoning")).toHaveCount(0);
    await expect(page.getByTestId("loop-attempt-reason")).toHaveCount(0);
    await expect(page.getByTestId("loop-attempt-submit")).toHaveCount(0);
    await expect(send).toBeDisabled();
    await typeInComposer(page, WORKING_ATTEMPT);
    await expect(send).toBeEnabled();
    const evidenceBefore = await evidenceCount(USER_LOOP);
    // A client that adds W2.3's reasoning: the server's contract still holds.
    // The UI's own body is read here, before the route adds the field
    // (the request submitGraded sees already carries it).
    let uiBody: Record<string, unknown> | null = null;
    await page.route("**/api/learn/loop/check/answer/stream", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}");
      uiBody = body;
      await route.continue({ postData: JSON.stringify({ ...body, reasoning }) });
    });
    await submitGraded(page, WORKING_ATTEMPT);
    await page.unroute("**/api/learn/loop/check/answer/stream");
    expect(uiBody).toMatchObject({ question_hash: F, answer: WORKING_ATTEMPT, idk: false });
    expect(uiBody).not.toHaveProperty("reasoning"); // what the UI itself sent

    // Not evidence: graded on the answer alone — the token in the reasoning credited nothing.
    expect(await evidenceOn(F)).toEqual([{ correct: false }]);
    expect(await evidenceCount(USER_LOOP)).toBe(evidenceBefore + 1);
    // Sealed at rest: ciphertext on the step, no plaintext anywhere in the document.
    const { state, raw } = await beatState(sessionId);
    expect(state.steps?.[F]).toMatchObject({ last_correct: false, last_verdict: "not_yet" });
    const sealed = state.steps?.[F]?.reasoning_encrypted;
    expect(sealed).toBeTruthy();
    expect(sealed).not.toContain(reasoning);
    expect(raw).not.toContain(reasoning);
    expect(raw).not.toContain(GRADER_CORRECT_TOKEN);
    expect(await decryptNestedText({
      value: sealed!, table: "sessions", column: "loop_state", path: "reasoning_encrypted", row: sessionId,
    })).toBe(reasoning);
    // Nor did it ride the transcript: the user turn is the answer, sealed too.
    let turns = await userTurns(sessionId);
    const answered = turns.plain.indexOf(WORKING_ATTEMPT);
    expect(answered, JSON.stringify(turns.plain)).toBeGreaterThanOrEqual(0);
    expect(turns.raw[answered]).not.toContain(WORKING_ATTEMPT);
    for (const text of turns.plain) expect(text).not.toContain(reasoning);

    // Check 2 (mc_reason, the close beat once no generative item is left).
    const mc = await poseCheck(page);
    expect(mc.question_hash).toBe(M);
    expect(mc.format).toBe("mc_reason");
    await expect(page.getByTestId("loop-attempt-reasoning")).toHaveCount(0);
    await expect(page.getByTestId("loop-attempt-reason")).toHaveCount(0); // the design has no reason field
    const submit = page.getByTestId("loop-attempt-submit");
    await expect(submit).toBeDisabled();
    const letter = mc.options?.find((o) => o.text === seeded.mc_correct_text)?.letter;
    expect(letter, JSON.stringify(mc.options)).toBeTruthy();
    await page.getByTestId(`loop-attempt-option-${letter}`).click();
    await expect(page.getByTestId(`loop-attempt-option-${letter}`)).toHaveAttribute("aria-checked", "true");
    await expect(submit).toBeEnabled();
    // A client that sends the optional field on mc_reason anyway: the server drops it.
    const injected = "injected reasoning the server must drop";
    let injectedSent = false;
    await page.route("**/api/learn/loop/check/answer/stream", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}");
      injectedSent = true;
      await route.continue({ postData: JSON.stringify({ ...body, reasoning: injected }) });
    });
    const mcBody = await submitGraded(page);
    await page.unroute("**/api/learn/loop/check/answer/stream");
    expect(injectedSent).toBe(true);
    expect(mcBody).toMatchObject({ question_hash: M, option: letter });
    // graded on the option alone: the right option is credited with no reason
    expect(await evidenceOn(M)).toEqual([{ correct: true }]);
    const after = await beatState(sessionId);
    expect(after.state.steps?.[M]?.last_verdict).toBe("correct");
    expect(after.state.steps?.[M]).not.toHaveProperty("reasoning_encrypted");
    expect(after.raw).not.toContain(injected);
    // The pick is the submission's own text, stored encrypted in the transcript.
    turns = await userTurns(sessionId);
    const chose = turns.plain.indexOf(`(${letter})`);
    expect(chose, JSON.stringify(turns.plain)).toBeGreaterThan(answered);
    for (const text of turns.plain) expect(text).not.toContain(injected);
  } finally {
    await context.close();
  }
});

/** W3.1 (plan dependencies): a goal on Bitwise Operators scopes the plan to it
 *  and its prerequisite Binary Numbers (the rich seed's prerequisite edge
 *  binary → bitwise), so GET /plan's prereq_edges is non-empty by construction.
 *  The rebuilt plan card (PlanV2) has no separate dependency block: a planned
 *  concept whose prerequisite comes earlier in today's plan says so in its own
 *  label ("New, after Binary Numbers"). Once the plan is approved, the session
 *  panel (the artifacts pane, wide screens only) holds today's plan. */
test("W3.1 plan dependencies: GET /plan carries the goal plan's prerequisite edges, the plan lists the prerequisite first, and the session panel holds the approved plan", async ({ browser }) => {
  test.setTimeout(LOOP_JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP"]);
  const binary = "rich-node-loop-binary";
  const bitwise = "rich-node-loop-bitwise";
  const { context, page } = await signIn(browser, USER_LOOP, "Lou Loop");
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    // A goal session on Bitwise Operators (startGoalSession).
    await startGoalSession(page, "Bitwise Operators", [bitwise]);
    const phase = page.getByTestId("loop-phase");
    await expect(phase).toHaveAttribute("data-phase", "probe");

    // The check-in, answered "I don't know" (the phone goal journey's walk).
    const planRead = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/plan" && r.request().method() === "GET");
    await idkThroughCheckIn(page, Number(P.PROBE_SESSION_CAP));
    await expect(phase).toHaveAttribute("data-phase", "plan");
    const plan = (await (await planRead).json()) as {
      concepts: { node_id: string; kind: string }[];
      prereq_edges: { prerequisite: string; dependent: string }[];
    };
    // The edges are the student's own prerequisite edges, oriented (prerequisite, dependent).
    expect(plan.prereq_edges).toEqual([{ prerequisite: binary, dependent: bitwise }]);
    expect(plan.concepts.map((c) => c.node_id)).toContain(binary);

    // The plan (the plan its card opens in the artifacts pane) lists the
    // prerequisite, before its dependent when both are planned.
    const pane = page.getByTestId("artifact-pane");
    await page.getByTestId("artifact-card-plan").click();
    await expect(pane.getByTestId("artifact-plan")).toBeVisible();
    await expect(pane.getByTestId(`artifact-plan-${binary}`)).toBeVisible();
    const order = plan.concepts.map((c) => c.node_id);
    if (order.includes(bitwise)) expect(order.indexOf(binary)).toBeLessThan(order.indexOf(bitwise));

    await page.getByTestId("loop-plan-approve").click();
    await expect(phase).toHaveAttribute("data-phase", "teach");
    // The session panel: the artifacts pane still holds today's plan.
    await expect(pane).toBeVisible();
    await expect(pane.getByTestId(`artifact-plan-${binary}`)).toBeVisible();
  } finally {
    await context.close();
  }
});
