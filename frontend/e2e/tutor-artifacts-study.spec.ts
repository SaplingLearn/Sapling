/**
 * The Tutor artifacts plan, phase 2 (the owner's "Tutor artifacts: what goes
 * where", 2026-12-06):
 *
 *   a study guide       asked for in a chat, it is made by the Study guide
 *                       section's own maker: a normal guide, listed on the
 *                       Study page, that opens in the panel beside the chat
 *                       (the real reader, embedded) and is written there by
 *                       Study's own generation run.
 *   a finished chat     reopened, it keeps what it made: the card under the
 *                       reply it was made for, Artifacts n in its bar, and
 *                       the panel.
 *
 * Function mode (agents/function_handlers_e2e.py): the chooser picks a guide
 * on "study guide" and a cheat sheet on "cheat sheet"; Study's three guide
 * agents answer with their fixed constants. The loop student's CS 101 offering
 * holds one readable lecture document (db/seed_local_rich.py), which is what
 * the guide is made from. Set ARTIFACT_SHOTS=<dir> to save screenshots.
 */
import type { Browser, Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { LOOP_COURSE, sendInComposer, startTyped } from "./support/tutor";

const JOURNEY_TIMEOUT_MS = 180_000;
const CONCEPT = "Two's Complement";

const shot = async (page: Page, name: string) => {
  const dir = process.env.ARTIFACT_SHOTS;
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

/** Wait for the turn to settle (no Stop button). */
async function turnDone(page: Page) {
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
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
  await expect(page.getByTestId("tutor-messages").getByTestId("tutor-turn").first()).toBeVisible({ timeout: 30_000 });
  await turnDone(page);
  return (await phase.getAttribute("data-session-id"))!;
}

/** The session's `kind` rows, oldest first, once there is one. */
async function rowsOf(sessionId: string, kind: string): Promise<string[]> {
  let ids: string[] = [];
  await expect.poll(async () => {
    const rows = await queryRaw(
      "SELECT id FROM tutor_artifacts WHERE session_id = $1 AND user_id = $2 AND kind = $3 ORDER BY created_at",
      [sessionId, USER_LOOP, kind],
    );
    ids = rows.map((r) => String(r.id));
    return ids.length;
  }, { timeout: 30_000 }).toBeGreaterThan(0);
  return ids;
}

test.describe("Tutor artifacts, phase 2", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("a study guide asked for in a chat is Study's own: it is written in the panel and listed in Study", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const chatId = await startChat(page, `How does ${CONCEPT} work?`);
      const before = new Set((await queryRaw("SELECT id FROM study_guides WHERE user_id = $1", [USER_LOOP])).map((r) => String(r.id)));
      await sendInComposer(page, "Make me a study guide");
      await rowsOf(chatId, "guide");
      await turnDone(page);
      // Study's own maker made one normal guide, still to be written
      let guideId = "";
      await expect.poll(async () => {
        const rows = await queryRaw("SELECT id FROM study_guides WHERE user_id = $1", [USER_LOOP]);
        guideId = rows.map((r) => String(r.id)).find((id) => !before.has(id)) ?? "";
        return guideId;
      }).not.toBe("");

      // a chat counts its artifacts in its bar too
      await expect(page.getByTestId("tutor-panel-toggle")).toBeVisible();
      const card = page.getByTestId("tutor-messages").getByTestId(`artifact-card-guide:${guideId}`);
      await expect(card).toBeVisible({ timeout: 30_000 });
      await card.click();
      const pane = page.getByTestId("artifact-pane");
      await expect(pane.getByTestId("guide-reader-embedded")).toBeVisible({ timeout: 20_000 });
      // the reader writes it with Study's own run, there in the panel
      await expect.poll(async () => (await queryRaw("SELECT status FROM study_guides WHERE id = $1", [guideId]))[0]?.status,
        { timeout: 60_000 }).toBe("ready");
      await expect(pane.locator('section[data-testid^="guide-section-"]').first()).toBeVisible({ timeout: 30_000 });
      // written in front of the student: no page-wide toast over the panel's header
      await expect(page.getByText("Guide ready.")).toHaveCount(0);
      // the card in the chat is Study's look (its bar), not a miniature
      await expect(card.locator("[data-kind]")).toHaveCount(0);
      await shot(page, "1-guide-in-panel");

      // and Study lists it like any other guide
      await page.goto("/study/guide");
      await expect(page.getByTestId(`guides-card-${guideId}`)).toBeVisible({ timeout: 30_000 });
      await shot(page, "2-guide-on-study-page");
    } finally {
      await context.close();
    }
  });

  test("a finished chat keeps its artifacts: its card under the reply, Artifacts n and the panel", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const chatId = await startChat(page, `Make me a cheat sheet on ${CONCEPT}`);
      const [sheet] = await rowsOf(chatId, "sheet");
      // the chat is finished (closed by the loop's own close route)
      const origin = new URL(page.url()).origin;
      const closed = await page.request.post("/api/learn/loop/close", {
        data: { session_id: chatId, user_id: USER_LOOP }, headers: { Origin: origin },
      });
      expect(closed.ok(), await closed.text()).toBe(true);

      await page.goto("/learn");
      await page.getByTestId(`tutor-side-chat-${chatId}`).click();
      const transcript = page.getByTestId("loop-readonly-transcript");
      await expect(transcript).toBeVisible({ timeout: 30_000 });
      const card = transcript.getByTestId(`artifact-card-made:${sheet}`);
      await expect(card).toBeVisible({ timeout: 30_000 });
      // under the tutor's reply it was made for
      expect(await card.evaluate((el) => [...document.querySelectorAll('[data-testid="tutor-turn"]')]
        .some((t) => !!(t.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)))).toBe(true);
      await shot(page, "3-finished-chat-card");
      await card.click();
      await expect(page.getByTestId("artifact-pane").getByTestId("artifact-sheet")).toBeVisible({ timeout: 20_000 });
      // the bar's Artifacts n lists it under This session
      await page.getByTestId("artifact-pane-back").click();
      await expect(page.getByTestId("artifact-group-session").getByTestId(`artifact-row-made:${sheet}`)).toBeVisible();
      await expect(page.getByTestId("tutor-panel-toggle")).toHaveAttribute("aria-pressed", "true");
      await shot(page, "4-finished-chat-panel");
    } finally {
      await context.close();
    }
  });
});
