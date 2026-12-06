/**
 * Every fixed string the learning-loop screen says, and the two wire details it
 * recognises errors by. Pure: no React, no state.
 */

import type { LoopPhase } from "@/lib/api";

export const PROBE_UNAVAILABLE_COPY = "Couldn't grade that one — here's another.";
export const PROBE_REFUSED_COPY = "Answer in your own words — that read as instructions to the grader.";
export const CLOSED_ELSEWHERE_COPY = "This session was closed — start a new one to keep learning.";
/** K26: a request the session's phase refused (another tab or device moved it). */
export const MOVED_ELSEWHERE_COPY = "This session moved on in another tab — here's where it is now.";
export const CONTINUE_MESSAGE = "Let's continue.";
/** Chat.dc.html's "Explain it another way" after a teaching turn. */
export const EXPLAIN_AGAIN_MESSAGE = "Can you explain it another way?";
/** The line over the composer outside a question (Chat.dc.html's foot note). */
export const CHAT_NOTE = "Chat never changes your skill levels. Only graded checks do.";
// spec §13 A139: a self-explanation reply was saved (a polite live region)
export const SELF_EXPLAIN_SAVED_COPY = "Saved — thanks.";
/** Spec §13 A138: the composer's placeholder while the guess card is open. */
export const PREQUESTION_COMPOSER_COPY = "Answer the question above first, or choose “No idea”.";
/** routes/learn_loop.py: the prompt was superseded (a later turn closed it). */
export const SELF_EXPLAIN_GONE_DETAIL = "no open self-explanation prompt";

/** 409s from POST /close while a claim is live (A60): the student retries. */
export const CLOSE_RETRY_COPY: Record<string, string> = {
  "a check is being graded; close again in a moment": "A check is still being graded — close again in a moment.",
  "session close in progress": "This session is already closing — try again in a moment.",
};
/** routes/learn_loop.py `_ALREADY_GRADED`: the submission was graded (maybe by an earlier request). */
export const ALREADY_GRADED_DETAIL = "already graded";
/** POST /check/answer(/stream) 409s (#866 A1/A2): the check this answer was for
 *  is closed and nothing was recorded (a late grade found it moved past, or the
 *  store refused the saved grade for good); the server's next step is another
 *  check, so the client selects one (/check/next). */
const CHECK_CLOSED_COPY: Record<string, string> = {
  "This check was closed while your answer was graded. Select another check to continue.":
    "That check closed while your answer was being graded, so nothing was recorded.",
  "This answer could not be recorded. Select another check to continue.":
    "Your answer to that check couldn't be recorded.",
};
/** What to tell the student when a submission's error is one of those 409s, else null. */
export function checkClosedCopy(submission: boolean, status: number | undefined, detail: string | undefined): string | null {
  if (!submission || status !== 409 || !detail) return null;
  return CHECK_CLOSED_COPY[detail] ?? null;
}

/** setTimeout's ceiling (2^31 − 1 ms): a later reset time is never armed early. */
export const MAX_TIMER_MS = 2_147_483_647;

/** The phases the screen counts as teaching (the header's Wrap up, the chat's
 *  actions between checks). */
export const TEACHING: readonly LoopPhase[] = ["teach", "check", "feedback"];
