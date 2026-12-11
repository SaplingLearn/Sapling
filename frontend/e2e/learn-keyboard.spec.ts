/**
 * Keyboard-only learning loop journey (learning-loop spec §13 A135): the
 * check-in (easy items right, harder ones wrong), the plan, and a check item —
 * a novice's, opened on its worked example (the end of the design's hint
 * ladder), then answered and graded — with no mouse. Every new
 * question must take focus (its answer box — for a written answer the
 * composer — described by the question), and every control that goes away
 * must hand focus on: the next check-in question, the plan's first line, the
 * composer after a tutor turn, Continue after a graded answer, Check me when
 * nothing is left, the wrap-up's headline.
 *
 * Function mode supplies every model's text (agents/function_handlers_e2e.py);
 * the grader marks an answer carrying E2E_GRADER_CORRECT correct and any other
 * not yet. Learning constants come from backend/learning/params.py
 * (support/params.ts).
 */
import type { Browser, Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { learningParams } from "./support/params";
import { showsAnotherItem } from "./support/probe";
import { mintStorageState } from "./support/session";
import { USER_LOOP } from "./support/stack";
import { liveCheck, liveCheckCard, liveProbe, startTopicSession } from "./support/tutor";

/** Must match backend/agents/function_handlers_e2e.py::E2E_GRADER_CORRECT_TOKEN */
const GRADER_CORRECT_TOKEN = "E2E_GRADER_CORRECT";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_HINT_BODY */
const LOOP_HINT_BODY = "Reread the item and name the one thing it wants you to state.";
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_FEEDBACK_BODY */
const LOOP_FEEDBACK_BODY = "Look at which part of the item your answer addressed.";
/** A genuine attempt (long enough, no non-attempt phrase: learning/gates.py) that
 *  never carries the correct token, so it grades not yet (learn-loop.spec.ts). */
const WORKING_ATTEMPT = "working: I think it is the value the item names";

const JOURNEY_TIMEOUT_MS = 240_000;
const DB_POLL_TIMEOUT_MS = 5_000;

async function signIn(browser: Browser) {
  const context = await browser.newContext({ storageState: await mintStorageState(USER_LOOP, "Lou Loop") });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.localStorage.setItem("sapling_disclaimer_ack", "true");
  });
  return { context, page };
}

/** The data-testid of whatever holds focus, or null. */
function focusedTestId(page: Page): Promise<string | null> {
  return page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? null);
}

/** Press `key` (Tab or Shift+Tab) until `testid` holds focus: the control is
 *  reachable from the keyboard. A bounded walk, failing with the focus trail. */
async function keyTo(page: Page, testid: string, key: "Tab" | "Shift+Tab", max = 60): Promise<void> {
  const trail: (string | null)[] = [];
  for (let i = 0; i < max; i++) {
    if ((await focusedTestId(page)) === testid) return;
    await page.keyboard.press(key);
    trail.push(await focusedTestId(page));
  }
  throw new Error(`${key} never reached [data-testid="${testid}"] in ${max} presses. Focus trail: ${JSON.stringify(trail)}`);
}

/** The question a card poses (its prompt paragraph, which describes the answer box). */
async function questionOf(page: Page, card: "probe" | "check"): Promise<string> {
  const head = card === "probe" ? liveProbe(page) : liveCheck(page);
  return ((await head.locator("p").first().textContent()) ?? "").trim();
}

