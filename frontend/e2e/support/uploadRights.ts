/**
 * The upload rights confirmation (#1087 step 9; src/lib/upload/uploadRights.ts)
 * in the E2E lane. Every upload surface asks for it once per account before
 * the first upload, remembered in localStorage. The minted storageStates
 * (global-setup.ts, support/session.ts) carry it already, so a journey that
 * uploads is past the question; a journey of the question itself calls
 * `forgetUploadRights` first.
 */
import type { Page } from "@playwright/test";

/** `UPLOAD_RIGHTS_KEY_PREFIX` of src/lib/upload/uploadRights.ts. */
export const UPLOAD_RIGHTS_KEY_PREFIX = "sapling.upload-rights.v1:";

/** The storageState localStorage entry that says `userId` confirmed. */
export function uploadRightsEntry(userId: string): { name: string; value: string } {
  return { name: `${UPLOAD_RIGHTS_KEY_PREFIX}${userId}`, value: "2026-01-01T00:00:00.000Z" };
}

/** Drop `userId`'s confirmation before the page's first load only, so the
 * journey sees the question and then the answer it gives is remembered. */
export async function forgetUploadRights(page: Page, userId: string): Promise<void> {
  await page.addInitScript((key: string) => {
    const marker = "e2e.upload-rights-forgotten";
    if (window.sessionStorage.getItem(marker)) return;
    window.sessionStorage.setItem(marker, "1");
    window.localStorage.removeItem(key);
  }, `${UPLOAD_RIGHTS_KEY_PREFIX}${userId}`);
}
