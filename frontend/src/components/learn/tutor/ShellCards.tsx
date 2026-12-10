"use client";
// The cards the Tutor's session column shows in place of a conversation:
// the sessions could not be read, there is no course, a start failed, or an
// answer was saved before its grade (moved out of LoopLearn.tsx unchanged).
import Link from "next/link";
import React from "react";
import type { LoopBudgetPause } from "@/lib/api";
import { tutorPauseMessage } from "../BudgetPausedBanner";
import { CenteredCard } from "../CenteredCard";
import styles from "../LoopLearn.module.css";

import { Button } from "@/components/ui";

export function SessionsErrorCard({ onRetry }: { onRetry: () => void }) {
  return (
    <CenteredCard testId="loop-sessions-error">
      <h2 className={`h-serif ${styles.cardTitle}`}>Couldn&apos;t load your sessions</h2>
      <p className={styles.cardText}>Nothing was started. Try again to pick up where you left off.</p>
      <Button data-testid="loop-sessions-retry" variant="primary" onClick={onRetry}>Retry</Button>
    </CenteredCard>
  );
}

export function NoCourseCard() {
  return (
    <CenteredCard testId="loop-no-course">
      <h2 className={`h-serif ${styles.cardTitle}`}>Add a course to start learning</h2>
      <p className={`${styles.cardText} ${styles.flush}`}>
        {/* Z61: courses are added in the Dashboard's course manager */}
        The tutor works course by course — add one from your{" "}
        <Link data-testid="loop-no-course-link" href="/dashboard">dashboard</Link>.
      </p>
    </CenteredCard>
  );
}

/** A start that failed; a budget pause (`paused`) says why, and when it lifts. */
export function StartErrorCard({ starting, onRetry, paused = null }: { starting: boolean; onRetry: () => void; paused?: LoopBudgetPause | null }) {
  return (
    <CenteredCard testId="loop-start-error">
      <h2 className={`h-serif ${styles.cardTitle}`}>Couldn&apos;t start a session</h2>
      {paused ? (
        <p role="status" data-testid="loop-budget-paused" data-reset-at={paused.resetAt ?? ""} data-session-capped={paused.sessionCapped ? "true" : "false"}
          className={styles.cardText}>{tutorPauseMessage(paused.resetAt, paused.sessionCapped, paused.pauseNovice, paused.aiLimit)}</p>
      ) : <p className={styles.cardText}>Nothing was started. Try again in a moment.</p>}
      <Button data-testid="loop-start-retry" variant="primary" disabled={starting} onClick={onRetry}>Try again</Button>
    </CenteredCard>
  );
}

export function PendingGradeCard({ busy, onRecover }: { busy: boolean; onRecover: () => void }) {
  return (
    <CenteredCard testId="loop-pending-grade">
      <h2 className={`h-serif ${styles.cardTitle} ${styles.cardTitleLg}`}>Finish checking saved answer</h2>
      <p role="status" className={`${styles.cardText} ${styles.cardTextLoose}`}>
        Your answer was saved before checking finished. Continue with that saved result; you don&apos;t need to answer again.
      </p>
      <Button data-testid="loop-recover-grade" variant="primary" className={styles.recoverBtn}
        disabled={busy} aria-busy={busy} onClick={onRecover}>
        {busy ? "Finishing check…" : "Finish checking saved answer"}
      </Button>
    </CenteredCard>
  );
}
