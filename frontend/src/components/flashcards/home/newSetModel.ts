/**
 * The New flashcard set dialog's rules (NewSetModal.tsx), as pure functions:
 * what a set can be for, the concepts that suggests, the name a set gets when
 * the student types none, and the words on the dialog.
 *
 * The dialog is the New study guide dialog's twin (studyGuide/home): "Studying
 * for" picks the exam or the whole course and that suggests the concepts, as
 * there it suggests the materials; the student then ticks or unticks.
 */
import { SET_CONCEPTS_MAX, SET_NAME_MAX, type FlashcardSet } from "@/lib/flashcardSetsApi";
import type { ScopeOption } from "@/lib/studyGuide/types";
import type { AssessmentConcepts } from "@/lib/topicChecklistApi";
import { conceptIdsForExam, daysTo, type Concept } from "../../study/studyModel";
import { nextExam } from "./decksModel";
import {
  normName,
  plural,
  uniqueNames,
  type Draft,
  type ExamRef,
  type MapColumn,
  type MapItem,
  type SaveState,
} from "./flashcardsModel";
import { reviewMinutes } from "./listModel";

// ── what it is for ───────────────────────────────────────────────────────────

/** The tiles of "Studying for": the exams still ahead (and the one the set is
 *  already for, when it has passed), then the whole course. */
export function setScopes(input: { exams: ExamRef[]; today: Date; examId: string | null; courseLabel: string }): ScopeOption[] {
  const { exams, today, examId, courseLabel } = input;
  const offered = exams.filter(exam => daysTo(exam.iso, today) >= 0 || exam.id === examId);
  return [
    ...offered.map((exam): ScopeOption => ({ kind: "exam", id: exam.id, title: exam.title, due_date: exam.iso, suggested_material_ids: [] })),
    { kind: "course", id: null, title: courseLabel ? `All of ${courseLabel}` : "The whole course", due_date: null, suggested_material_ids: [] },
  ];
}

/** The scope a draft is on: its exam, else the whole course. */
export const scopeOf = (scopes: ScopeOption[], examId: string | null): ScopeOption | undefined =>
  scopes.find(scope => scope.id === examId) ?? scopes.find(scope => scope.kind === "course");

/** Least ready first (Array.sort is stable: ties keep the course's order). */
const byNeed = (a: Concept, b: Concept) => Number(a.st === "mastered") - Number(b.st === "mastered") || a.m - b.m;

/** The concepts a scope suggests: the ones the exam covers, or the whole
 *  course's (also for an exam nothing is linked to yet). No more than one set
 *  may hold, the least ready kept. In the course's order. */
export function suggestedNames(input: { concepts: Concept[]; links: AssessmentConcepts; examId: string | null }): string[] {
  const { concepts, links, examId } = input;
  const covered = conceptIdsForExam(links, examId);
  const scoped = concepts.filter(concept => covered.has(concept.id));
  const pool = scoped.length ? scoped : concepts;
  if (pool.length <= SET_CONCEPTS_MAX) return uniqueNames(pool.map(concept => concept.name));
  const kept = new Set([...pool].sort(byNeed).slice(0, SET_CONCEPTS_MAX).map(concept => concept.id));
  return uniqueNames(pool.filter(concept => kept.has(concept.id)).map(concept => concept.name));
}

/** What a new set opens on: the next exam and its concepts, else the course. */
export function firstScope(input: { exams: ExamRef[]; links: AssessmentConcepts; concepts: Concept[]; today: Date }): { names: string[]; examId: string | null } {
  const examId = nextExam(input.exams, input.today)?.id ?? null;
  return { examId, names: suggestedNames({ concepts: input.concepts, links: input.links, examId }) };
}

// ── its name ─────────────────────────────────────────────────────────────────

/** `base`, or `base (2)`, `base (3)`… when a set is already called that. */
export function freeName(base: string, sets: Pick<FlashcardSet, "name">[]): string {
  const taken = new Set(sets.map(set => normName(set.name)));
  if (!taken.has(normName(base))) return base;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const name = `${base.slice(0, SET_NAME_MAX - suffix.length)}${suffix}`;
    if (!taken.has(normName(name))) return name;
  }
}

/**
 * The name a set gets when the field is left empty (shown in it as its
 * placeholder): a loaded set's own, else its one concept, its exam, or the
 * course's.
 */
export function defaultName(input: { draft: Pick<Draft, "setId" | "selected" | "examId">; sets: FlashcardSet[]; exams: ExamRef[]; courseLabel: string }): string {
  const { draft, sets, exams, courseLabel } = input;
  const loaded = sets.find(set => set.id === draft.setId);
  if (loaded) return loaded.name;
  const exam = exams.find(e => e.id === draft.examId);
  const base = draft.selected.length === 1
    ? draft.selected[0]
    : exam?.title ?? (courseLabel ? `${courseLabel} flashcards` : "My flashcards");
  return freeName(base.slice(0, SET_NAME_MAX), sets);
}

/** The set the student already has for this exam, unless it is the open one. */
export const setForExam = (sets: FlashcardSet[], draft: Pick<Draft, "examId" | "setId">): FlashcardSet | null =>
  (draft.examId && !draft.setId ? sets.find(set => set.exam_id === draft.examId) ?? null : null);

// ── what it holds ────────────────────────────────────────────────────────────

/** The ticked concepts as the map holds them, in the map's order. */
export function tickedItems(columns: MapColumn[], selected: string[]): MapItem[] {
  const keys = new Set(selected.map(normName));
  return columns.flatMap(col => col.items).filter(item => keys.has(normName(item.name)));
}

/** The concepts the find field keeps, in their units; a unit with none is out. */
export function findConcepts(columns: MapColumn[], query: string): MapColumn[] {
  const q = normName(query);
  if (!q) return columns;
  return columns
    .map(col => ({ ...col, items: col.items.filter(item => normName(item.name).includes(q)) }))
    .filter(col => col.items.length > 0);
}

/** What one concept brings: its cards, or the ones written for it. */
export function bringsText(item: Pick<MapItem, "cards" | "due">, draft: Pick<Draft, "onlyDue" | "perConcept">): string {
  if (draft.onlyDue) return item.due ? `${item.due} due` : "None due";
  return item.cards ? plural(item.cards, "card") : `${draft.perConcept} new cards`;
}

/** The set's cards once it is made (today's, and the ones Make writes), and
 *  about how long they take. */
export function plannedCards(summary: { cards: number; missing: string[] }, draft: Pick<Draft, "onlyDue" | "perConcept">) {
  const fresh = draft.onlyDue ? 0 : summary.missing.length * draft.perConcept;
  const total = summary.cards + fresh;
  return { fresh, total, minutes: total ? reviewMinutes(total) : 0 };
}

/** The line under "New cards per concept". */
export function perConceptNote(missing: number, onlyDue: boolean): string {
  if (onlyDue) return "None are written while only due cards are reviewed";
  if (!missing) return "Every ticked concept has cards already";
  return `For the ${plural(missing, "concept")} with no cards yet`;
}

// ── its buttons ──────────────────────────────────────────────────────────────

/** What the two buttons do: the first keeps the set for later, the second
 *  keeps it (when it is new or was changed) and opens the review. */
export function dialogActions(input: { editing: boolean; save: SaveState; missing: number; onlyDue: boolean }) {
  const { editing, save, missing, onlyDue } = input;
  if (editing) return { keep: "Save changes", go: save.enabled ? "Save and practice" : "Practice" };
  return { keep: "Save for later", go: missing && !onlyDue ? "Make flashcards" : "Save and practice" };
}
