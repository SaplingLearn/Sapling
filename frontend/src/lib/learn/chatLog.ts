/**
 * What the loop screen's conversation log paints.
 *
 * The check's turn shows its pose and its hints, live and once answered (the
 * record), so the log does not paint those rows — nothing renders twice. They
 * stay IN the log, visually hidden (spec §13 A135): the log is a live region,
 * so a screen reader hears the pose and the hint when they arrive, and reads
 * them in order later; un-hiding them after the grade adds no node, so nothing
 * is announced twice.
 *
 * Pure: no React.
 */

import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { HintView } from "@/components/learn/loopShared";
import { withExamGreeting, withPlanHistory } from "@/components/learn/loopHistory";
import { examGreeting } from "@/components/learn/tutor/inChat/chatQuizModel";
import { panelPlanOf } from "@/components/learn/tutor/sessionView";
import type { LoopCheckItem, LoopPanelConcept, LoopPhase, LoopPlanConcept, LoopPrequestion } from "@/lib/api";
import type { ExamOnScreen } from "./useLoopProbe";

/**
 * The rows the log starts from.
 *
 * U2: the opener's row shows the approved plan, never steps already done;
 * during the check-in it is the greeting the answered questions follow. A
 * plan's last session has no check-in — its practice exam stands in for the
 * whole of it — so there the opener reads as the exam's own greeting.
 *
 * `exam` is the one handed over for the session on screen (`examFor`), null
 * otherwise.
 */
export function logHistory(
  messages: ChatMsg[],
  phase: LoopPhase,
  exam: ExamOnScreen | null,
  names: Map<string, string>,
  plan: LoopPlanConcept[] | null,
  approved: { concepts: LoopPanelConcept[] } | null,
): ChatMsg[] {
  if (phase === "probe") {
    return exam ? withExamGreeting(messages, examGreeting(exam.concept_ids, names, exam.questions)) : messages;
  }
  return withPlanHistory(messages, panelPlanOf(phase, plan, approved));
}

/** The assistant rows another part of the screen is showing right now: the open
 *  check's pose and hints, and an open guess's pose. `ladderReplies` is the
 *  ladder's hint replies joined on NUL (a stable memo key for the caller). */
export function cardRows(
  item: LoopCheckItem | null,
  hint: HintView,
  prequestion: LoopPrequestion | null,
  ladderReplies: string,
  into: Set<string> = new Set<string>(),
): Set<string> {
  if (item?.prompt) into.add(item.prompt);
  if (ladderReplies) for (const reply of ladderReplies.split("\u0000")) into.add(reply);
  if (item && hint && "reply" in hint) into.add(hint.reply);
  // spec §13 A138: the guess's pose, while its card shows it
  if (prequestion?.text) into.add(prequestion.text);
  return into;
}

/** The history with every row a card is showing marked `visuallyHidden` — by
 *  message id (an answered check's kept rows) or by text (a live pose or hint). */
export function hideCardRows(history: readonly ChatMsg[], ids: Set<string>, inCard: Set<string>): ChatMsg[] {
  if (inCard.size + ids.size === 0) return history as ChatMsg[];
  return history.map((m) => (m.role === "assistant" && (ids.has(m.id) || inCard.has(m.content)) ? { ...m, visuallyHidden: true } : m));
}

/**
 * docs/safety/crisis-support.md × spec §13 A128: a crisis-support card is on
 * screen (the start card, the dialog, or the latest reply in the conversation),
 * so the degraded-mode notes stand aside — nothing operational shows beside the
 * card. They come back once the card is no longer the latest thing on screen.
 * (The budget pause stays: it is the real state.)
 */
export function crisisOnScreen(
  startCard: boolean,
  dialogOpen: boolean,
  messages: readonly ChatMsg[],
): boolean {
  return startCard || dialogOpen || messages[messages.length - 1]?.crisisSupport != null;
}
