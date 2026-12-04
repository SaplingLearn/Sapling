"use client";

/**
 * One question, assembled (Phase 3; spec §9.2).
 *
 * The chrome (progress, stopwatch, XP, wager), the type's own renderer, the
 * action bar and the feedback card. This is the only place that knows they
 * go together, which is what keeps the twenty-six renderers ignorant of
 * hints, wagers, XP and everything else they should not have to think about.
 *
 * **The keyboard is here, not in the types.** Enter checks, H takes a hint,
 * 1–3 set the wager, ? opens the how-to. A type that handled Enter itself
 * would fight the one in the text box; a type that handled H would eat the
 * letter in a written answer. So the shortcuts live at this level and stand
 * down whenever the student is typing.
 *
 * **Focus moves where the student's attention has to go.** A control that
 * its own action removes (Check, Try again) hands focus on before it goes,
 * and new content takes focus or lands in a live region (A135). Without
 * that, a keyboard user who presses Check is dropped at the top of the
 * document with no idea what happened.
 */

import React from "react";

import {
  MAX_ATTEMPTS,
  canCheck as canCheckNow,
  canHint as canHintNow,
  canSkip as canSkipNow,
  currentItem,
  needsSelfAssess,
  needsWager,
  progress as progressOf,
} from "@/lib/quizV2/machine";
import type { QuizV2Event, QuizV2State } from "@/lib/quizV2/machine";
import type { StopwatchControls } from "@/lib/quizV2/useStopwatch";
import { pace } from "@/lib/quizV2/stopwatch";
import type { QuizV2Wager } from "@/lib/quizV2/types";

import { Feedback, revealsKey } from "./Feedback";
import { QuizProgress, QuizStopwatch, QuizWagerBar, QuizXpChip, WAGERS } from "./SessionChrome";
import { HowToAnswer } from "./previews/HowToAnswer";
import { isAnswered, rendererFor } from "./types";

export interface QuizV2SessionProps {
  state: QuizV2State;
  dispatch: (event: QuizV2Event) => void;
  onCheck: () => void;
  onHint: () => void;
  onSkip: () => void;
  onTryAgain: () => void;
  onSelfAssess: (gotIt: boolean) => void;
  onReport: () => void;
  onNext: () => void;
  onLeave?: () => void;
  /** §9.5's clock, owned by the screen: it outlives any one question, and
   *  its heartbeat needs the session. */
  watch?: StopwatchControls;
  /** The catalog's display name for this type ("Multiple choice"). */
  typeName?: string;
}

