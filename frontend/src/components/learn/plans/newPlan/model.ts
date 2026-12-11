// New plan (board 9): the pure rules behind the form and the "Your plan" card.
// Nothing here renders or fetches, so each rule is testable on its own.
//
// Concepts are the Study roadmap's (study/studyModel.ts `conceptsForCourse`,
// grouped by `hubModel.roadmapColumns`), but a concept's level is the plan
// screens' one measure: the graph's belief through `skillByIdOf` and
// `levelFor`, so a tile, the readiness key and the session dots agree.
import { roadmapColumns, roadmapRank, type RoadmapColumn } from "@/components/study/hubModel";
import { conceptsForCourse, roadmapGroups, type Concept } from "@/components/study/studyModel";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { LEVEL_WORDS, levelFor, type SkillLevel } from "@/lib/levels";
import type { PlanDraft, PlanOptions, PlanSession, PlanTarget } from "@/lib/plans/types";
import { fmtPlanDay, isPlanToday, planDayOf, skillByIdOf } from "@/lib/plans/usePlans";
import { LEVEL_STATUS } from "../parts/levels";

/** A concept on the picker: the roadmap's concept, coloured by its level. */
export type PickConcept = Concept & { level: SkillLevel; score: number | null };

/** The course's concepts, in the roadmap's order, each with its level. */
export function pickConcepts(
  nodes: readonly GraphNode[], edges: readonly GraphEdge[], courseId: string, categories: Map<string, string>, today: Date,
): PickConcept[] {
  const own = nodes.filter((n) => n.course_id === courseId && !n.is_subject_root);
  const skill = skillByIdOf(own);
  // conceptsForCourse reads the API's node shape (`concept_name`).
  const raw = own.map((n) => ({ ...n, concept_name: n.name }));
  return conceptsForCourse(raw, [...edges], courseId, today, categories).map((c) => {
    const score = skill.get(c.id) ?? null;
    const level = levelFor(score);
    return { ...c, st: LEVEL_STATUS[level], m: score == null ? 0 : Math.round(score * 100), ladder: true, level, score };
  });
}

/** The picker's columns: the roadmap's, never folded. With `visible` (the
 *  concept cap's, `pickOrder`), only those tiles; a column's head still
 *  counts all of its concepts. */
export function pickColumns(concepts: PickConcept[], courseId: string, visible?: ReadonlySet<string> | null): RoadmapColumn[] {
  const open = Object.fromEntries(roadmapGroups(concepts).map((label) => [courseId + label, true]));
  return roadmapColumns(concepts, { sel: null, rec: null, hot: null, lvl: null }, courseId, open, visible);
}

/** The order the picker's concept cap (lib/conceptCap.ts) reads: the Study
 *  roadmap's (`roadmapRank`), so both show the same first concepts. */
export const pickOrder = (concepts: readonly PickConcept[]): PickConcept[] => roadmapRank(concepts);

/** The level words a tile shows: "Proficient · 86%", "Not started". */
export const levelLine = (c: Pick<PickConcept, "level" | "m">): string =>
  (c.level === "not_started" ? LEVEL_WORDS.not_started : `${LEVEL_WORDS[c.level]} · ${c.m}%`);

/** Whether a target names concepts of this course (an exam the syllabus links). */
const linkedIds = (target: PlanTarget, ids: ReadonlySet<string>) => target.concept_ids.filter((id) => ids.has(id));

/** A target's own concepts: the whole course for "Whole course"; an exam or
 *  assignment's linked ones (none while nothing links any: the student picks
 *  them, `unlinkedNote`); none for "My own pick". */
function ownIds(target: PlanTarget, concepts: readonly { id: string }[]): string[] {
  if (target.kind === "custom") return [];
  if (target.kind === "course") return concepts.map((c) => c.id);
  return linkedIds(target, new Set(concepts.map((c) => c.id)));
}

/** The concepts a target picks, at most `max` (a plan's bound): its own
 *  (`ownIds`), and when those are more than a plan holds, the first `max` in
 *  course order the student is not yet Proficient in, then Proficient ones
 *  if room is left, kept in course order (`capNote` says so). */
export function scopeIds(target: PlanTarget, concepts: readonly { id: string; level?: SkillLevel }[], max = Infinity): string[] {
  const own = ownIds(target, concepts);
  if (own.length <= max) return own;
  const level = new Map(concepts.map((c) => [c.id, c.level]));
  const weakFirst = [...own.filter((id) => level.get(id) !== "profic"), ...own.filter((id) => level.get(id) === "profic")];
  const kept = new Set(weakFirst.slice(0, Math.max(0, max)));
  return own.filter((id) => kept.has(id));
}

/** What the Concepts step says when the target covers more concepts than a
 *  plan holds, so `scopeIds` started it with fewer; null otherwise. */
