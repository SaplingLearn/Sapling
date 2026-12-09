"use client";

/**
 * Review what's due (§16), as one card on the quiz home.
 *
 * A quick review is not a saved list: it is the concepts the schedule says
 * are due, and Start builds an ordinary quiz on them. The two numbers a
 * student needs are on the card before they commit: how many questions, and
 * about how long.
 */

import React from "react";

import type { QuizV2ReviewPlan } from "@/lib/quizV2/types";

import { Raised } from "../kit";
import { dueLine } from "./launcherModel";

export interface DueCardProps {
  /** Null when nothing is due, or the read failed. */
  plan: QuizV2ReviewPlan | null;
  loading: boolean;
  busy: boolean;
  starting: boolean;
  onStart: () => void;
  /** `?reviews=1`: the page was opened for this card, so it takes focus. */
  focused?: boolean;
}

export function DueCard({ plan, loading, busy, starting, onStart, focused = false }: DueCardProps) {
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
      className="card flex min-w-0 flex-col gap-3 p-6 outline-none focus-visible:border-accent"
      data-testid="quiz-v2-due-card"
    >
      <h2 id={headingId} className="h-serif m-0 text-2xl text-text">
        Review what&apos;s due
      </h2>
      {loading ? (
        <p role="status" className="m-0 text-md text-text-muted" data-testid="quiz-v2-due-loading">
          Checking what&apos;s due…
        </p>
      ) : due.length === 0 ? (
        <p className="m-0 text-md text-text-muted" data-testid="quiz-v2-due-none">
          Nothing due right now
        </p>
      ) : (
        <>
          <p className="m-0 text-lg font-semibold text-text" data-testid="quiz-v2-due-meta">
            {dueLine(plan!)}
          </p>
          <p className="m-0 text-md text-text-dim">
            Questions you missed and topics you haven&apos;t been tested on in a while.
          </p>
          {/* The backlog, only when this review does not clear it. */}
          {plan!.due_total > due.length && (
            <p className="m-0 text-sm text-text-muted" data-testid="quiz-v2-due-backlog">
              {due.length} of {plan!.due_total} concepts due
            </p>
          )}
          <Raised
            tone="info"
            fill="solid"
            onClick={onStart}
            disabled={busy}
            className="self-start"
            data-testid="quiz-v2-due-start"
          >
            {starting ? "Starting…" : "Start quick review"}
          </Raised>
        </>
      )}
    </section>
  );
}
