"use client";
// New session's starts (the pills under ChatHome's message box), as
// Chat.dc.html lists them: the next exam, the weakest concept, what's due,
// then an ungraded question.
import type { GraphNode } from "@/lib/data";
import { coveredConcepts, prepareGoal, useMilestoneConcepts, useMilestones } from "../tutor/milestones";

const INTENT_COPY = {
  prepare: (title: string) => `Prepare for ${title}`,
  learn: (name: string) => `Learn ${lowerFirst(name)}`,
  review: "Review what’s due",
  ask: "Just ask a question",
} as const;

/** "Linked Lists" reads "linked lists" mid-sentence (Chat.dc.html's "Learn
 *  recursion"); an acronym or a "Big-O" keeps its case. */
function lowerFirst(name: string): string {
  return name.split(" ").map((w) => (/^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w)).join(" ");
}

export type IntentId = "prepare" | "concept" | "review" | "ask";
export type Intent = { id: IntentId; title: string };

/** The starts, in the design's order; each only when the Tutor can make it. */
export function intentsFor({ prepare = null, ask = false, startWith, dueCount, dueHref }: {
  /** The course's next exam with concepts linked to it. */
  prepare?: { title: string } | null;
  startWith: { id: string; name: string } | null;
  dueCount: number | null;
  dueHref: string | null;
  /** Offer an ungraded chat. */
  ask?: boolean;
}): Intent[] {
  const out: Intent[] = [];
  if (prepare) out.push({ id: "prepare", title: INTENT_COPY.prepare(prepare.title) });
  if (startWith) out.push({ id: "concept", title: INTENT_COPY.learn(startWith.name) });
  if (dueHref && (dueCount ?? 0) > 0) out.push({ id: "review", title: INTENT_COPY.review });
  if (ask) out.push({ id: "ask", title: INTENT_COPY.ask });
  return out;
}

/** The course's next exam or quiz with concepts linked to it, and the goal its
 *  "Prepare" starts (its concepts not ready yet). */
export function usePrepare(courseId: string | null, nodes: readonly GraphNode[]) {
  const on = !!courseId;
  const { items } = useMilestones(on);
  const conceptsBy = useMilestoneConcepts(courseId, items, on);
  if (!on || !items || !conceptsBy) return null;
  for (const m of items.filter((x) => x.courseId === courseId && x.type !== "Homework")) {
    const concepts = coveredConcepts(conceptsBy.get(m.id) ?? [], nodes);
    const plan = prepareGoal(m, concepts);
    if (plan) return { title: m.title, concepts: concepts.length, plan };
  }
  return null;
}
