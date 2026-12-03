/**
 * The Tutor starts a session on what the student chose (PR #866 audit K05).
 *
 *  1. K05 — "Learn X" on the Tutor home (ChatHome's `concept` suggestion), and a map concept's Learn link
 *     (`/learn?topic=X&concept=<node id>&course=<course>`, learnHrefForNode),
 *     start a session whose goal is X: sessions.loop_state.goal names the node
 *     — never a whole-course session titled X. A
 *     note's Send to tutor starts on the note's linked concepts the same way,
 *     and the Dashboard's Learn next on its recommended concept.
 *
 *  2. K31 — the sidebar's recents rename and delete a session (the owner kept
 *     them when the All sessions page went, 2026-12-01).
 *
 * (K30's "Work toward a goal" pill is not in the Tutor's final design and was
 * removed with it; the goal editor is offered at the plan, learn-loop.spec.ts.)
 */
import type { Browser, Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { queryRaw } from "./support/db";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { liveProbe } from "./support/tutor";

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

/** The session the check-in materialised (its first /probe/next writes the row). */
async function startedSession(page: Page): Promise<{ id: string; state: Record<string, unknown> }> {
  await expect(liveProbe(page)).toBeVisible();
  const id = await page.getByTestId("loop-phase").getAttribute("data-session-id");
  expect(id).toBeTruthy();
  let state: Record<string, unknown> = {};
  await expect.poll(async () => {
    const [row] = await queryRaw("SELECT loop_state FROM sessions WHERE id = $1", [id]);
    state = (row?.loop_state ?? {}) as Record<string, unknown>;
    return !!row;
  }).toBe(true);
  return { id: id!, state };
}

const goalTargets = (state: Record<string, unknown>) =>
  ((state.goal as { target_node_ids?: string[] } | undefined)?.target_node_ids ?? []);

test.describe("Tutor: a session on what the student chose", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("K05: Learn X starts a session whose goal is X", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await page.goto("/learn");
      const startWith = page.getByTestId("chat-suggest-concept");
      await expect(startWith).toBeVisible();
      const name = ((await startWith.textContent()) ?? "").replace(/^Learn\s*/, "").trim();
      expect(name).not.toBe("");
      await startWith.click();
      const { state } = await startedSession(page);
      expect(goalTargets(state)).toEqual([await nodeId(name)]);
    } finally {
      await context.close();
    }
  });

  test("K05: a map concept's Learn link starts a session on that concept", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const name = "Two's Complement";
      const id = await nodeId(name);
      const link = new URLSearchParams({ topic: name, concept: id, mode: "socratic", course: COURSE });
      await page.goto(`/learn?${link}`);
      const { state } = await startedSession(page);
      expect(goalTargets(state)).toEqual([id]);
    } finally {
      await context.close();
    }
  });

  test("K05: Send to tutor starts a session on the note's linked concepts", async ({ browser }) => {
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
      const { state } = await startedSession(page);
      expect([...goalTargets(state)].sort()).toEqual((await Promise.all(linked.map(nodeId))).sort());
    } finally {
      await context.close();
    }
  });

  test("K05: the Dashboard's Learn next starts a session on the recommended concept", async ({ browser }) => {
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
      const { state } = await startedSession(page);
      expect(goalTargets(state)).toEqual([id]);
    } finally {
      await context.close();
    }
  });

  test("K31: the sidebar renames and deletes a session", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      await page.goto("/learn");
      await page.getByTestId("chat-suggest-concept").click();
      const { id } = await startedSession(page);
      const side = page.getByTestId("tutor-sidebar");
      const row = side.getByTestId(`tutor-session-row-${id}`);
      await expect(row).toBeVisible();

      await row.hover();
      await side.getByTestId(`tutor-session-rename-${id}`).click();
      const field = side.getByTestId(`tutor-session-name-${id}`);
      await field.fill("Bits before Friday");
      await field.press("Enter");
      await expect(row).toContainText("Bits before Friday");
      await expect.poll(async () => (await queryRaw("SELECT topic FROM sessions WHERE id = $1", [id]))[0]?.topic)
        .toBe("Bits before Friday");

      await row.hover();
      const del = side.getByTestId(`tutor-session-delete-${id}`);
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
