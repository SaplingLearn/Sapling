/**
 * What a student is told when the server refuses an action (spec §7).
 *
 * Six of the thirteen error codes are not failures at all — they are the
 * quiz saying no to something the student just tried, mid-question:
 *
 *   wager required · skip locked · already answered · no second attempt ·
 *   answer not readable · dialogue turns used up
 *
 * Before this, every one of them reached the student as "That didn't
 * send. Try Check again." — which is wrong twice over. It names the
 * network, which was fine, and it tells them to retry something that will
 * fail identically. A student who presses Check twice and gets the same
 * non-answer stops believing the screen.
 *
 * **The words are the server's.** §7's envelope carries a `message`
 * written for a student ("Try the hints first — skip opens once you've
 * used all three."), and `services/quiz_v2/errors.py` is where they all
 * live together. Reading it means one place to change a phrase, and a new
 * code gets a real sentence rather than a generic one the day it ships.
 * The map below is the fallback for a server too old to send one, and the
 * tone — which the envelope has no field for.
 */

import { ApiError } from "@/lib/apiError";

import type { ToastTone } from "@/components/quizV2/panels";

/** What the session does with a refusal: say it, or leave the question. */
export interface Refusal {
  tone: ToastTone;
  text: string;
  /** The question is gone, not merely refused — the screen has to change
   *  rather than float a message over a question nobody can answer. */
  fatal: boolean;
  /** Nothing reached the server. The only case where "try again" is true,
   *  and the only one Check says anything about beside itself. */
  network: boolean;
}

/**
 * Tone and fallback wording per code.
 *
 * `warn` is for a RULE the student has run into (skip is locked, the
 * answer did not parse, the day's quizzes are spent); `info` for a step
 * they have missed or a state they are already in. Nothing here is `err`:
 * none of it is a failure, and alarm styling on "say how sure you are"
 * would teach a student that the quiz breaks when they use it.
 */
const REFUSALS: Record<string, { tone: ToastTone; text: string }> = {
  QUIZ_V2_WAGER_REQUIRED: {
    tone: "info",
    text: "Say how sure you are before you check.",
  },
  QUIZ_V2_SKIP_LOCKED: {
    tone: "warn",
    text: "Try the hints first — skip opens once you've used all three.",
  },
  QUIZ_V2_HINT_NOT_AVAILABLE: {
    tone: "info",
    text: "There are no more hints for this question.",
  },
  QUIZ_V2_ALREADY_ANSWERED: {
    tone: "info",
    text: "You've already answered this one.",
  },
  QUIZ_V2_ATTEMPT_NOT_ALLOWED: {
    tone: "info",
    text: "There's no second try on this one.",
  },
  QUIZ_V2_ANSWER_SHAPE_INVALID: {
    tone: "warn",
    text: "That answer didn't arrive in a shape we could read.",
  },
  QUIZ_V2_DIALOGUE_TURNS_EXHAUSTED: {
    tone: "info",
    text: "That's the end of this conversation — give your answer.",
  },
  QUIZ_V2_RATE_LIMITED: {
    tone: "warn",
    text: "You've built a lot of quizzes today. Try again tomorrow.",
  },
};

/**
 * The codes that END the question rather than refusing one action.
 *
 * A toast over a question the student cannot answer is worse than no
 * toast: it leaves them reading a message about a thing that is no longer
 * there. These go to the error screen instead.
 */
const FATAL = new Set([
  "QUIZ_V2_ITEM_NOT_FOUND",
  "QUIZ_V2_SESSION_NOT_FOUND",
  "QUIZ_V2_SESSION_CLOSED",
  "QUIZ_V2_NOT_AUTHORIZED",
]);

/** The student-facing sentence the envelope carries, if it has one. */
export function messageOf(err: unknown): string | null {
  const body = err instanceof ApiError ? err.body : null;
  if (!body || typeof body !== "object") return null;
  const envelope = (body as { error?: unknown }).error;
  if (!envelope || typeof envelope !== "object") return null;
  const message = (envelope as { message?: unknown }).message;
  return typeof message === "string" && message.trim() ? message : null;
}

/** The thrown value's `{error:{code}}`, when it has one. */
export function codeOf(err: unknown): string | null {
  return err instanceof ApiError && err.code ? err.code : null;
}

/**
 * What to say about a failed request.
 *
 * The network case is kept deliberately distinct, because it is the one
 * where "try again" is true: nothing reached the server, nothing was
 * recorded, and the answer is still in the box. Saying it about a refusal
 * would be advice that cannot work.
 */
export function refusalFor(err: unknown): Refusal {
  const code = codeOf(err);
  if (code && FATAL.has(code)) {
    return {
      tone: "warn",
      text: messageOf(err) ?? "That question is not available.",
      fatal: true,
      network: false,
    };
  }
  const known = code ? REFUSALS[code] : undefined;
  if (known) {
    return { tone: known.tone, text: messageOf(err) ?? known.text, fatal: false, network: false };
  }
  // An unknown code still beats the network line: the server answered, so
  // whatever it said is closer to the truth than "that didn't send".
  const said = messageOf(err);
  if (said) return { tone: "warn", text: said, fatal: false, network: false };
  return { tone: "warn", text: "That didn't send. Try Check again.", fatal: false, network: true };
}

/**
 * What a failed `POST /sessions` means for the error screen.
 *
 * A request that never reached the server is worth trying again, and so is
 * a generation the server could not start. Everything else it said no to —
 * the day's budget, a mix it cannot write — fails the same way on a second
 * try, so the screen offers Setup instead.
 */
export function creationFailure(err: unknown): { code: string; retryable: boolean } {
  const code = codeOf(err);
  if (!(err instanceof ApiError)) {
    return { code: "QUIZ_V2_GENERATION_FAILED", retryable: true };
  }
  if (!code) return { code: "QUIZ_V2_GENERATION_FAILED", retryable: err.status >= 500 };
  return { code, retryable: code === "QUIZ_V2_GENERATION_FAILED" };
}
