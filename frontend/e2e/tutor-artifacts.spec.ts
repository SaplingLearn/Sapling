/**
 * The Tutor makes artifacts when asked in a conversation
 * (docs/design/tutor-artifacts-in-chat.md). In a chat (and a plan session)
 * the student asks in plain words; the turn shows "Making a …" while it is
 * made (`artifact-making`), then an "Open beside" card under the tutor's
 * reply (`artifact-card-{id}`) that opens the artifacts pane beside the
 * conversation on it, listed under "This session". After a reload the cards
 * are back under their replies. "Make me something" asks which one, with the
 * choices as chips (`artifact-ask-{kind}`); a pick makes it.
 *
 * Function mode (agents/function_handlers_e2e.py): the chooser picks by the
 * trigger phrase in the student's message ("cheat sheet", "worked example",
 * "step-through", "diagram", "flashcard", "quiz me", "make me something"),
 * the topic is the words after the last " on ". The loop student's CS 101
 * concepts are Binary Numbers, Bitwise Operators and Two's Complement, so the
 * asks name Two's Complement (a course concept: practice resolves it).
 * Set ARTIFACT_SHOTS=<dir> to save a screenshot of each opened artifact.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { idkThroughCheckIn, LOOP_COURSE, passQuickGuess, sendInComposer, startPlanSession, startTyped } from "./support/tutor";

const JOURNEY_TIMEOUT_MS = 240_000;
const CONCEPT = "Two's Complement";

type Kind = "sheet" | "example" | "trace" | "diagram" | "flashcards" | "practice";
/** Each kind: what the student types, and what its view shows once opened. */
const ASKS: { kind: Kind; text: string; view: string; title: RegExp }[] = [
  { kind: "sheet", text: `Make me a cheat sheet on ${CONCEPT}`, view: "artifact-sheet", title: /\[e2e-function-model\] Recursion cheat sheet/ },
  { kind: "example", text: `Show me a worked example on ${CONCEPT}`, view: "artifact-example-step-0", title: /\[e2e-function-model\] Summing a list recursively/ },
  { kind: "trace", text: `Give me a step-through on ${CONCEPT}`, view: "artifact-trace-step", title: /\[e2e-function-model\] fact\(2\), step by step/ },
  { kind: "diagram", text: `Draw me a diagram on ${CONCEPT}`, view: "artifact-diagram", title: /\[e2e-function-model\] Finding 7/ },
  { kind: "flashcards", text: `Make me flashcards on ${CONCEPT}`, view: "flashcards-review-embedded", title: new RegExp(`${CONCEPT} flashcards`) },
  { kind: "practice", text: `Quiz me on ${CONCEPT}`, view: "artifact-practice-setup", title: new RegExp(`Practice: ${CONCEPT}`) },
];

const shot = async (page: Page, name: string) => {
  const dir = process.env.ARTIFACT_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: false });
};

