/**
 * The Tutor's activity trail (docs/design/tutor-activity-trail.md): while the
 * tutor answers, quiet rows above its reply say what it is doing — the live
 * "Thinking…" row (`tutor-thinking`) until its first word, then one row per
 * thing it did (`tutor-activity-row-{id}`): its reasoning ("Thinking…" with
 * its latest line while it runs, then "Thought for 1s"), the files it searched
 * ("Searched your course files · 1 file"), the artifact it made ("Made a cheat
 * sheet"). A row with something under it opens in place; a document or an
 * artifact there opens beside the chat. The rows stay above the reply after it
 * lands, and after a reload (🔒 `messages.activity_json`).
 *
 * Function mode (agents/function_handlers_e2e.py, E2E_ACTIVITY_*): a message
 * carrying E2E_ACTIVITY makes the tutor reason (E2E_ACTIVITY_THINKING) and call
 * search_course_materials once, which finds the loop student's one CS 101
 * document (db/seed_local_rich.py: binary-and-bits-notes.pdf). Every turn
 * streams, a chat's first message included (its start is one stream), so the
 * rows show as they happen. Keep the constants below in sync with the handler
 * module.
 */
import type { Browser, Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { LOOP_COURSE, sendInComposer, startTyped } from "./support/tutor";

const JOURNEY_TIMEOUT_MS = 180_000;
const TOKEN = "E2E_ACTIVITY";
const THINKING = "[e2e-function-model] The student asks about recursion; their course files come first.";
const DOC_ID = "rich-doc-loop-cs-notes";
const DOC_NAME = "binary-and-bits-notes.pdf";
const THOUGHT_ROW = "tutor-activity-row-thinking-1";
const FILES_ROW = "tutor-activity-row-tool-e2e-activity-search";

async function signIn(browser: Browser) {
  const context = await browser.newContext({
    storageState: await mintStorageState(USER_LOOP, "Lou Loop"),
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript(() => {
    localStorage.setItem("sapling_disclaimer_ack", "true"); // the AI-disclosure modal would cover the page
    // the live rows are on screen for a moment only: record what appears
    const seen: string[] = [];
    (window as unknown as { __activitySeen: string[] }).__activitySeen = seen;
    new MutationObserver(() => {
      const note = (s: string) => { if (!seen.includes(s)) seen.push(s); };
      if (document.querySelector('[data-testid="tutor-thinking"]')) note("thinking");
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid^="tutor-activity-row-"][data-status="running"]')) {
        note(`running:${el.dataset.testid}`);
      }
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-status"] });
  });
  return { context, page: await context.newPage() };
}

const seen = (page: Page) => page.evaluate(() => (window as unknown as { __activitySeen: string[] }).__activitySeen);

/** The latest tutor reply's trail. */
const lastTrail = (page: Page) => page.getByTestId("tutor-messages").getByTestId("tutor-turn").last().getByTestId("tutor-activity");

async function expectTrail(page: Page) {
  const trail = lastTrail(page);
  await expect(trail).toBeVisible({ timeout: 30_000 });
  await expect(trail.getByTestId(THOUGHT_ROW)).toHaveText(/^\s*Thought( for \ds)?\s*$/);
  await expect(trail.getByTestId(FILES_ROW)).toHaveText(/Searched your course files\s*· 1 file\s*$/);
  await expect(trail.getByTestId(FILES_ROW)).toHaveAttribute("data-status", "done");
  return trail;
}

test.describe("Tutor: the activity trail", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("rows show what the tutor did, open in place, open a file beside the chat, and stay after a reload", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      // a chat's first message streams on its start: Thinking…, then the rows
      // above the reply (the function model's thought arrives whole, so its
      // running form with a latest line is a unit test's: ActivityTrail.test.tsx)
      await page.goto("/learn");
      await page.getByTestId(`tutor-course-${LOOP_COURSE}`).click();
      await expect(page.getByTestId("chat-course")).toBeVisible();
      await startTyped(page, `Why does recursion stop? ${TOKEN}`);
      const phase = page.getByTestId("loop-phase");
      await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
      const chatId = (await phase.getAttribute("data-session-id"))!;
      await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
      await expectTrail(page);
      expect(await seen(page)).toContain("thinking"); // the live row before anything else

      // a streamed turn: Thinking…, then the rows above the reply
      await sendInComposer(page, `And what is the base case? ${TOKEN}`);
      await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
      const trail = await expectTrail(page);
      await expect(page.getByTestId("tutor-messages").getByTestId("tutor-activity")).toHaveCount(2);
      expect(await seen(page)).toContain("thinking"); // the live row before the first word
      await expect(page.getByTestId("tutor-thinking")).toHaveCount(0); // gone once the reply is in
      // above the text: the trail is the turn's first child but the tutor's
      // mark, which stands beside the turn out of its flow (54a6285dd)
      expect(await trail.evaluate((el) => el.parentElement?.querySelector(":scope > :not([data-testid=tutor-mark])") === el)).toBe(true);

      // collapsed; the thought opens to the reasoning
      const thought = trail.getByTestId(THOUGHT_ROW).getByRole("button");
      await expect(thought).toHaveAttribute("aria-expanded", "false");
      await thought.click();
      await expect(trail.getByTestId("tutor-activity-details-thinking-1")).toHaveText(THINKING);

      // the search opens to the file it found; the file opens beside the chat
      await trail.getByTestId(FILES_ROW).getByRole("button").click();
      const file = trail.getByTestId(`tutor-activity-item-${DOC_ID}`);
      await expect(file).toContainText(DOC_NAME);
      await file.click();
      const pane = page.getByTestId("artifact-pane");
      await expect(pane).toBeVisible();
      await expect(pane).toContainText(DOC_NAME);

      // a turn with no tool call still shows what it read: the student's concepts
      await sendInComposer(page, "Thanks, that helps.");
      await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByTestId("tutor-messages").getByTestId("tutor-activity")).toHaveCount(3);
      const plain = lastTrail(page);
      await expect(plain.getByTestId("tutor-activity-row-mastery")).toHaveText(/Checked what you've mastered/);
      await expect(plain.getByTestId(FILES_ROW)).toHaveCount(0);

      // stored 🔒 with each reply that did something, never in the clear
      const rows = await queryRaw(
        "SELECT activity_json FROM messages WHERE session_id = $1 AND role = 'assistant' ORDER BY created_at",
        [chatId],
      );
      const kept = rows.map((r) => r.activity_json as string | null).filter(Boolean) as string[];
      expect(kept).toHaveLength(3);
      for (const sealed of kept) expect(sealed).not.toContain(DOC_NAME);

      // a reload: the rows are back above their replies, collapsed
      await page.reload();
      await page.getByTestId(`tutor-side-chat-${chatId}`).click();
      await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-session-id", chatId, { timeout: 30_000 });
      await expect(page.getByTestId("tutor-messages").getByTestId("tutor-activity")).toHaveCount(3, { timeout: 30_000 });
      const reloaded = page.getByTestId("tutor-messages").getByTestId("tutor-activity").nth(1);
      await expect(reloaded.getByTestId(FILES_ROW)).toHaveText(/Searched your course files\s*· 1 file\s*$/);
      await expect(reloaded.getByTestId(THOUGHT_ROW).getByRole("button")).toHaveAttribute("aria-expanded", "false");
    } finally {
      await context.close();
    }
  });

  test("an artifact the student asks for is a 'Made a …' row that opens it", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await page.goto("/learn");
      await page.getByTestId(`tutor-course-${LOOP_COURSE}`).click();
      await expect(page.getByTestId("chat-course")).toBeVisible();
      await startTyped(page, "Hi");
      await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
      await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
      await sendInComposer(page, "Make me a cheat sheet on Two's Complement");
      await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
      const made = lastTrail(page).getByTestId("tutor-activity-row-artifact");
      await expect(made).toHaveText(/^\s*Made a cheat sheet\s*$/, { timeout: 30_000 });
      expect(await seen(page)).toContain("running:tutor-activity-row-artifact");
      await made.getByRole("button").click();
      await lastTrail(page).locator('[data-testid^="tutor-activity-item-"]').click();
      await expect(page.getByTestId("artifact-pane").getByTestId("artifact-sheet")).toBeVisible({ timeout: 20_000 });
    } finally {
      await context.close();
    }
  });
});
