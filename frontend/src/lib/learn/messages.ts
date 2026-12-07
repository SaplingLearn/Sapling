/**
 * The loop screen's chat rows and answer bodies: how a message is made, how a
 * session's stored rows become the log, and the answer a draft submits. Pure.
 */

import type { LoopCheckAnswer, LoopSessionStatus } from "@/lib/api";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { Draft } from "@/components/learn/loopShared";
import type { TutorActivityRow } from "@/lib/tutorActivity";

let msgSeq = 0;
const msgId = (prefix: string) => `${prefix}-${Date.now()}-${++msgSeq}`;
export const asMsg = (role: "user" | "assistant", content: string, extra?: Partial<ChatMsg>): ChatMsg => ({
  id: msgId(role), role, content, ...extra,
});
/** W4.3: calm grounded chrome only when the server says passages were in the prompt. */
export const groundedExtra = (res: { materials_grounded?: boolean }): Partial<ChatMsg> =>
  res.materials_grounded ? { materialsGrounded: true } : {};
/** A session's messages as the log draws them; a reply keeps its activity trail (lib/tutorActivity.ts). */
export const toChat = (rows: { id: string; role: string; content: string; activity?: TutorActivityRow[]; attachments?: ChatMsg["attachments"] }[] | undefined): ChatMsg[] =>
  (rows ?? [])
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ id: m.id, role: m.role as "user" | "assistant", content: m.content, ...(m.activity?.length ? { activity: m.activity } : {}),
      ...(m.attachments?.length ? { attachments: m.attachments } : {}) }));

export const EMPTY_DRAFT: Draft = { answer: "", option: "", reason: "", confidence: null };

/** The answer fields a draft submits: `confidence` only when chosen (A127).
 *  W2.3's optional "show your reasoning" box was cut in the Tutor redesign:
 *  a free answer is the answer alone. */
export function draftAnswer(draft: Draft, format: string): LoopCheckAnswer {
  const a: LoopCheckAnswer = format === "mc_reason"
    ? { option: draft.option, reason: draft.reason, idk: false }
    : { answer: draft.answer, idk: false };
  return draft.confidence ? { ...a, confidence: draft.confidence } : a;
}

/** The phase GET /status reports for a document, in the UI's vocabulary. */
export const statusPhase = (st: LoopSessionStatus) => (st.loop_phase === "teach" ? st.phase : st.loop_phase);
