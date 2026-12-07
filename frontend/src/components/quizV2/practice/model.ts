/**
 * What the Practice-from-your-files screens work out from a set's rows
 * (spec §6.8; `Quiz Launcher 7.dc.html`'s `pe-*` frames).
 *
 * Pure functions, so the numbers a student reads (the share of each type,
 * the topics, the library's "5/8 so far") are tested without drawing them.
 */

import type {
  QuizV2Blueprint,
  QuizV2PracticeRun,
  QuizV2SourceSetKind,
  QuizV2SourceSetSummary,
} from "@/lib/quizV2/types";

/** The frames, in the order a student meets them. */
export type PracticeStage = "upload" | "reading" | "review" | "settings" | "library";

/** The header's four steps (`PE_STEPS`). */
export const STEP_LABELS = ["Upload", "Review", "Set up", "Practice"] as const;

/** Which step is lit on each frame (`peFrame`'s `peSteps({...}[kind])`). */
export const STAGE_STEP: Record<PracticeStage, number> = {
  upload: 0,
  reading: 0,
  review: 1,
  settings: 2,
  library: 3,
};

/**
 * "This file is": the three kinds the server stores (§3.5).
 *
 * The prototype offers a fourth, "Practice exam". The set has no such kind
 * and a paper that is a practice exam is an exam, so it is not offered.
 */
export const KIND_OPTIONS: { key: QuizV2SourceSetKind; title: string }[] = [
  { key: "exam", title: "Past exam" },
  { key: "homework", title: "Homework" },
  { key: "study_guide", title: "Study guide" },
];

export const kindTitle = (kind: QuizV2SourceSetKind): string =>
  KIND_OPTIONS.find((option) => option.key === kind)?.title ?? "Past exam";

/** One file on the upload screen. */
export interface PracticeFile {
  /** Local, stable across the upload: the document id arrives later. */
  key: string;
  documentId: string | null;
  name: string;
  meta?: string;
  kind: QuizV2SourceSetKind;
  state: "uploading" | "ready" | "failed";
}

/**
 * Type colours, as theme variables rather than the prototype's six hexes.
 * Assigned by the order a type first appears on the paper, so the same type
 * is the same colour on the Review and Set up frames.
 */
const TYPE_PALETTE = [
  "var(--sap-600)",
  "var(--info)",
  "var(--warn)",
  "var(--brand-forest-bright)",
  "var(--state-struggle)",
  "var(--text-muted)",
];

export function typeColors(questions: QuizV2Blueprint[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const question of questions) {
    if (!(question.type in out)) {
      out[question.type] = TYPE_PALETTE[Object.keys(out).length % TYPE_PALETTE.length];
    }
  }
  return out;
}

export interface TypeSlice {
  key: string;
  name: string;
  color: string;
  count: number;
  points: number;
}

/** Each type's share of the questions that are still ticked (`peTypes`). */
export function typeSlices(
  questions: QuizV2Blueprint[],
  excluded: string[],
  typeName: (key: string) => string,
  colors: Record<string, string> = typeColors(questions),
): TypeSlice[] {
  const by = new Map<string, TypeSlice>();
  for (const question of questions) {
    if (excluded.includes(question.id)) continue;
    const slice = by.get(question.type) ?? {
      key: question.type,
      name: typeName(question.type),
      color: colors[question.type],
      count: 0,
      points: 0,
    };
    slice.count += 1;
    slice.points += question.points ?? 0;
    by.set(question.type, slice);
  }
  return [...by.values()];
}

/** A slice's legend figure: "4 · 12 pts" when points count, else "4". */
export function sliceLabel(slice: TypeSlice, byPoints: boolean): string {
  return byPoints ? `${slice.count} · ${slice.points} pts` : String(slice.count);
}

/** A slice's width in the bar: points on a paper that has them, else count. */
export function sliceWeight(slice: TypeSlice, byPoints: boolean): number {
  return byPoints ? slice.points : slice.count;
}

/** Does this paper carry points to weigh by? A homework set usually does not. */
export function hasPoints(questions: QuizV2Blueprint[], excluded: string[] = []): boolean {
  return questions.some((q) => !excluded.includes(q.id) && (q.points ?? 0) > 0);
}

