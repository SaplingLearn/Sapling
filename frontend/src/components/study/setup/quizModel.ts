/**
 * The Study hub's Quiz tool, worked out before anything is drawn or sent
 * (setup/quiz.tsx is the tool; ./QuizSetupDialog.tsx its Change dialog).
 *
 * Pure. What a student last chose is kept as `QuizSettings` (browser storage,
 * ./toolSettings.ts) and holds no number the quiz config gives: a length and a
 * style are config keys, null meaning the config's own default, so a changed
 * config never leaves a stale count on the hub's chips. Everything the config
 * and the course's concepts decide is worked out here, at the moment it is
 * drawn or sent (`resolveQuiz`), by the quiz home's own rules
 * (quizV2/launcher/launcherModel.ts): which concepts an exam covers, what
 * "Whole course" sends, the offered styles, the minutes estimate.
 */

import { plural } from "@/lib/plural";
import type {
  QuizV2ConceptTile,
  QuizV2Config,
  QuizV2GenerateRequest,
  QuizV2Preset,
  QuizV2TypeKey,
} from "@/lib/quizV2/types";

import {
  defaultLength,
  defaultPreset,
  examsIn,
  minutesFor,
  offeredPresets,
  questionsIn,
  quizRequest,
  wholeCourseConcepts,
} from "../../quizV2/launcher/launcherModel";
import { NO_CONCEPTS } from "../../quizV2/list/useQuizPlan";
import type { ToolContext } from "./types";

/** The style a student builds from question types (catalog.py's `custom`). */
export const CUSTOM_PRESET = "custom";
/** A custom mix is at least this many types: one type is a drill, and a
 *  narrow mix is the likeliest "not enough questions" (calc, steps, passage
 *  and highlight cannot be planned without retrieval). */
export const MIN_CUSTOM_TYPES = 2;

/**
 * What the quiz is on.
 *
 * `exam`: by title, as `/setup` names exams; `id` is the hub's own id when it
 * was the exam the hub had selected, which makes it follow the hub's choice
 * (see `normalizeQuiz`). `own`: concepts the student picked by hand.
 */
export type QuizSubject =
  | { kind: "exam"; id: string | null; title: string }
  | { kind: "course" }
  | { kind: "own"; concepts: string[] };

export interface QuizSettings {
  subject: QuizSubject;
  /** A config length key; null: the config's default. */
  length: string | null;
  /** A config preset key (`custom` for the custom mix); null: the default. */
  preset: string | null;
  /** The custom mix's question types; read only when `preset` is custom. */
  types: QuizV2TypeKey[];
}

// ── settings ────────────────────────────────────────────────────────────────

const titleKey = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();
export const sameTitle = (a: string, b: string) => titleKey(a) === titleKey(b);

/** The hub's exam as a subject, or the whole course when none is selected. */
function hubSubject(ctx: Pick<ToolContext, "exam">): QuizSubject {
  return ctx.exam ? { kind: "exam", id: ctx.exam.id, title: ctx.exam.title } : { kind: "course" };
}

export function quizDefaults(ctx: Pick<ToolContext, "exam">): QuizSettings {
  return { subject: hubSubject(ctx), length: null, preset: null, types: [] };
}

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((v): v is string => typeof v === "string" && v.trim() !== ""))]
    : [];
const keyOrNull = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

function normalizeSubject(raw: unknown, ctx: Pick<ToolContext, "exam">): QuizSubject | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.kind === "course") return { kind: "course" };
  if (r.kind === "own") {
    const concepts = strings(r.concepts);
    return concepts.length > 0 ? { kind: "own", concepts } : null;
  }
  if (r.kind !== "exam") return null;
  const id = keyOrNull(r.id);
  const title = typeof r.title === "string" ? r.title.trim() : "";
  // The exam the hub had selected follows the hub: another exam selected, a
  // rename, or none (the whole course).
  if (id) return hubSubject(ctx);
  if (!title) return null;
  // Another exam, picked in the dialog: kept, unless it is the hub's own.
  if (ctx.exam && sameTitle(title, ctx.exam.title)) return hubSubject(ctx);
  return { kind: "exam", id: null, title };
}

