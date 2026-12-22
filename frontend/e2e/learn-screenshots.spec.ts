/**
 * Journey — a screenshot in a tutor message (docs/learning-loop/screenshots.md).
 *
 * The feature is two things, and this walks both:
 *
 *  1. *in context* — a screenshot pasted into the composer uploads at once,
 *     shows as a thumbnail, goes with the message as an id, and the turn that
 *     carries it really sends the picture (the activity trail says it looked
 *     at one, and the stored user row names it);
 *  2. *in memory* — the bytes are never stored on the message. What persists
 *     is the image's TEXT RECORD on `tutor_screenshots.note`, 🔒 encrypted,
 *     which is what later turns of the session read instead of the pixels.
 *
 * Plus the two refusals that matter: a classmate's screenshot id refuses the
 * turn with a 404, and the bytes come back only through the owner-checked
 * route.
 *
 * Function mode (SAPLING_MODEL_MODE=function with agents.function_handlers_e2e)
 * scripts the record: the `screenshot_note` handler answers
 * E2E_SCREENSHOT_NOTE, so the stored note is byte-known here.
 */
import type { Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { decryptText } from "./support/decrypt";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { BACKEND_URL, USER_CAPPED, USER_LOOP } from "./support/stack";
import { sendInComposer, startTopicSession } from "./support/tutor";

/** Must match backend/agents/function_handlers_e2e.py::E2E_SCREENSHOT_NOTE */
const E2E_SCREENSHOT_NOTE =
  "[e2e-function-model] Deterministic screenshot record: a worked gradient " +
  "descent problem. The page reads \"Compute the update for w after one step " +
  "with learning rate 0.1\", and the student has written the update rule " +
  "under it, with the final line circled.";

/** A 2x2 PNG, the smallest real one: the server re-encodes it anyway. */
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP8z4AATAxQBgAUDgEB" +
  "Zd9N4gAAAABJRU5ErkJggg==";

/** Paste a PNG into the composer, exactly as the browser delivers one. */
async function pasteScreenshot(page: Page): Promise<void> {
  await page.getByTestId("tutor-input").click();
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], "screenshot.png", { type: "image/png" });
    const data = new DataTransfer();
    data.items.add(file);
    const field = document.querySelector('[data-testid="tutor-input"]') as HTMLElement;
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, PNG_BASE64);
}

