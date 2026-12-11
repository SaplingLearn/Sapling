/** Pieces LoopLearn and its panels share (moved out of LoopLearn.tsx). */
import type { LoopHintResponse, StudentConfidence } from "@/lib/api";
import { focusInLog } from "@/components/chat/followBottom";

/** A learning goal's free text, as the goal editor caps it (POST /goal's `text`),
 *  and its target concepts' cap, re-exported beside it for the goal's checks. */
export const LOOP_GOAL_TEXT_MAX = 500;
export { LOOP_GOAL_MAX_TARGETS } from "@/lib/inputLimits";

/** The loop's written-answer field: a textarea carries it to read as a field
 *  (Tailwind's preflight strips a textarea's own border, padding and fill). */
export const FIELD_CLASS =
  "w-full resize-y box-border rounded-md border border-border bg-bg-input px-3 py-2.5 text-base leading-[1.45] [transition:border-color_var(--dur-fast)_var(--ease)] focus:border-border-strong";

/** A press sinks a button a touch (the global `.btn` transition carries it).
 *  One string instead of the same `.press` rule in four CSS modules. */
export const PRESS_CLASS = "motion-safe:active:not-disabled:scale-[0.98]";

/** An answer being written. `confidence` (spec §13 A127) is the student's stated
 *  confidence — null until chosen, and a skip sends none. */
/** `reason` is mc_reason's required one-sentence why. */
export type Draft = {
  answer: string;
  option: string;
  reason: string;
  confidence: StudentConfidence | null;
};
export type HintView = { denied: string } | { reply: string } | null;

/** The denial a hint card words (#866 K32): POST /hint's reason, made precise by
 *  what the server said — a written attempt that time alone kept from counting
 *  (`wait_s` from /step/attempt) is "too_soon", never "write something"; an H6
 *  gate another genuine try lifts is "h6_attempt"; any other H6 gate never lifts. */
export function hintDenial(denied: string, lifts: LoopHintResponse["lifts"], attemptWaitS: number | undefined): string {
  if (denied === "no_genuine_attempt" && attemptWaitS !== undefined) return "too_soon";
  if (denied === "h6_gate" && lifts === "attempt") return "h6_attempt";
  return denied;
}

/** Focus the first answer control of a check-in or check card: the textarea, or
 *  the options' tab stop (each is marked `data-answer-start`). */
/** The open question whose answer is typed in the composer: its prompt's id,
 *  which describes the composer (spec §13 A135: the answer box is described
 *  by the question). One open question at a time. */
export const OPEN_QUESTION_ID = "loop-open-question";

/** Focus a card's first answer control, without jumping the log (chat/followBottom.ts `focusInLog`). */
export const focusAnswerStart = (card: HTMLElement | null) => focusInLog(card?.querySelector<HTMLElement>("[data-answer-start]"));