export interface TopicShare {
  name: string;
  share: string;
}

/** Topics by their share of the ticked questions (`peTopics`). */
export function topicShares(
  questions: QuizV2Blueprint[],
  excluded: string[],
  byPoints: boolean,
): TopicShare[] {
  const by = new Map<string, number>();
  let total = 0;
  for (const question of questions) {
    if (excluded.includes(question.id)) continue;
    const weight = byPoints ? (question.points ?? 0) : 1;
    const name = question.concept || question.skill || "Other";
    by.set(name, (by.get(name) ?? 0) + weight);
    total += weight;
  }
  return [...by.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, weight]) => ({ name, share: `${Math.round((weight / (total || 1)) * 100)}%` }));
}

/** What a blueprint row says about itself, never as the question. */
export function rowText(row: QuizV2Blueprint, typeName: (key: string) => string): string {
  return row.stem_summary || row.skill || typeName(row.type);
}

/** "Q3" on an exam, "P3" on homework (`(hw ? "P" : "Q") + (i + 1)`). */
export function rowNumber(kind: QuizV2SourceSetKind, row: QuizV2Blueprint): string {
  return `${kind === "homework" ? "P" : "Q"}${row.position + 1}`;
}

// ── the library ────────────────────────────────────────────────────────────

export interface LibraryRow {
  run: QuizV2PracticeRun;
  set: QuizV2SourceSetSummary;
  name: string;
  meta: string;
  /** "72%", "5/8", or "" before the first answer. */
  score: string;
  scoreSub: string;
  done: boolean;
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** "Nov 24", or "Today" (the prototype's own two forms). */
export function whenLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return sameDay(at, now)
    ? "Today"
    : at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const RUN_NAME: Record<QuizV2SourceSetKind, string> = {
  exam: "Practice exam",
  homework: "Homework practice",
  study_guide: "Study guide practice",
};

/**
 * Every practice session across the sets, oldest first, as the prototype
 * lists them ("Practice exam 1", then 2, ...). The number counts per kind,
 * so a student's second homework set is "Homework practice 2" whichever
 * file it was made from.
 */
export function libraryRows(sets: QuizV2SourceSetSummary[], now: Date = new Date()): LibraryRow[] {
  const flat = sets.flatMap((set) => set.practice.map((run) => ({ set, run })));
  flat.sort((a, b) => String(a.run.created_at).localeCompare(String(b.run.created_at)));
  const seen: Partial<Record<QuizV2SourceSetKind, number>> = {};
  return flat.map(({ set, run }) => {
    const n = (seen[set.kind] = (seen[set.kind] ?? 0) + 1);
    const done = run.status === "completed";
    const started = run.answered > 0;
    const title = set.titles.join(", ") || kindTitle(set.kind);
    const when = whenLabel(run.created_at, now);
    return {
      run,
      set,
      done,
      name: `${RUN_NAME[set.kind]} ${n}`,
      meta: [`Twin of ${title}`, `${run.total} ${run.total === 1 ? "question" : "questions"}`, when]
        .filter(Boolean)
        .join(" · "),
      score: done
        ? `${Math.round((run.earned / Math.max(run.total, 1)) * 100)}%`
        : started
          ? `${run.answered}/${run.total}`
          : "",
      scoreSub: done ? "score" : started ? "so far" : "not started",
    };
  });
}

export interface ScoreBar {
  n: string;
  pct: number;
}

/** The exam scores the side card charts: finished exams only, in order. */
export function examScores(rows: LibraryRow[]): ScoreBar[] {
  return rows
    .filter((r) => r.done && r.set.kind === "exam")
    .map((r, i) => ({
      n: String(i + 1),
      pct: Math.round((r.run.earned / Math.max(r.run.total, 1)) * 100),
    }));
}

/** "Up 9 points since your first try", or null before a second try. */
export function trendLine(bars: ScoreBar[]): string | null {
  if (bars.length < 2) return null;
  const delta = bars[bars.length - 1].pct - bars[0].pct;
  if (delta > 0) return `Up ${delta} points since your first try`;
  if (delta < 0) return `Down ${-delta} points since your first try`;
  return "Level with your first try";
}
