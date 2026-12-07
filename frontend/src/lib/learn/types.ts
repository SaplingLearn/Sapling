/**
 * The shared vocabulary of the Tutor's learning-loop screen
 * (`components/learn/LoopLearn.tsx`), the twin of `lib/quiz/types.ts`.
 *
 * Wire shapes stay in `@/lib/api` (they mirror `backend/routes/learn_loop.py`);
 * everything here is a CLIENT concept — what the screen itself keeps.
 */

import type { LoopTurnResult } from "@/lib/api";
import type { PlanView } from "@/components/learn/tutor/planPages";

/** The Tutor's main column: a session, New chat, a course page, or a plan
 *  page (Plans, New plan: tutor/planPages.tsx). */
export type TutorView = "session" | "home" | "course" | PlanView;

// ── Keyboard focus (spec §13 A135) ────────────────────────────────────────
// Every focus move runs in a layout effect, synchronously with the commit that
// shows the new content. A passive effect could still be pending when the next
// input event arrives; React then flushes it inside that event, and the focus
// change it makes dispatches a nested event that restores the controlled field
// before its new value has rendered.
/** Where focus goes once an action settles without new content of its own (see
 *  `focusAfterRef` in LoopLearn): after an answer (Continue, else the card's
 *  answer, else Check me), after a tutor turn (the chat composer), after Check
 *  me found nothing (Check me), after the plan is approved ("Start with …", else
 *  the composer), and after a check-in answer that left the item up (its answer). */
export type FocusAfter = "answered" | "turn" | "check-me" | "teaching" | "probe-answer";

/** A route the current view is waiting on failed (not a budget pause): the
 *  panel offers a retry instead of sitting empty. */
export type LoopLoadError = "start" | "probe" | "plan";

/** A26: the course has no check items — or (A128) none YET: the student's
 *  upload is being drafted. */
export type NoCheckItems = "none" | "preparing";

/** Wireframe T9: the last graded check's verdict, shown over the feedback turn. */
export interface VerdictView {
  verdict: string;
  nodeId: string | null;
  credit?: LoopTurnResult["credit"];
  reasons?: LoopTurnResult["credit_reasons"];
  correctOption?: string | null;
}

/** A chat message the budget pause answered (no reply) comes back to the
 *  composer: ChatPanel applies `text` whenever `key` changes. */
export interface ChatDraft {
  text: string;
  key: number;
}

/** What the composer is for right now (Chat.dc.html's placeholders): a written
 *  answer to the open check-in question or check is typed here. */
export interface Composer {
  placeholder: string;
  send: (text: string) => void;
  off: boolean;
  draft?: (text: string) => void;
  max?: number;
  describedBy?: string;
}
