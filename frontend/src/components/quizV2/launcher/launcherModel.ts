/**
 * What the quiz home works out before it draws or sends anything.
 *
 * Pure, and separate from the page, because every function here is a claim
 * a student can check: which concepts an exam covers, what "Whole course"
 * sends, which file can be quizzed on, what a past quiz is called.
 *
 * **How a choice becomes a session.** `POST /sessions` takes concepts, a
 * preset and a length, and nothing else about scope: no exam, no document.
 * So every way of starting here ends as a list of concept ids:
 *
 * - an exam is the concepts the course outline puts on it;
 * - "Whole course" is the concepts that need the most work, as many as the
 *   quiz has questions (see `wholeCourseConcepts`);
 * - a file is the concepts it covers;
 * - a hand-picked list is itself.
 *
 * "Copy an exam's format" is the one exception: it sends a source set, and
 * the paper chooses the concepts and the question types.
 */

import { levelFor, skillPercentOf, type SkillLevel } from "@/lib/levels";
import { plural } from "@/lib/plural";
import type { Document } from "@/lib/types";
import { historyTitle, scorePercent } from "@/lib/quizV2/history";
import type {
  QuizV2ConceptTile,
  QuizV2Config,
  QuizV2GenerateRequest,
  QuizV2HistoryRow,
  QuizV2Preset,
  QuizV2Resumable,
  QuizV2ReviewPlan,
  QuizV2SourceSetKind,
  QuizV2TypeKey,
} from "@/lib/quizV2/types";

import { TIER_LABEL, flagOf, tierOf } from "../setup/ConceptCard";

// ── the course, by unit ─────────────────────────────────────────────────────

/** Where a concept with no unit goes. Named rather than hidden: a course
 *  with no outline yet still has concepts worth quizzing. */
export const UNSHELVED = "All concepts";

export interface Shelf {
  /** The unit's name, and its key. */
  name: string;
  tiles: QuizV2ConceptTile[];
}

/**
 * The course, by unit: the course outline's own units, the ones the Study
 * hub's roadmap draws. They appear in the order their first concept does,
 * which is `need` order.
 */
export function shelves(tiles: QuizV2ConceptTile[]): Shelf[] {
  const out: Shelf[] = [];
  for (const tile of tiles) {
    const name = tile.unit?.trim() || UNSHELVED;
    const found = out.find((s) => s.name === name);
    if (found) found.tiles.push(tile);
    else out.push({ name, tiles: [tile] });
  }
  return out;
}

/** Every exam named anywhere in the course, in first-seen order. */
export function examsIn(tiles: QuizV2ConceptTile[]): string[] {
  const out: string[] = [];
  for (const tile of tiles) {
    for (const exam of tile.exams ?? []) {
      if (!out.includes(exam)) out.push(exam);
    }
  }
  return out;
}

/**
 * The concepts a search leaves. It matches the name and the unit: a
 * student searching by topic is usually searching by unit.
 */
export function searched(tiles: QuizV2ConceptTile[], query: string): QuizV2ConceptTile[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return tiles;
  return tiles.filter(
    (tile) =>
      tile.name.toLowerCase().includes(needle) ||
      (tile.unit ?? "").toLowerCase().includes(needle),
  );
}

/** The line beside a concept's name: its tier, and the one flag worth
 *  acting on. */
export function statusLine(tile: QuizV2ConceptTile): string {
  const tier = TIER_LABEL[tierOf(tile.mastery)];
  const flag = flagOf(tile);
  if (!flag) return tier;
  if (flag.label === "Ready to learn") return flag.label;
  return `${tier} · ${flag.label}`;
}

// ── what the quiz is on ─────────────────────────────────────────────────────

/** `linked`: the concepts a link named. `course`: the whole course. */
export type Subject =
  | { kind: "linked" }
  | { kind: "exam"; exam: string }
  | { kind: "course" };

export interface SubjectOption {
  /** Stable across renders: the select's value. */
  key: string;
  subject: Subject;
  label: string;
  sub: string;
}

const EXAM_KEY = "exam:";

export function subjectKey(subject: Subject): string {
  return subject.kind === "exam" ? `${EXAM_KEY}${subject.exam}` : subject.kind;
}

/**
 * What a set of concepts is called: "Recursion · Loops +2 more". The one
 * wording for it, which is the History list's own (`historyTitle`), so a
 * link's concepts, the quiz left unfinished and a finished quiz all read
 * the same way.
 */
