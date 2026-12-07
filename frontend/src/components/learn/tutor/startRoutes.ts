// Where a start from outside the Tutor goes (docs/design/tutor-plans-hierarchy.md
// "Where each start goes"). A link from another surface lands here once:
//   - Send to tutor (`note`): a chat, the note's title its first message;
//   - a concept's Learn (the map, the Dashboard's Learn next, a quiz's
//     concept; `concept`): New plan, that concept picked as "My own pick";
//   - the calendar's Prepare (`milestone`, read by deepLink.ts's
//     useMilestoneLink): New plan, that exam picked;
//   - a bare topic (`topic` alone): a plan-less session on it, as before.
import type { DeepLink } from "../deepLink";
import type { PlanPick } from "../plans/newPlan/model";

export type LinkStart =
  | { to: "chat"; text: string; noteId: string }
  | { to: "plan"; pick: PlanPick }
  | { to: "session"; topic: string };

/** What the link starts, or null when it starts nothing (a resume, a course alone). */
export function linkStart(link: Pick<DeepLink, "note" | "topic" | "concept">): LinkStart | null {
  if (link.note && link.topic) return { to: "chat", text: link.topic, noteId: link.note };
  const concept = link.concept.split(",").map((id) => id.trim()).find(Boolean);
  if (concept) return { to: "plan", pick: { concept } };
  if (link.topic) return { to: "session", topic: link.topic };
  return null;
}

