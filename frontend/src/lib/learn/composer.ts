/**
 * What the loop screen's composer is for right now (Chat.dc.html's
 * placeholders): a written answer to the open check-in question or check is
 * typed here, so the box is that question's answer field and is described by it
 * (spec §13 A135). Pure — the caller attaches the handlers for `target`.
 */

import type { LoopBudgetPause, LoopCheckItem, LoopProbeItem } from "@/lib/api";
import { OPEN_QUESTION_ID } from "@/components/learn/loopShared";
import { CHECK_ANSWER_PLACEHOLDER } from "@/components/learn/CheckCard";
import type { SessionKind } from "@/components/learn/tutor/sessions";
import type { useComposerClaim } from "@/components/learn/tutor/ChatParts";
import type { AttachSource } from "@/components/chat/AttachPicker";
import { LOOP_ANSWER_MAX } from "@/lib/inputLimits";
import { withReturn } from "@/lib/returnTarget";
import { PREQUESTION_COMPOSER_COPY, REPLY_PLACEHOLDER } from "./copy";
import { anyOf } from "./predicates";

/** A quiz question in the chat, holding the composer for its typed answer
 *  (tutor/inChat/composerClaim.ts). The log publishes it; this reads it. */
export type ComposerClaim = NonNullable<ReturnType<typeof useComposerClaim>>;

/** Which submission the composer's Send runs. `claim` is a question in the log
 *  (a chat quiz's, a practice exam's), which carries its own handlers. */
export type ComposerTarget = "claim" | "probe" | "check" | "chat";

export interface ComposerSpec {
  target: ComposerTarget;
  placeholder: string;
  off: boolean;
  max?: number;
  describedBy?: string;
}

export interface ComposerInput {
  phase: string;
  kind: SessionKind;
  /** A quiz question in the log waits for a typed answer: it outranks every
   *  other use of the composer while it is open. */
  claim: ComposerClaim | null;
  /** The check-in question on screen is written (not multiple choice). */
  probeTyped: boolean;
  probeBusy: boolean;
  /** The check on screen is written. */
  checkTyped: boolean;
  attemptBusy: boolean;
  hintBusy: boolean;
  /** K06: an ungraded check is posed — the card is the one way to answer it. */
  checkOpen: boolean;
  /** Spec §13 A138: an unanswered guess card holds the composer. */
  guessCardOpen: boolean;
  /** Z60: unsent "why" text holds the chat. */
  explainDraftHeld: boolean;
  paused: LoopBudgetPause | null;
}

/** The chat composer's placeholder outside a written answer. */
function chatPlaceholder(i: ComposerInput): string {
  if (i.checkOpen) return "Ask about the question…";
  if (i.kind === "chat" && !i.paused) return "Ask anything…";
  if (i.guessCardOpen) return PREQUESTION_COMPOSER_COPY;
  if (i.phase === "plan") return "Say what to change, or start the plan…";
  if (i.paused) {
    return i.paused.aiLimit
      ? "AI features are paused until today's limit resets."
      : "Tutor chat is paused — check answers still count.";
  }
  return REPLY_PLACEHOLDER;
}

export function composerSpec(i: ComposerInput): ComposerSpec {
  // a quiz question in the chat waits for a typed answer
  if (i.claim) {
    const { placeholder, off, max, describedBy } = i.claim;
    return { target: "claim", placeholder, off, max, describedBy };
  }
  if (i.phase === "probe") {
    return {
      target: "probe",
      placeholder: i.probeTyped ? "Type your answer…" : "Or answer in your own words…",
      off: anyOf(!i.probeTyped, i.probeBusy),
      max: LOOP_ANSWER_MAX,
      describedBy: i.probeTyped ? OPEN_QUESTION_ID : undefined,
    };
  }
  if (i.checkTyped) {
    return {
      target: "check",
      placeholder: CHECK_ANSWER_PLACEHOLDER,
      off: anyOf(i.attemptBusy, i.hintBusy),
      max: LOOP_ANSWER_MAX,
      describedBy: OPEN_QUESTION_ID,
    };
  }
  return {
    target: "chat",
    placeholder: chatPlaceholder(i),
    // spec §13 A138: the open guess card is the turn's one open prompt (A121);
    // F7: a loading hint holds it too; K06: so does an open check (a chat
    // would only re-pose it); Z60: so does an unsent self-explanation. (A
    // wrapped-up session has no composer: the read-only bar stands there.)
    off: anyOf(i.guessCardOpen, i.hintBusy, i.checkOpen, i.explainDraftHeld),
  };
}

/** The composer's "+" (chat/AttachPicker.tsx): the student's files, the course's
 *  when there is one; none while the Library is hidden (`hide_library`).
 *  `back`: where the Library's back link returns to (the session or the Tutor home). */
export const attachSourceOf = (documents: AttachSource["documents"], courseId: string | null,
  courses: AttachSource["courses"], libraryVisible: boolean, back: string | null = null): AttachSource =>
  ({ documents, courseId, courses, uploadHref: libraryVisible ? withReturn("/library", back) : null });

/** The same, off the screen's parts: which open question is written (not
 *  multiple choice) is the item's own `format`, and an unsent "why" only holds
 *  the chat while its prompt is still open. */
export function composerInput(i: {
  phase: string;
  kind: SessionKind;
  claim: ComposerClaim | null;
  probeItem: LoopProbeItem | null;
  probeBusy: boolean;
  item: LoopCheckItem | null;
  attemptBusy: boolean;
  hintBusy: boolean;
  checkOpen: boolean;
  guessCardOpen: boolean;
  explainDraft: boolean;
  selfExplainOpen: boolean;
  paused: LoopBudgetPause | null;
}): ComposerInput {
  return {
    phase: i.phase, kind: i.kind, claim: i.claim,
    probeTyped: !!i.probeItem && i.probeItem.format !== "mc_reason", probeBusy: i.probeBusy,
    checkTyped: !!i.item && i.item.format !== "mc_reason", attemptBusy: i.attemptBusy, hintBusy: i.hintBusy,
    checkOpen: i.checkOpen, guessCardOpen: i.guessCardOpen,
    explainDraftHeld: i.explainDraft && i.selfExplainOpen, paused: i.paused,
  };
}