test.describe("a screenshot in a tutor message", () => {
  test("rides the turn as a picture and stays as its record", async ({ page }) => {
    await startTopicSession(page);

    // ── 1. attach ───────────────────────────────────────────────────────────
    await pasteScreenshot(page);
    const tray = page.getByTestId("tutor-screenshots");
    await expect(tray).toBeVisible();
    const thumb = tray.locator("li").first();
    // the upload finished: the thumbnail is the server's row, not a pending one
    await expect(thumb).toHaveAttribute("data-state", "ready", { timeout: 30_000 });

    // the record was written at UPLOAD, before any message was sent
    const [row] = await queryRaw(
      "SELECT id, note, width, height, media_type, used_at FROM tutor_screenshots WHERE user_id = $1",
      [USER_LOOP],
    );
    expect(row, "the upload wrote one row").toBeTruthy();
    // stored as WebP whatever arrived: a PNG went up (services/tutor_screenshots._encode)
    expect(row.media_type).toBe("image/webp");
    expect(row.used_at, "nothing has carried it yet").toBeNull();
    // 🔒 note binds to its own row id (encryption.ENCRYPTED_COLUMNS)
    const note = await decryptText({
      value: row.note as string, table: "tutor_screenshots", column: "note", row: row.id as string,
    });
    expect(note).toBe(E2E_SCREENSHOT_NOTE);

    // ── 2. send ─────────────────────────────────────────────────────────────
    await sendInComposer(page, "What did I get wrong here?");
    await expect(tray).toHaveCount(0); // the tray clears with the message

    // the turn looked at it (services/tutor_activity.py::screenshots_row)
    await expect(page.getByTestId("tutor-activity-row-screenshots")).toContainText(
      "Looked at your screenshots",
      { timeout: 30_000 },
    );

    // the stored user row names the id and holds no pixels
    const [message] = await queryRaw(
      "SELECT image_ids FROM messages WHERE role = 'user' AND image_ids IS NOT NULL ORDER BY created_at DESC LIMIT 1",
    );
    expect(message.image_ids).toEqual([row.id]);

    // `used_at` separates a carried screenshot from an abandoned upload. The
    // sweep that would collect the abandoned ones is NOT built yet (there is
    // an index waiting for it, tutor_screenshots_unused_idx); this asserts the
    // stamp a sweep would read, not that one ran.
    const [used] = await queryRaw("SELECT used_at FROM tutor_screenshots WHERE id = $1", [row.id]);
    expect(used.used_at, "a sent screenshot is stamped").not.toBeNull();

    // ── 3. it is still there, as a picture, under the student's own bubble ──
    const sent = page.getByTestId("tutor-sent-screenshots");
    await expect(sent).toBeVisible();
    await expect(sent.locator("img")).toHaveAttribute(
      "src",
      new RegExp(`/api/learn/loop/screenshot/${row.id}\\?user_id=`),
    );

    // ── 4. and it opens full screen, uncropped, from the same route ─────────
    await sent.getByRole("button", { name: "View screenshot 1 full screen" }).click();
    const full = page.getByTestId("image-lightbox-image");
    await expect(full).toBeVisible();
    await expect(full).toHaveAttribute(
      "src",
      new RegExp(`/api/learn/loop/screenshot/${row.id}\\?user_id=`),
    );
    // the thumbnail crops, the full view must not — and it really painted
    await expect(full).toHaveCSS("object-fit", "contain");
    expect(await full.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("image-lightbox")).toHaveCount(0);
  });

  test("serves the bytes to their owner only", async ({ page, browser }) => {
    await startTopicSession(page);
    await pasteScreenshot(page);
    await expect(page.getByTestId("tutor-screenshots").locator("li").first())
      .toHaveAttribute("data-state", "ready", { timeout: 30_000 });
    const [row] = await queryRaw("SELECT id FROM tutor_screenshots WHERE user_id = $1", [USER_LOOP]);

    // the owner gets the image back
    const mine = await page.request.get(
      `${BACKEND_URL}/api/learn/loop/screenshot/${row.id}?user_id=${USER_LOOP}`,
    );
    expect(mine.status()).toBe(200);
    expect(mine.headers()["content-type"]).toContain("image/webp");
    // never a public or signed bucket URL
    expect(mine.headers()["cache-control"]).toContain("private");

    // a classmate gets the same 404 they would for an id that does not exist
    const other = await browser.newContext({ storageState: await mintStorageState(USER_CAPPED, "Cap Capped") });
    const theirs = await other.request.get(
      `${BACKEND_URL}/api/learn/loop/screenshot/${row.id}?user_id=${USER_CAPPED}`,
    );
    expect(theirs.status()).toBe(404);
    const madeUp = await other.request.get(
      `${BACKEND_URL}/api/learn/loop/screenshot/00000000-0000-0000-0000-000000000000?user_id=${USER_CAPPED}`,
    );
    expect(madeUp.status()).toBe(404);
    await other.close();
  });

  test("refuses a turn that names a screenshot the student does not own", async ({ page }) => {
    await startTopicSession(page);
    const sessionId = await page
      .getByTestId("loop-phase")
      .getAttribute("data-session-id");
    const refused = await page.request.post(`${BACKEND_URL}/api/learn/loop/chat`, {
      data: {
        session_id: sessionId,
        user_id: USER_LOOP,
        message: "whose is this?",
        image_ids: ["00000000-0000-0000-0000-000000000000"],
      },
    });
    // 404 before anything runs: not "you may not", which would say it exists
    expect(refused.status()).toBe(404);
    expect(await refused.text()).toContain("Attached screenshot not found");
  });
});