/** True while the student is typing, so a letter shortcut must stand down. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable === true
  );
}

export function QuizV2Session({
  state,
  dispatch,
  onCheck,
  onHint,
  onSkip,
  onTryAgain,
  onSelfAssess,
  onReport,
  onNext,
  onLeave,
  watch,
  typeName,
}: QuizV2SessionProps) {
  const item = currentItem(state);
  const [showHow, setShowHow] = React.useState(false);
  const [selfAssessed, setSelfAssessed] = React.useState(false);
  // The clock belongs to the screen (it outlives any one question). With
  // no controls — a test rendering this alone — the display falls back to
  // the machine's last tick and the buttons do nothing, which is honest:
  // there is nothing running for them to stop.
  const local = { paused: false, hidden: false, elapsedMs: state.elapsedMs };
  const clock = watch ?? local;
  const questionRef = React.useRef<HTMLDivElement>(null);

  const answered = item ? isAnswered(item.type, state.draft, item.payload) : false;
  const canCheck = canCheckNow(state, answered);
  const canHint = canHintNow(state);
  const canSkip = canSkipNow(state);
  const showing = state.phase === "feedback" && state.result;
  const wagerNeeded = needsWager(state);
  const { done, total } = progressOf(state);

  // A new question takes focus, so a keyboard user is put at the question
  // rather than back at the top of the document (A135).
  React.useEffect(() => {
    setShowHow(false);
    setSelfAssessed(false);
    questionRef.current?.focus();
  }, [item?.id]);

  // The listener lives in the effect rather than a `useCallback`: the
  // React Compiler owns memoization here, and a hand-written one it cannot
  // preserve is a lint error AND a second source of truth about when this
  // should be rebuilt.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const typing = isTyping(event.target);

      // Enter checks even while typing — it is the one shortcut a student
      // expects to work from inside the answer box. Shift+Enter stays a
      // newline, because a written answer needs paragraphs.
      if (event.key === "Enter" && !event.shiftKey) {
        if (canCheck) {
          event.preventDefault();
          onCheck();
        }
        return;
      }
      if (typing) return;

      if (event.key === "?") {
        event.preventDefault();
        setShowHow((open) => !open);
        return;
      }
      if (event.key === "h" || event.key === "H") {
        if (canHint) {
          event.preventDefault();
          onHint();
        }
        return;
      }
      const digit = Number(event.key);
      if (wagerNeeded && digit >= 1 && digit <= WAGERS.length) {
        event.preventDefault();
        dispatch({ type: "answer/wager", wager: WAGERS[digit - 1].value as QuizV2Wager });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canCheck, canHint, wagerNeeded, dispatch, onCheck, onHint]);

  if (!item) return null;
  const { Component } = rendererFor(item.type);

  return (
    <div className="flex flex-col gap-4" data-testid="quiz-v2-session">
      <header className="flex items-center gap-3">
        <QuizProgress done={done} total={total} />
        <QuizStopwatch
          elapsedMs={clock.elapsedMs}
          paused={clock.paused}
          hidden={clock.hidden}
          pace={pace(clock.elapsedMs, item.recommended_ms)}
          onToggleHidden={() => watch?.toggleHidden()}
          onTogglePaused={() => watch?.togglePaused()}
        />
        <QuizXpChip
          total={state.result?.xp?.total ?? 0}
          enabled={state.result?.xp?.enabled === true}
        />
        {onLeave && (
          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave this quiz"
            className="rounded-xs px-1.5 text-md text-text-muted hover:bg-bg-subtle"
            data-testid="quiz-v2-leave"
          >
            ×
          </button>
        )}
      </header>

      <div
        ref={questionRef}
        tabIndex={-1}
        // The heading a screen reader lands on after Next. Without it the
        // student is told only that something changed.
        aria-label={`Question ${done + 1} of ${total}`}
        className="flex flex-col gap-3 outline-none"
        data-testid="quiz-v2-question"
      >
        {item.is_prereq_warmup && (
          <p className="text-xs uppercase tracking-wide text-text-muted" data-testid="quiz-v2-warmup">
            Warm-up
          </p>
        )}
        <div className="flex items-start gap-2">
          <h1 className="flex-1 text-lg leading-7 text-text" data-testid="quiz-v2-prompt">
            {String(item.payload.prompt ?? "")}
          </h1>
          <button
            type="button"
            onClick={() => setShowHow((open) => !open)}
            aria-expanded={showHow}
            aria-label="How to answer this type"
            className="rounded-xs border border-border px-2 py-0.5 text-md text-text-muted hover:bg-bg-subtle"
            data-testid="quiz-v2-how-to"
          >
            ?
          </button>
        </div>

        {showHow && (
          <HowToAnswer type={item.type} typeName={typeName} className="rounded-md border border-border p-3" />
        )}

        <Component
          payload={item.payload}
          draft={state.draft}
          onDraft={(value) => dispatch({ type: "answer/draft", value })}
          locked={state.phase !== "answering"}
          result={
            showing && revealsKey(state.result!)
              ? {
                  outcome: state.result!.outcome,
                  parts: partMap(state.result!),
                  key: state.result!.key,
                }
              : null
          }
        />
      </div>

      {state.hints.length > 0 && (
        <ul className="flex flex-col gap-1.5" data-testid="quiz-v2-hints">
          {state.hints.map((hint, i) => (
            <li key={i} className="rounded-sm border border-border bg-bg-subtle p-2 text-md text-text">
              {hint.text}
            </li>
          ))}
        </ul>
      )}

      {state.phase === "answering" && (
        <ActionBar
          wagerNeeded={wagerNeeded}
          wager={state.wager}
          answered={answered}
          canCheck={canCheck}
          canHint={canHint}
          canSkip={canSkip}
          hintsTaken={state.hints.length}
          dispatch={dispatch}
          onCheck={onCheck}
          onHint={onHint}
          onSkip={onSkip}
        />
      )}

      {showing && (
        <Feedback
          result={state.result!}
          onTryAgain={() => {
            // Focus goes back to the question: Try again removes itself,
            // and a keyboard user must not be stranded on a dead button.
            onTryAgain();
            questionRef.current?.focus();
          }}
          onSelfAssess={
            needsSelfAssess(state)
              ? (gotIt) => {
                  setSelfAssessed(true);
                  onSelfAssess(gotIt);
                }
              : undefined
          }
          selfAssessed={selfAssessed}
          onReport={onReport}
          onNext={onNext}
          // The handoff's CTA is "Continue"; the last question says what it
          // actually does, because "Continue" at the end of a quiz reads as
          // "there is more" and there is not.
          nextLabel={done + 1 >= total ? "Finish" : "Continue"}
          attemptLabel={
            state.result?.can_try_again
              ? `Attempt ${state.attempt} of ${MAX_ATTEMPTS}`
              : undefined
          }
        />
      )}
    </div>
  );
}

/**
 * The wager, Check, Hint and Skip.
 *
 * Split out of the session because it is the busiest branch there — and
 * because its one rule is easy to lose in a longer function: Check says WHY
 * it is dark, in the order a student will fix it.
 */
