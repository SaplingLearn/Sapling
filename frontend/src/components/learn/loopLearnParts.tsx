"use client";
// LoopLearn's copy, its message helpers and the small pure helpers its
// handlers share (split out of LoopLearn.tsx; nothing here holds state).
import { withReturn } from "@/lib/returnTarget";
import React from "react";
import type { LoopCheckAnswer, LoopLearnerState, LoopPhase, LoopSessionStatus } from "@/lib/api";
import type { ChatMsg } from "../chat/ChatPanel";
import type { Draft } from "./loopShared";
import type { PlanView } from "./tutor/planPages";
import type { TutorActivityRow } from "@/lib/tutorActivity";
import type { AttachSource } from "../chat/AttachPicker";
import { TUTOR_NAME } from "@/lib/tutorName";

// ── Copy ─────────────────────────────────────────────────────────────────
export const PROBE_UNAVAILABLE_COPY = "Couldn't grade that one — here's another.";
export const PROBE_REFUSED_COPY = "Answer in your own words — that read as instructions to the grader.";
export const CLOSED_ELSEWHERE_COPY = "This session was closed — start a new one to keep learning.";
/** K26: a request the session's phase refused (another tab or device moved it). */
export const MOVED_ELSEWHERE_COPY = "This session moved on in another tab — here's where it is now.";
export const CONTINUE_MESSAGE = "Let's continue.";
/** Chat.dc.html's "Explain it another way" after a teaching turn. */
export const EXPLAIN_AGAIN_MESSAGE = "Can you explain it another way?";
// spec §13 A139: a self-explanation reply was saved (a polite live region)
export const SELF_EXPLAIN_SAVED_COPY = "Saved — thanks.";
/** The composer's placeholder in a session, once nothing else holds it. */
export const REPLY_PLACEHOLDER = `Reply to ${TUTOR_NAME}…`;
/** Spec §13 A138: the composer's placeholder while the guess card is open. */
export const PREQUESTION_COMPOSER_COPY ="Answer the question above first, or choose “No idea”.";
/** routes/learn_loop.py: the prompt was superseded (a later turn closed it). */
export const SELF_EXPLAIN_GONE_DETAIL = "no open self-explanation prompt";


/** 409s from POST /close while a claim is live (A60): the student retries. */
export const CLOSE_RETRY_COPY: Record<string, string> = {
  "a check is being graded; close again in a moment": "A check is still being graded — close again in a moment.",
  "session close in progress": "This session is already closing — try again in a moment.",
};
/** routes/learn_loop.py `_ALREADY_GRADED`: the submission was graded (maybe by an earlier request). */
export const ALREADY_GRADED_DETAIL = "already graded";
/** POST /check/answer(/stream) 409s (#866 A1/A2): the check this answer was for
 *  is closed and nothing was recorded (a late grade found it moved past, or the
 *  store refused the saved grade for good); the server's next step is another
 *  check, so the client selects one (/check/next). */
const CHECK_CLOSED_COPY: Record<string, string> = {
  "This check was closed while your answer was graded. Select another check to continue.":
    "That check closed while your answer was being graded, so nothing was recorded.",
  "This answer could not be recorded. Select another check to continue.":
    "Your answer to that check couldn't be recorded.",
};
/** What to tell the student when a submission's error is one of those 409s, else null. */
export function checkClosedCopy(submission: boolean, status: number | undefined, detail: string | undefined): string | null {
  if (!submission || status !== 409 || !detail) return null;
  return CHECK_CLOSED_COPY[detail] ?? null;
}
/** setTimeout's ceiling (2^31 − 1 ms): a later reset time is never armed early. */
export const MAX_TIMER_MS = 2_147_483_647;

export const TEACHING: readonly LoopPhase[] = ["teach", "check", "feedback"];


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
/** The composer's "+" (chat/AttachPicker.tsx): the student's files, the course's
 *  when there is one; none while the Library is hidden (`hide_library`). */
/** `back`: where the Library's back link returns to (the session or the Tutor home). */
export const attachSourceOf = (documents: AttachSource["documents"], courseId: string | null,
  courses: AttachSource["courses"], libraryVisible: boolean, back: string | null = null): AttachSource =>
  ({ documents, courseId, courses, uploadHref: libraryVisible ? withReturn("/library", back) : null });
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
/** The Tutor's main column: a session, New chat, a course page, or a plan
 *  page (Plans, New plan: tutor/planPages.tsx). */
export type TutorView = "session" | "home" | "course" | PlanView;


/** The phase GET /status reports for a document, in the UI's vocabulary. */
export const statusPhase = (st: LoopSessionStatus) => (st.loop_phase === "teach" ? st.phase : st.loop_phase);

// ── Keyboard focus (spec §13 A135) ────────────────────────────────────────
// Every focus move runs in a layout effect, synchronously with the commit that
// shows the new content. A passive effect could still be pending when the next
// input event arrives; React then flushes it inside that event, and the focus
// change it makes dispatches a nested event that restores the controlled field
// before its new value has rendered.
/** Where focus goes once an action settles without new content of its own (see
 *  `focusAfter` in LoopLearn): after an answer (Continue, else the card's
 *  answer, else Check me), after a tutor turn (the chat composer), after Check
 *  me found nothing (Check me), after the plan is approved ("Start with …", else
 *  the composer), and after a check-in answer that left the item up (its answer). */
export type FocusAfter = "answered" | "turn" | "check-me" | "teaching" | "probe-answer";

/** True when any flag is set: the screen's busy and visibility unions. */
export const anyOf = (...flags: boolean[]): boolean => flags.some(Boolean);
/** True when every flag is set. */
export const allOf = (...flags: boolean[]): boolean => flags.every(Boolean);

/** The current concept's belief as a state hook only (data-* for the E2E
 *  lanes and tests, docs/frontend-testids.md): the redesign removed the
 *  visible learner chip, which restated the concept and its band. */
export function LearnerStateHook({ learner }: { learner: LoopLearnerState | undefined }) {
  return (
    <span hidden data-testid="loop-learner-state" data-node-id={learner?.node_id ?? ""}
      data-p-known={learner ? String(learner.p_known) : ""} data-band={learner?.band ?? ""} />
  );
}
