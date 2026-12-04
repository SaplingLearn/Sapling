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
 * **Leaving is safe, and says so.** The handoff's dialog leads with "Your
 * progress is saved", because the fear that stops a student leaving is
 * losing the eight questions they have already done.
 */

import React from "react";

import { cn } from "@/lib/cn";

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
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-md border border-border bg-bg-panel p-4"
      data-testid="quiz-v2-error"
      data-code={code ?? undefined}
    >
      <h2 className="text-lg text-text" data-testid="quiz-v2-error-title">
        {error.title}
      </h2>
      <p className="text-md text-text-muted" data-testid="quiz-v2-error-body">
        {error.body}
      </p>
      <div className="flex gap-2">
        {canRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-sm bg-accent px-3 py-1.5 text-md text-bg"
            data-testid="quiz-v2-error-retry"
          >
            Try again
          </button>
        )}
        {onSetup && (
          <button
            type="button"
            onClick={onSetup}
            className={cn(
              "rounded-sm px-3 py-1.5 text-md",
              canRetry ? "border border-border text-text" : "bg-accent text-bg",
            )}
            data-testid="quiz-v2-error-setup"
          >
            Change the mix
          </button>
        )}
      </div>
    </div>
  );
}

/** §9.6: the leave dialog, in the handoff's words. */
export function QuizV2LeaveDialog({
  onLeave,
  onStay,
}: {
  onLeave: () => void;
  onStay: () => void;
}) {
  const stayRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    // Focus the SAFE choice. A dialog that opens with the destructive
    // button focused turns a stray Enter into a lost session.
    stayRef.current?.focus();
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onStay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStay]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quiz-v2-leave-title"
      className="flex max-w-md flex-col gap-3 rounded-lg border border-border bg-bg-panel p-6 shadow-lg"
      data-testid="quiz-v2-leave-dialog"
    >
      <h2 id="quiz-v2-leave-title" className="text-lg text-text">
        Leave session?
      </h2>
      {/* The fear that stops a student leaving is losing the eight
          questions they have already done. Lead with the answer to it. */}
      <p className="text-md text-text-muted">
        Your progress is saved. You can pick up where you left off.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onLeave}
          className="rounded-sm border border-border px-3 py-1.5 text-md text-text"
          data-testid="quiz-v2-leave-confirm"
        >
          Leave
        </button>
        <button
          ref={stayRef}
          type="button"
          onClick={onStay}
          className="rounded-sm bg-accent px-3 py-1.5 text-md text-bg"
          data-testid="quiz-v2-leave-stay"
        >
          Keep going
        </button>
      </div>
    </div>
  );
}

/** §9.6: the Study hub's resume card. */
export function QuizV2ResumeCard({
  title,
  done,
  total,
  onResume,
  onDiscard,
}: {
  title: string;
  done: number;
  total: number;
  onResume: () => void;
  onDiscard?: () => void;
}) {
  return (
    <div
      className="flex items-center gap-3 rounded-md border border-border bg-bg-panel p-3"
      data-testid="quiz-v2-resume-card"
    >
      <div className="flex flex-col gap-0.5">
        <span className="text-md text-text">{title}</span>
        <span className="text-xs text-text-muted" data-testid="quiz-v2-resume-progress">
          {done} of {total} answered
        </span>
      </div>
      <button
        type="button"
        onClick={onResume}
        className="ml-auto rounded-sm bg-accent px-3 py-1.5 text-md text-bg"
        data-testid="quiz-v2-resume"
      >
        Pick up where you left off
      </button>
      {onDiscard && (
        <button
          type="button"
          onClick={onDiscard}
          className="text-xs text-text-muted underline"
          data-testid="quiz-v2-resume-discard"
        >
          Discard
        </button>
      )}
    </div>
  );
}

/** §11: the connection went. Not an error — a state that will pass. */
export function QuizV2Offline({ onRetry }: { onRetry?: () => void }) {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-sm border border-border bg-bg-subtle p-3"
      data-testid="quiz-v2-offline"
    >
      {/* Deliberately not an `alert`: a dropped connection mid-quiz is
          recoverable and interrupting a student to say so is worse than
          letting them read it when they look up. */}
      <span className="text-md text-text">
        You&apos;re offline. Your answers are saved and will send when you&apos;re back.
      </span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="ml-auto text-md text-text-muted underline"
          data-testid="quiz-v2-offline-retry"
        >
          Try now
        </button>
      )}
    </div>
  );
}
