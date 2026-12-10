// What the Tutor shows about the session on screen, from the loop's own
// data (moved out of LoopLearn.tsx unchanged): the plan the panel lists, the
// current concept, the title, and the home's first focus.
import type { EnrolledCourse, LoopPanelConcept, LoopPhase, LoopPlanConcept } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import { sessionTitle, type TutorSessionRow } from "./sessions";

/** An approved plan as the server reports it: its concepts and the cursor. */
export type ApprovedPlan = { concepts: LoopPanelConcept[]; cursor: number };

/** The plan the panel lists: while planning, the proposal on screen; once a
 *  plan is approved, that plan as the server last reported it (a feedback turn's
 *  band repair can add a concept to it, #866 K08), else the proposal. */
export function panelPlanOf(phase: LoopPhase, plan: LoopPlanConcept[] | null, approved: { concepts: LoopPanelConcept[] } | null): LoopPanelConcept[] | null {
  return phase === "plan" ? plan ?? approved?.concepts ?? null : approved?.concepts ?? plan ?? null;
}

/** The concept the session is on (#866 K08): the approved plan's cursor, which
 *  the server moves (null once the plan is done); with no plan approved, the
 *  concept the last turn named. */
export function currentConcept(approved: ApprovedPlan | null, focus: string | null): string | null {
  return approved ? cursorNode(approved) : focus;
}

/** Where a graded check left the plan, for its verdict's note (#866 K08):
 *  undefined while the next check stays on the graded concept; the next
 *  concept's name once the cursor moved on; null once the plan has no next. */
export function nextAfterVerdict(approved: ApprovedPlan | null, graded: string | null, names: Map<string, string>): string | null | undefined {
  if (!approved || !graded) return undefined;
  const at = cursorNode(approved);
  if (at === graded) return undefined;
  return at ? names.get(at) ?? "the next concept" : null;
}

/** The name of `id`, else of the approved plan's current concept. */
export function conceptAt(names: Map<string, string>, id: string | null, approved: ApprovedPlan | null): string | null {
  const at = id ?? cursorNode(approved);
  return at ? names.get(at) ?? null : null;
}

/** The concept the approved plan's cursor is on (a resumed session's current one). */
export function cursorNode(p: ApprovedPlan | null): string | null {
  return p?.concepts[p.cursor]?.node_id ?? null;
}

export function findRow(rows: TutorSessionRow[], id: string | null): TutorSessionRow | null {
  return id ? rows.find((r) => r.id === id) ?? null : null;
}

/** The concept T1 offers as a first focus: the weakest one not yet mastered. */
export function weakestConcept(nodes: GraphNode[]): { id: string; name: string } | null {
  const open = nodes.filter((n) => !n.is_subject_root && n.mastery_tier !== "mastered");
  open.sort((a, b) => a.mastery_score - b.mastery_score);
  return open[0] ? { id: open[0].id, name: open[0].name } : null;
}

/** The title of the view on screen: a page's, a read-only session's topic, else
 *  the session's row's name ("Chat" or "Session" until it has one). While a
 *  switch brings another session (`arriving`), the transcript it leaves names
 *  nothing: its row (the one picked) does, from the click. */
export function tutorTopTitle(
  view: string,
  course: EnrolledCourse | null,
  readOnly: { topic: string } | null,
  sessionRow: TutorSessionRow | null,
  arriving: Arriving | null = null,
): string {
  if (view === "home") return "New chat";
  if (view === "course") return course ? `${course.course_code ? `${course.course_code} · ` : ""}${course.course_name}` : "Course";
  if (readOnly && !arriving) return readOnly.topic || "Earlier session";
  return sessionRow ? sessionTitle(sessionRow, course ?? undefined) : "Tutor";
}

/** A switch under way (lib/learn/useLoopSession.ts's `arriving`). */
type Arriving = { id: string; live: boolean; row: TutorSessionRow | null };

/** The session on screen: the open one, else the transcript shown read-only. */
export const shownSessionId = (sessionId: string | null, readOnly: { id: string } | null): string | null => sessionId ?? readOnly?.id ?? null;

/** The session the screen is on or going to: a switch's from its click on. */
export const onScreenId = (sessionId: string | null, readOnly: { id: string } | null, arriving: Arriving | null): string | null =>
  arriving?.id ?? shownSessionId(sessionId, readOnly);

/** The live session: the open one, or the one a switch is resuming (none while a transcript is coming). */
export function liveSessionId(sessionId: string | null, arriving: Arriving | null): string | null {
  if (!arriving) return sessionId;
  return arriving.live ? arriving.id : null;
}

/** The listed row of `id`, else the row a switch to it was picked from. */
export function rowOf(rows: TutorSessionRow[], id: string | null, arriving: Arriving | null): TutorSessionRow | null {
  return findRow(rows, id) ?? (arriving && arriving.id === id ? arriving.row : null);
}

/** What the conversation shows while a switch is under way: the live
 *  session's skeleton (its composer stays, waiting), or a transcript's (no
 *  composer: it has none); null when no switch is. A plan sidebar's switch
 *  (`planSwitch`) counts until the session it asked for is arriving. */
export function switchLoading(arriving: Arriving | null, planSwitch: { live: boolean } | null): "live" | "transcript" | null {
  const live = arriving?.live ?? planSwitch?.live;
  if (live === undefined) return null;
  return live ? "live" : "transcript";
}

/** The log on screen, as its artifact cards are placed: the read-only
 *  transcript's session and messages, else the open session's. */
export const shownLog = <M,>(sessionId: string | null, readOnly: { id: string; messages: M[] } | null, live: M[]) =>
  ({ sessionId: shownSessionId(sessionId, readOnly), messages: readOnly ? readOnly.messages : live });

/** What asking from the panel does: nothing in a read-only transcript. */
export const askFrom = <F,>(readOnly: unknown, send: F): F | undefined => (readOnly ? undefined : send);
