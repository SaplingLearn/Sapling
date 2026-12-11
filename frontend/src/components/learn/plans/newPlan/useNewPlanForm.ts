"use client";
// New plan's state: what the student chose (pre-filled from the options), and
// what follows from it: the target, the picked concepts, the prerequisites the
// plan adds (less those the student dropped), the draft and the "Your plan"
// preview it asks for.
import { useCallback, useMemo, useState } from "react";
import type { GraphEdge, GraphNode } from "@/lib/data";
import type { PlanOptions } from "@/lib/plans/types";
import { usePlanPreview } from "@/lib/plans/usePlans";
import { draftOf, dueByToday, initialForm, moveSessionDay, pickConcepts, pickMax, scopeIds, toggleConcept, type PlanForm, type PlanPick } from "./model";

export function useNewPlanForm({ userId, courseId, options, nodes, edges, categories, today, pick = null }: {
  userId: string;
  courseId: string;
  options: PlanOptions;
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  categories: Map<string, string>;
  today: Date;
  /** What a start elsewhere asked to have picked (an exam, a concept). */
  pick?: PlanPick | null;
}) {
  const [chosen, setForm] = useState<PlanForm>(() => initialForm(options, pick));
  /** The session day the student picked up to move ("tap a day"). */
  const [held, setHeld] = useState<string | null>(null);
  const patch = useCallback((p: Partial<PlanForm>) => setForm((f) => ({ ...f, ...p })), []);

  const concepts = useMemo(() => pickConcepts(nodes, edges, courseId, categories, today), [nodes, edges, courseId, categories, today]);
  const target = options.targets[chosen.targetIndex] ?? options.targets[0];
  // A target due today leaves only today: one session, whatever count was
  // chosen (the backend plans it so too); the chosen count comes back with
  // another target.
  const dueToday = !!target && dueByToday(target, today);
  const form = useMemo(() => (dueToday ? { ...chosen, count: 1, dates: [], practice: false } : chosen), [chosen, dueToday]);
  // In the order chosen: the target's own (its syllabus order), then each
  // added one. The backend puts the plan in learning order.
  const picked = useMemo(() => {
    const known = new Set(concepts.map((c) => c.id));
    return (form.picked ?? (target ? scopeIds(target, concepts, pickMax(target, options)) : [])).filter((id) => known.has(id));
  }, [form.picked, target, concepts, options]);

  // The preview never needs the note: typing one must not ask for a new plan.
  const previewDraft = useMemo(() => (target ? draftOf(courseId, target, form, picked, options, "") : null), [courseId, target, form, picked, options]);
  const preview = usePlanPreview(userId, previewDraft);
  // What the plan adds for the picked ones; a dropped one leaves at once, before the next preview.
  const prerequisites = preview.data?.prerequisite_ids;
  const needed = useMemo(
    () => (prerequisites ?? []).filter((id) => !form.excluded.includes(id)),
    [prerequisites, form.excluded],
  );

  const actions = useMemo(() => ({
    pickTarget: (targetIndex: number) => { setHeld(null); patch({ targetIndex, picked: null, excluded: [], dates: [] }); },
    toggleConcept: (id: string) => setForm((f) => ({ ...f, ...toggleConcept(f, picked, picked.includes(id) || needed.includes(id), id) })),
    selectAll: () => patch({ picked: concepts.map((c) => c.id), excluded: [] }),
    clearAll: () => patch({ picked: [], excluded: [] }),
    setCount: (count: number) => { setHeld(null); patch({ count, dates: [] }); },
    /** A session day picks it up (or puts it down); another day takes the held session, else the nearest. */
    tapDay: (day: string, shown: readonly string[]) => {
      if (shown.includes(day)) { setHeld((h) => (h === day ? null : day)); return; }
      setHeld(null);
      patch({ dates: moveSessionDay(shown, day, held) });
    },
    setCheckIn: (checkIn: boolean) => patch({ checkIn }),
    setPractice: (practice: boolean) => patch({ practice }),
    setNote: (note: string) => patch({ note: note.slice(0, options.note_max) }),
  }), [patch, picked, needed, concepts, held, options.note_max]);

  /** The most concepts this target's plan holds (the backend's bound). */
  const max = target ? pickMax(target, options) : 0;
  return { form, held, target, concepts, picked, needed, max, preview, actions, draft: () => (target ? draftOf(courseId, target, form, picked, options) : null) };
}

export type NewPlanState = ReturnType<typeof useNewPlanForm>;
