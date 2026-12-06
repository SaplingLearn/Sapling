"use client";
// The loop screen's centred states: the four things it says instead of a
// conversation, and the one it says instead of a question. Each is one card,
// each offers the one action that can move it on.
//
// Moved out of LoopLearn.tsx unchanged: same copy, same classes, same testids.
import Link from "next/link";
import { CenteredCard } from "./CenteredCard";
import styles from "./LoopLearn.module.css";

/** The session list could not be read: nothing was started (spec §11.3). */
export function LoopSessionsError({ onRetry }: { onRetry: () => void }) {
  return (
    <CenteredCard testId="loop-sessions-error">
      <h2 className={`h-serif ${styles.cardTitle}`}>Couldn&apos;t load your sessions</h2>
      <p className={styles.cardText}>
        Nothing was started. Try again to pick up where you left off.
      </p>
      <button data-testid="loop-sessions-retry" className="btn btn--primary" onClick={onRetry}>
        Retry
      </button>
    </CenteredCard>
  );
}

/** Z61: courses are added in the Dashboard's course manager. */
export function LoopNoCourse() {
  return (
    <CenteredCard testId="loop-no-course">
      <h2 className={`h-serif ${styles.cardTitle}`}>Add a course to start learning</h2>
      <p className={`${styles.cardText} ${styles.flush}`}>
        The tutor works course by course — add one from your{" "}
        <Link data-testid="loop-no-course-link" href="/dashboard">dashboard</Link>.
      </p>
    </CenteredCard>
  );
}

/** A start that failed: the card offers a retry, never an empty probe. */
export function LoopStartError({ onRetry, disabled }: { onRetry: () => void; disabled: boolean }) {
  return (
    <CenteredCard testId="loop-start-error">
      <h2 className={`h-serif ${styles.cardTitle}`}>Couldn&apos;t start a session</h2>
      <p className={styles.cardText}>
        Nothing was started. Try again in a moment.
      </p>
      <button data-testid="loop-start-retry" className="btn btn--primary" disabled={disabled} onClick={onRetry}>
        Try again
      </button>
    </CenteredCard>
  );
}

/** A grade the server saved before its feedback stream ran: the student
 *  continues with that saved result and never answers again. */
export function LoopPendingGrade({ onRecover, busy }: { onRecover: () => void; busy: boolean }) {
  return (
    <CenteredCard testId="loop-pending-grade">
      <h2 className={`h-serif ${styles.cardTitle} ${styles.cardTitleLg}`}>Finish checking saved answer</h2>
      <p role="status" className={`${styles.cardText} ${styles.cardTextLoose}`}>
        Your answer was saved before checking finished. Continue with that saved result; you don&apos;t need to answer again.
      </p>
      <button type="button" data-testid="loop-recover-grade" className={`btn btn--primary ${styles.recoverBtn}`}
        disabled={busy} aria-busy={busy} onClick={onRecover}>
        {busy ? "Finishing check…" : "Finish checking saved answer"}
      </button>
    </CenteredCard>
  );
}
