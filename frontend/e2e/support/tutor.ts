/**
 * The Tutor's session UI as the journeys drive it (Chat.dc.html, PR #866's
 * rebuild). One place for the moves every loop journey makes, so a spec reads
 * as the student's steps:
 *
 *  - New session: the Tutor home (ChatHome) or a course page has a message
 *    box (`chat-home-box`); what is typed there starts a whole-course session
 *    and its check-in (the typed text names it).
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

/** The text a journey types on the home's box to start a whole-course session. */
export const COURSE_SESSION_TOPIC = "The whole course";

/** Start a session from the message box on the Tutor home or a course page. */
export async function startTyped(page: Page, text: string = COURSE_SESSION_TOPIC): Promise<void> {
  const box = page.getByTestId("chat-home-box-input");
  await expect(box).toBeVisible();
  await box.fill(text);
  await page.getByTestId("chat-home-box-send").click();
}

/** The check-in question waiting for an answer (not an answered record). */
export function liveProbe(page: Page): Locator {
  return page.locator('[data-testid="loop-probe-item"]:not([data-answered="true"])');
}

/** The open graded check's card (not an answered record). */
export function liveCheckCard(page: Page): Locator {
  return page.locator('[data-testid="loop-check-card"]:not([data-answered="true"])');
}

/** The open graded check's head (`loop-check-prompt`: data-question-hash, data-format). */
export function liveCheck(page: Page): Locator {
  return liveCheckCard(page).getByTestId("loop-check-prompt");
}

/** Answered check cards, oldest first. */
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

/** Start a goal session on `conceptIds` (in that order) the way the map's and
 *  the course page's Learn links do (`/learn?course=…&topic=…&concept=a,b`):
 *  with no open session in the course, the Tutor starts one scoped to them,
 *  and the check-in follows. The goal editor itself is offered at the plan. */
export async function startGoalSession(page: Page, courseId: string, topic: string, conceptIds: string[]): Promise<void> {
  const q = new URLSearchParams({ course: courseId, topic, concept: conceptIds.join(",") });
  await page.goto(`/learn?${q.toString()}`);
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
