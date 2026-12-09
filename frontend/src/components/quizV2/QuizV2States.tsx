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

import Dialog from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { Z } from "@/lib/designTokens";

import { Raised } from "./kit";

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
    // The house empty state's shape (`ui/EmptyState`, the `.empty-state`
    // classes): a title, a sentence, and the way out. Drawn with its
    // classes rather than the component, which cannot carry `role="alert"`,
    // the error code, or a test id on the title and the body.
    <div
      role="alert"
      className="empty-state empty-state--md"
      data-testid="quiz-v2-error"
      data-code={code ?? undefined}
    >
      <h2 className="empty-state__title h-serif" data-testid="quiz-v2-error-title">
        {error.title}
      </h2>
      <p className="empty-state__body body-serif" data-testid="quiz-v2-error-body">
        {error.body}
      </p>
      <div className="empty-state__action">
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
    </div>
  );
}

/**
 * §9.6: leaving mid-session, in the handoff's words.
 *
 * The session is PAUSED, not lost, and the dialog leads with that — the
 * fear that stops a student leaving is losing the eight questions they
 * have already done, and a student who believes that will sit through
 * questions they do not want to answer.
 *
 * Focus opens on the SAFE choice: the × that got them here is usually a
 * mis-click, and a dialog that opens with the destructive button focused
 * turns a stray Enter into a lost session. The loud button keeps them
 * here and the quiet one leaves, for the same reason.
 */
/** The shared `Dialog`'s own title (its `title` prop draws exactly this).
 *  Written here because the heading has to sit inside the dialog's test
 *  id, which the `title` prop would put it outside of. */
const DIALOG_TITLE = "mt-0 mb-4 text-xl font-bold text-text";
const DIALOG_BODY = "mb-5 text-base leading-relaxed text-text-dim";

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
      labelledBy="quiz-v2-stale-title"
      showCloseButton={false}
      initialFocusRef={reloadRef}
      zIndex={Z.modal}
      size="sm"
    >
      <div data-testid="quiz-v2-stale-dialog">
        <h2 id="quiz-v2-stale-title" className={DIALOG_TITLE}>
          This quiz is open in another tab
        </h2>
        <p className={DIALOG_BODY}>
          Your answers are saved. Reload to carry on from where it is now.
        </p>
        <div className="flex justify-end">
          <Raised
            ref={reloadRef}
            size="lg"
            tone="accent"
            fill="solid"
            onClick={onReload}
            data-testid="quiz-v2-stale-reload"
          >
            Reload
          </Raised>
        </div>
      </div>
    </Dialog>
  );
}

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
      labelledBy="quiz-v2-leave-title"
      showCloseButton={false}
      initialFocusRef={stayRef}
      // A modal, over a full-screen takeover (tokens.css, "Layering"). The
      // shared dialog defaults to the menu layer, which is UNDER the
      // session: without this it opens behind the question and the
      // student is left with a dimmed screen and nothing to press.
      zIndex={Z.modal}
      // The app's small dialog: its width, its padding, its card.
      size="sm"
    >
      <div data-testid="quiz-v2-leave-dialog">
        <h2 id="quiz-v2-leave-title" className={DIALOG_TITLE}>
          Leave session?
        </h2>
        {/* The simulation's sentence, word for word
            (`leaveText`, Quiz Simulation.dc.html:1529). */}
        <p className={DIALOG_BODY}>
          {total ? `You've answered ${answered} of ${total}. ` : ""}
          Your progress is saved and you can pick up where you left off.
        </p>
        <div className="flex justify-end gap-3">
          <Raised size="lg" onClick={onLeave} data-testid="quiz-v2-leave-confirm">
            Leave
          </Raised>
          <Raised
            ref={stayRef}
            size="lg"
            tone="accent"
            fill="solid"
            onClick={onStay}
            data-testid="quiz-v2-leave-stay"
          >
            Keep going
          </Raised>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * §9.6: the Study hub's resume card (`Study Hub v3.dc.html`, 11-hub-resume).
 *
 * A quiz left half-finished is the most valuable thing on the hub's rail:
 * the student already chose it, already waited for it to build, and already
 * answered part of it. The card's job is to make walking back in cost one
 * click and no thinking, which is why it says how far in they were and when
 * they stopped — "Question 5 of 12" is a different decision from "Question
 * 11 of 12", and a session paused three days ago is a different decision
 * from one paused at lunch.
 *
 * Discard is deliberately quiet and optional. A student who means to come
 * back and finds the card gone has lost real work; one who meant to drop it
 * loses a card that would have expired in seven days anyway.
 */
export function QuizV2ResumeCard({
  title,
  done,
  total,
  pausedLabel,
  onResume,
  onDiscard,
}: {
  title: string;
  done: number;
  total: number;
  /** "Paused 2 hours ago", already phrased by the caller — the card does no
   *  clock arithmetic of its own. */
  pausedLabel?: string;
  onResume: () => void;
  onDiscard?: () => void;
}) {
  // The question they are ON, not the count behind them: a student reading
  // "4 of 12" after answering four has to do the sum themselves.
  const at = Math.min(done + 1, total);
  return (
    <div className="card flex flex-col gap-3 p-4" data-testid="quiz-v2-resume-card">
      <span className="label-micro">Pick up where you left off</span>
      <div className="flex flex-col gap-0.5">
        <span className="truncate text-base font-medium text-text">{title}</span>
        <span className="text-xs text-text-muted" data-testid="quiz-v2-resume-progress">
          Question {at} of {total}
          {pausedLabel ? ` · ${pausedLabel}` : ""}
        </span>
      </div>
      <span
        role="progressbar"
        aria-label={`${done} of ${total} answered`}
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        className="h-1.5 overflow-hidden rounded-xs bg-bg-subtle"
      >
        <span
          className="block h-full rounded-xs bg-accent"
          // Runtime: how far in they actually got.
          style={{ width: `${total > 0 ? Math.round((done / total) * 100) : 0}%` }}
        />
      </span>
      <Button
        variant="primary"
        onClick={onResume}
        className="justify-center"
        data-testid="quiz-v2-resume"
      >
        Resume quiz
      </Button>
      {onDiscard && (
        <Button
          variant="link"
          onClick={onDiscard}
          className="self-start"
          data-testid="quiz-v2-resume-discard"
        >
          Discard
        </Button>
      )}
    </div>
  );
}

/** §11: the connection went. Not an error — a state that will pass. */
export function QuizV2Offline({ onRetry }: { onRetry?: () => void }) {
  return (
    // The house strip (`ui/InlineBanner`). It is a `status`, deliberately
    // not an `alert`: a dropped connection mid-quiz is recoverable, and
    // interrupting a student to say so is worse than letting them read it
    // when they look up.
    <InlineBanner
      tone="neutral"
      testid="quiz-v2-offline"
      actions={
        onRetry && (
          <Button variant="link" onClick={onRetry} data-testid="quiz-v2-offline-retry">
            Try now
          </Button>
        )
      }
    >
      You&apos;re offline. Your answers are saved and will send when you&apos;re back.
    </InlineBanner>
  );
}
