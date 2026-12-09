"use client";

/**
 * Leaving, resuming, and the ways generation fails (Phase 3 step 15;
 * spec §9.6, §11).
 *
 * The screens a student meets when something does not go to plan, which is
 * the moment a product either keeps them or loses them.
 *
 * **Every error names what to do next.** A code and an apology leave a
 * student with nowhere to click. `NOT_ENOUGH_ITEMS` is the one that proves
 * the rule: it is explicitly NOT retryable with the same plan (§6.5), so
 * offering "Try again" would spend their time on a failure we can already
 * predict — it sends them to Setup to widen the mix instead.
 *
 * **Leaving is safe, and says so.** The dialog says "Your progress is
 * saved", because the fear that stops a student leaving is losing the
 * eight questions they have already done.
 */

import React from "react";

import Dialog from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import { Z } from "@/lib/designTokens";

/** The client's code for a built quiz whose start request failed. */
export const START_FAILED = "QUIZ_V2_START_FAILED";

/** §11's generation failures, as a student reads them. */
export const ERRORS: Record<string, { title: string; body: string; action: "retry" | "setup" | "wait" }> = {
  QUIZ_V2_GENERATION_FAILED: {
    title: "We couldn't build that quiz",
    // "Nothing was used up" is the fact that decides whether they try
    // again: a student who thinks a failure cost them a daily slot will
    // not risk a second one.
    body: "Something went wrong on our side. Nothing was used up — try again.",
    action: "retry",
  },
  // Not one of §7's codes — the client's own, for the case where the quiz
  // home itself could not load. Saying "we couldn't find that quiz"
  // here would be a sentence about a quiz the student has not asked for.
  QUIZ_V2_SETUP_UNAVAILABLE: {
    title: "We couldn't load your quiz page",
    body: "Your concepts didn't come through. Nothing was lost — try again.",
    action: "retry",
  },
  // The client's own too: the quiz is built, and the request that opens it
  // on question 1 did not arrive. Trying again reads the same quiz again;
  // it does not build another.
  QUIZ_V2_START_FAILED: {
    title: "We couldn't open your quiz",
    body: "Your quiz is built and waiting. Nothing was lost — try again.",
    action: "retry",
  },
  QUIZ_V2_NOT_ENOUGH_ITEMS: {
    title: "Not enough questions for that mix",
    body: "There wasn't enough material to build good questions from. Try more concepts, or more question types.",
    action: "setup",
  },
  QUIZ_V2_RATE_LIMITED: {
    title: "That's all the new quizzes for today",
    body: "You can still answer and retry the ones you already have.",
    action: "wait",
  },
  QUIZ_V2_SESSION_CLOSED: {
    title: "That session has closed",
    body: "Sessions can be picked up for seven days. This one is past that, or it was finished.",
    action: "setup",
  },
  QUIZ_V2_SESSION_NOT_FOUND: {
    title: "We couldn't find that quiz",
    body: "It may have been removed. You can set up a new one.",
    action: "setup",
  },
};

const FALLBACK = {
  title: "Something went wrong",
  body: "That didn't work. You can try again, or set up a new quiz.",
  action: "retry" as const,
};

export function errorFor(code: string | null | undefined) {
  return (code && ERRORS[code]) || FALLBACK;
}

