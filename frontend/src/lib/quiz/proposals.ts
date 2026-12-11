/**
 * The words and colours the quiz shares with the surfaces around it: a
 * concept's accent, the skill bands as a student reads them, the next concept
 * in a queued run, and why the learner model proposes a concept.
 */

import { levelPhrase } from "@/lib/levels";
import { paletteFor } from "@/lib/data";
import type { EnrolledCourse } from "@/lib/api";
import type { GraphNode } from "@/lib/types";
import { queueOf } from "./machine";
import type { PlanReason, QuizSession, SkillBand } from "./types";

/** Same resolution order as `lib/data.ts::apiToGraphNode`, so the quiz's accent
 *  matches the colour the graph already draws this node with. */
export function colorFor(node: GraphNode, course: EnrolledCourse | null): string {
  return node.course_color
    || node.color
    || course?.color
    || paletteFor(course?.course_id || node.course_id || node.subject);
}

/** The skill bands in a student's words, mid-sentence: the one ladder's
 *  (`lib/levels.ts`), which the quiz results say the same way
 *  (`results/LearningBlock.tsx`). */
export const BAND_WORDS: Record<SkillBand, string> = {
  novice: levelPhrase("novice"),
  develop: levelPhrase("develop"),
  profic: levelPhrase("profic"),
};

/**
 * The concept a queued session moves to next, named.
 *
 * The queue holds ids and the results screen is handed only the concept it just
 * quizzed, so "Next: {concept}" cannot be built from the session alone — this
 * resolves the id against the loaded graph.
 *
 * `null` covers both "the queue is finished" and "the next id isn't in the
 * loaded (scoped) graph, so we can't name it". That is deliberate: it is a LABEL,
 * and a caller must never use it to decide whether the exit exists — that stays
 * `queueOf(scope).length > queueIndex + 1`, which needs no graph. Guessing a name
 * would be worse than an unnamed button.
 */
export function nextConceptInQueue(
  session: QuizSession,
  nodes: GraphNode[],
): { id: string; name: string } | null {
  const id = queueOf(session.scope)[session.queueIndex + 1];
  if (!id) return null;
  const name = nodes.find(n => n.id === id)?.concept_name?.trim();
  return name ? { id, name } : null;
}

/** Why the learner model proposes a concept, in a student's words. */
export function planReasonCopy(reason: PlanReason): string {
  switch (reason) {
    case "due":
      return "Due for review — bring it back before it fades.";
    case "misconception":
      // Never "this round checks it": a round targets the misconception only
      // in a multiple-choice or
      // mixed format, and only if a tagged distractor survives (#866 K43).
      return "You've mixed this one up before — worth practicing again.";
    default:
      return "Ready to learn — everything it builds on is solid.";
  }
}

/** Why the learner model proposes a concept, in a row's few words (the
 *  Dashboard's Today plan). */
export function planReasonShort(reason: PlanReason): string {
  switch (reason) {
    case "due":
      return "due for review";
    case "misconception":
      return "mixed up before";
    default:
      return "ready to learn";
  }
}
