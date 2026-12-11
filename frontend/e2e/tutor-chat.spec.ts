/**
 * A chat (docs/design/tutor-plans-hierarchy.md, board 11): what the student
 * types on the course page's Ask box starts a CHAT — no check-in, no plan, no
 * canned greeting; the student's words are its first message and it is listed
 * in the Tutor sidebar's Chats. "Check me on <concept>" (the course concept
 * the chat names) poses one quick check in the conversation, graded like any
 * other: it counts toward that concept (`node_mastery_events`). A quick check
 * can be skipped (no grade, no evidence). Starting a chat wraps nothing up: a
 * plan session left open stays open.
 *
 * The loop student's CS 101 concepts have written check items (seed
 * `SEED_LOOP_FORMATS`), so every check here is answered in the answer box.
 * Set CHAT_SHOTS=<dir> to save screenshots of the screens it passes.
 */
import type { Browser, Page } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { idkThroughCheckIn, liveCheckCard, LOOP_COURSE, passQuickGuess, startPlanSession, startTyped, typeInComposer } from "./support/tutor";

const JOURNEY_TIMEOUT_MS = 180_000;
/** The concept the question names (one of the loop student's CS 101 concepts). */
const CONCEPT = "Two's Complement";
const QUESTION = `How does Two's Complement store a negative number?`;
/** Not the e2e grader's correct token, so it grades "not yet" (a graded answer all the same). */
const WRONG_ANSWER = "I think you just put a minus sign in front of it.";