export function conceptsTitle(concepts: readonly { name: string }[]): string {
  // `historyTitle` reads the names and nothing else of the row.
  return historyTitle({ concepts } as unknown as QuizV2HistoryRow);
}

/** The tiles a link's concepts name, in the link's order. A concept the
 *  student does not have is left out. */
export function linkedTiles(
  tiles: QuizV2ConceptTile[],
  linked: readonly string[],
): QuizV2ConceptTile[] {
  return linked.flatMap((id) => tiles.find((t) => t.concept_id === id) ?? []);
}

/**
 * "What are you studying for?": the concepts a link named (when one did),
 * the whole course, then each exam the course outline has.
 *
 * The setup payload carries exam titles and no dates, so an exam's line says
 * how many concepts it covers and nothing about when.
 */
export function subjectOptions(
  tiles: QuizV2ConceptTile[],
  linked: readonly string[],
  hasCourse: boolean,
): SubjectOption[] {
  const out: SubjectOption[] = [];
  const named = linkedTiles(tiles, linked);
  if (named.length > 0) {
    out.push({
      key: "linked",
      subject: { kind: "linked" },
      label: conceptsTitle(named),
      sub: plural(named.length, "concept"),
    });
  }
  out.push({
    key: "course",
    subject: { kind: "course" },
    label: hasCourse ? "Whole course" : "All my courses",
    sub: "Weakest concepts first",
  });
  for (const exam of examsIn(tiles)) {
    out.push({
      key: `${EXAM_KEY}${exam}`,
      subject: { kind: "exam", exam },
      label: exam,
      sub: plural(tiles.filter((t) => (t.exams ?? []).includes(exam)).length, "concept"),
    });
  }
  return out;
}

/** The subject the card opens on: what the link named, else the course. */
export function defaultSubject(options: SubjectOption[]): Subject {
  return options[0]?.subject ?? { kind: "course" };
}

/** Weakest first: the learner model's own `need`, highest first. The
 *  server sends the tiles in this order; sorting here keeps it true. */
function byNeed(tiles: QuizV2ConceptTile[]): QuizV2ConceptTile[] {
  return tiles.slice().sort((a, b) => (b.need ?? 0) - (a.need ?? 0));
}

/**
 * What "Whole course" sends.
 *
 * `POST /sessions` with no concepts does not mean the whole course: the
 * server falls back to the first three concepts of the graph, in the order
 * they were stored. So the home names the concepts itself: the ones that
 * need the most work (low mastery, due, or a logged mix-up), as many as the
 * quiz has questions. The planner gives every concept it is sent at least
 * one question and no more concepts than there are questions, so this is
 * the widest set it would use.
 */
export function wholeCourseConcepts(tiles: QuizV2ConceptTile[], questions: number): string[] {
  return byNeed(tiles)
    .slice(0, Math.max(1, questions))
    .map((t) => t.concept_id);
}

/** The concept ids a subject stands for. */
export function subjectConcepts(
  subject: Subject,
  tiles: QuizV2ConceptTile[],
  linked: readonly string[],
  questions: number,
): string[] {
  if (subject.kind === "linked") return linkedTiles(tiles, linked).map((t) => t.concept_id);
  if (subject.kind === "exam") {
    return byNeed(tiles.filter((t) => (t.exams ?? []).includes(subject.exam))).map(
      (t) => t.concept_id,
    );
  }
  return wholeCourseConcepts(tiles, questions);
}

// ── length and question mix ─────────────────────────────────────────────────

const FALLBACK_LENGTH = "standard";
const FALLBACK_PRESET = "ai_next_exam";
/** The exam mix for a course with no exam on its outline. */
const GENERIC_EXAM_PRESET = "exam_style";
/** §16.4's "the student picked the set themselves": never offered here. */
const CUSTOM_PRESET = "custom";

export function defaultLength(config: QuizV2Config): string {
  const wanted = config.defaults?.length ?? FALLBACK_LENGTH;
  return config.lengths.some((l) => l.key === wanted) ? wanted : (config.lengths[0]?.key ?? wanted);
}

/** How many questions a length asks. */
export function questionsIn(config: QuizV2Config, length: string): number {
  return config.lengths.find((l) => l.key === length)?.items ?? 0;
}

/** The Start card's lengths: the question count alone, "5", "12", "20".
 *  The names are the Advanced panel's, where there is room for them. */
export function lengthChips(config: QuizV2Config): { value: string; label: string }[] {
  return config.lengths.map((l) => ({ value: l.key, label: String(l.items) }));
}