function ActionBar({
  wagerNeeded,
  wager,
  answered,
  canCheck,
  canHint,
  canSkip,
  hintsTaken,
  dispatch,
  onCheck,
  onHint,
  onSkip,
}: {
  wagerNeeded: boolean;
  wager: QuizV2Wager | null;
  answered: boolean;
  canCheck: boolean;
  canHint: boolean;
  canSkip: boolean;
  hintsTaken: number;
  dispatch: (event: QuizV2Event) => void;
  onCheck: () => void;
  onHint: () => void;
  onSkip: () => void;
}) {
  return (
    <>
      {wagerNeeded && (
        <QuizWagerBar value={wager} onChange={(w) => dispatch({ type: "answer/wager", wager: w })} />
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onCheck}
          disabled={!canCheck}
          className="rounded-sm bg-accent px-4 py-2 text-md text-bg disabled:opacity-50"
          data-testid="quiz-v2-check"
        >
          Check
        </button>
        {!canCheck && (
          <span className="text-xs text-text-muted" data-testid="quiz-v2-check-why">
            {/* In the order the student will do them: answer, then say how
                sure. Naming the wager while the question is still blank
                sends them to the wrong control. */}
            {!answered ? "Answer the question first." : "Say how sure you are first."}
          </span>
        )}
        <button
          type="button"
          onClick={() => {
            // Handoff ("Hints used: wager set to Unsure."): a student who
            // needed a hint cannot still claim Certain, and the alternative
            // would poison the calibration signal A127 is built on.
            dispatch({ type: "answer/wager", wager: "unsure" });
            onHint();
          }}
          disabled={!canHint}
          className="ml-auto rounded-sm border border-border px-3 py-1.5 text-md text-text disabled:opacity-50"
          data-testid="quiz-v2-hint"
        >
          Hint ({hintsTaken}/3)
        </button>
        {canSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="rounded-sm border border-border px-3 py-1.5 text-md text-text-muted"
            data-testid="quiz-v2-skip"
          >
            Skip
          </button>
        )}
      </div>
    </>
  );
}

/** The grader's part marks, in the shape a renderer marks its own parts with. */
function partMap(result: { feedback: { parts: { label: string; correct: boolean | null }[] } }) {
  const out: Record<string, boolean> = {};
  result.feedback.parts.forEach((part, i) => {
    // `null` ("not decided") is left OUT rather than written as false: a
    // renderer that drew it would mark something wrong that nobody judged.
    if (part.correct !== null) out[part.label || String(i)] = part.correct;
  });
  return out;
}
