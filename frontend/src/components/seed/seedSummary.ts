import type { AccountTableCounts, AdminAccountSummary, SeedContentKey, SeedSource } from "@/lib/types";

/**
 * The ONE count vocabulary for seeds (docs/design/seed-unification.md §2).
 *
 * Every number the seed surfaces show goes through here: what a source will
 * write (`contents`), what an account holds now (the admin review's
 * `/summary`), and what a run did (`SeedResult.created` / `.wiped`, a wipe's
 * or a copy's counts). One word per table, one grouping into areas, one
 * total. The review's "Delete 313 items" and the result's "Replaced 313
 * items" are the same function over the same tables, so their numbers and
 * words cannot drift apart again.
 *
 * "Items" are the rows of the named areas only. Bookkeeping the student never
 * sees as a thing (XP history, achievements, learning state, catalog rows the
 * seed had to create) is the `other` area: listed in a result, never part of
 * the item total.
 */

export const fmt = (n: number) => n.toLocaleString("en-US");

export const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;

/** "313 items", "1 item": the one count word. */
export const items = (n: number) => plural(n, "item", "items");

type Words = readonly [one: string, many: string];

/** How a person says one row of a table. */
const TABLE_WORDS: Readonly<Record<string, Words>> = {
  enrollments: ["course", "courses"],
  graph_nodes: ["concept", "concepts"],
  documents: ["document", "documents"],
  notes: ["note", "notes"],
  assignments: ["assignment", "assignments"],
  gradebook_categories: ["grade category", "grade categories"],
  flashcards: ["flashcard", "flashcards"],
  flashcard_sets: ["flashcard set", "flashcard sets"],
  quiz_attempts: ["quiz", "quizzes"],
  quiz_v2_sessions: ["quiz", "quizzes"],
  study_guides: ["study guide", "study guides"],
  sessions: ["tutor chat", "tutor chats"],
  // Other
  courses: ["catalog course", "catalog courses"],
  course_offerings: ["course offering", "course offerings"],
  user_achievements: ["achievement", "achievements"],
  xp_events: ["XP entry", "XP entries"],
};

const OTHER_WORDS: Words = ["other record", "other records"];

export type SeedAreaKey =
  | "courses" | "concepts" | "materials" | "coursework" | "flashcards"
  | "quizzes" | "study_guides" | "tutor" | "other";

/** The areas, in the order every surface lists them, and their tables. */
export const SEED_AREAS: ReadonlyArray<{ key: Exclude<SeedAreaKey, "other">; label: string; tables: readonly string[] }> = [
  { key: "courses", label: "Courses", tables: ["enrollments"] },
  { key: "concepts", label: "Concepts", tables: ["graph_nodes"] },
  { key: "materials", label: "Materials", tables: ["documents", "notes"] },
  { key: "coursework", label: "Coursework", tables: ["assignments", "gradebook_categories"] },
  { key: "flashcards", label: "Flashcards", tables: ["flashcards", "flashcard_sets"] },
  { key: "quizzes", label: "Quizzes", tables: ["quiz_attempts", "quiz_v2_sessions"] },
  { key: "study_guides", label: "Study guides", tables: ["study_guides"] },
  { key: "tutor", label: "Tutor", tables: ["sessions"] },
];

const NAMED_TABLES = new Set(SEED_AREAS.flatMap((a) => a.tables));

export interface AreaCount {
  key: SeedAreaKey;
  label: string;
  total: number;
  /** "6 documents", "12 notes": the area's tables in words, same-word tables merged. */
  parts: string[];
}

const countOf = (counts: AccountTableCounts | undefined, table: string) =>
  Math.max(0, Math.floor(Number(counts?.[table]) || 0));

/** Tables in words; two tables with the same words ("quizzes") are one part. */
function partsOf(counts: AccountTableCounts | undefined, tables: readonly string[]): string[] {
  const merged = new Map<string, { words: Words; n: number }>();
  for (const t of tables) {
    const n = countOf(counts, t);
    if (n === 0) continue;
    const words = TABLE_WORDS[t] ?? OTHER_WORDS;
    const key = words[1];
    const cur = merged.get(key);
    merged.set(key, { words, n: (cur?.n ?? 0) + n });
  }
  return [...merged.values()].map(({ words, n }) => plural(n, words[0], words[1]));
}

/** The tables outside the named areas: the worded ones first, then the rest
 *  (one "other records" part). */