/** The lengths as tiles: the question count, over the length's name. */
export function lengthTiles(config: QuizV2Config): { key: string; label: string; sub: string }[] {
  return config.lengths.map((l) => ({ key: l.key, label: String(l.items), sub: l.name }));
}

/** A minute a question when the config names no time for a type. */
const FALLBACK_ITEM_MS = 60_000;

/**
 * About how long a quiz takes, in whole minutes: its questions times the
 * average time the config recommends for the mix's question types.
 */
export function minutesFor(config: QuizV2Config, preset: string, length: string): number {
  const types = presetTypes(config, preset);
  const times = config.types.filter((t) => types.includes(t.key)).map((t) => t.recommended_ms);
  const each = times.length > 0 ? times.reduce((a, b) => a + b, 0) / times.length : FALLBACK_ITEM_MS;
  return Math.max(1, Math.round((questionsIn(config, length) * each) / 60_000));
}

/** "9 concepts · about 16 min". */
export function startSummary(concepts: number, minutes: number): string {
  return `${plural(concepts, "concept")} · about ${minutes} min`;
}

/** "Quick 5", "Standard 12", "Deep 20"; and the count alone (`short`) for
 *  a field too narrow to hold the three names on one line. */
export function lengthOptions(config: QuizV2Config): { value: string; label: string; short: string }[] {
  return config.lengths.map((l) => ({ value: l.key, label: `${l.name} ${l.items}`, short: String(l.items) }));
}

/**
 * The question mixes a student can pick.
 *
 * "Custom mix" is never one of them. Of the two exam mixes only the one
 * that fits is offered: "Best for next exam" needs an exam to be best for,
 * so a course with none is offered the generic exam mix instead.
 */
export function offeredPresets(config: QuizV2Config, tiles: QuizV2ConceptTile[]): QuizV2Preset[] {
  const fallback = config.defaults?.preset ?? FALLBACK_PRESET;
  const hidden = examsIn(tiles).length > 0 ? GENERIC_EXAM_PRESET : fallback;
  const offered = config.presets.filter((p) => p.key !== CUSTOM_PRESET && p.key !== hidden);
  // A config with only the default in it still has to offer something.
  return offered.length > 0 ? offered : config.presets.filter((p) => p.key !== CUSTOM_PRESET);
}

/** The mix a quiz gets when the student picks none: the config's default,
 *  or the generic exam mix for a course with no exam. */
export function defaultPreset(config: QuizV2Config, tiles: QuizV2ConceptTile[]): string {
  const wanted = config.defaults?.preset ?? FALLBACK_PRESET;
  const offered = offeredPresets(config, tiles);
  return offered.some((p) => p.key === wanted) ? wanted : (offered[0]?.key ?? wanted);
}

function presetTypes(config: QuizV2Config, preset: string): QuizV2TypeKey[] {
  return config.presets.find((p) => p.key === preset)?.types ?? [];
}

// ── the requests ────────────────────────────────────────────────────────────

/** An ordinary quiz: these concepts, this length, this mix. */
export function quizRequest(
  config: QuizV2Config,
  pick: {
    courseId: string | null;
    entry: string;
    concepts: string[];
    length: string;
    preset: string;
    /** What the student is studying for, in words: the title reads it. */
    purpose?: string;
  },
): QuizV2GenerateRequest {
  return {
    course_id: pick.courseId,
    entry: pick.entry,
    length: pick.length,
    preset: pick.preset,
    types: presetTypes(config, pick.preset),
    concepts: pick.concepts,
    ...(pick.purpose ? { purpose: pick.purpose } : {}),
  };
}

/**
 * What a subject tells the title. An exam and the course say what the quiz
 * is for; concepts a link named say nothing the concepts do not.
 */
export function subjectPurpose(subject: Subject, label: string): string | undefined {
  if (subject.kind === "exam") return subject.exam;
  if (subject.kind === "course") return label;
  return undefined;
}

/** The length a quick review is (§16): short, whatever the home is set to. */
const REVIEW_LENGTH = "quick";

/**
 * A quick review: an ordinary session on the due concepts. The only
 * differences are which concepts, that it is short, and that the row
 * records where the student came from.
 */
export function reviewRequest(
  config: QuizV2Config,
  plan: QuizV2ReviewPlan,
  courseId: string | null,
  preset: string,
): QuizV2GenerateRequest {
  return quizRequest(config, {
    courseId,
    entry: "quick_review",
    concepts: plan.due.map((c) => c.concept_id),
    length: REVIEW_LENGTH,
    preset,
    purpose: "Review of concepts due",
  });
}

