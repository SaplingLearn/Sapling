"use client";

/**
 * Due for review (§16), as one of the quiz home's two small cards.
 *
 * A quick review is not a saved list: it is the concepts the schedule says
 * are due, and Start builds an ordinary quiz on them. The two numbers a
 * student needs are on the card before they commit: how many questions, and
 * about how long.
 */

import React from "react";

import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { QuizV2ReviewPlan } from "@/lib/quizV2/types";

import { conceptCount, questionCount } from "./launcherModel";

export interface DueCardProps {
  /** Null when nothing is due, or the read failed. */
  plan: QuizV2ReviewPlan | null;
  loading: boolean;
  busy: boolean;
  starting: boolean;
  onStart: () => void;
  /** `?reviews=1`: the page was opened for this card, so it takes focus. */
  focused?: boolean;
  className?: string;
}

export function DueCard({ plan, loading, busy, starting, onStart, focused = false, className }: DueCardProps) {
  const headingId = React.useId();
  const ref = React.useRef<HTMLElement>(null);
  const due = plan?.due ?? [];

  // Once, when the card first has something to say: a focus that landed on
  // "Checking…" would be announced and then replaced.
  const landed = React.useRef(false);
  React.useEffect(() => {
    if (!focused || loading || landed.current) return;
    landed.current = true;
    ref.current?.scrollIntoView?.({ block: "center" });
    ref.current?.focus({ preventScroll: true });
  }, [focused, loading]);

  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className={cn(
        "card flex min-w-0 flex-col gap-1.5 px-4.5 py-4 outline-none focus-visible:border-accent",
        className,
      )}
      data-testid="quiz-v2-due-card"
    >
      <h2 id={headingId} className="m-0 font-sans text-xs font-semibold text-text-muted">
        Due for review
      </h2>
      {loading ? (
        <p role="status" className="m-0 text-md text-text-muted" data-testid="quiz-v2-due-loading">
          Checking what&apos;s due…
        </p>
      ) : due.length === 0 ? (
        <>
          <p className="h-serif m-0 text-4xl leading-tight text-text">All caught up</p>
          <p className="m-0 text-md text-text-muted" data-testid="quiz-v2-due-none">
            Nothing due right now
          </p>
        </>
      ) : (
        <>
          <p className="h-serif m-0 text-4xl leading-tight text-text tabular-nums" data-testid="quiz-v2-due-meta">
            {questionCount(plan!.questions)}
          </p>
          <p className="m-0 text-md text-text-muted">
            {conceptCount(due.length)} · about {plan!.minutes} min
          </p>
          {/* The backlog, only when this review does not clear it. */}
          {plan!.due_total > due.length && (
            <p className="m-0 text-sm text-text-muted" data-testid="quiz-v2-due-backlog">
              {due.length} of {plan!.due_total} concepts due
            </p>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={onStart}
            disabled={busy}
            className="mt-auto self-start"
            data-testid="quiz-v2-due-start"
          >
            {starting ? "Starting…" : "Start review"}
          </Button>
        </>
      )}
    </section>
  );
}