async function signIn(browser: Browser) {
  const context = await browser.newContext({
    storageState: await mintStorageState(USER_LOOP, "Lou Loop"),
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript(() => {
    // the AI-disclosure modal is acknowledged (it would cover the page)
    localStorage.setItem("sapling_disclaimer_ack", "true");
    // "Making a …" can be on screen for a moment only (function mode makes it
    // at once): record every placeholder that appears, with its kind
    const seen: string[] = [];
    (window as unknown as { __artifactMaking: string[] }).__artifactMaking = seen;
    new MutationObserver(() => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid="artifact-making"]')) {
        const said = `${el.dataset.kind}|${el.textContent ?? ""}`;
        if (!seen.includes(said)) seen.push(said);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  return { context, page: await context.newPage() };
}

const makingSeen = (page: Page) => page.evaluate(() => (window as unknown as { __artifactMaking: string[] }).__artifactMaking);

async function nodeId(name: string): Promise<string> {
  const [row] = await queryRaw(
    "SELECT id FROM graph_nodes WHERE user_id = $1 AND course_id = $2 AND lower(concept_name) = lower($3)",
    [USER_LOOP, LOOP_COURSE, name],
  );
  expect(row, `seeded concept ${name}`).toBeTruthy();
  return String(row.id);
}

/** The session's row ids of `kind`, oldest first. */
async function rowsOf(sessionId: string, kind: Kind): Promise<string[]> {
  const rows = await queryRaw(
    "SELECT id FROM tutor_artifacts WHERE session_id = $1 AND user_id = $2 AND kind = $3 ORDER BY created_at",
    [sessionId, USER_LOOP, kind],
  );
  return rows.map((r) => String(r.id));
}

/** The pane's id of the session's `kind` row, once stored: `made:<id>`, or for
 *  a deck `cards:<topic>` (the row's topic is ciphertext here: the concept asked about). */
async function cardIdOf(sessionId: string, kind: Kind): Promise<string> {
  let rows: string[] = [];
  await expect.poll(async () => (rows = await rowsOf(sessionId, kind)).length, { timeout: 30_000 }).toBeGreaterThan(0);
  return kind === "flashcards" ? `cards:${CONCEPT}` : `made:${rows[0]}`;
}

/** The card sits under a tutor reply: a tutor turn comes before it in the log. */
async function underATutorReply(card: Locator): Promise<boolean> {
  return card.evaluate((el) => {
    const log = el.closest('[data-testid="tutor-messages"]');
    const turns = log ? [...log.querySelectorAll('[data-testid="tutor-turn"]')] : [];
    return turns.some((t) => !!(t.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
}

/** Wait for the turn to settle (no Stop button), the composer free again. */
async function turnDone(page: Page) {
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
}

/** Open a card's artifact beside the conversation and check its view. */
async function openCard(page: Page, cardId: string, view: string, name: string) {
  const card = page.getByTestId("tutor-messages").getByTestId(`artifact-card-${cardId}`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText("Open beside");
  expect(await underATutorReply(card)).toBe(true);
  await card.click();
  const pane = page.getByTestId("artifact-pane");
  await expect(pane).toBeVisible();
  await expect(pane.getByTestId(view)).toBeVisible({ timeout: 20_000 });
  await expect(card).toHaveAttribute("data-open", "true");
  await shot(page, name);
}

/** Start a chat on the course page with `text` as its first message (answered on the start's stream). */
async function startChat(page: Page, text: string): Promise<string> {
  await page.goto("/learn");
  await page.getByTestId(`tutor-course-${LOOP_COURSE}`).click();
  await expect(page.getByTestId("chat-course")).toBeVisible();
  await startTyped(page, text);
  const phase = page.getByTestId("loop-phase");
  await expect(page.getByTestId("tutor-session-kind")).toHaveAttribute("data-kind", "chat", { timeout: 30_000 });
  await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
  await expect(page.getByTestId("tutor-messages").getByTestId("tutor-turn").first()).toBeVisible({ timeout: 30_000 });
  await turnDone(page);
  return (await phase.getAttribute("data-session-id"))!;
}

test.describe("Tutor: artifacts asked for in a conversation", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("a chat makes each kind when asked; each opens beside it, is listed This session, and stays after a reload", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      // the first message asks for a cheat sheet: the chat's start streams its
      // turn, so "Making…" shows from the first message too
      const [first, ...rest] = ASKS;
      const chatId = await startChat(page, first.text);
      expect(await makingSeen(page)).toContainEqual(expect.stringMatching(/^sheet\|.*Making /));
      const ids: Record<string, string> = {};
      ids.sheet = await cardIdOf(chatId, "sheet");
      await expect(page.getByTestId(`artifact-card-${ids.sheet}`)).toContainText(first.title);
      await openCard(page, ids.sheet, first.view, "1-sheet");

      // every other kind, streamed: Making… then the card under the reply
      for (const [i, ask] of rest.entries()) {
        await sendInComposer(page, ask.text);
        ids[ask.kind] = await cardIdOf(chatId, ask.kind);
        await turnDone(page);
        await expect.poll(() => makingSeen(page)).toContainEqual(expect.stringMatching(new RegExp(`^${ask.kind}\\|.*Making `)));
        await expect(page.getByTestId("artifact-making")).toHaveCount(0);
        await expect(page.getByTestId(`artifact-card-${ids[ask.kind]}`)).toContainText(ask.title);
        await openCard(page, ids[ask.kind], ask.view, `${i + 2}-${ask.kind}`);
      }

      // the deck is the real Review on the made cards; the practice set runs on the concept
      const concept = await nodeId(CONCEPT);
      const [deck] = await queryRaw("SELECT count(*)::int AS n FROM flashcards WHERE user_id = $1 AND topic = $2", [USER_LOOP, CONCEPT]);
      expect(deck.n).toBeGreaterThan(0);
      const [practice] = await queryRaw("SELECT content FROM tutor_artifacts WHERE id = $1", [ids.practice.slice("made:".length)]);
      expect(practice).toBeTruthy();

      // the pane's This session list holds all six
      await page.getByTestId("artifact-pane-back").click();
      const mine = page.getByTestId("artifact-group-session");
      for (const ask of ASKS) await expect(mine.getByTestId(`artifact-row-${ids[ask.kind]}`)).toBeVisible();
      await shot(page, "7-this-session");

      // the DB: one row per kind, all the chat's
      const kinds = await queryRaw("SELECT kind FROM tutor_artifacts WHERE session_id = $1 ORDER BY created_at", [chatId]);
      expect(kinds.map((r) => r.kind)).toEqual(ASKS.map((a) => a.kind));
      expect(concept).toBeTruthy();

      // a reload: the cards are back, each under a tutor reply
      await page.reload();
      await page.getByTestId(`tutor-side-chat-${chatId}`).click();
      await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-session-id", chatId, { timeout: 30_000 });
      for (const ask of ASKS) {
        const card = page.getByTestId("tutor-messages").getByTestId(`artifact-card-${ids[ask.kind]}`);
        await expect(card).toBeVisible({ timeout: 30_000 });
        await expect.poll(() => underATutorReply(card)).toBe(true);
      }
      // in the order they were made
      const order = await page.getByTestId("tutor-messages").locator('[data-testid^="artifact-card-"]')
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
      expect(order).toEqual(ASKS.map((a) => `artifact-card-${ids[a.kind]}`));
      await shot(page, "8-after-reload");
    } finally {
      await context.close();
    }
  });

  test("'make me something' asks which one, with chips; a pick makes it", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const chatId = await startChat(page, `How does ${CONCEPT} work?`);
      await turnDone(page);
      await sendInComposer(page, `Make me something on ${CONCEPT}`);
      await turnDone(page);
      const chips = page.getByTestId("artifact-ask");
      await expect(chips).toBeVisible({ timeout: 30_000 });
      await expect(chips.getByTestId("artifact-ask-sheet")).toHaveText("Cheat sheet");
      await expect(chips.getByTestId("artifact-ask-flashcards")).toBeVisible();
      await expect(chips.getByTestId("artifact-ask-example")).toBeVisible();
      // nothing made yet
      expect(await queryRaw("SELECT id FROM tutor_artifacts WHERE session_id = $1", [chatId])).toEqual([]);
      await shot(page, "9-ask-chips");
      await chips.getByTestId("artifact-ask-example").click();
      // the pick is the student's message, on the topic asked about
      await expect(page.getByTestId("tutor-messages").locator('[data-role="user"]').last()).toContainText(`Make me a worked example on ${CONCEPT}`);
      const id = await cardIdOf(chatId, "example");
      await turnDone(page);
      await expect(page.getByTestId("artifact-ask")).toHaveCount(0);
      await openCard(page, id, "artifact-example-step-0", "10-ask-picked-example");
    } finally {
      await context.close();
    }
  });

  test("a plan session makes one too, beside the session and in its This session list", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const concept = await nodeId(CONCEPT);
      const sessionId = await startPlanSession(page, LOOP_COURSE, [concept]);
      const phase = page.getByTestId("loop-phase");
      await idkThroughCheckIn(page, 12);
      await expect(phase).toHaveAttribute("data-phase", "plan", { timeout: 20_000 });
      await page.getByTestId("loop-plan-approve").click();
      await expect(phase).toHaveAttribute("data-phase", "teach", { timeout: 30_000 });
      await passQuickGuess(page);
      await sendInComposer(page, `Draw me a diagram on ${CONCEPT}`);
      const id = await cardIdOf(sessionId, "diagram");
      await turnDone(page);
      await expect.poll(() => makingSeen(page)).toContainEqual(expect.stringMatching(/^diagram\|.*Making a diagram/));
      await openCard(page, id, "artifact-diagram", "11-plan-session-diagram");
      await page.getByTestId("artifact-pane-back").click();
      await expect(page.getByTestId("artifact-group-session").getByTestId(`artifact-row-${id}`)).toBeVisible();
      const [row] = await queryRaw("SELECT session_id, course_id FROM tutor_artifacts WHERE id = $1", [id.slice("made:".length)]);
      expect(row).toMatchObject({ session_id: sessionId, course_id: LOOP_COURSE });
    } finally {
      await context.close();
    }
  });
});
