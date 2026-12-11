import { budgetPauseOf, type LoopCheckNext } from "@/lib/api";
import { extractErrorDetail } from "@/lib/errorMessage";
import { checkPausedNote } from "./BudgetPausedBanner";

export const FEEDBACK_PENDING_DETAIL = "feedback pending; retry feedback before another check";
export const FEEDBACK_PENDING_COPY = "Your answer is recorded. Retry feedback before another check.";

/** A failed "Check me" the panel says itself: a feedback turn still pending
 *  (409), or — #866 K35 — the concept's check held at the budget's hard level
 *  (the 429; reportError also shows the banner). Else null. */
export function checkMeFailure(err: unknown): "feedback" | { note: string } | null {
  const { status, detail } = extractErrorDetail(err);
  if (status === 409 && detail === FEEDBACK_PENDING_DETAIL) return "feedback";
  const pause = budgetPauseOf(err);
  return pause ? { note: checkPausedNote(pause) } : null;
}

// spec §13 A128: the student's own upload is still being drafted into questions
export const PREPARING_COPY = "Preparing practice questions from your upload…";
export const PLAN_DONE_COPY = "That's every concept in today's plan — close the session when you're ready.";
export const NO_ITEM_COPY = "No check is ready for this concept yet — keep going with the tutor.";

/** "A", "A and B", "A, B and C". */
function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** No check question is ready for these concepts yet (nothing was checked). */
export function checksUnavailableCopy(names: string[]): string {
  return `No check questions are ready yet for ${listNames(names)}. You can keep learning with the tutor, or wrap up the session when you're ready.`;
}

/** The note says there is nothing to check (no question ready, or the plan
 *  ran out): the session cannot measure anything right now, so the action row
 *  says it as a notice and Check me stops being the lead action. */
export function isNoCheckNote(note: string | null): boolean {
  return !!note && (note === PLAN_DONE_COPY || note === NO_ITEM_COPY || note.startsWith("No check questions are ready yet for "));
}

/**
 * What "Check me" says when /check/next posed nothing (`check` null). The
 * fresh-practice notice speaks for itself (null here). Then, in order: the
 * student's upload is still being drafted (A128); the concepts that have no
 * check question yet (`checks_unavailable_node_ids`, named); every concept in
 * the plan done — only when none of them was left unchecked that way; else
 * this concept has no check yet.
 */
export function checkMeNote(r: LoopCheckNext, names: Map<string, string>): string | null {
  if (r.practice_unavailable_node_ids?.length) return null;
  if (r.preparing) return PREPARING_COPY;
  const missing = r.checks_unavailable_node_ids ?? [];
  if (missing.length > 0) {
    return checksUnavailableCopy([...new Set(missing.map((id) => names.get(id) ?? "this concept"))]);
  }
  return r.plan_done ? PLAN_DONE_COPY : NO_ITEM_COPY;
}
