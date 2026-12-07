/**
 * The composer's "+" (owner, 2026-12-06): a student attaches a file from their
 * Library to a message. On the course page's box "+" opens a popover of the
 * course's files (`tutor-attach-menu`: a search field and a multi-select
 * list, axe clean); the picked file sits as a chip in the
 * box (`tutor-attached-{id}`) and starts the chat with it. The tutor reads it
 * for that turn ("Read your attached files" in the activity trail, the file
 * under it), the student's message keeps it as a small chip under the bubble
 * (`tutor-sent-file-{id}`), stored as its id on the message
 * (`messages.document_ids`), and the chip is still there after a reload. The
 * chat's own composer has the same "+".
 *
 * Function mode (agents/function_handlers_e2e.py, E2E_ATTACHED_*): there are
 * no embeddings, so the tutor gets the file's own text (the fallback, inside
 * the untrusted envelope), and a turn that carries the attached files' block
 * answers with E2E_ATTACHED_BODY. The file is the loop student's one CS 101
 * document (db/seed_local_rich.py). Keep the constants in sync with the
 * handler module.
 */
import type { Browser, Page } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { LOOP_COURSE, typeInComposer } from "./support/tutor";

const JOURNEY_TIMEOUT_MS = 180_000;
const DOC_ID = "rich-doc-loop-cs-notes";
const DOC_NAME = "binary-and-bits-notes.pdf";
const ATTACHED_BODY = "I read the file you attached before answering.";

async function signIn(browser: Browser) {
  const context = await browser.newContext({
    storageState: await mintStorageState(USER_LOOP, "Lou Loop"),
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript(() => localStorage.setItem("sapling_disclaimer_ack", "true"));
  return { context, page: await context.newPage() };
}

/** Open "+", search, pick the seeded file (the popover stays open), and close it. */
async function attachTheFile(page: Page, scan = false) {
  await page.getByTestId("tutor-attach").click();
  const menu = page.getByTestId("tutor-attach-menu");
  await expect(menu).toBeVisible();
  // the Library, with the way back to this place in the Tutor (lib/returnTarget.ts)
  await expect(page.getByTestId("tutor-attach-upload")).toHaveAttribute("href", /^\/library\?return=%2Flearn/);
  await page.getByTestId("tutor-attach-search").fill("binary");
  await menu.getByTestId(`tutor-attach-file-${DOC_ID}`).click();
  await expect(menu.getByTestId(`tutor-attach-file-${DOC_ID}`)).toHaveAttribute("aria-selected", "true");
  if (scan) await expectAccessible(page, "the attach popover");
  await page.keyboard.press("Escape"); // from the picked file: closes the popover, back on "+"
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId("tutor-attach")).toBeFocused();
  await expect(page.getByTestId(`tutor-attached-${DOC_ID}`)).toContainText(DOC_NAME);
}

const lastTurn = (page: Page) => page.getByTestId("tutor-messages").getByTestId("tutor-turn").last();

async function expectReadIt(page: Page) {
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 60_000 });
  await expect(lastTurn(page)).toContainText(ATTACHED_BODY, { timeout: 30_000 });
  const row = lastTurn(page).getByTestId("tutor-activity-row-attached");
  await expect(row).toHaveText(/Read your attached files\s*· 1 file\s*$/);
  await row.getByRole("button").click();
  await expect(lastTurn(page).getByTestId(`tutor-activity-item-${DOC_ID}`)).toContainText(DOC_NAME);
}

test.describe("Tutor: attaching a Library file", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("a file picked with + starts the chat with it, the tutor reads it, and its chip stays after a reload", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await page.goto("/learn");
      await page.getByTestId(`tutor-course-${LOOP_COURSE}`).click();
      await expect(page.getByTestId("chat-course")).toBeVisible();

      // the course page's box: pick the file, then ask
      await attachTheFile(page, true);
      await page.getByTestId("chat-home-box-input").fill("What does this file say about two's complement?");
      await page.getByTestId("chat-home-box-send").click();
      const phase = page.getByTestId("loop-phase");
      await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
      const chatId = (await phase.getAttribute("data-session-id"))!;
      await expectReadIt(page);
      const sent = page.getByTestId("tutor-messages").getByTestId(`tutor-sent-file-${DOC_ID}`);
      await expect(sent).toHaveCount(1);
      await expect(sent).toContainText(DOC_NAME);

      // the chat's own composer: "+", the chip, sent with the turn, then cleared
      await attachTheFile(page);
      await typeInComposer(page, "And the sign bit?");
      await page.getByTestId("tutor-send").click();
      await expect(page.getByTestId("tutor-attached")).toHaveCount(0);
      await expectReadIt(page);
      await expect(page.getByTestId("tutor-messages").getByTestId(`tutor-sent-file-${DOC_ID}`)).toHaveCount(2);

      // kept with each user message, as the document's id only
      const rows = await queryRaw(
        "SELECT document_ids FROM messages WHERE session_id = $1 AND role = 'user' ORDER BY created_at",
        [chatId],
      );
      expect(rows.map((r) => r.document_ids)).toEqual([[DOC_ID], [DOC_ID]]);

      // a reload: the chips are back under the student's messages
      await page.reload();
      await page.getByTestId(`tutor-side-chat-${chatId}`).click();
      await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-session-id", chatId, { timeout: 30_000 });
      await expect(page.getByTestId("tutor-messages").getByTestId(`tutor-sent-file-${DOC_ID}`)).toHaveCount(2, { timeout: 30_000 });
    } finally {
      await context.close();
    }
  });

  test("the Library opened from a course page's + comes back to that course page", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await page.goto("/learn");
      await page.getByTestId(`tutor-course-${LOOP_COURSE}`).click();
      await expect(page.getByTestId("chat-course")).toBeVisible();
      await page.getByTestId("chat-home-box").getByTestId("tutor-attach").click();
      await page.getByTestId("tutor-attach-upload").click();
      await expect(page).toHaveURL(/\/library\?return=/);
      // the Library's own entry has no back link; this one goes back to the Tutor
      const back = page.getByTestId("back-link");
      await expect(back).toContainText("Tutor");
      await expect(back).toHaveAttribute("href", `/learn?course=${LOOP_COURSE}&view=course`);
      await back.click();
      // the Tutor opens that course's page (and tidies its own URL once read)
      await expect(page.getByTestId("chat-course")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("chat-home-box")).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
