// When a paused or used-up limit comes back, in the reader's own clock.
// Shared by the learning loop's pause banners (components/learn/) and
// Settings → AI plan.

const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;

/** Whole local calendar days from `now`'s date to `at`'s. */
const daysAhead = (at: Date, now: Date) =>
  Math.round(
    (new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()
      - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / MS_PER_DAY,
  );

/** "3:00 PM" when the reset is today, "Tue 3:00 PM" within the week, and
 *  "Dec 1, 7:00 PM" further out (#866 K18: the monthly cap lifts on the 1st, and
 *  a bare weekday weeks away read as this week's). */
export function formatResetAt(resetAt: string, now: Date = new Date()): string {
  const at = new Date(resetAt);
  if (Number.isNaN(at.getTime())) return "later";
  const days = daysAhead(at, now);
  const day = days === 0 ? {} : days > 0 && days < DAYS_PER_WEEK ? { weekday: "short" as const } : { month: "short" as const, day: "numeric" as const };
  return at.toLocaleString(undefined, { ...day, hour: "numeric", minute: "2-digit" });
}

/** The one sentence for "today's AI limit is used up" (#866 K11): the tutor's
 *  pause and Settings → AI plan say it in the same words. */
export function aiLimitReachedMessage(resetAt: string | null, now: Date = new Date()): string {
  return `You've reached today's limit for AI features. It resets ${resetAt ? `at ${formatResetAt(resetAt, now)}` : "tomorrow"}.`;
}
