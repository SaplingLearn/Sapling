/**
 * Connecting Claude to Sapling (Trov #168, #169), as a student does it:
 * Settings > Connected accounts before and after connecting, the consent
 * page Claude's sign-in opens, and reviewing the notes Claude saved.
 *
 * The backend's /api/mcp/* routes and the notes provenance fields come from
 * a parallel PR, so this lane fulfils them in the browser
 * (support/mcp.ts): the journeys check the frontend against the shared
 * contract, not the backend. The flag is forced on the same way.
 */
import { expect, test } from "./support/fixtures";
import { CLAUDE_CALLBACK, forceMcpFlag, markNotesFromClaude, mockMcp, SERVER_URL } from "./support/mcp";

const COURSE_CS = "rich-course-cs101";

test.describe("Settings > Connected accounts: Claude", () => {
  test("hidden while the flag is off", async ({ page }) => {
    await forceMcpFlag(page, "off");
    await mockMcp(page);
    await page.goto("/settings/connections");
    await expect(page.getByRole("heading", { name: "Gradescope" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Google Calendar" })).toBeVisible();
    await expect(page.getByTestId("mcp-card")).toHaveCount(0);
    await expect(page.getByTestId("mcp-loading")).toHaveCount(0);
  });

  test("connect, use the switches and courses, then disconnect", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await forceMcpFlag(page);
    const m = await mockMcp(page);
    await page.goto("/settings/connections");

    // Not connected: the pitch, the server URL and Copy.
    const card = page.getByTestId("mcp-card");
    await expect(card.getByRole("heading", { name: "Study with Claude, keep it all in Sapling" })).toBeVisible();
    await expect(page.getByTestId("mcp-server-url")).toHaveText(SERVER_URL);
    await page.getByTestId("mcp-connect").click();
    await expect(page.getByTestId("mcp-connect-steps")).toContainText("Add custom connector");
    await expect(page.getByTestId("mcp-copy-url")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SERVER_URL);

    // The student connects in Claude, then comes back to this tab.
    m.connected = true;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByTestId("mcp-connected")).toBeVisible();
    await expect(page.getByTestId("mcp-connected-banner")).toContainText("Claude is connected.");
    await expect(page.getByTestId("mcp-week-counts")).toHaveText("This week: 1 note, 1 bug report");

    // A switch saves at once.
    const files = page.getByTestId("mcp-scope-files");
    await files.click();
    await expect(files).toHaveAttribute("aria-checked", "false");
    await expect.poll(() => m.patches.at(-1)).toEqual({ scopes: { files: false } });

    // A failed save puts the switch back.
    m.failPatches = 1;
    const bugs = page.getByTestId("mcp-scope-bugs");
    await bugs.click();
    await expect(bugs).toHaveAttribute("aria-checked", "true");
    expect(m.scopes.bugs).toBe(true);

    // Only one course.
    await page.getByTestId("mcp-choose-courses").click();
    await page.getByTestId("mcp-courses-some").check();
    await page.getByTestId(`mcp-courses-pick-${COURSE_CS}`).check();
    await page.getByTestId("mcp-courses-save").click();
    await expect(page.getByTestId("mcp-courses-dialog")).toHaveCount(0);
    expect(m.courseIds).toEqual([COURSE_CS]);
    await expect(page.getByTestId("mcp-summary")).toContainText("1 course");

    // Collapsing is remembered across a reload; Recent activity stays.
    await page.getByTestId("mcp-collapse").click();
    await expect(page.getByTestId("mcp-card-body")).toBeHidden();
    await page.reload();
    await expect(page.getByTestId("mcp-card-body")).toBeHidden();
    await expect(page.getByTestId("mcp-activity")).toBeVisible();
    await page.getByTestId("mcp-collapse").click();

    // Disconnect asks first, then Connect comes back with focus on it.
    await page.getByTestId("mcp-disconnect").click();
    await expect(page.getByTestId("mcp-disconnect-dialog")).toContainText("What it saved stays in Sapling");
    await page.getByTestId("mcp-disconnect-confirm").click();
    await expect(page.getByTestId("mcp-connect")).toBeFocused();
    expect(m.deletes).toBe(1);
  });
});

test.describe("/connect/claude", () => {
  test("Allow sends the student back to Claude", async ({ page }) => {
    const m = await mockMcp(page);
    await page.goto("/connect/claude?request=req-e2e");
    await expect(page.getByTestId("mcp-consent-title")).toHaveText("Allow Claude to use your Sapling account?");
    await expect(page.getByTestId("mcp-consent-account")).toContainText("Signed in as Rich Student");
    await expect(page.getByTestId("mcp-consent-redirect-host")).toHaveText("You'll go back to claude.ai.");
    await page.getByTestId("mcp-consent-allow").click();
    await page.waitForURL(CLAUDE_CALLBACK);
    expect(m.decisions).toEqual([{ allow: true }]);
  });

  test("an expired request says so and offers no Allow", async ({ page }) => {
    await mockMcp(page, { expired: new Set(["req-old"]) });
    await page.goto("/connect/claude?request=req-old");
    await expect(page.getByTestId("mcp-consent-expired")).toContainText("This link has expired");
    await expect(page.getByTestId("mcp-consent-allow")).toHaveCount(0);
  });

  test("signed out, it asks to sign in and remembers to come back", async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.route("**/api/mcp/oauth/request/*", (route) => route.fulfill({ status: 401, json: { detail: "Not authenticated" } }));
    // Stop at the sign-in start: Google itself is out of reach of the lane.
    await page.route("**/auth/start*", (route) => route.fulfill({ contentType: "text/html", body: "<title>Sign in</title>" }));
    const path = `/connect/claude?request=${"r".repeat(43)}`;
    await page.goto(path);
    await expect(page.getByTestId("mcp-consent-signed-out")).toContainText("Sign in to Sapling to continue");
    await page.getByTestId("mcp-consent-sign-in").click();
    await page.waitForURL(/\/auth\/start/);
    expect(await page.evaluate(() => window.sessionStorage.getItem("sapling_post_signin_path"))).toBe(path);
    await context.close();
  });
});