export function capNote(target: PlanTarget, concepts: readonly { id: string }[], max: number, code = ""): string | null {
  const n = ownIds(target, concepts).length;
  if (n <= max) return null;
  const who = target.kind === "course" ? `${code || "This course"} has` : `${target.title} covers`;
  return `${who} ${n} concepts. A plan holds up to ${max}, so this one starts with the ${max} you're least ready on. Swap any, or make another plan for the rest.`;
}

/** What the Concepts step says while more are picked than a plan holds; null otherwise. */
export function overNote(picked: number, max: number): string | null {
  if (picked <= max) return null;
  const drop = picked - max;
  return `A plan holds up to ${max} concepts. Drop ${drop} ${drop === 1 ? "concept" : "concepts"} to make it.`;
}

/** What the Concepts step says for an exam or assignment the syllabus links
 *  none of the course's concepts to; null otherwise (and while the course has
 *  no concepts, which the step says on its own). */
export function unlinkedNote(target: PlanTarget, concepts: readonly { id: string }[]): string | null {
  if ((target.kind !== "exam" && target.kind !== "assignment") || concepts.length === 0) return null;
  if (linkedIds(target, new Set(concepts.map((c) => c.id))).length > 0) return null;
  return `Your syllabus doesn't list topics for ${target.title} yet. Pick the concepts it covers.`;
}

/** Whether the target is due today (the student's day) or has passed: only
 *  today is left, so the plan is one session, today (the backend makes it so
 *  whatever count it is sent: docs/design/tutor-plans-backend.md). */
export function dueByToday(target: Pick<PlanTarget, "date">, today: Date): boolean {
  return !!target.date && target.date.slice(0, 10) <= isoDay(today);
}

/** What the Sessions step says in place of its count and days for a target
 *  due by today; null for any other. */
export function oneSessionNote(target: PlanTarget, today: Date): string | null {
  return dueByToday(target, today) ? `${target.title} is due today, so this plan is one session, today.` : null;
}

// ── targets ───────────────────────────────────────────────────────────────

const KIND_WORD: Record<PlanTarget["kind"], string> = { exam: "Exam", assignment: "Assignment", course: "Whole course", custom: "My own pick" };

/** A target card's second line: "Exam · Thu Dec 10", "Everything, in order". */
export function targetSub(target: PlanTarget): string {
  if (target.kind === "course") return "Everything, in order";
  if (target.kind === "custom") return "Choose the concepts";
  return target.date ? `${KIND_WORD[target.kind]} · ${fmtPlanDay(target.date, null)}` : KIND_WORD[target.kind];
}

/** The tag on the pre-selected card: "Next exam", "Next assignment"; none otherwise. */
export const defaultTag = (target: PlanTarget): string | null =>
  (target.kind === "exam" || target.kind === "assignment" ? `Next ${target.kind}` : null);

/** A target's test id: `new-plan-target-exam-exam-mid1`, `new-plan-target-course`. */
export const targetTestId = (target: PlanTarget) => `new-plan-target-${target.kind}${target.ref_id ? `-${target.ref_id}` : ""}`;

// ── the form ──────────────────────────────────────────────────────────────

/** What the student has chosen. `picked` null: the target's own concepts.
 *  `excluded`: concepts the student dropped, which the plan never adds back
 *  as what a picked one builds on. */
export type PlanForm = {
  targetIndex: number;
  picked: string[] | null;
  excluded: string[];
  count: number;
  /** Days the student moved sessions to; empty: the backend spreads them. */
  dates: string[];
  checkIn: boolean;
  practice: boolean;
  note: string;
};

/** The draft's bounds, as the options carry them (the backend's `PlanDraft`). */
export type PlanLimits = Pick<PlanOptions, "concepts_max" | "custom_concepts_max" | "note_max">;

/** The most concepts a plan for `target` may pick: "My own pick" has its own cap. */
export const pickMax = (target: Pick<PlanTarget, "kind">, limits: PlanLimits): number =>
  (target.kind === "custom" ? limits.custom_concepts_max : limits.concepts_max);

/** What New plan opens with picked, when a start elsewhere asked for it
 *  (docs/design/tutor-plans-hierarchy.md "Where each start goes"): an exam or
 *  assignment (`target`: its id, the target's `ref_id`), or one concept, as
 *  "My own pick" with that concept selected. */
export type PlanPick = { target: string } | { concept: string };

/** Everything pre-filled from the options (and `pick`), before the student touches a thing. */
export function initialForm(options: PlanOptions, pick: PlanPick | null = null): PlanForm {
  const d = options.defaults;
  const last = Math.max(0, options.targets.length - 1);
  const form: PlanForm = {
    targetIndex: Math.min(Math.max(0, options.default_index), last),
    picked: null, excluded: [], count: d.session_count, dates: [],
    checkIn: d.check_in, practice: d.practice_exam, note: "",
  };
  if (!pick) return form;
  const at = "target" in pick
    ? options.targets.findIndex((t) => !!t.ref_id && t.ref_id === pick.target)
    : options.targets.findIndex((t) => t.kind === "custom");
  if (at >= 0) form.targetIndex = at;
  if ("concept" in pick) form.picked = [pick.concept];
  return form;
}