/**
 * Twins of a paper (§6.8). The set is all the server reads: the paper
 * chose the concepts and the question types, so none are sent, and a
 * concept list here would replace the paper's own.
 */
export function twinRequest(
  config: QuizV2Config,
  setId: string,
  courseId: string | null,
): QuizV2GenerateRequest {
  return {
    course_id: courseId,
    entry: "files",
    source_set_id: setId,
    length: defaultLength(config),
    preset: config.defaults?.preset ?? FALLBACK_PRESET,
    types: [],
    concepts: [],
  };
}

// ── files ───────────────────────────────────────────────────────────────────

export interface LauncherFile {
  id: string;
  name: string;
  /** "Lecture notes", "Assignment". */
  category: string;
  /** The concepts of this course the file covers. */
  conceptIds: string[];
  /** What a twin of it would be read as. */
  kind: QuizV2SourceSetKind;
}

const CATEGORY_LABEL: Record<string, string> = {
  syllabus: "Syllabus",
  lecture_notes: "Lecture notes",
  slides: "Slides",
  reading: "Reading",
  assignment: "Assignment",
  study_guide: "Study guide",
  other: "Other",
};

/** What kind of paper a file most likely is, from how Library filed it.
 *  The student can change it: Library has no "past exam" category. */
export function kindOf(category: string): QuizV2SourceSetKind {
  if (category === "assignment") return "homework";
  if (category === "study_guide") return "study_guide";
  return "exam";
}

/** `short` is the label on a phone too narrow for the three in full. */
export const KIND_OPTIONS: { value: QuizV2SourceSetKind; label: string; short: string }[] = [
  { value: "exam", label: "Past exam", short: "Exam" },
  { value: "homework", label: "Homework", short: "Homework" },
  { value: "study_guide", label: "Study guide", short: "Guide" },
];

/**
 * The student's Library files for a course (every file when no course is
 * chosen), each with the course concepts it covers.
 *
 * A file's concepts are the graph nodes its concept notes were matched to
 * when it was read. Only ones on this course's tiles count: a concept the
 * quiz cannot be built on is not one a file can add.
 */
export function filesOf(
  documents: Document[],
  courseId: string | null,
  tiles: QuizV2ConceptTile[],
): LauncherFile[] {
  const known = new Set(tiles.map((t) => t.concept_id));
  return documents
    .filter((doc) => !doc.deleted_at && (!courseId || doc.course_id === courseId))
    .map((doc) => {
      const conceptIds: string[] = [];
      for (const note of doc.concept_notes ?? []) {
        const id = note.node_id?.trim();
        if (id && known.has(id) && !conceptIds.includes(id)) conceptIds.push(id);
      }
      return {
        id: String(doc.id),
        name: doc.file_name || "Untitled",
        category: CATEGORY_LABEL[doc.category] ?? "Other",
        conceptIds,
        kind: kindOf(doc.category),
      };
    });
}

/**
 * The concept ticks after a file is ticked or unticked.
 *
 * Ticking a file ticks the concepts it covers. Unticking it unticks them,
 * except the ones another ticked file also covers.
 */
export function withFile(
  concepts: string[],
  file: LauncherFile,
  on: boolean,
  othersOn: LauncherFile[],
): string[] {
  if (on) return [...concepts, ...file.conceptIds.filter((id) => !concepts.includes(id))];
  const kept = new Set(othersOn.flatMap((f) => f.conceptIds));
  return concepts.filter((id) => !file.conceptIds.includes(id) || kept.has(id));
}

// ── history ─────────────────────────────────────────────────────────────────

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** "Today", or "Nov 24"; "" for a time that cannot be read. */
export function whenLabel(iso: string | null | undefined, now: Date): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return sameDay(at, now)
    ? "Today"
    : at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export interface HistoryLine {
  id: string;
  title: string;
  /** "Today", "Nov 24"; "" when the time cannot be read. */
  when: string;
  /** The concepts it covered, in the order it asked about them. */
  conceptIds: string[];
  /** "Nov 24 · 12 questions". */
  meta: string;
  /** "83%", or "" when the session kept no score. */
  score: string;
}

/** One finished quiz, as the home lists it. */
export function historyLine(row: QuizV2HistoryRow, now: Date): HistoryLine {
  const percent = scorePercent(row);
  const when = whenLabel(row.completed_at, now);
  return {
    id: row.id,
    title: historyTitle(row),
    when,
    conceptIds: row.concepts.map((c) => c.concept_id),
    meta: [when, row.questions ? plural(row.questions, "question") : ""].filter(Boolean).join(" · "),
    score: percent === null ? "" : `${percent}%`,
  };
}

