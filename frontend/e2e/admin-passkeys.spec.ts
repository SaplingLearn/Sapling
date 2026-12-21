/**
 * Journey: admin passkeys (backend services/admin_passkeys/, flag
 * `admin_passkeys`). With the flag on, the seeded admin (rich-user-admin, a
 * fresh test-login session = a recent Google sign-in) opens Admin → Users
 * (/admin?section=users; the console's home makes no admin call):
 *
 *   1. No passkey yet: the users load answers 401 `passkey_setup_required`,
 *      the banner offers "Set up passkey"; Chrome's virtual authenticator
 *      (CDP WebAuthn, user verification on) registers one. The banner reports
 *      success, the tab loads again, and the DB holds exactly one
 *      admin_passkeys row plus a `passkey.register` audit row.
 *   2. The passkey-check cookie is dropped: the next load answers 401
 *      `passkey_required`, the banner offers "Verify with passkey", the same
 *      authenticator answers, the page loads, and the passkey's
 *      last_used_at is stamped.
 *   3. Admin → Passkeys lists it.
 *
 * The stack serves http://localhost:310N, so the relying party is
 * `localhost` (an IP like 127.0.0.1 is never a valid RP id) and the proof
 * cookie carries its plain name. Isolation: the per-test reset truncates
 * admin_passkeys / admin_passkey_challenges and feature_flags, so the flag is
 * off again for every other spec.
 */
import type { Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { FRONTEND_URL } from "./support/stack";

const USER_ADMIN = "rich-user-admin"; // seeded with the admin role
const PROOF_COOKIE = "sapling_admin_passkey";

async function addVirtualAuthenticator(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

test("an admin sets up a passkey, then verifies with it", async ({ browser }) => {
  await queryRaw(
    `INSERT INTO feature_flags (key, default_variant) VALUES ('admin_passkeys', 'on')
     ON CONFLICT (key) DO UPDATE SET default_variant = 'on'`,
  );

  const ctx = await browser.newContext({ storageState: await mintStorageState(USER_ADMIN, "Ada Admin") });
  try {
    const page = await ctx.newPage();
    await addVirtualAuthenticator(page);

    // 1. Set up: the users load is refused until the admin has a passkey.
    await page.goto(`${FRONTEND_URL}/admin?section=users`);
    const banner = page.getByTestId("admin-reauth-banner");
    await expect(banner).toHaveAttribute("data-code", "passkey_setup_required");
    await expect(banner).toContainText("Set up a passkey for admin");
    await page.getByTestId("admin-reauth-signin").click();
    await expect(page.getByTestId("admin-reauth-done")).toContainText("Passkey added");
    await expect(banner).toHaveCount(0);
    await expect(page.getByTestId("admin-users-summary")).toBeVisible();

    const keys = await queryRaw(
      "SELECT id, user_id, sign_count, last_used_at FROM admin_passkeys",
    );
    expect(keys).toHaveLength(1);
    expect(keys[0].user_id).toBe(USER_ADMIN);
    const audits = await queryRaw(
      "SELECT actor_id, target_id FROM admin_audit_log WHERE action = 'passkey.register'",
    );
    expect(audits).toEqual([{ actor_id: USER_ADMIN, target_id: USER_ADMIN }]);
    expect((await ctx.cookies()).some((c) => c.name === PROOF_COOKIE)).toBe(true);

    // 2. Verify: without the check cookie the admin is asked for the passkey.
    await ctx.clearCookies({ name: PROOF_COOKIE });
    await page.reload();
    await expect(banner).toHaveAttribute("data-code", "passkey_required");
    await expect(banner).toContainText("in the last 7 days");
    await page.getByTestId("admin-reauth-signin").click();
    await expect(page.getByTestId("admin-reauth-done")).toContainText("Verified with your passkey");
    await expect(banner).toHaveCount(0);
    await expect(page.getByTestId("admin-users-summary")).toBeVisible();

    const [used] = await queryRaw("SELECT last_used_at FROM admin_passkeys");
    expect(used.last_used_at).not.toBeNull();

    // 3. Admin → Passkeys lists it, and shows passkeys are required.
    await page.getByTestId("admin-back").click();
    await page.getByTestId("admin-card-passkeys").click();
    await expect(page.getByTestId("admin-passkeys-mine").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("admin-passkeys-status")).toContainText("required");
  } finally {
    await ctx.close();
  }
});
