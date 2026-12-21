/**
 * "Paused 2 hours ago": when an unfinished quiz was left, for the Quizzes
 * page's resume card.
 */

import type { QuizV2Resumable } from "./types";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "Paused 2 hours ago", in the one unit that reads naturally.
 *
 * Coarse on purpose: the student is deciding whether to pick a quiz back
 * up, and "Paused 2 hours ago" answers that where "Paused 2 hours and 14
 * minutes ago" is just a longer way to say the same thing.
 */
export function pausedLabel(at: string | null | undefined, now: number): string | null {
  if (!at) return null;
  const then = Date.parse(at);
  if (Number.isNaN(then)) return null;
  const ago = now - then;
  if (ago < 0) return null;
  if (ago < HOUR) {
    const mins = Math.max(1, Math.round(ago / MINUTE));
    return `Paused ${mins} minute${mins === 1 ? "" : "s"} ago`;
  }
  if (ago < DAY) {
    const hours = Math.round(ago / HOUR);
    return `Paused ${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  const days = Math.round(ago / DAY);
  return `Paused ${days} day${days === 1 ? "" : "s"} ago`;
}

/** When the student actually stopped, best known. */
export function pausedAt(session: NonNullable<QuizV2Resumable["session"]>): string | null {
  return session.abandoned_at ?? session.started_at ?? session.created_at ?? null;
}