test.describe("Notes: what Claude saved", () => {
  test("the banner, the chip, the From Claude filter, and Keep", async ({ page }) => {
    await forceMcpFlag(page);
    const { kept } = await markNotesFromClaude(page, 1);
    await page.goto("/notetaker");
    await expect(page.getByTestId("mcp-notes-banner")).toContainText("Claude added 1 note.");
    await expect(page.getByTestId("mcp-note-review")).toContainText("Saved by Claude");

    // The filter leaves out the note the student wrote.
    const rows = page.locator('[data-testid^="notes-row-"]');
    await expect(rows).toHaveCount(2);
    await page.getByTestId("mcp-notes-filter-claude").click();
    await expect(rows).toHaveCount(1);
    await page.getByTestId("mcp-notes-filter-all").click();
    await expect(rows).toHaveCount(2);

    await page.getByTestId("mcp-note-keep").click();
    await expect(page.getByTestId("mcp-note-kept")).toBeFocused();
    await expect(page.getByTestId("mcp-notes-banner")).toHaveCount(0);
    expect(kept).toHaveLength(1);
  });

  test("Keep all clears the banner", async ({ page }) => {
    await forceMcpFlag(page);
    const { kept } = await markNotesFromClaude(page, 2);
    await page.goto("/notetaker");
    await expect(page.getByTestId("mcp-notes-banner")).toContainText("Claude added 2 notes.");
    await page.getByTestId("mcp-notes-keep-all").click();
    await expect(page.getByTestId("mcp-notes-banner")).toHaveCount(0);
    await expect(page.locator('[data-testid^="notes-row-"][aria-current="true"]')).toBeFocused();
    expect(kept).toHaveLength(2);
  });
});
