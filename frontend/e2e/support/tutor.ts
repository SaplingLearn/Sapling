/**
 * The Tutor's session UI as the journeys drive it (Chat.dc.html, PR #866's
 * rebuild). One place for the moves every loop journey makes, so a spec reads
 * as the student's steps:
 *
 *  - Starts (docs/design/tutor-plans-hierarchy.md "Where each start goes"):
 *    the Tutor home's and the course page's message box (`chat-home-box`)
 *    start a CHAT (no check-in, no plan; what was typed is its first
 *    message). A concept's Learn (`?concept=`) opens New plan with it
 *    picked; a plan's session runs the whole loop. A bare `?topic=` link
 *    still starts a plan-less loop session with its check-in: the journeys
 *    that need the loop without a plan start there (`startTopicSession`).
 *  - A written answer (a check-in question or a graded check that is not
 *    multiple choice) is typed in the composer (`tutor-input`) and sent with
 *    `tutor-send`; the card itself has no box and no Submit. A multiple-choice
 *    one is answered on the card (`…-option-<L>`, then Submit).
 *  - Answered cards stay in the log as records (`data-answered="true"`), so
 *    the live question is the card WITHOUT that mark.
 *  - Approving the plan sends the first teach message itself ("Teach me about
 *    <first concept>."); there is no separate start button.
 */
import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures";

/** The topic of a whole-course plan-less session (`startTopicSession`). */
export const COURSE_SESSION_TOPIC = "The whole course";

/** The course the loop journeys run in (the loop student's CS 101). */
export const LOOP_COURSE = "rich-course-cs101";

/** Start a CHAT from the message box on the Tutor home or a course page:
 *  `text` is its first message. */
export async function startTyped(page: Page, text: string): Promise<void> {
  const box = page.getByTestId("chat-home-box-input");
  await expect(box).toBeVisible();
  await box.fill(text);
  await page.getByTestId("chat-home-box-send").click();
}

/** The check-in question waiting for an answer (not an answered record). */
export function liveProbe(page: Page): Locator {
  return page.locator('[data-testid="loop-probe-item"]:not([data-answered="true"])');
}

/** The open check's turn (`loop-check-card`, not an answered record). */
export function liveCheckCard(page: Page): Locator {
  return page.locator('[data-testid="loop-check-card"]:not([data-answered="true"])');
}

/** The open graded check's head (`loop-check-prompt`: data-question-hash, data-format). */
export function liveCheck(page: Page): Locator {
  return liveCheckCard(page).getByTestId("loop-check-prompt");
}

/** Answered checks' turns, oldest first. */
export function answeredChecks(page: Page): Locator {
  return page.locator('[data-testid="loop-check-card"][data-answered="true"]');
}

/** Type into the composer without sending (a written answer's draft: a Hint
 *  records it as the attempt). */
export async function typeInComposer(page: Page, text: string): Promise<void> {
  const input = page.getByTestId("tutor-input");
  await expect(input).toBeEnabled();
  await input.fill(text);
}

/** Type and send from the composer (a chat turn, or a written answer). */
export async function sendInComposer(page: Page, text: string): Promise<void> {
  await typeInComposer(page, text);
  await page.getByTestId("tutor-send").click();
}

/** Start a plan-less loop session on `topic` the way a bare `?topic=` link
 *  does: the check-in (probe) → plan → teach → close, with no plan around it. */
export async function startTopicSession(page: Page, courseId: string = LOOP_COURSE, topic: string = COURSE_SESSION_TOPIC): Promise<void> {
  const q = new URLSearchParams({ course: courseId, topic });
  await page.goto(`/learn?${q.toString()}`);
  await expect(page.getByTestId("loop-phase")).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
}

/** Make a plan on `conceptIds` and start its session 1, the way a concept's
 *  Learn does (`/learn?course=…&concept=a`): New plan opens with the first
 *  concept picked ("My own pick"); the others are picked on its tiles; then
 *  Create & start. The session runs the plan's loop (check-in first). */
export async function startPlanSession(page: Page, courseId: string, conceptIds: string[]): Promise<string> {
  const q = new URLSearchParams({ course: courseId, concept: conceptIds[0] });
  await page.goto(`/learn?${q.toString()}`);
  await expect(page.getByTestId("new-plan")).toBeVisible({ timeout: 30_000 });
  for (const [i, id] of conceptIds.entries()) {
    const tile = page.getByTestId(`new-plan-concept-${id}`);
    if (i > 0 && (await tile.getAttribute("aria-pressed")) !== "true") await tile.click();
    await expect(tile).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByTestId("new-plan-create-start").click();
  const phase = page.getByTestId("loop-phase");
  await expect(phase).toHaveAttribute("data-session-id", /.+/, { timeout: 30_000 });
  await expect(page.getByTestId("tutor-topbar")).toHaveAttribute("data-kind", "plan");
  return (await phase.getAttribute("data-session-id"))!;
}

/** Answer every check-in question "I don't know" until the plan (or `cap`). */
export async function idkThroughCheckIn(page: Page, cap: number): Promise<number> {
  const phase = page.getByTestId("loop-phase");
  const item = liveProbe(page);
  let answered = 0;
  while ((await phase.getAttribute("data-phase")) === "probe" && answered < cap) {
    // the next question (or the plan) can take a moment after a goal is saved
    await expect
      .poll(async () => (await phase.getAttribute("data-phase")) !== "probe" || (await item.getByTestId("loop-probe-idk").isVisible()),
        { timeout: 20_000 })
      .toBe(true);
    if ((await phase.getAttribute("data-phase")) !== "probe") break;
    const hash = await item.getAttribute("data-question-hash");
    await item.getByTestId("loop-probe-idk").click();
    answered += 1;
    await expect
      .poll(async () => (await phase.getAttribute("data-phase")) !== "probe" ||
        ((await item.evaluateAll((els) => els[0]?.getAttribute("data-question-hash") ?? null)) ?? hash) !== hash)
      .toBe(true);
  }
  return answered;
}

/** After a plan's approval the segment may open on an ungraded quick guess
 *  (spec §13 A138): answer it "No idea" so the teaching (and Check me) goes on. */
export async function passQuickGuess(page: Page): Promise<void> {
  const guess = page.getByTestId("loop-prequestion");
  const checkMe = page.getByTestId("loop-check-me");
  await expect(checkMe.or(guess).first()).toBeVisible({ timeout: 30_000 });
  if (await guess.isVisible()) {
    await page.getByTestId("loop-prequestion-no-idea").click();
    await expect(guess).toHaveCount(0, { timeout: 30_000 });
  }
  await expect(page.getByTestId("tutor-stop")).toHaveCount(0, { timeout: 30_000 });
  await expect(checkMe).toBeVisible({ timeout: 30_000 });
}
