"use client";
// The starts under the Tutor home's message box (the pills): the course's next
// exam and its weakest concept, each opening New plan with it picked
// (docs/design/tutor-plans-hierarchy.md "Where each start goes"). The box
// itself is the chat; nothing here is "due".
import type { GraphNode } from "@/lib/data";
import { coveredConcepts, useMilestoneConcepts, useMilestones } from "../tutor/milestones";

const INTENT_COPY = {
  prepare: (title: string) => `Prepare for ${title}`,
  learn: (name: string) => `Learn ${lowerFirst(name)}`,
} as const;

/** "Linked Lists" reads "linked lists" mid-sentence (Chat.dc.html's "Learn
 *  recursion"); an acronym or a "Big-O" keeps its case. */
function lowerFirst(name: string): string {
  return name.split(" ").map((w) => (/^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w)).join(" ");
}

export type IntentId = "prepare" | "concept";
export type Intent = { id: IntentId; title: string };

/** The starts, in the design's order; each only when the Tutor can make it. */
export function intentsFor({ prepare = null, startWith }: {
  /** The course's next exam with concepts linked to it. */
  prepare?: { title: string } | null;
  startWith: { id: string; name: string } | null;
}): Intent[] {
  const out: Intent[] = [];
  if (prepare) out.push({ id: "prepare", title: INTENT_COPY.prepare(prepare.title) });
  if (startWith) out.push({ id: "concept", title: INTENT_COPY.learn(startWith.name) });
  return out;
}

/** The course's next exam or quiz with concepts linked to it, some not ready
 *  yet: its id (New plan's target) and title. */
export function usePrepare(courseId: string | null, nodes: readonly GraphNode[]): { id: string; title: string } | null {
  const on = !!courseId;
  const { items } = useMilestones(on);
  const conceptsBy = useMilestoneConcepts(courseId, items, on);
  if (!on || !items || !conceptsBy) return null;
  for (const m of items.filter((x) => x.courseId === courseId && x.type !== "Homework")) {
    const concepts = coveredConcepts(conceptsBy.get(m.id) ?? [], nodes);
    if (concepts.some((c) => !c.ready)) return { id: m.id, title: m.title };
  }
  return null;
}
