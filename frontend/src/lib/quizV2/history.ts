/**
 * A finished quiz v2 session, read for the two lists that show a student
 * their recent quizzes: the Study hub's Recent Activity and a concept card's
 * "Recent quizzes". Both also list the older quiz's attempts (the Tutor's
 * quizzes still make those), so each maps a session into the row it already
 * draws; this is what they read a session with.
 *
 * Every number is one the session kept when it ended (`GET /history`). A
 * session that ended before a number was kept has `null` for it, and `null`
 * stays "not recorded" all the way to the screen: no score is worked out and
 * no change is shown as "+0".
 */

import type { QuizV2HistoryConcept, QuizV2HistoryRow } from "./types";

/** The most `GET /history` lists in one read (the server's own cap). */
export const QUIZ_V2_HISTORY_LIMIT = 50;

/** Concept names in a title before "+N more" (`hub_delta.TITLE_NAMES`). */
const TITLE_NAMES = 2;

/** Where a finished session opens: its own URL, which lands on its summary. */
export const quizV2SessionHref = (sessionId: string): string =>
  `/quiz/session/${encodeURIComponent(sessionId)}`;

/** When the session finished, in epoch ms; `NaN` when it has no readable
 *  time, which a list drops rather than dating it "today". */
export function finishedAt(row: QuizV2HistoryRow): number {
  return row.completed_at ? Date.parse(row.completed_at) : NaN;
}

/**
 * What the quiz was about: the session's own title when the model wrote one
 * ("Midterm 2: recursion and Big-O"), else its concepts' names, as the
 * hub's own update row titles the same session right after it ends
 * (`hub_delta.title_of`). Takes anything that carries the concepts, so a
 * live session's top bar and its resume row are titled by the same rule as
 * its history row.
 */
export function historyTitle(row: {
  title?: string | null;
  concepts: readonly { name: string }[];
}): string {
  const own = row.title?.trim();
  if (own) return own;
  const names = row.concepts.map((c) => c.name.trim()).filter(Boolean);
  if (names.length === 0) return "Your quiz";
  if (names.length <= TITLE_NAMES) return names.join(" · ");
  return `${names[0]} · ${names[1]} +${names.length - TITLE_NAMES} more`;
}

/** The main round's score in whole percent; `null` when the session kept no
 *  counts or nothing was answered. */
export function scorePercent(row: QuizV2HistoryRow): number | null {
  if (row.answered == null || row.correct == null || row.answered <= 0) return null;
  return Math.round((row.correct / row.answered) * 100);
}

const pct = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);

/**
 * How far a concept's mastery moved, in whole percentage points: each end
 * rounded to a whole percent first, so the difference is the one between
 * the two numbers a student is shown. `null` when the session recorded no
 * starting or ending value.
 */
export function masteryPoints(concept: QuizV2HistoryConcept): number | null {
  if (concept.before == null || concept.after == null) return null;
  return pct(concept.after) - pct(concept.before);
}

/** The concepts whose mastery the session actually moved, with a name to
 *  call them by. No move (or none recorded) is left out, never "+0". */
export function movedConcepts(row: QuizV2HistoryRow): { id: string; name: string; delta: number }[] {
  return row.concepts.flatMap((c) => {
    const delta = masteryPoints(c);
    return delta && c.name.trim() ? [{ id: c.concept_id, name: c.name, delta }] : [];
  });
}

/** The session's record of one concept, or `null` when it did not cover it. */
export function conceptIn(row: QuizV2HistoryRow, conceptId: string): QuizV2HistoryConcept | null {
  return row.concepts.find((c) => c.concept_id === conceptId) ?? null;
}

/** Whether the session belongs to a course: made for it, or on one of its
 *  concepts (the rule the older quiz's attempts are filtered by). */
export function isOfCourse(row: QuizV2HistoryRow, courseId: string, conceptIds: Set<string>): boolean {
  return row.course_id === courseId || row.concepts.some((c) => conceptIds.has(c.concept_id));
}