export function QuizV2Error({
  code,
  retryable,
  onRetry,
  onSetup,
}: {
  code: string | null;
  /** The server's own word on it — it refunds the rate-limit slot. */
  retryable?: boolean;
  onRetry?: () => void;
  onSetup?: () => void;
}) {
  const error = errorFor(code);
  // The server decides retryability; this screen only decides what to SAY.
  // A "Try again" we know will fail the same way is worse than none.
  const canRetry = error.action === "retry" && retryable !== false && Boolean(onRetry);

  return (
    // The app's load-error pattern (the study guides home's): an alert with
    // a serif title, a dim sentence, and the way out. Not `ui/EmptyState`:
    // that is "nothing here yet", and cannot carry `role="alert"` or the
    // error's code.
    <div
      role="alert"
      className="flex flex-col items-start gap-1.5 py-8"
      data-testid="quiz-v2-error"
      data-code={code ?? undefined}
    >
      <h2 className="h-serif m-0 text-2xl text-text" data-testid="quiz-v2-error-title">
        {error.title}
      </h2>
      <p className="m-0 text-base text-text-dim" data-testid="quiz-v2-error-body">
        {error.body}
      </p>
      {(canRetry || onSetup) && (
        <div className="flex flex-wrap gap-2 pt-2.5">
          {canRetry && (
            <Button variant="primary" onClick={onRetry} data-testid="quiz-v2-error-retry">
              Try again
            </Button>
          )}
          {onSetup && (
            <Button
              // The one way out is the primary; beside Try again it steps back.
              variant={canRetry ? "secondary" : "primary"}
              onClick={onSetup}
              data-testid="quiz-v2-error-setup"
            >
              Change the mix
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** A dialog's sentence, and its foot: the app's own (ghost first, then the
 *  primary, right-aligned). */
const DIALOG_BODY = "m-0 text-base leading-relaxed text-text-dim";
const DIALOG_FOOT = "flex justify-end gap-2 pt-5";

/**
 * "This quiz is open in another tab" (handoff §3.6, §9.2).
 *
 * The session has been answered somewhere else since this tab read it, so
 * nothing here can be sent any more. Not closable: behind it is a question
 * the server will refuse, and the one useful thing to do is reload.
 */
export function QuizV2StaleDialog({ onReload }: { onReload: () => void }) {
  const reloadRef = React.useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open
      onClose={() => undefined}
      title="This quiz is open in another tab"
      dismissible={false}
      initialFocusRef={reloadRef}
      // A modal: over the page's popovers (the shortcut card, the how-to).
      zIndex={Z.modal}
      size="sm"
    >
      <div data-testid="quiz-v2-stale-dialog">
        <p className={DIALOG_BODY}>
          Your answers are saved. Reload to carry on from where it is now.
        </p>
        <div className={DIALOG_FOOT}>
          <Button ref={reloadRef} variant="primary" onClick={onReload} data-testid="quiz-v2-stale-reload">
            Reload
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * §9.6: leaving mid-session.
 *
 * The session is PAUSED, not lost, and the dialog says so: the fear that
 * stops a student leaving is losing the eight questions they have already
 * done. Nothing is destroyed, so Leave is the plain primary and not the
 * danger button.
 *
 * Focus opens on the SAFE choice: the way out that got them here is often a
 * mis-click, and a dialog that opens with Leave focused turns a stray Enter
 * into a paused session.
 */
export function QuizV2LeaveDialog({
  answered = 0,
  total,
  onLeave,
  onStay,
}: {
  /** How many questions already count. */
  answered?: number;
  /** How many the session has. Without it the count is left out. */
  total?: number;
  onLeave: () => void;
  onStay: () => void;
}) {
  const stayRef = React.useRef<HTMLButtonElement>(null);

  return (
    <Dialog
      open
      onClose={onStay}
      title="Leave this quiz?"
      showCloseButton={false}
      initialFocusRef={stayRef}
      // A modal: over the page's popovers (the shortcut card, the how-to).
      zIndex={Z.modal}
      size="sm"
    >
      <div data-testid="quiz-v2-leave-dialog">
        <p className={DIALOG_BODY}>
          {total ? `You've answered ${answered} of ${total}. ` : ""}
          Your progress is saved and you can pick up where you left off.
        </p>
        <div className={DIALOG_FOOT}>
          <Button ref={stayRef} variant="ghost" onClick={onStay} data-testid="quiz-v2-leave-stay">
            Keep going
          </Button>
          <Button variant="primary" onClick={onLeave} data-testid="quiz-v2-leave-confirm">
            Leave
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
