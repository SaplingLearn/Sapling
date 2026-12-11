/**
 * What the Quizzes page (the `/quiz` home) works out before it draws: the
 * green block's words, the "Your scores" bars and their footnote, and the
 * "Past quizzes" rows.
 *
 * Pure, so each is a claim a test can check. Every number comes off a read
 * the page already makes (`/setup`, `/config`, `/history`); none is made up,
 * and a number the server did not keep stays absent rather than 0.
 */

import { plural } from "@/lib/plural";
import { finishedAt, historyTitle, masteryPoints, scorePercent } from "@/lib/quizV2/history";
import type { QuizV2ConceptTile, QuizV2HistoryRow } from "@/lib/quizV2/types";

import { conceptsTitle, examsIn, subjectKey, whenLabel, type Subject } from "../launcher/launcherModel";

// ── what the setup opens on ─────────────────────────────────────────────────

const titleKey = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The setup's "Studying for" option for an exam another page has selected
 * (the Study page's sidebar), or null when the course's concepts name no exam
 * by that title. The setup payload names exams by title only, so the match is
 * on the title, spaces and case aside.
 */
export function examSubjectKey(tiles: QuizV2ConceptTile[], title: string | null | undefined): string | null {
  if (!title?.trim()) return null;
  const exam = examsIn(tiles).find((e) => titleKey(e) === titleKey(title));
  return exam ? subjectKey({ kind: "exam", exam }) : null;
}

// ── the green block ─────────────────────────────────────────────────────────

/** "Practice CS 111"; "Practice for Midterm 1"; "Practice Recursion". */
export function planTitle(subject: Subject, courseLabel: string, linked: readonly { name: string }[]): string {
  if (subject.kind === "exam") return `Practice for ${subject.exam}`;
  if (subject.kind === "linked" && linked.length > 0) return `Practice ${conceptsTitle(linked)}`;
  return courseLabel ? `Practice ${courseLabel}` : "Practice your concepts";
}

/** What the concepts are, in words: the link's, an exam's, or the course's
 *  neediest (said as "not shown yet" when none has been measured). */
function conceptsPart(subject: Subject, concepts: readonly QuizV2ConceptTile[]): string {
  const n = concepts.length;
  if (subject.kind === "linked") return n === 1 ? "The concept you picked" : `The ${n} concepts you picked`;
  if (subject.kind === "exam") return `${plural(n, "concept")} on ${subject.exam}`;
  const unshown = concepts.every((c) => !(c.mastery > 0));
  return unshown
    ? `${plural(n, "concept")} you have not shown yet`
    : `${plural(n, "concept")} that need the most work`;
}

/**
 * The one sentence under the title: what the quiz the block starts is.
 * "4 concepts that need the most work, 12 questions, best for next exam,
 * about 16 min."
 */
export function planSentence(plan: {
  subject: Subject;
  concepts: readonly QuizV2ConceptTile[];
  questions: number;
  /** The question mix's name ("Best for next exam"). */
  style: string;
  minutes: number;
}): string {
  const parts = [
    conceptsPart(plan.subject, plan.concepts),
    plan.questions > 0 ? plural(plan.questions, "question") : "",
    plan.style ? plan.style.charAt(0).toLowerCase() + plan.style.slice(1) : "",
    `about ${plan.minutes} min`,
  ].filter(Boolean);
  return `${parts.join(", ")}.`;
}

// ── "Your scores" ───────────────────────────────────────────────────────────

/** How many finished quizzes the chart draws. */
export const SCORE_BARS = 3;

export interface ScoreBar {
  key: string;
  /** "Nov 13", "Today". */
  label: string;
  value: number;
  display: string;
}

/** The last few finished quizzes that kept a score, oldest first, so the bars
 *  read left to right in the order they were taken. */
export function scoreBars(history: readonly QuizV2HistoryRow[], now: Date, max = SCORE_BARS): ScoreBar[] {
  const scored = history
    .flatMap((row) => {
      const pct = scorePercent(row);
      const at = finishedAt(row);
      return pct === null || Number.isNaN(at) ? [] : [{ row, pct, at }];
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .reverse();
  return scored.map(({ row, pct }) => ({
    key: row.id,
    label: whenLabel(row.completed_at, now),
    value: pct,
    display: `${pct}%`,
  }));
}

/** "Last 3 quizzes", "Last quiz". */
export function scoresNote(n: number): string {
  if (n === 0) return "";
  return n === 1 ? "Last quiz" : `Last ${n} quizzes`;
}

const COUNT_WORD = ["", "one", "two", "three", "four", "five"];

/** "Average 53% · down over your last three": the bars' mean, and which way
 *  the newest went from the oldest. */
export function scoresFootnote(bars: readonly ScoreBar[]): string {
  if (bars.length === 0) return "";
  const avg = Math.round(bars.reduce((sum, b) => sum + b.value, 0) / bars.length);
  if (bars.length === 1) return `Average ${avg}% · one quiz so far`;
  const delta = bars[bars.length - 1].value - bars[0].value;
  const way = delta > 0 ? "up" : delta < 0 ? "down" : "level";
  const count = COUNT_WORD[bars.length] ?? String(bars.length);
  return `Average ${avg}% · ${way} over your last ${count}`;
}

// ── "Past quizzes" ──────────────────────────────────────────────────────────

/**
 * How far the quiz moved mastery, in whole points: the mean over the concepts
 * it recorded a start and an end for. `null` when it recorded none, or the
 * mean is no move at all: no chip says "+0".
 */
export function masteryChange(row: QuizV2HistoryRow): number | null {
  const points = row.concepts.flatMap((c) => {
    const p = masteryPoints(c);
    return p === null ? [] : [p];
  });
  if (points.length === 0) return null;
  const mean = Math.round(points.reduce((a, b) => a + b, 0) / points.length);
  return mean === 0 ? null : mean;
}

/** "+6% mastery", "−4% mastery" (a real minus sign). */
export function changeLabel(points: number): string {
  return `${points > 0 ? "+" : "−"}${Math.abs(points)}% mastery`;
}

export interface PastRow {
  id: string;
  title: string;
  /** "Memoization · Dec 4"; "12 questions · Nov 24" for a quiz titled by its
   *  concepts already. */
  meta: string;
  /** Whole percent, or null when the quiz kept no score. */
  score: number | null;
  /** Mastery points moved, or null. */
  change: number | null;
  /** When it finished, epoch ms; NaN when unknown. */
  at: number;
}

/** The concepts in a few words: "Recursion", "Recursion +2 more". */
function conceptsShort(row: QuizV2HistoryRow): string {
  const names = row.concepts.map((c) => c.name.trim()).filter(Boolean);
  if (names.length === 0) return "";
  return names.length === 1 ? names[0] : `${names[0]} +${names.length - 1} more`;
}

export function pastRow(row: QuizV2HistoryRow, now: Date): PastRow {
  // A quiz with no title of its own is already titled by its concepts, so the
  // line under it says how long it was instead of repeating them.
  const what = row.title?.trim() ? conceptsShort(row) : row.questions ? plural(row.questions, "question") : "";
  return {
    id: row.id,
    title: historyTitle(row),
    meta: [what, whenLabel(row.completed_at, now)].filter(Boolean).join(" · "),
    score: scorePercent(row),
    change: masteryChange(row),
    at: finishedAt(row),
  };
}

export type SortKey = "recent" | "oldest" | "best" | "worst";

export const SORTS: { key: SortKey; label: string }[] = [
  { key: "recent", label: "Most recent" },
  { key: "oldest", label: "Oldest first" },
  { key: "best", label: "Highest score" },
  { key: "worst", label: "Lowest score" },
];

/** A row with no time, or no score, goes last whichever way the list runs. */
function byNumber(a: number | null, b: number | null, dir: 1 | -1): number {
  const okA = a !== null && !Number.isNaN(a);
  const okB = b !== null && !Number.isNaN(b);
  if (!okA || !okB) return okA === okB ? 0 : okA ? -1 : 1;
  return (a - b) * dir;
}

export function sortRows(rows: readonly PastRow[], key: SortKey): PastRow[] {
  const out = rows.slice();
  if (key === "recent") out.sort((a, b) => byNumber(a.at, b.at, -1));
  if (key === "oldest") out.sort((a, b) => byNumber(a.at, b.at, 1));
  if (key === "best") out.sort((a, b) => byNumber(a.score, b.score, -1) || byNumber(a.at, b.at, -1));
  if (key === "worst") out.sort((a, b) => byNumber(a.score, b.score, 1) || byNumber(a.at, b.at, -1));
  return out;
}

/** The header's line: "CS 111 · 3 taken" ("20+ taken" when the read was cut
 *  off at its cap). */
export function takenMeta(label: string, taken: number | null, cap: number): string {
  const count = taken === null ? "" : `${taken >= cap ? `${cap}+` : taken} taken`;
  return [label, count].filter(Boolean).join(" · ");
}