export interface ResumeLine {
  id: string;
  title: string;
  conceptIds: string[];
  /** "3 of 12 answered": how far in, said once. */
  meta: string;
}

/** The quiz the student left unfinished, or null when there is none. */
export function resumeLine(found: QuizV2Resumable | null): ResumeLine | null {
  const session = found?.session;
  const total = found?.progress?.total ?? 0;
  if (!session || total === 0) return null;
  const concepts = found?.concepts ?? [];
  return {
    id: session.id,
    title: conceptsTitle(concepts),
    conceptIds: concepts.map((c) => c.concept_id),
    meta: `${found?.progress?.answered ?? 0} of ${total} answered`,
  };
}

// ── the mastery card ────────────────────────────────────────────────────────

export interface MasterySummary {
  /** Whole percent, the average shown mastery of the concepts: 0–99, never
   *  100, as every screen shows a skill (`skillPercentOf`). */
  percent: number;
  /** How many of the concepts sit on each rung of the ladder (spec §13
   *  A160): the same four levels the dashboard's course bars split by. */
  levels: Record<SkillLevel, number>;
  /** "2 weak points · 1 due", or the concept furthest behind. */
  line: string;
}

/**
 * How the student stands on a set of concepts: the average of their shown
 * mastery, then what in it needs attention. Null for no concepts.
 */
export function masterySummary(
  tiles: readonly QuizV2ConceptTile[],
  ids: ReadonlySet<string>,
  dueIds: ReadonlySet<string>,
): MasterySummary | null {
  const chosen = tiles.filter((t) => ids.has(t.concept_id));
  if (chosen.length === 0) return null;
  const percent = skillPercentOf(chosen.reduce((sum, t) => sum + t.mastery, 0) / chosen.length);
  const levels: Record<SkillLevel, number> = { profic: 0, develop: 0, novice: 0, not_started: 0 };
  // A concept with no measure yet is shown as 0: it is Not started.
  for (const t of chosen) levels[levelFor(t.mastery > 0 ? t.mastery : null)] += 1;
  const weak = chosen.filter((t) => t.misconception).length;
  const due = chosen.filter((t) => dueIds.has(t.concept_id)).length;
  const parts = [
    weak > 0 ? plural(weak, "weak point") : "",
    due > 0 ? `${due} due` : "",
  ].filter(Boolean);
  if (parts.length > 0) return { percent, levels, line: parts.join(" · ") };
  const lowest = chosen.reduce((a, b) => (b.mastery < a.mastery ? b : a));
  return { percent, levels, line: chosen.length > 1 ? `${lowest.name} is furthest behind` : lowest.name };
}

// ── where a session opens ───────────────────────────────────────────────────

/** The quiz home's own address: the course, and the way back it was
 *  opened with. What a session opened from the home returns to. */
export function homeHref(params: URLSearchParams | null, courseId: string | null): string {
  const kept = new URLSearchParams();
  if (courseId) kept.set("course", courseId);
  for (const key of ["from", "return"]) {
    const value = params?.get(key);
    if (value) kept.set(key, value);
  }
  const query = kept.toString();
  return `/quiz${query ? `?${query}` : ""}`;
}

/**
 * Where a quiz the home has just opened lives (§3.6).
 *
 * It keeps where the student came from, so leaving the quiz goes back
 * there: the Study hub for a quiz started from a hub link. A quiz started
 * from the quiz home with no way back named returns to the quiz home.
 */
export function newSessionHref(
  sessionId: string,
  params: URLSearchParams | null,
  courseId: string | null,
): string {
  const kept = new URLSearchParams();
  const from = params?.get("from");
  const back = params?.get("return");
  if (from) kept.set("from", from);
  if (back) kept.set("return", back);
  if (!from && !back) {
    kept.set("from", "builder");
    kept.set("return", homeHref(null, courseId));
  }
  if (courseId) kept.set("course", courseId);
  return `/quiz/session/${encodeURIComponent(sessionId)}?${kept.toString()}`;
}

/** Where a quiz from the History list opens: its own page, coming back to
 *  the quiz home it was opened from. */
export function pastSessionHref(sessionId: string, home: string): string {
  const kept = new URLSearchParams({ from: "builder", return: home });
  return `/quiz/session/${encodeURIComponent(sessionId)}?${kept.toString()}`;
}
