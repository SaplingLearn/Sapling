/**
 * The New study guide dialog's rules, as pure functions: the defaults, which
 * materials a scope pre-selects, the selection cap, and the request the
 * choices become.
 */
import type {
  Depth,
  Goal,
  GuideRequest,
  MaterialOption,
  ScopeOption,
} from "@/lib/studyGuide/types";

import { dueDateText } from "../shared/dates";
import { DEPTH_LABEL, GOAL_LABEL } from "../shared/labels";

/** The most materials one guide is written from (the request's own limit). */
export const MAX_MATERIALS = 30;

export const DEFAULT_GOAL: Goal = "exam_prep";
export const DEFAULT_DEPTH: Depth = "standard";

export const GOAL_OPTIONS: { value: Goal; label: string }[] = (
  ["practice", "review", "exam_prep"] as const
).map(value => ({ value, label: GOAL_LABEL[value] }));

export const DEPTH_OPTIONS: { value: Depth; label: string }[] = (
  ["cram", "standard", "deep"] as const
).map(value => ({ value, label: DEPTH_LABEL[value] }));

/** A scope as one string: "course", or "exam:<id>" / "assignment:<id>". */
export const scopeKey = (scope: Pick<ScopeOption, "kind" | "id">): string =>
  scope.id ? `${scope.kind}:${scope.id}` : scope.kind;

export const findScope = (scopes: ScopeOption[], key: string): ScopeOption | null =>
  scopes.find(scope => scopeKey(scope) === key) ?? null;

const KIND_LABEL: Record<ScopeOption["kind"], string> = {
  course: "Everything so far",
  exam: "Exam",
  assignment: "Assignment",
};

/** The line under a scope's title: what it is, and its date ("Exam · Thu, Jul 9").
 *  A date, never a countdown and never "due" (the owner's Study copy rule). */
export function scopeNote(scope: ScopeOption): string {
  const day = scope.kind === "course" ? "" : dueDateText(scope.due_date);
  return day ? `${KIND_LABEL[scope.kind]} · ${day}` : KIND_LABEL[scope.kind];
}

/** What the guide is for, in a sentence: "Midterm 2", "the whole course". */
export const scopeName = (scope: ScopeOption | null): string =>
  !scope || scope.kind === "course" ? "the whole course" : scope.title;

/**
 * The scope a target asks for among the class's scopes. An exam or assignment
 * the class does not list (gone, or only on the calendar) is the whole course,
 * which the dialog then shows as chosen.
 */
export function targetScope(scopes: ScopeOption[], assignmentId: string | null | undefined): ScopeOption | null {
  if (assignmentId === undefined) return scopes[0] ?? null;
  const course = scopes.find(scope => scope.kind === "course") ?? null;
  if (assignmentId === null) return course;
  return scopes.find(scope => scope.id === assignmentId) ?? course;
}

/** Past the cap, the newest. A class lists its materials oldest first, so
 *  they are the last ids of a list in that order. */
const capped = (ids: string[]): string[] => ids.slice(-MAX_MATERIALS);

/** The scope's suggested materials that the class still has, up to the cap. */
export function suggestedIds(scope: ScopeOption | null, materials: MaterialOption[]): string[] {
  const suggested = new Set(scope?.suggested_material_ids ?? []);
  return capped(materials.filter(material => suggested.has(material.id)).map(material => material.id));
}

/** Every material, up to the cap. */
export const allIds = (materials: MaterialOption[]): string[] =>
  capped(materials.map(material => material.id));

export const atCap = (selected: string[]): boolean => selected.length >= MAX_MATERIALS;

/** One tile pressed. At the cap a tile can still be turned off, not on. */
export function toggleId(selected: string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter(other => other !== id);
  return atCap(selected) ? selected : [...selected, id];
}

/** The selection plus the materials that were not there before (an upload). */
export function withNewMaterials(selected: string[], before: MaterialOption[], after: MaterialOption[]): string[] {
  const known = new Set(before.map(material => material.id));
  const kept = selected.filter(id => after.some(material => material.id === id));
  const added = after.filter(material => !known.has(material.id) && !kept.includes(material.id));
  return capped(inListOrder([...kept, ...added.map(material => material.id)], after));
}

/** The picked ids in the order the class lists its materials. */
export const inListOrder = (selected: string[], materials: MaterialOption[]): string[] =>
  materials.filter(material => selected.includes(material.id)).map(material => material.id);

/**
 * How the materials were chosen, as a choice that outlives the class's list:
 * the scope's suggested ones, all of them, or these ids for this scope (a
 * `scopeKey`). The Study hub keeps the last one with the guide's settings.
 */
export type MaterialPick =
  | { mode: "suggested" }
  | { mode: "all" }
  | { mode: "custom"; scope: string; ids: string[] };

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** The ids a pick selects among the class's materials. A hand pick made for
 *  another scope, or whose materials are all gone, is the scope's suggestion. */
export function pickedIds(pick: MaterialPick | null | undefined, scope: ScopeOption | null, materials: MaterialOption[]): string[] {
  if (pick?.mode === "all") return allIds(materials);
  if (pick?.mode === "custom" && pick.scope === scopeKey(scope ?? { kind: "course", id: null })) {
    const kept = capped(inListOrder(pick.ids, materials));
    if (kept.length) return kept;
  }
  return suggestedIds(scope, materials);
}

/** A selection as the pick it is: suggested first, then all, else by hand. */
export function pickOf(selected: string[], scope: ScopeOption | null, materials: MaterialOption[]): MaterialPick {
  const ids = inListOrder(selected, materials);
  if (sameIds(ids, suggestedIds(scope, materials))) return { mode: "suggested" };
  if (sameIds(ids, allIds(materials))) return { mode: "all" };
  return { mode: "custom", scope: scopeKey(scope ?? { kind: "course", id: null }), ids };
}

export interface GuideForm {
  courseId: string;
  /** The active term's label, "" when no term is picked. */
  semester: string;
  scope: ScopeOption | null;
  goal: Goal;
  depth: Depth;
  /** In the class's own order (`inListOrder`), so one choice is one request. */
  materialIds: string[];
  useHistory: boolean;
}

/** A guide needs a class and at least one material. */
export const canGenerate = (form: GuideForm): boolean =>
  !!form.courseId && form.materialIds.length > 0;

/** The choices as the request the plan and create calls take. */
export function buildRequest(form: GuideForm): GuideRequest {
  return {
    course_id: form.courseId,
    semester: form.semester || null,
    scope_kind: form.scope?.kind ?? "course",
    scope_id: form.scope?.id ?? null,
    goal: form.goal,
    depth: form.depth,
    material_ids: form.materialIds,
    use_history: form.useHistory,
  };
}