test("keyboard only: the check-in, the plan, and a check item after its worked example, answered and graded", async ({ browser }) => {
  test.setTimeout(JOURNEY_TIMEOUT_MS);
  const P = await learningParams(["PROBE_SESSION_CAP", "GATE_INDEPENDENT_MIN_S_NOVICE"]);
  const { context, page } = await signIn(browser);
  try {
    await page.goto("/learn");
    const phase = page.getByTestId("loop-phase");
    // Wireframe T1: the Tutor home's heading takes focus. (Its message box
    // starts a chat; the whole loop without a plan is a `?topic=` link's
    // plan-less session, and from there on everything is the keyboard.)
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await startTopicSession(page);

    // ── Check-in: each written question is answered in the composer, which
    // takes focus and is described by the question; no right or wrong is shown
    const probeItem = liveProbe(page);
    const composer = page.getByTestId("tutor-input");
    await expect(probeItem).toBeVisible();
    let answered = 0;
    while ((await phase.getAttribute("data-phase")) === "probe" && answered < Number(P.PROBE_SESSION_CAP)) {
      await expect(composer).toBeFocused();
      await expect(composer).toHaveAccessibleDescription(await questionOf(page, "probe"));
      const qh = await probeItem.getAttribute("data-question-hash");
      const difficulty = Number(await probeItem.getAttribute("data-difficulty"));
      await page.keyboard.type(difficulty === 1 ? GRADER_CORRECT_TOKEN : WORKING_ATTEMPT);
      await page.keyboard.press("Enter"); // sends from the composer
      answered += 1;
      await expect
        .poll(async () => (await phase.getAttribute("data-phase")) !== "probe" || (await showsAnotherItem(probeItem, qh)))
        .toBe(true);
    }

    // ── The plan: its first line takes focus; Tab reaches Start this plan,
    // which sends the first teach message; after the turn the composer has focus
    await expect(phase).toHaveAttribute("data-phase", "plan");
    await expect(page.getByTestId("loop-plan-intro")).toBeFocused();
    await expect(page.getByTestId("artifact-card-plan")).toBeVisible(); // a plan-less session's plan: its card
    await keyTo(page, "loop-plan-approve", "Tab");
    await page.keyboard.press("Enter");
    await expect(phase).toHaveAttribute("data-phase", "teach");
    await expect(page.getByTestId("loop-check-me")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
    await expect(composer).toBeFocused();

    // ── The check: Check me, from the keyboard; the check takes focus ──
    await keyTo(page, "loop-check-me", "Shift+Tab");
    const posed = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/check/next");
    await page.keyboard.press("Enter");
    const pose = (await (await posed).json()).check as { question_hash: string; worked_first?: boolean };
    const check = liveCheck(page);
    const answer = composer; // a written check is answered in the composer
    const hintButton = page.getByTestId("loop-hint-button");
    const hintReply = liveCheckCard(page).getByTestId("loop-hint-reply");
    await expect(check).toHaveAttribute("data-question-hash", pose.question_hash);
    // spec §13 A122: this novice's check opens on its worked example, asked for
    // at once (the composer waits for it); then the composer, described by the
    // question, takes focus.
    expect(pose.worked_first).toBe(true);
    await expect(hintReply).toContainText(LOOP_HINT_BODY);
    await expect(answer).toBeEnabled();
    await expect(answer, `focus is on ${await focusedTestId(page)}`).toBeFocused();
    await expect(answer).toHaveAccessibleDescription(await questionOf(page, "check"));
    // The pose and the hint are in the live conversation log too (visually hidden
    // while the card shows them), so a screen reader heard them arrive.
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log).toContainText(LOOP_HINT_BODY);

    // The worked steps end the design's ladder: the Hint button, reached from
    // the keyboard (back up into the card), says so and does nothing.
    await keyTo(page, "loop-hint-button", "Shift+Tab");
    await expect(hintButton).toHaveText("No more hints");
    await expect(hintButton).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Enter");
    await expect(hintButton).toBeFocused();

    // Then the answer: back to the composer, type it, send it. The answer is
    // graded, and focus moves to Continue.
    await keyTo(page, "tutor-input", "Tab");
    await page.keyboard.type(`working: ${GRADER_CORRECT_TOKEN}`);
    await page.keyboard.press("Enter");
    await expect(phase).toHaveAttribute("data-phase", "feedback");
    await expect(page.getByTestId("loop-messages")).toContainText(LOOP_FEEDBACK_BODY, { timeout: 30_000 });
    await expect(page.getByTestId("tutor-stop")).toHaveCount(0);
    await expect(page.getByTestId("loop-continue")).toBeFocused();
    await expect
      .poll(
        async () =>
          (await queryRaw(
            `SELECT e.correct
               FROM node_mastery_events e JOIN graph_nodes g ON g.id = e.node_id
              WHERE g.user_id = $1 AND e.event_type = 'evidence' AND e.question_hash = $2`,
            [USER_LOOP, pose.question_hash],
          )).map((row) => row.correct),
        { timeout: DB_POLL_TIMEOUT_MS },
      )
      .toEqual([true]);

    // ── Check me again: a new check takes focus; with none left, focus stays on
    // Check me and the note is announced from its live region ──
    await keyTo(page, "loop-check-me", "Tab");
    const posedAgain = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/learn/loop/check/next");
    await page.keyboard.press("Enter");
    const next = (await (await posedAgain).json()) as { check?: { question_hash: string } | null };
    if (next.check) {
      await expect(check).toHaveAttribute("data-question-hash", next.check.question_hash);
      await expect(answer).toBeFocused();
      await expect(answer).toHaveAccessibleDescription(await questionOf(page, "check"));
    } else {
      const note = page.locator('[aria-live="polite"]').filter({ hasText: /every concept in today's plan|No check is ready|No check questions are ready yet/ });
      await expect(note.first()).toBeVisible();
      await expect(page.getByTestId("loop-check-me")).toBeFocused();
    }

    // ── End session from the keyboard: the wrap-up's headline takes focus ──
    await keyTo(page, "loop-close-button", "Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(phase).toHaveAttribute("data-phase", "close");
    await expect(page.getByTestId("loop-close-headline")).toBeFocused();
  } finally {
    await context.close();
  }
});
