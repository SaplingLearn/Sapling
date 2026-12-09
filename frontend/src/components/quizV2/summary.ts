/**
 * What a finished session adds up to (Phase 3 step 14; spec §9.5).
 *
 * Pure, and separate from the screen, because these are the numbers a
 * student will compare against their own count — "I got nine right" — and
 * an arithmetic bug here is one they will notice and we will not.
 *
 * Two rules run through all of it.
 *
 * **The MAIN round is the score.** A retry is a second look at a question
 * the student has already been told they got wrong (§9.3), so counting it
 * would have the quiz mark its own homework: everyone finishes near 100%
 * and the number stops meaning anything. The retries are reported
 * separately — "2 missed, all right on retry" is worth saying, and it is
 * not the same claim as getting them right first time.
 *
 * **Nothing is invented for a question nobody answered.** A skipped item is
 * not a wrong one; it has no credit, no confidence and no time, and
 * counting it as zero would punish a student for using a button we gave
 * them.
 */

import { tierFor } from "@/lib/graph/nodeStyle";
import type { QuizV2Item, QuizV2Outcome, QuizV2Response } from "@/lib/quizV2/types";

export interface Tally {
  correct: number;
  partial: number;
  wrong: number;
  ungraded: number;
  /** Questions with no main-round answer. */
  skipped: number;
  /** Questions the student skipped and were then asked again at the end. */
  returned: number;
  /** Of the main-round misses, how many came right in the retry round. */
  fixedOnRetry: number;
  hintsUsed: number;
}

/** The student's FIRST main-round answer: what the score is made of. */
export function mainAnswer(item: QuizV2Item): QuizV2Response | null {
  const main = (item.responses ?? []).filter((r) => r.round === "main");
  if (main.length === 0) return null;
  return main.reduce((first, r) => (r.attempt < first.attempt ? r : first));
}

/** Their best retry-round answer, if the item came back. */
export function retryAnswer(item: QuizV2Item): QuizV2Response | null {
  const retry = (item.responses ?? []).filter((r) => r.round === "retry");
  if (retry.length === 0) return null;
  return retry.reduce((best, r) => (r.credit > best.credit ? r : best));
}

export function tally(items: QuizV2Item[]): Tally {
  const out: Tally = {
    correct: 0,
    partial: 0,
    wrong: 0,
    ungraded: 0,
    skipped: 0,
    returned: 0,
    fixedOnRetry: 0,
    hintsUsed: 0,
  };

  for (const item of items) {
    if (item.is_returning) out.returned += 1;
    const main = mainAnswer(item);
    if (!main) {
      out.skipped += 1;
      continue;
    }
    out.hintsUsed += main.hints_used ?? 0;

    const outcome: QuizV2Outcome = main.outcome;
    if (outcome === "correct") out.correct += 1;
    else if (outcome === "partial") out.partial += 1;
    else if (outcome === "ungraded") out.ungraded += 1;
    else if (outcome === "skipped") out.skipped += 1;
    else out.wrong += 1;

    if (outcome !== "correct") {
      const retry = retryAnswer(item);
      if (retry?.outcome === "correct") out.fixedOnRetry += 1;
    }
  }
  return out;
}

/**
 * "9 correct · 1 partly · 2 missed, 2 fixed on retry".
 *
 * Built by parts so a session with none of something says nothing about it
 * — "0 partly" is noise, and a student reading their result does not need
 * to be told what did not happen. The retry clause rides on the missed
 * part, the only one a retry can change.
 */
export function answersLine(t: Tally): string {
  const parts: string[] = [];
  if (t.correct) parts.push(`${t.correct} correct`);
  if (t.partial) parts.push(`${t.partial} partly`);
  const missed = t.wrong + t.ungraded;
  if (missed) {
    const fixed = t.fixedOnRetry === 0 ? "" : `, ${t.fixedOnRetry} fixed on retry`;
    parts.push(`${missed} missed${fixed}`);
  }
  if (t.skipped) parts.push(`${t.skipped} skipped`);
  return parts.join(" · ") || "Nothing answered yet";
}

/** One question as the squares draw it. */
export type AnswerMark = "correct" | "partial" | "wrong" | "unanswered";

function markOfResponse(response: QuizV2Response | null): AnswerMark {
  // A skip the server recorded as a response is still a skip: the sentence
  // counts it as skipped, so the square must not draw it as wrong.
  if (!response || response.outcome === "skipped") return "unanswered";
  const credit = response.credit ?? 0;
  return credit >= 0.999 ? "correct" : credit > 0 ? "partial" : "wrong";
}

/** The main round's mark for a question: what the first square row shows. */
export function markOf(item: QuizV2Item): AnswerMark {
  return markOfResponse(mainAnswer(item));
}

/** The retry round's marks, in the order the questions were asked. */
export function retryMarksOf(items: QuizV2Item[]): AnswerMark[] {
  return items.flatMap((item) => {
    const retry = retryAnswer(item);
    return retry ? [markOfResponse(retry)] : [];
  });
}

const TIER_RANK = { unexplored: 0, struggling: 1, learning: 2, mastered: 3 } as const;

/** Crossing UP into a higher mastery tier (the graph's own tiers). Going
 *  down a tier is not a level, and staying in one is not either. */
export function leveledUp(before: number, after: number): boolean {
  return TIER_RANK[tierFor(after)] > TIER_RANK[tierFor(before)];
}
