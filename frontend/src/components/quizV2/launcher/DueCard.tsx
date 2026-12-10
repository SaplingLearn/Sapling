"use client";

/**
 * Due for review (§16), as one of the quiz home's two small cards.
 *
 * A quick review is not a saved list: it is the concepts the schedule says
 * are due, and Start builds an ordinary quiz on them. What a student needs
 * before they commit is on the card, each number once: how many questions,
 * how many concepts (of how many due, when this review does not clear the
 * backlog), and about how long.
 */

import React from "react";

import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/plural";
import type { QuizV2ReviewPlan } from "@/lib/quizV2/types";

import { FIGURE, HomeButton, HomeCard, NOTE } from "./homeKit";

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
  const ref = React.useRef<HTMLElement>(null);
  const due = plan?.due ?? [];

  // Once, when the card first has something to say: a focus that landed on
  // the loading card would be announced and then replaced.
  const landed = React.useRef(false);
  React.useEffect(() => {
    if (!focused || loading || landed.current) return;
    landed.current = true;
    ref.current?.scrollIntoView?.({ block: "center" });
    ref.current?.focus({ preventScroll: true });
  }, [focused, loading]);

  return (
    <HomeCard
      ref={ref}
      tabIndex={-1}
      title="Due for review"
      aria-busy={loading || undefined}
      className={cn("outline-none", className)}
      bodyClassName="group-focus-visible/tile:border-accent"
      testid="quiz-v2-due-card"
    >
      {loading ? (
        <DueLoading />
      ) : !plan || due.length === 0 ? (
        <div className="flex flex-col gap-1" data-testid="quiz-v2-due-none">
          <p className={FIGURE}>All caught up</p>
          <p className={NOTE}>Concepts you practise come back here when it is time to review them.</p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <p className={FIGURE} data-testid="quiz-v2-due-meta">
              {plural(plan.questions, "question")}
            </p>
            <p className={NOTE}>
              {/* The backlog, only when this review does not clear it. */}
              {plan.due_total > due.length ? (
                <span data-testid="quiz-v2-due-backlog">
                  {due.length} of {plan.due_total} concepts due
                </span>
              ) : (
                plural(due.length, "concept")
              )}
              {" · "}about {plan.minutes} min
            </p>
          </div>
          <HomeButton onClick={onStart} disabled={busy} className="mt-auto self-start" data-testid="quiz-v2-due-start">
            {starting ? "Starting…" : "Start review"}
          </HomeButton>
        </>
      )}
    </HomeCard>
  );
}

/** The card's own shapes while the schedule is read: figure, note, button. */
function DueLoading() {
  return (
    <div role="status" aria-label="Checking what's due" className="flex flex-1 flex-col gap-4" data-testid="quiz-v2-due-loading">
      <div className="flex flex-col gap-2">
        <Skeleton width={148} height={32} />
        <Skeleton width={172} height={13} />
      </div>
      <Skeleton width={124} height={40} className="mt-auto" />
    </div>
  );
}