/** A stored choice, checked; null when nothing usable was stored. */
export function normalizeQuiz(saved: unknown, ctx: Pick<ToolContext, "exam">): QuizSettings | null {
  if (!saved || typeof saved !== "object") return null;
  const s = saved as Record<string, unknown>;
  return {
    subject: normalizeSubject(s.subject, ctx) ?? hubSubject(ctx),
    length: keyOrNull(s.length),
    preset: keyOrNull(s.preset),
    types: strings(s.types) as QuizV2TypeKey[],
  };
}

// ── what the settings come to ───────────────────────────────────────────────

/** The styles on offer: the quiz home's (one of the two exam mixes, never
 *  custom), then the custom mix when the config has it. */
export function stylePresets(config: QuizV2Config, tiles: QuizV2ConceptTile[]): QuizV2Preset[] {
  const custom = config.presets.find((p) => p.key === CUSTOM_PRESET);
  return [...offeredPresets(config, tiles), ...(custom ? [custom] : [])];
}

export function presetOf(settings: QuizSettings, config: QuizV2Config, tiles: QuizV2ConceptTile[]): string {
  const offered = stylePresets(config, tiles);
  const wanted = settings.preset;
  return wanted && offered.some((p) => p.key === wanted) ? wanted : defaultPreset(config, tiles);
}

export function lengthOf(settings: QuizSettings, config: QuizV2Config): string {
  const wanted = settings.length;
  return wanted && config.lengths.some((l) => l.key === wanted) ? wanted : defaultLength(config);
}

/** The custom mix's types the config still knows, in the config's order. */
export function customTypes(config: QuizV2Config, picked: readonly string[]): QuizV2TypeKey[] {
  return config.types.filter((t) => picked.includes(t.key)).map((t) => t.key);
}

const byNeed = (tiles: QuizV2ConceptTile[]) => tiles.slice().sort((a, b) => (b.need ?? 0) - (a.need ?? 0));

/** An exam's concepts, neediest first: the hub's own scope for the exam it
 *  has selected, else the concepts `/setup` puts on that exam's title. */
function examConcepts(
  subject: Extract<QuizSubject, { kind: "exam" }>,
  ctx: Pick<ToolContext, "exam" | "scopeConceptIds">,
  tiles: QuizV2ConceptTile[],
): QuizV2ConceptTile[] {
  if (subject.id && subject.id === ctx.exam?.id) {
    const scope = new Set(ctx.scopeConceptIds);
    const scoped = tiles.filter((t) => scope.has(t.concept_id));
    if (scoped.length > 0) return byNeed(scoped);
  }
  return byNeed(tiles.filter((t) => (t.exams ?? []).some((e) => sameTitle(e, subject.title))));
}

/** The concepts a subject sends, in the order they are sent. */
export function subjectTiles(
  subject: QuizSubject,
  ctx: Pick<ToolContext, "exam" | "scopeConceptIds">,
  tiles: QuizV2ConceptTile[],
  questions: number,
): QuizV2ConceptTile[] {
  if (subject.kind === "exam") return examConcepts(subject, ctx, tiles);
  if (subject.kind === "own") return subject.concepts.flatMap((id) => tiles.find((t) => t.concept_id === id) ?? []);
  const ids = wholeCourseConcepts(tiles, questions);
  return ids.flatMap((id) => tiles.find((t) => t.concept_id === id) ?? []);
}

export interface ResolvedQuiz {
  length: string;
  questions: number;
  preset: string;
  /** The style's name ("Best for next exam"). */
  presetName: string;
  /** The question types sent: the preset's, or the custom mix. */
  types: QuizV2TypeKey[];
  concepts: QuizV2ConceptTile[];
  minutes: number;
  /** Why it cannot start, in words, or null. */
  blocked: string | null;
  /** The session's title reads it: the exam, or "Whole course". */
  purpose?: string;
}

