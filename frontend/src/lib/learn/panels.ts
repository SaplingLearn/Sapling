/**
 * The small derivations the loop screen's panels take: which concept the
 * session is on, the learner state that concept has, the picker's topic for
 * the session on screen, and the session panel's own input. Pure.
 */

import type { LoopCloseResponse, LoopLearnerState, LoopOpenSession, LoopPanelConcept, LoopPlanStarting } from "@/lib/api";
import type { ApprovedPlan } from "@/components/learn/tutor/sessionView";
import { currentConcept } from "@/components/learn/tutor/sessionView";
import type { useSessionArtifacts } from "@/components/learn/chat/ChatSlots";
import type { ConceptSkill } from "./graphView";
import type { LoopUiState } from "./machine";

/** Which concept the screen is on: the turn's focus (else the deep link's), the
 *  plan cursor the server moves (K08), and the one the map highlights. */
export function focusOf(state: LoopUiState, linkedNodeId: string | null, approved: ApprovedPlan | null): {
  focusNodeId: string | null;
  currentNodeId: string | null;
  mapNodeId: string | null;
} {
  const focusNodeId = state.focusNodeId ?? linkedNodeId;
  const currentNodeId = currentConcept(approved, focusNodeId);
  return { focusNodeId, currentNodeId, mapNodeId: currentNodeId ?? focusNodeId };
}

/** The belief the focus concept has, for the state hook (A135's data-* only). */
export function focusLearner(state: LoopUiState): LoopLearnerState | undefined {
  return state.focusNodeId ? state.learnerState[state.focusNodeId] : undefined;
}

/** The topic the picker lists for the session on screen, while it lists it. */
export function listedTopicOf(sessions: readonly LoopOpenSession[] | null, sessionId: string | null): string | null {
  return sessions?.find((s) => s.session_id === sessionId)?.topic || null;
}

/** What the session panel shows (`chat/ChatSlots`'s `useSessionArtifacts`). */
export function sessionArtsInput(i: {
  courseId: string | null;
  prereqs: LoopPlanStarting[];
  closed: boolean;
  plan: LoopPanelConcept[] | null;
  hasMap: boolean;
  materials: Parameters<typeof useSessionArtifacts>[0]["materials"];
  /** K08: the concept being taught; null outside teaching. */
  currentNodeId: string | null;
  teaching: boolean;
  skills: ConceptSkill[];
  skillWords: boolean;
  close: LoopCloseResponse | null;
  checked: readonly string[];
  approved: ApprovedPlan | null;
  /** The plan is on screen: its cursor is not yet a position in a live plan. */
  planning: boolean;
  made: Parameters<typeof useSessionArtifacts>[0]["made"];
}): Parameters<typeof useSessionArtifacts>[0] {
  return {
    courseId: i.courseId, starting: i.prereqs, closed: i.closed, plan: i.plan, hasMap: i.hasMap,
    materials: i.materials, currentNodeId: i.teaching ? i.currentNodeId : null,
    skills: i.skills, skillWords: i.skillWords, close: i.close, checked: i.checked,
    cursor: i.approved && !i.planning ? i.approved.cursor : undefined, made: i.made,
  };
}