const otherTables = (counts: AccountTableCounts | undefined) => {
  const rest = Object.keys(counts ?? {}).filter((t) => !NAMED_TABLES.has(t));
  return [...rest.filter((t) => t in TABLE_WORDS), ...rest.filter((t) => !(t in TABLE_WORDS))];
};

/** The non-zero areas, in order, `other` last. */
export function groupCounts(counts: AccountTableCounts | undefined): AreaCount[] {
  const out: AreaCount[] = [];
  for (const area of SEED_AREAS) {
    const total = area.tables.reduce((n, t) => n + countOf(counts, t), 0);
    if (total > 0) out.push({ key: area.key, label: area.label, total, parts: partsOf(counts, area.tables) });
  }
  const others = otherTables(counts);
  const otherTotal = others.reduce((n, t) => n + countOf(counts, t), 0);
  if (otherTotal > 0) out.push({ key: "other", label: "Other", total: otherTotal, parts: partsOf(counts, others) });
  return out;
}

/** The item total: rows of the named areas (never `other`). */
export function itemTotal(counts: AccountTableCounts | undefined): number {
  return SEED_AREAS.reduce((n, a) => n + a.tables.reduce((m, t) => m + countOf(counts, t), 0), 0);
}

/** The named areas' parts, in order: "2 courses", "148 concepts", "6 documents", … */
export function countParts(counts: AccountTableCounts | undefined): string[] {
  return SEED_AREAS.flatMap((a) => partsOf(counts, a.tables));
}

// ── an account summary (the admin review's "Will delete") ─────────────────────

/** "2 courses, 148 concepts, …, 1,250 XP": the non-zero parts only. XP is
 *  the account's total, not its history rows. */
export function summaryParts(s: AdminAccountSummary): string[] {
  const parts = countParts(s.counts);
  if (s.total_xp > 0) parts.push(`${fmt(s.total_xp)} XP`);
  return parts;
}

/** The size a confirm button carries: "313 items", else "1,250 XP", else null. */
export function summarySize(s: AdminAccountSummary): string | null {
  const n = itemTotal(s.counts);
  if (n > 0) return items(n);
  if (s.total_xp > 0) return `${fmt(s.total_xp)} XP`;
  return null;
}

// ── a source's contents (what it WILL write) ─────────────────────────────────

/** Each `contents` key in the table words above, so a card and a result agree. */
const CONTENT_TABLE: Readonly<Record<Exclude<SeedContentKey, "upcoming">, string>> = {
  concepts: "graph_nodes",
  documents: "documents",
  assignments: "assignments",
  flashcards: "flashcards",
  flashcard_sets: "flashcard_sets",
  quizzes: "quiz_attempts",
  study_guides: "study_guides",
  tutor_sessions: "sessions",
};

const CONTENT_ORDER: ReadonlyArray<Exclude<SeedContentKey, "upcoming">> = [
  "concepts", "documents", "assignments", "flashcards", "flashcard_sets", "quizzes", "study_guides", "tutor_sessions",
];

export interface ContentChip {
  key: "courses" | SeedContentKey;
  text: string;
}

/** A source's contents as chips: "4 courses", "64 concepts", …, "3 due in the
 *  next 2 weeks". Empty when an older backend sent no `contents`, past the
 *  course count. */
export function contentChips(source: Pick<SeedSource, "courses" | "contents">): ContentChip[] {
  const chips: ContentChip[] = [];
  if (source.courses.length > 0) chips.push({ key: "courses", text: plural(source.courses.length, "course", "courses") });
  const c = source.contents ?? {};
  for (const key of CONTENT_ORDER) {
    const n = Math.max(0, Math.floor(Number(c[key]) || 0));
    if (n === 0) continue;
    const [one, many] = TABLE_WORDS[CONTENT_TABLE[key]];
    chips.push({ key, text: plural(n, one, many) });
  }
  const upcoming = Math.max(0, Math.floor(Number(c.upcoming) || 0));
  if (upcoming > 0) chips.push({ key: "upcoming", text: `${fmt(upcoming)} due in the next 2 weeks` });
  return chips;
}

/** The chips as one line, for a sentence ("This replaces your study data with …"). */
export function contentsSentence(source: Pick<SeedSource, "courses" | "contents">): string {
  return contentChips(source).map((c) => c.text).join(", ");
}