/** The draft the form makes; null when there is nothing to plan (nothing
 *  picked) or more is picked than a plan holds (`pickMax`). The dropped
 *  prerequisites it names are the latest `concepts_max`. */
export function draftOf(
  courseId: string, target: PlanTarget, form: PlanForm, picked: readonly string[], limits: PlanLimits, note = form.note,
): PlanDraft | null {
  if (picked.length === 0 || picked.length > pickMax(target, limits)) return null;
  return {
    course_id: courseId, target: { kind: target.kind, ref_id: target.ref_id }, concept_ids: [...picked],
    excluded_ids: form.excluded.filter((id) => !picked.includes(id)).slice(-limits.concepts_max),
    session_count: form.count, dates: form.dates.length === form.count ? [...form.dates] : [],
    check_in: form.checkIn, practice_exam: form.practice, note: note.trim().slice(0, limits.note_max),
  };
}

/** A tile's click. A selected concept (picked, or a prerequisite the plan
 *  added) is dropped and excluded, so the plan does not add it back as what a
 *  picked one builds on; any other, a dropped one included, is picked. */
export function toggleConcept(form: Pick<PlanForm, "excluded">, picked: readonly string[], selected: boolean, id: string): Pick<PlanForm, "picked" | "excluded"> {
  if (selected) return { picked: picked.filter((x) => x !== id), excluded: [...form.excluded.filter((x) => x !== id), id] };
  return { picked: [...picked, id], excluded: form.excluded.filter((x) => x !== id) };
}

// ── days ──────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;
/** The strip's span when the target has no day. */
export const OPEN_SPAN = 10;
/** The longest strip to a target's day; a target past it is left off
 *  (the strip still runs to the last session). */
export const MAX_SPAN = 21;

/** A local calendar day as an ISO date. */
export function isoDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayGap = (a: string, b: string) => Math.round(((planDayOf(b)?.getTime() ?? 0) - (planDayOf(a)?.getTime() ?? 0)) / DAY_MS);

/** The week strip: today to the target's day (or OPEN_SPAN days), and on to
 *  the last of `sessionDays` when the plan puts one later (the backend spreads
 *  sessions to the target's day, every other day without one); `free` are the
 *  days a session may go on (every one but the target's). */
export function stripDays(today: Date, targetDate: string | null, sessionDays: readonly string[] = []): { days: string[]; free: string[]; examDay: string | null } {
  const start = isoDay(today);
  const gap = targetDate ? dayGap(start, targetDate) : -1;
  const base = gap >= 0 ? Math.min(gap + 1, MAX_SPAN) : OPEN_SPAN;
  const span = sessionDays.reduce((most, d) => Math.max(most, dayGap(start, d) + 1), base);
  const days = Array.from({ length: span }, (_, i) => isoDay(addDays(today, i)));
  const examDay = gap >= 0 && gap < span ? days[gap] : null;
  return { days, free: days.filter((d) => d !== examDay), examDay };
}

/** The session days the strip shows: the student's, else the preview's when
 *  it is for this many sessions, else none (the plan's days are the
 *  backend's: the strip never guesses them). */
export function shownDays(form: Pick<PlanForm, "dates" | "count">, previewDates: readonly string[]): string[] {
  if (form.dates.length === form.count) return [...form.dates];
  return previewDates.length === form.count ? [...previewDates] : [];
}

/** Moves a session to `day`: the held one, else the nearest (the earlier on a tie). */
export function moveSessionDay(shown: readonly string[], day: string, held: string | null): string[] {
  if (shown.includes(day) || shown.length === 0) return [...shown];
  const from = held && shown.includes(held)
    ? held
    : shown.reduce((best, d) => (Math.abs(dayGap(d, day)) < Math.abs(dayGap(best, day)) ? d : best));
  return shown.map((d) => (d === from ? day : d)).sort();
}

// ── "Your plan" ───────────────────────────────────────────────────────────

/** A session row's small line: "Today · check-in first", "Session 4 · practice exam". */
export function sessionHead(s: Pick<PlanSession, "index" | "date" | "check_in" | "kind">, today: Date): string {
  const lead = s.date && isPlanToday(s.date, today) ? "Today" : `Session ${s.index}`;
  const tail = s.check_in ? "check-in first" : s.kind === "practice_exam" ? "practice exam" : "";
  return [lead, tail].filter(Boolean).join(" · ");
}

/** What a session covers: "Recursion, The call stack", "Trees, then mixed questions". */
export function sessionTopic(s: Pick<PlanSession, "kind" | "concept_ids">, nameOf: (id: string) => string): string {
  const names = s.concept_ids.map(nameOf).filter(Boolean).join(", ");
  if (s.kind !== "practice_exam") return names;
  return names ? `${names}, then mixed questions` : "Mixed questions";
}