const shot = async (page: Page, name: string) => {
  const dir = process.env.CHAT_SHOTS;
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

async function nodeId(name: string): Promise<string> {
  const [row] = await queryRaw(
    "SELECT id FROM graph_nodes WHERE user_id = $1 AND course_id = $2 AND lower(concept_name) = lower($3)",
    [USER_LOOP, LOOP_COURSE, name],
  );
  expect(row, `seeded concept ${name}`).toBeTruthy();
  return String(row.id);
}

/** The course page, from the Tutor sidebar. */
async function openCourse(page: Page) {
  await page.getByTestId(`tutor-course-${LOOP_COURSE}`).click();
  await expect(page.getByTestId("chat-course")).toBeVisible();
}

/** Ask on the course page: a chat opens on the question. Returns its id. */
async function askOnCourse(page: Page): Promise<string> {
  const phase = page.getByTestId("loop-phase");
  await startTyped(page, QUESTION);
  await expect(page.getByTestId("tutor-session-kind")).toHaveAttribute("data-kind", "chat", { timeout: 30_000 });
  await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
  // the tutor answers the question itself (no check-in first)
  await expect(page.getByTestId("tutor-messages").getByTestId("tutor-turn").first()).toBeVisible({ timeout: 30_000 });
  await expect(phase).not.toHaveAttribute("data-phase", "probe");
  return (await phase.getAttribute("data-session-id"))!;
}

test.describe("Tutor: a chat", () => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);

  test("a question on the course page starts a chat, and its quick check counts toward the concept", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    // the chat never enters the check-in: no probe route is called
    const loopCalls: string[] = [];
    page.on("request", (r) => {
      const { pathname } = new URL(r.url());
      if (pathname.startsWith("/api/learn/loop/")) loopCalls.push(pathname);
    });
    try {
      const concept = await nodeId(CONCEPT);
      await page.goto("/learn");
      await expect(page.getByTestId("chat-home")).toBeVisible();
      await expect(page.getByTestId("tutor-side-plans")).toBeVisible();
      await expect(page.getByTestId("tutor-side-chats")).toBeVisible();
      await shot(page, "1-tutor-home");
      await openCourse(page);
      await shot(page, "2-course-page");

      const chatId = await askOnCourse(page);
      const phase = page.getByTestId("loop-phase");
      await expect(phase).not.toHaveAttribute("data-phase", "probe");
      // no plan parts: no plan sidebar, no Wrap up; the Tutor sidebar stays and lists it in Chats
      await expect(page.getByTestId("plan-sidebar")).toHaveCount(0);
      await expect(page.getByTestId("loop-close-button")).toHaveCount(0);
      // a chat's bar: its ⋯ menu and, as any session's, Artifacts n (phase 2, 2026-12-06)
      await expect(page.getByTestId("tutor-panel-toggle")).toBeVisible();
      await expect(page.getByTestId("tutor-sidebar").getByTestId(`tutor-side-chat-${chatId}`)).toBeVisible();
      // the student's words come first: no canned greeting before them
      const first = page.getByTestId("tutor-messages").locator('[data-role="user"], [data-testid="tutor-turn"]').first();
      await expect(first).toHaveAttribute("data-role", "user");
      await expect(first).toContainText(QUESTION);
      await expect.poll(async () => (await queryRaw(
        "SELECT role FROM messages WHERE session_id = $1 ORDER BY created_at, id LIMIT 1", [chatId],
      ))[0]?.role).toBe("user");
      const [row] = await queryRaw("SELECT plan_id, loop_state->>'origin' AS origin FROM sessions WHERE id = $1", [chatId]);
      expect(row).toMatchObject({ plan_id: null, origin: "just_ask" });
      expect(loopCalls.filter((p) => p.includes("/probe/"))).toEqual([]);
      // Check me sits under the latest tutor turn, quiet icon+text (not over the composer)
      await expect(page.getByTestId("tutor-messages").getByTestId("loop-turn-actions")).toBeVisible();
      await expect(page.getByTestId("tutor-composer").getByTestId("loop-check-me")).toHaveCount(0);
      await shot(page, "3-chat");
      await expectAccessible(page, "a chat");

      // "Check me on <concept>": the concept the question named
      const checkMe = page.getByTestId("loop-check-me");
      await expect(checkMe).toHaveText(new RegExp(`Check me on ${CONCEPT}`, "i"));
      await checkMe.click();
      const card = liveCheckCard(page);
      await expect(card).toBeVisible({ timeout: 20_000 });
      // the composer, the normal one, answers it: its Hint and Skip bare in its foot
      const box = page.getByTestId("loop-answer-box");
      await expect(box).toBeVisible();
      await expect(box).toHaveAttribute("data-graded", "false"); // a chat's quick check, not a plan's
      await expect(box.getByTestId("loop-check-skip")).toBeVisible();
      await expect(box.getByTestId("loop-hint-button")).toHaveText("Hint");
      await expect(box.getByTestId("loop-hint-button")).toHaveAccessibleDescription("Uses half the credit");
      await expect(page.getByTestId("tutor-input")).toHaveAttribute("placeholder", "Answer the check…");
      // the check is a tutor turn under a quiet label that names the concept
      await expect(card.getByRole("heading", { name: new RegExp(`^Check\\s*,?\\s*${CONCEPT}`) })).toBeVisible();
      await expect(card).not.toContainText("Graded");
      await expect(box).not.toContainText(CONCEPT);
      await expect(page.getByTestId("loop-close-button")).toHaveCount(0);
      const hash = await card.getByTestId("loop-check-prompt").getAttribute("data-question-hash");
      expect(hash).toBeTruthy();
      await shot(page, "4-chat-quick-check");
      await expectAccessible(page, "a chat with a quick check open");

      // answer it (a wrong answer is still graded) → feedback, and it counts toward the concept
      const graded = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/check/answer/stream");
      await typeInComposer(page, WRONG_ANSWER);
      await page.getByTestId("tutor-input").press("Enter"); // Enter sends it, like a message
      expect((await graded).status()).toBe(200);
      // the answer is the student's message; the verdict, quiet lines in the feedback turn
      await expect(page.locator('[data-role="user"]').filter({ hasText: WRONG_ANSWER })).toBeVisible();
      const counts = page.getByTestId("tutor-quick-check-counts");
      await expect(counts).toContainText(`Counts toward ${CONCEPT}`, { timeout: 30_000 });
      await expect(page.getByTestId("tutor-turn").filter({ has: counts })).toHaveCount(1);
      // the skill span is the level alone (the concept comes before it)
      const skill = page.getByTestId("loop-verdict-skill");
      if (await skill.count()) await expect(skill.first()).not.toContainText(CONCEPT);
      await expect.poll(async () => (await queryRaw(
        `SELECT count(*)::int AS n FROM node_mastery_events
          WHERE node_id = $1 AND session_id = $2 AND question_hash = $3 AND event_type = 'evidence'`,
        [concept, chatId, hash],
      ))[0]?.n, { timeout: 20_000 }).toBeGreaterThan(0);
      // the chat stays a chat: no plan, still listed
      const [after] = await queryRaw("SELECT plan_id, ended_at, loop_state->>'origin' AS origin FROM sessions WHERE id = $1", [chatId]);
      expect(after).toMatchObject({ plan_id: null, ended_at: null, origin: "just_ask" });
      await shot(page, "5-chat-counts-toward");
      expect(loopCalls.filter((p) => p.includes("/probe/"))).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("a chat's quick check can be skipped: no grade and no mastery change", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const concept = await nodeId(CONCEPT);
      await page.goto("/learn");
      await openCourse(page);
      const chatId = await askOnCourse(page);
      await page.getByTestId("loop-check-me").click();
      const card = liveCheckCard(page);
      await expect(card).toBeVisible({ timeout: 20_000 });
      const hash = await card.getByTestId("loop-check-prompt").getAttribute("data-question-hash");
      const skipped = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/chat/check/skip");
      await page.getByTestId("loop-check-skip").click();
      expect((await skipped).status()).toBe(200);
      await expect(page.getByTestId("loop-answer-box")).toHaveCount(0);
      await expect(page.getByTestId("tutor-quick-check-counts")).toHaveCount(0);
      // the chat carries on: the composer is a chat's again
      await expect(page.getByTestId("tutor-input")).toBeEnabled();
      const [state] = await queryRaw(
        "SELECT loop_state->>'current' AS current, loop_state->'steps'->$2->>'skipped_at' AS skipped FROM sessions WHERE id = $1",
        [chatId, hash],
      );
      expect(state.current).toBeNull();
      expect(state.skipped).not.toBeNull();
      const [{ n }] = await queryRaw(
        "SELECT count(*)::int AS n FROM node_mastery_events WHERE node_id = $1 AND session_id = $2",
        [concept, chatId],
      );
      expect(n).toBe(0);
    } finally {
      await context.close();
    }
  });

  test("starting a chat leaves an open plan session open", async ({ browser }) => {
    const { context, page } = await signIn(browser);
    try {
      const concept = await nodeId(CONCEPT);
      // New plan with the concept picked (a concept's Learn), then its session 1
      await page.goto(`/learn?${new URLSearchParams({ course: LOOP_COURSE, concept })}`);
      await expect(page.getByTestId("new-plan")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId(`new-plan-concept-${concept}`)).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("new-plan-targets").getByRole("radio", { checked: true })).toContainText("My own pick");
      await shot(page, "6-new-plan-concept-picked");
      const sessionId = await startPlanSession(page, LOOP_COURSE, [concept]);
      const [plan] = await queryRaw("SELECT id FROM plans WHERE user_id = $1", [USER_LOOP]);
      expect(plan).toBeTruthy();

      // the plan session: its bar, its own sidebar (unfolded), then its check-in and plan
      const phase = page.getByTestId("loop-phase");
      const side = page.getByTestId("plan-sidebar");
      await expect(side).toHaveAttribute("data-folded", "false");
      await expect(page.getByTestId("tutor-session-title")).toContainText("Session 1 of");
      await expect(page.getByTestId("tutor-sidebar")).toHaveCount(0);
      await idkThroughCheckIn(page, 12);
      await expect(phase).toHaveAttribute("data-phase", "plan", { timeout: 20_000 });
      await page.getByTestId("loop-plan-approve").click();
      await expect(phase).toHaveAttribute("data-phase", "teach", { timeout: 30_000 });
      await passQuickGuess(page);
      await expect(side.locator('[data-testid^="tutor-plan-pill-"][aria-current="step"]')).toHaveCount(1);
      // the plan names itself as the sidebar's heading (no eyebrow or exam line); the bar's breadcrumb is course › plan (owner, 2026-12-06)
      await expect(side.getByRole("heading", { level: 2 })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText(await side.getByRole("heading", { level: 2 }).innerText());
      await expect(page.getByTestId("tutor-crumb-course")).toBeVisible();
      await expect(side).not.toContainText("Plan · ");
      await expect(side).not.toContainText("Exam on");
      await expect(page.getByTestId("tutor-messages").getByTestId("loop-turn-actions")).toBeVisible();
      await shot(page, "7-plan-session");
      await expectAccessible(page, "a plan session with its plan sidebar");

      // a written check in a plan session: the graded answer box
      await page.getByTestId("loop-check-me").click();
      await expect(liveCheckCard(page)).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("loop-answer-box")).toHaveAttribute("data-graded", "true");
      await expect(page.getByTestId("loop-check-skip")).toHaveCount(0); // a plan's check is not skipped
      // a check, not "Graded": a quiet label over the tutor turn, nothing in the composer
      await expect(liveCheckCard(page).getByRole("heading", { name: /^Check\b/ })).toBeVisible();
      await expect(liveCheckCard(page)).not.toContainText("Graded");
      await expect(page.getByTestId("loop-answer-box")).not.toContainText("Graded");
      await shot(page, "8-plan-session-check");

      // an artifact open beside it folds the plan's sidebar to a rail
      await page.getByTestId("tutor-panel-toggle").click();
      await expect(page.getByTestId("artifact-pane")).toBeVisible();
      await expect(side).toHaveAttribute("data-folded", "true");
      await shot(page, "9-plan-session-artifact-folded");
      // the list: no course label over it, no Make something; widening the pane adds a column
      const pane = page.getByTestId("artifact-pane");
      await expect(pane.getByTestId("artifact-list")).toBeVisible();
      await expect(pane).not.toContainText("Make something");
      const columns = () => pane.getByTestId("artifact-group-session").locator("> div").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
      expect(await columns()).toBe(2);
      await shot(page, "10-artifacts-pane-list");
      await page.getByTestId("tutor-panel-resize").focus();
      await page.keyboard.press("End"); // the widest the pane goes
      await expect.poll(columns).toBeGreaterThan(2);
      await shot(page, "11-artifacts-pane-wide");
      await page.keyboard.press("Enter"); // back to the default width
      await page.getByTestId("tutor-panel-toggle").click();
      await expect(side).toHaveAttribute("data-folded", "false");

      // back to the course page (the bar's breadcrumb, "CS101 › <plan>"), and ask there: a chat
      await page.getByTestId("tutor-crumb-course").click();
      await expect(page.getByTestId("chat-course")).toBeVisible();
      await expect(page.getByTestId("plan-start")).toHaveText(/Continue session 1/);
      const closes: string[] = [];
      page.on("request", (r) => { if (new URL(r.url()).pathname === "/api/learn/loop/close") closes.push(r.url()); });
      const chatId = await askOnCourse(page);
      expect(chatId).not.toBe(sessionId);
      expect(closes).toEqual([]);
      const [ps] = await queryRaw("SELECT finished_at FROM plan_sessions WHERE plan_id = $1 AND idx = 1", [plan.id]);
      expect(ps.finished_at).toBeNull();
      const [s] = await queryRaw("SELECT ended_at, close_json FROM sessions WHERE id = $1", [sessionId]);
      expect(s).toMatchObject({ ended_at: null, close_json: null });
    } finally {
      await context.close();
    }
  });
});
