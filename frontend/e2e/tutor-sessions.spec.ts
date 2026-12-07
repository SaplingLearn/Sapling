/**
 * The Tutor starts what the student chose (PR #866 audit K05, re-routed by
 * docs/design/tutor-plans-hierarchy.md "Where each start goes").
 *
 *  1. K05 — "Learn X" on the Tutor home (ChatHome's `concept` suggestion), a
 *     map concept's Learn link (`/learn?topic=X&concept=<node id>&course=…`,
 *     learnHrefForNode) and the Dashboard's Learn next open New plan with X
 *     picked ("My own pick"): nothing is started until the plan is made. A
 *     note's Send to tutor starts a CHAT whose first message is the note's.
 *
 *  2. K31 — the Tutor sidebar's Chats rename and delete a chat (the owner kept
 *     them when the All sessions page went, 2026-12-01).
 */
import type { Browser, Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { queryRaw } from "./support/db";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { startTyped } from "./support/tutor";

const COURSE = "rich-course-cs101";
const JOURNEY_TIMEOUT_MS = 120_000;

async function signIn(browser: Browser) {
  const context = await browser.newContext({ storageState: await mintStorageState(USER_LOOP, "Lou Loop") });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("sapling_disclaimer_ack", "true");
  });
  return { context, page };
}

async function nodeId(name: string): Promise<string> {
  const [row] = await queryRaw("SELECT id FROM graph_nodes WHERE user_id = $1 AND course_id = $2 AND lower(concept_name) = lower($3)", [
    USER_LOOP, COURSE, name,
  ]);
  expect(row, `seeded concept ${name}`).toBeTruthy();
  return String(row.id);
}

/** New plan opened on `id`: its tile is picked and the target is "My own pick";
 *  no session was started on the way. */
async function expectNewPlanOn(page: Page, id: string) {
  await expect(page.getByTestId("new-plan")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId(`new-plan-concept-${id}`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("new-plan-targets").getByRole("radio", { checked: true })).toContainText("My own pick");
  await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-session-id", "");
  const open = await queryRaw(
    "SELECT id FROM sessions WHERE user_id = $1 AND loop_state <> '{}'::jsonb AND ended_at IS NULL AND close_json IS NULL", [USER_LOOP],
  );
  expect(open).toEqual([]);
}

/** The chat on screen: its id, once its row is written. */
async function openChat(page: Page): Promise<string> {
  await expect(page.getByTestId("tutor-session-kind")).toHaveAttribute("data-kind", "chat", { timeout: 30_000 });
  const phase = page.getByTestId("loop-phase");
  await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
  await expect(phase).not.toHaveAttribute("data-phase", "probe");
  const id = (await phase.getAttribute("data-session-id"))!;
  await expect.poll(async () => (await queryRaw("SELECT loop_state->>'origin' AS origin FROM sessions WHERE id = $1", [id]))[0]?.origin)
    .toBe("just_ask");
  return id;
}

test.describe("Tutor: a session on what the student chose", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("K05: Learn X opens New plan with X picked", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await page.goto("/learn");
      const startWith = page.getByTestId("chat-suggest-concept");
      await expect(startWith).toBeVisible();
      const name = ((await startWith.textContent()) ?? "").replace(/^Learn\s*/, "").trim();
      expect(name).not.toBe("");
      await startWith.click();
      await expectNewPlanOn(page, await nodeId(name));
    } finally {
      await context.close();
    }
  });

  test("K05: a map concept's Learn link opens New plan with that concept picked", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const name = "Two's Complement";
      const id = await nodeId(name);
      const link = new URLSearchParams({ topic: name, concept: id, mode: "socratic", course: COURSE });
      await page.goto(`/learn?${link}`);
      await expectNewPlanOn(page, id);
    } finally {
      await context.close();
    }
  });

  test("K05: Send to tutor starts a chat on the note", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const linked = ["Bitwise Operators", "Two's Complement"];
      await page.goto("/notetaker");
      await page.getByRole("button", { name: /Create your first note/ }).click();
      await page.getByRole("dialog").filter({ hasText: "Which course is this for?" }).getByRole("button").first().click();
      await page.getByPlaceholder("Untitled note").fill("Bit tricks");
      for (const name of linked) {
        await page.getByRole("button", { name: "Link concept" }).click();
        const picker = page.getByRole("dialog").filter({ hasText: "Pick a concept to link" });
        await picker.getByRole("button", { name: new RegExp(`^${name}\\b`) }).click();
        await expect(picker).toHaveCount(0);
        await expect(page.getByLabel(`Unlink ${name}`)).toBeVisible();
      }
      // the deep link is consumed (and the query dropped) as soon as /learn reads it,
      // so wait on the navigation event, not a later poll of the URL
      const toLearn = page.waitForURL(/\/learn\?/, { timeout: 30_000 });
      await page.getByRole("button", { name: "Send to tutor" }).click();
      await toLearn;
      const id = await openChat(page);
      // no check-in and no greeting: the note's title is the chat's first message
      const first = page.getByTestId("tutor-messages").locator('[data-role="user"], [data-testid="tutor-turn"]').first();
      await expect(first).toHaveAttribute("data-role", "user");
      await expect(first).toContainText("Bit tricks");
      const [row] = await queryRaw("SELECT plan_id FROM sessions WHERE id = $1", [id]);
      expect(row.plan_id).toBeNull();
    } finally {
      await context.close();
    }
  });

  test("K05: the Dashboard's Learn next opens New plan with the recommended concept picked", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await page.addInitScript(() => localStorage.setItem("sapling_layout", "topnav")); // the card's layout
      await page.goto("/dashboard");
      const item = page.getByTestId("dashboard-learn-next-item").first();
      await expect(item).toBeVisible();
      const id = await item.getAttribute("data-node-id");
      expect(id, "a recommendation names its concept").toBeTruthy();
      const toLearn = page.waitForURL(/\/learn\?/, { timeout: 30_000 });
      await item.click();
      await toLearn;
      await expectNewPlanOn(page, id!);
    } finally {
      await context.close();
    }
  });

  test("K31: the sidebar's Chats rename and delete a chat", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await page.goto("/learn");
      await startTyped(page, "What is a bit?");
      const id = await openChat(page);
      const side = page.getByTestId("tutor-sidebar");
      const row = side.getByTestId("tutor-side-chats").getByTestId(`tutor-session-row-${id}`);
      await expect(row).toBeVisible();
      await expect(row.getByTestId(`tutor-side-chat-${id}`)).toHaveAttribute("aria-current", "true");

      // the row's … menu (it takes the course dot's place on hover)
      await row.hover();
      await side.getByTestId(`tutor-session-menu-${id}`).click();
      await page.getByTestId(`tutor-session-rename-${id}`).click();
      const field = side.getByTestId(`tutor-session-name-${id}`);
      await field.fill("Bits before Friday");
      await field.press("Enter");
      await expect(row).toContainText("Bits before Friday");
      await expect.poll(async () => (await queryRaw("SELECT topic FROM sessions WHERE id = $1", [id]))[0]?.topic)
        .toBe("Bits before Friday");

      await row.hover();
      await side.getByTestId(`tutor-session-menu-${id}`).click();
      const del = page.getByTestId(`tutor-session-delete-${id}`);
      await del.click();
      await expect(del).toHaveAccessibleName(/^Confirm delete/);
      await del.click();
      await expect(row).toHaveCount(0);
      await expect.poll(async () => (await queryRaw("SELECT id FROM sessions WHERE id = $1", [id])).length).toBe(0);
      await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-session-id", "");
    } finally {
      await context.close();
    }
  });
});
