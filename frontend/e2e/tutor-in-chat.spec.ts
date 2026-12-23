/**
 * What the student answers lives in the chat (the owner's "Tutor artifacts:
 * what goes where", 2026-12-06): asked for in a conversation, a practice set
 * is a short quiz taken right under the reply that made it, and a flashcard
 * deck's new cards are flipped and rated there; the plan's practice exam is a
 * quiz in the chat in place of the check-in, opened by the server's own exam
 * greeting, its results staying in the chat after the plan and a reopen. Each is the real feature: the
 * quiz is the Quiz section's own (graded, saved, mastery moved), the cards
 * are Flashcards' own review.
 *
 * Function mode (agents/function_handlers_e2e.py): "quiz me" and "flashcard"
 * make a practice set and a deck on the topic after the last " on "; a quiz
 * is the planned scripted questions, as many as asked, whose right options
 * cycle B, C, A (E2E_QUIZ_CORRECT_LABELS). Set INCHAT_SHOTS=<dir> to save
 * screenshots.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { LOOP_COURSE, startTyped } from "./support/tutor";

const JOURNEY_TIMEOUT_MS = 180_000;
const CONCEPT = "Two's Complement";

const shot = async (page: Page, name: string) => {
  const dir = process.env.INCHAT_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: false });
};

async function signIn(browser: Browser) {
  const context = await browser.newContext({
    storageState: await mintStorageState(USER_LOOP, "Lou Loop"),
    viewport: { width: 1440, height: 900 },
  });
  // the AI-disclosure modal is acknowledged (it would cover the page)
  await context.addInitScript(() => localStorage.setItem("sapling_disclaimer_ack", "true"));
  return { context, page: await context.newPage() };
}

async function nodeId(name: string): Promise<string> {
  const [row] = await queryRaw(
    "SELECT id FROM graph_nodes WHERE user_id = $1 AND course_id = $2 AND lower(concept_name) = lower($3)",
    [USER_LOOP, LOOP_COURSE, name],
  );
  expect(row, `seeded concept ${name}`).toBeTruthy();
  return String(row.id);
}

/** It sits under a tutor reply: a tutor turn comes before it in the log. */
async function underATutorReply(el: Locator): Promise<boolean> {
  return el.evaluate((node) => {
    const log = node.closest('[data-testid="tutor-messages"]');
    const turns = log ? [...log.querySelectorAll('[data-testid="tutor-turn"]')] : [];
    return turns.some((t) => !!(t.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
}

/** Start a chat on the course page with `text` as its first message. */
async function startChat(page: Page, text: string): Promise<string> {
  await page.goto("/learn");
  await page.getByTestId(`tutor-course-${LOOP_COURSE}`).click();
  await expect(page.getByTestId("chat-course")).toBeVisible();
  await startTyped(page, text);
  const phase = page.getByTestId("loop-phase");
  await expect(page.getByTestId("tutor-session-kind")).toHaveAttribute("data-kind", "chat", { timeout: 30_000 });
  await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
  return (await phase.getAttribute("data-session-id"))!;
}

/** Answer the open question with `letter`; resolves once its record is in. */
async function answer(quiz: Locator, letter: string) {
  const before = await quiz.getByTestId("chat-quiz-record").count();
  const q = quiz.getByTestId("chat-quiz-question");
  await expect(q).toBeVisible({ timeout: 60_000 });
  await q.getByTestId(`chat-quiz-option-${letter}`).click();
  await q.getByTestId("chat-quiz-submit").click();
  await expect(quiz.getByTestId("chat-quiz-record")).toHaveCount(before + 1, { timeout: 30_000 });
}

const completed = (concept: string) => queryRaw(
  "SELECT id, score, total FROM quiz_attempts WHERE user_id = $1 AND concept_node_id = $2 AND completed_at IS NOT NULL",
  [USER_LOOP, concept],
);

test.describe("Tutor: answered in the chat", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("a quiz asked for in a chat is taken under the reply, saved to Quiz, and shown again after a reload", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const concept = await nodeId(CONCEPT);
      const chatId = await startChat(page, `Quiz me on ${CONCEPT}`);
      const log = page.getByTestId("tutor-messages");
      const practice = log.getByTestId("chat-practice");
      await expect(practice).toBeVisible({ timeout: 30_000 });
      expect(await underATutorReply(practice)).toBe(true);
      // taken here: no card to open it beside the chat
      await expect(log.locator('[data-testid^="artifact-card-made:"]')).toHaveCount(0);
      const quiz = practice.getByTestId("chat-quiz");
      const first = quiz.getByTestId("chat-quiz-question");
      await expect(first).toBeVisible({ timeout: 60_000 });
      await expect(first).toContainText("Quiz");
      await expect(first).toContainText("1 of 5");
      // the quiz is the turn in front of the student: no "Check me on …" under it
      await expect(page.getByTestId("loop-turn-actions")).toHaveCount(0);
      await shot(page, "1-quiz-mid-question");

      // right, wrong (the key is C), then the rest right: each answer marked as it is given
      await answer(quiz, "B");
      await expect(quiz.getByTestId("chat-quiz-verdict").first()).toHaveText(/^Right/);
      await answer(quiz, "A");
      const missed = quiz.getByTestId("chat-quiz-verdict").nth(1);
      // the check's verdict lines; the record marks the right option
      await expect(missed).toHaveText(/^Not quite/);
      await expect(missed).toHaveAttribute("data-correct", "false");
      await expect(quiz.getByTestId("chat-quiz-record").nth(1).getByTestId("chat-quiz-record-1-option-C")).toContainText("Correct");
      await shot(page, "2-quiz-after-an-answer");
      for (const letter of ["A", "B", "C"]) await answer(quiz, letter);

      const summary = quiz.getByTestId("chat-quiz-summary");
      await expect(summary).toContainText("You got 4 of 5 right.", { timeout: 30_000 });
      await expect(summary.getByTestId("chat-quiz-review")).toHaveAttribute("href", new RegExp(`^/quiz\\?concept=${encodeURIComponent(concept)}`));
      // done: the turn actions are back
      await expect(page.getByTestId("loop-turn-actions")).toBeVisible();
      await shot(page, "3-quiz-summary");

      // the Quiz section's own attempt: scored, on the concept asked about
      await expect.poll(async () => (await completed(concept)).length, { timeout: 15_000 }).toBe(1);
      const [attempt] = await completed(concept);
      expect(attempt).toMatchObject({ score: 4, total: 5 });

      // a reload: the set shows the quiz it took, not a new one
      await page.reload();
      await page.getByTestId(`tutor-side-chat-${chatId}`).click();
      await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-session-id", chatId, { timeout: 30_000 });
      await expect(page.getByTestId("tutor-messages").getByTestId("chat-quiz-summary")).toContainText("You got 4 of 5 right.", { timeout: 30_000 });
      await expect(page.getByTestId("chat-quiz-question")).toHaveCount(0);
      const all = await queryRaw("SELECT id FROM quiz_attempts WHERE user_id = $1 AND concept_node_id = $2", [USER_LOOP, concept]);
      expect(all).toHaveLength(1);
    } finally {
      await context.close();
    }
  });

  test("flashcards asked for in a chat are flipped and rated under the reply; the whole deck opens beside it", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await startChat(page, `Make me flashcards on ${CONCEPT}`);
      const log = page.getByTestId("tutor-messages");
      const cards = log.getByTestId("chat-cards");
      await expect(cards).toBeVisible({ timeout: 30_000 });
      expect(await underATutorReply(cards)).toBe(true);
      await expect(log.locator('[data-testid^="artifact-card-cards:"]')).toHaveCount(0);
      const review = cards.getByTestId("flashcards-review-embedded");
      await expect(review).toBeVisible();
      // in the chat's size: no delete, no shortcut line, and the composer keeps its keys
      await expect(review).toHaveAttribute("data-in-chat", "true");
      await expect(review.getByText("Delete card")).toHaveCount(0);
      await expect(review.getByText(/Space flips/)).toHaveCount(0);
      const card = review.getByTestId("flashcards-card");
      await page.getByTestId("tutor-input").fill("a b");
      await page.getByTestId("tutor-input").press("ArrowLeft");
      await expect(card).toHaveAttribute("data-flipped", "false");
      await page.getByTestId("tutor-input").fill("");
      await review.locator("[data-fc-card]").click();
      await expect(card).toHaveAttribute("data-flipped", "true");
      await shot(page, "4-flashcards-flipped");
      await review.locator('button[data-kind="easy"]').click();
      // rated in Flashcards itself
      await expect.poll(async () => {
        const [row] = await queryRaw("SELECT count(*)::int AS n FROM flashcards WHERE user_id = $1 AND topic = $2 AND times_reviewed > 0", [USER_LOOP, CONCEPT]);
        return row.n;
      }, { timeout: 15_000 }).toBe(1);
      // the whole deck, beside the chat
      await cards.getByTestId("chat-cards-all").click();
      await expect(page.getByTestId("artifact-pane").getByTestId("artifact-flashcards")).toBeVisible({ timeout: 20_000 });
      await shot(page, "5-flashcards-deck-beside");
    } finally {
      await context.close();
    }
  });

  test("a plan's practice exam is a quiz in the chat: verdicts at the end, then the plan", async ({ browser }) => {
    const enrollments = await queryRaw(
      `SELECT e.id FROM enrollments e JOIN course_offerings o ON o.id = e.offering_id WHERE e.user_id = $1 AND o.course_id = $2`,
      [USER_LOOP, LOOP_COURSE],
    );
    const due = new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10);
    for (const e of enrollments) {
      await queryRaw(
        `INSERT INTO assignments (id, enrollment_id, title, due_date, assignment_type) VALUES ($1, $2, 'Midterm 2', $3, 'exam')`,
        [`inchat-exam-${e.id}`, e.id, due],
      );
    }
    const { context, page } = await signIn(browser);
    try {
      // a plan for the exam, made on New plan; its last session is the practice exam
      await page.goto("/learn");
      await page.getByTestId(`tutor-course-${LOOP_COURSE}`).click();
      await page.getByTestId("plan-empty-new").click();
      // the exam pre-picks the concepts it covers (by date, 368e876d1): nothing to pick
      await expect(page.getByTestId("new-plan-clear-all")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("new-plan-session-1")).toBeVisible({ timeout: 30_000 });
      const last = (await page.locator('[data-testid^="new-plan-session-"]').evaluateAll((els) =>
        els.map((e) => e.getAttribute("data-testid") ?? "").filter((id) => /^new-plan-session-\d+$/.test(id)))).length;
      await expect(page.getByTestId(`new-plan-session-${last}`)).toContainText("practice exam");
      await page.getByTestId("new-plan-create-start").click();
      const phase = page.getByTestId("loop-phase");
      await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
      const first = await phase.getAttribute("data-session-id");

      // start the practice exam from the plan's sidebar
      await page.getByTestId(`plan-sidebar-open-${last}`).click();
      await page.getByTestId(`plan-sidebar-start-${last}`).click();
      // a new session id (the attribute is empty between the two)
      await expect.poll(async () => {
        const id = await phase.getAttribute("data-session-id");
        return Boolean(id) && id !== first;
      }, { timeout: 30_000 }).toBe(true);
      const sessionId = (await phase.getAttribute("data-session-id"))!;
      await expect(phase).toHaveAttribute("data-phase", "probe");
      const exam = page.getByTestId("tutor-messages").getByTestId("chat-exam");
      await expect(exam).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("loop-probe-item")).toHaveCount(0);
      const quiz = exam.getByTestId("chat-quiz");
      await expect(quiz.getByTestId("chat-quiz-question")).toContainText("Practice exam", { timeout: 60_000 });
      // its greeting is the exam's, not the check-in's — the server's own,
      // stored as the session's first row when the session started
      const greeting = page.getByTestId("tutor-messages").getByTestId("tutor-turn").first();
      await expect(greeting).toContainText("This session is your practice exam");
      await expect(page.getByTestId("tutor-messages")).not.toContainText("quick check-in");
      const resumed = await page.request.get(`/api/learn/sessions/${sessionId}/resume`);
      expect(resumed.status()).toBe(200);
      const [opener] = (await resumed.json()).messages as { role: string; content: string }[];
      expect(opener.role).toBe("assistant");
      expect(opener.content).toMatch(/^This session is your practice exam: \d+ questions? on .+\. Answer each one; you'll see how you did at the end\.$/);
      await expect(greeting).toContainText(opener.content); // shown as stored, nothing swapped in
      await shot(page, "6-practice-exam");

      // every question answered B; nothing is marked until the end
      const summary = quiz.getByTestId("chat-quiz-summary");
      await expect(page.getByTestId("tutor-input")).toHaveAttribute("placeholder", "Answer the practice exam above. The chat opens again after it.");
      for (let i = 0; i < 30 && !(await summary.isVisible()); i++) {
        await answer(quiz, "B");
        // the next question, or the end
        await expect(quiz.getByTestId("chat-quiz-question").or(summary)).toBeVisible({ timeout: 60_000 });
        if (!(await summary.isVisible())) await expect(quiz.getByTestId("chat-quiz-verdict")).toHaveCount(0);
      }
      await expect(summary).toContainText("Practice exam done:", { timeout: 30_000 });
      const score = (await summary.locator("p").first().textContent())!;
      expect(score).toMatch(/^Practice exam done: \d+ of \d+ right\.$/);
      const answered = await quiz.getByTestId("chat-quiz-record").count();
      await expect(quiz.getByTestId("chat-quiz-verdict")).toHaveCount(answered);
      await shot(page, "7-practice-exam-results");

      // the Quiz section's own attempts, one per exam concept
      const [stored] = await queryRaw(
        `SELECT s.concept_ids FROM plan_sessions s JOIN plans p ON p.id = s.plan_id WHERE p.user_id = $1 AND s.kind = 'practice_exam'`, [USER_LOOP],
      );
      const examIds = (stored.concept_ids as string[]).slice(0, 5);
      const attempts = await queryRaw(
        "SELECT concept_node_id FROM quiz_attempts WHERE user_id = $1 AND completed_at IS NOT NULL AND concept_node_id = ANY($2)", [USER_LOOP, examIds],
      );
      expect(attempts.length).toBeGreaterThan(0);
      expect(attempts.length).toBeLessThanOrEqual(examIds.length);

      // on to the plan: the exam stood in for the check-in
      await exam.getByTestId("chat-exam-next").click();
      await expect(phase).toHaveAttribute("data-phase", "plan", { timeout: 30_000 });
      await expect.poll(async () => (await queryRaw(
        "SELECT loop_state->'probe'->>'stop_reason' AS stop FROM sessions WHERE id = $1", [sessionId]))[0]?.stop,
      { timeout: 15_000 }).toBe("practice_exam");
      // its results stay in the chat, under its greeting, with nothing left to press
      const log = page.getByTestId("tutor-messages");
      const results = log.getByTestId("chat-exam-results");
      await expect(results).toContainText(score);
      await expect(results.getByTestId("chat-quiz-review")).toHaveAttribute("href", /\/quiz\?.*concept=/);
      await expect(log.getByTestId("chat-exam-next")).toHaveCount(0);
      expect(await underATutorReply(results)).toBe(true);
      await shot(page, "8-practice-exam-plan");

      // and after the session is opened again: the server keeps them
      const [kept] = await queryRaw(
        "SELECT loop_state->'probe'->'exam_results' AS results FROM sessions WHERE id = $1", [sessionId]);
      const keptResults = kept.results as { score: number; total: number }[];
      const [, right, of] = score.match(/(\d+) of (\d+)/)!;
      expect(keptResults.reduce((n, r) => n + r.score, 0)).toBe(Number(right));
      expect(keptResults.reduce((n, r) => n + r.total, 0)).toBe(Number(of));
      await page.goto(`/learn?course=${LOOP_COURSE}&resume=${sessionId}`);
      await expect(phase).toHaveAttribute("data-session-id", sessionId, { timeout: 30_000 });
      await expect(log.getByTestId("tutor-turn").first()).toContainText("This session is your practice exam");
      await expect(log.getByTestId("chat-exam-results")).toContainText(score, { timeout: 30_000 });
      await expect(log.getByTestId("chat-exam")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
