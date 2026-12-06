/**
 * What the loop screen's conversation log paints.
 *
 * The check card shows the current pose and hint, so the log does not paint
 * those rows while the item is current (live and after a reload alike) —
 * nothing renders twice. They stay IN the log, visually hidden (spec §13 A135):
 * the log is a live region, so a screen reader hears the pose and the hint when
 * they arrive, and reads them in order later; un-hiding them after the grade
 * adds no node, so nothing is announced twice.
 *
 * Pure: no React.
 */

import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { HintView } from "@/components/learn/loopShared";
import type { LoopCheckItem, LoopPrequestion } from "@/lib/api";

/** The assistant rows another part of the screen is showing right now. */
export function cardRows(
  item: LoopCheckItem | null,
  hint: HintView,
  prequestion: LoopPrequestion | null,
): Set<string> {
  const inCard = new Set<string>();
  if (item?.prompt) inCard.add(item.prompt);
  if (item && hint && "reply" in hint) inCard.add(hint.reply);
  // spec §13 A138: the guess's pose, while its card shows it
  if (prequestion?.text) inCard.add(prequestion.text);
  return inCard;
}

/** The history with every row a card is showing marked `visuallyHidden`. */
export function hideCardRows(history: readonly ChatMsg[], inCard: Set<string>): ChatMsg[] {
  if (inCard.size === 0) return history as ChatMsg[];
  return history.map((m) => (m.role === "assistant" && inCard.has(m.content) ? { ...m, visuallyHidden: true } : m));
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
