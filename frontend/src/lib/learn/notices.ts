/**
 * The loop screen's notice row: when the deep link's topic is still worth
 * offering, and the two practice notices' conditions. Pure.
 */

import type { LoopGoalProgress, LoopPhase } from "@/lib/api";
import { allOf } from "./predicates";

/** F3: the "learn this instead" offer — never for the session that is already
 *  on the link's topic. */
export function topicOfferOf(
  topic: string,
  input: { sessionId: string | null; teaching: boolean; starting: boolean; sessionsListed: boolean; listedTopic: string | null },
): string | null {
  const onLinkTopic = (input.listedTopic ?? "").trim().toLowerCase() === topic.toLowerCase();
  return allOf(!!topic, !!input.sessionId, input.teaching, !input.starting, input.sessionsListed, !onLinkTopic)
    ? topic
    : null;
}

/** A26/A76: the student already tried a concept whose practice is exhausted. */
export function exhaustedPracticeAttempt(
  practiceUnavailable: readonly string[],
  progress: LoopGoalProgress | null,
): boolean {
  return practiceUnavailable.some((id) => progress?.attempted_node_ids.includes(id));
}

/** "Refresh practice" is offered while the plan is on screen, or between checks. */
export function canRefreshPractice(
  phase: LoopPhase,
  teaching: boolean,
  itemOpen: boolean,
  feedbackPending: boolean,
): boolean {
  return phase === "plan" || (teaching && !itemOpen && !feedbackPending);
}