/** About how long a custom mix takes: its questions times the average time
 *  the config recommends for the types picked (`minutesFor`'s rule). */
function customMinutes(config: QuizV2Config, types: QuizV2TypeKey[], questions: number): number {
  const times = config.types.filter((t) => types.includes(t.key)).map((t) => t.recommended_ms);
  if (times.length === 0) return Math.max(1, questions);
  const each = times.reduce((a, b) => a + b, 0) / times.length;
  return Math.max(1, Math.round((questions * each) / 60_000));
}

function blockedReason(subject: QuizSubject, tiles: QuizV2ConceptTile[], concepts: number, custom: QuizV2TypeKey[] | null): string | null {
  if (tiles.length === 0) return NO_CONCEPTS;
  if (concepts === 0) {
    if (subject.kind === "own") return "Pick at least one concept.";
    if (subject.kind === "exam") return `No concepts are linked to ${subject.title} yet.`;
    return NO_CONCEPTS;
  }
  if (custom && custom.length < MIN_CUSTOM_TYPES) return "Pick at least two question types.";
  return null;
}

/** The settings against the config and the course's concepts. */
export function resolveQuiz(
  settings: QuizSettings,
  ctx: Pick<ToolContext, "exam" | "scopeConceptIds">,
  config: QuizV2Config,
  tiles: QuizV2ConceptTile[],
): ResolvedQuiz {
  const length = lengthOf(settings, config);
  const questions = questionsIn(config, length);
  const preset = presetOf(settings, config, tiles);
  const custom = preset === CUSTOM_PRESET ? customTypes(config, settings.types) : null;
  const presetTypes = config.presets.find((p) => p.key === preset)?.types ?? [];
  const concepts = subjectTiles(settings.subject, ctx, tiles, questions);
  const subject = settings.subject;
  return {
    length,
    questions,
    preset,
    presetName: config.presets.find((p) => p.key === preset)?.name ?? "",
    types: custom ?? presetTypes,
    concepts,
    minutes: custom ? customMinutes(config, custom, questions) : minutesFor(config, preset, length),
    blocked: blockedReason(subject, tiles, concepts.length, custom),
    purpose: subject.kind === "exam" ? subject.title : subject.kind === "course" ? "Whole course" : undefined,
  };
}

/** The one `POST /sessions` body for resolved settings. */
export function quizBody(
  resolved: ResolvedQuiz,
  config: QuizV2Config,
  pick: { courseId: string | null; entry: string },
): QuizV2GenerateRequest {
  const body = quizRequest(config, {
    courseId: pick.courseId,
    entry: pick.entry,
    concepts: resolved.concepts.map((t) => t.concept_id),
    length: resolved.length,
    preset: resolved.preset,
    purpose: resolved.purpose,
  });
  // `quizRequest` sends a preset's own types; the custom mix sends its pick
  // (an empty list would be read by the planner as every type).
  return { ...body, types: resolved.types };
}

// ── words ───────────────────────────────────────────────────────────────────

/** The subject's chip: "Midterm Exam 1", "Whole course", "3 concepts". */
export function subjectChip(subject: QuizSubject): string {
  if (subject.kind === "exam") return subject.title;
  if (subject.kind === "own") return plural(subject.concepts.length, "concept");
  return "Whole course";
}

/**
 * The line under the hub bar's title: what the quiz is on, then (once the
 * quiz config has been read) how many concepts and about how long. A count is
 * never made up: before the config arrives it names the subject alone.
 */
export function quizSummary(
  settings: QuizSettings,
  ctx: Pick<ToolContext, "exam" | "scopeConceptIds">,
  data: { config: QuizV2Config | null; tiles: QuizV2ConceptTile[] } | null,
): string {
  const subject = subjectChip(settings.subject);
  const config = data?.config;
  if (!config) return subject;
  const resolved = resolveQuiz(settings, ctx, config, data?.tiles ?? []);
  if (resolved.blocked) return subject;
  // A hand pick's name is its count; with the count beside it, it is "Your pick".
  const parts = [settings.subject.kind === "own" ? "Your pick" : subject, plural(resolved.concepts.length, "concept"), `about ${resolved.minutes} min`];
  if (resolved.preset === CUSTOM_PRESET) parts.push("Custom mix");
  return parts.join(" · ");
}

/** "Multiple choice, short answer, explain": a mix's types by the config's
 *  names, the first one capitalised. */
export function mixText(config: QuizV2Config, types: readonly string[]): string {
  const names = config.types.filter((t) => types.includes(t.key)).map((t) => t.name);
  return names.map((n, i) => (i === 0 ? n : n.charAt(0).toLowerCase() + n.slice(1))).join(", ");
}

/** What the quiz is on, after "on": "Midterm Exam 1 · 7 concepts". "Whole
 *  course" sends only its neediest concepts, and says so. */
export function subjectPhrase(subject: QuizSubject, concepts: number): string {
  if (subject.kind === "exam") return `${subject.title} · ${plural(concepts, "concept")}`;
  if (subject.kind === "own") return `your pick · ${plural(concepts, "concept")}`;
  return `the whole course · the ${plural(concepts, "concept")} that need the most work`;
}

/** "Most questions go to": the neediest of what is sent. */
export function topConcepts(concepts: QuizV2ConceptTile[], n = 4): QuizV2ConceptTile[] {
  return byNeed(concepts).slice(0, n);
}

/** A concept's mastery as the list shows it: "55%", or "New" before any. */
export function masteryLabel(tile: QuizV2ConceptTile): string {
  return tile.mastery > 0 ? `${Math.round(tile.mastery * 100)}%` : "New";
}

// ── the dialog's "Studying for" ─────────────────────────────────────────────

export interface SubjectOption {
  key: string;
  subject: QuizSubject;
  label: string;
  sub: string;
}

export const OWN_KEY = "own";
const COURSE_KEY = "course";

export function subjectKey(subject: QuizSubject): string {
  if (subject.kind === "exam") return `exam:${titleKey(subject.title)}`;
  return subject.kind === "own" ? OWN_KEY : COURSE_KEY;
}

/**
 * The exams first (the hub's selected one leading, then each other exam
 * `/setup` names), the whole course, then a hand pick. `/setup` carries exam
 * titles and no dates, so an exam's line counts its concepts.
 */
export function subjectOptions(
  ctx: Pick<ToolContext, "exam" | "scopeConceptIds">,
  tiles: QuizV2ConceptTile[],
  picked: number,
): SubjectOption[] {
  const exams: QuizSubject[] = ctx.exam ? [hubSubject(ctx)] : [];
  for (const title of examsIn(tiles)) {
    if (!exams.some((e) => e.kind === "exam" && sameTitle(e.title, title))) exams.push({ kind: "exam", id: null, title });
  }
  return [
    ...exams.map((subject) => ({
      key: subjectKey(subject),
      subject,
      label: subjectChip(subject),
      sub: plural(subjectTiles(subject, ctx, tiles, 0).length, "concept"),
    })),
    { key: COURSE_KEY, subject: { kind: "course" }, label: "Whole course", sub: "Weakest concepts first" },
    { key: OWN_KEY, subject: { kind: "own", concepts: [] }, label: "My own pick", sub: picked > 0 ? `${picked} picked` : "Choose concepts" },
  ];
}

/** Each style's line: the config's, or which exam "Best for next exam" is
 *  matched to, or what the custom mix asks. */
export function styleSub(preset: QuizV2Preset, examTitle: string | null): string | undefined {
  if (preset.blurb) return preset.blurb;
  if (preset.key === "ai_next_exam" && examTitle) return `Matched to ${examTitle}`;
  if (preset.key === CUSTOM_PRESET) return "Pick the types";
  return undefined;
}
