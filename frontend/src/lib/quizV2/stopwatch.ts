/**
 * The quiz stopwatch (Phase 3 step 3; spec §9.5).
 *
 * The client counts and the server clamps. What makes this worth its own
 * module rather than a `setInterval` in a component is the pausing: a
 * stopwatch that kept running while the tab was hidden would tell a student
 * their five-minute quiz took two hours, and they would stop trusting every
 * number on the screen.
 *
 * Time is accumulated from a RUNNING ANCHOR rather than counted in ticks.
 * A tick counter drifts (a throttled background tab fires fewer of them) and
 * loses whatever happened between the last tick and a pause; an anchor plus
 * `Date.now()` is exact at every read, however irregular the ticks are.
 *
 * Pure: no timers, no DOM. The hook that drives it supplies `now`.
 */

/** §9.5: the server clamps per item to this, and so does the client — a
 *  number that will be rejected should not be shown as if it counted.
 *  Thirty minutes on one question is someone who walked away. */
export const MAX_ITEM_MS = 30 * 60 * 1000;

/** §9.5: the heartbeat, and on blur. */
export const HEARTBEAT_MS = 15_000;

export interface Stopwatch {
  /** Milliseconds banked from every previous run. */
  bankedMs: number;
  /** When the current run started, or null while paused. */
  startedAt: number | null;
  /** §9.2: the student can hide the display without pausing. Hiding is NOT
   *  pausing — the quiz is still timed, and the two must not be confused by
   *  a single `visible` flag doing both jobs. */
  hidden: boolean;
}

export const idle = (bankedMs = 0): Stopwatch => ({
  bankedMs,
  startedAt: null,
  hidden: false,
});

export const start = (watch: Stopwatch, now: number): Stopwatch =>
  watch.startedAt !== null ? watch : { ...watch, startedAt: now };

export const pause = (watch: Stopwatch, now: number): Stopwatch =>
  watch.startedAt === null
    ? watch
    : { ...watch, bankedMs: elapsed(watch, now), startedAt: null };

export const toggleHidden = (watch: Stopwatch): Stopwatch => ({
  ...watch,
  hidden: !watch.hidden,
});

/** The total so far, exact at any instant.
 *
 * Clamped at zero: a clock that moved backwards (an NTP correction, a laptop
 * waking) would otherwise produce a negative elapsed time and a nonsense
 * display.
 */
export const elapsed = (watch: Stopwatch, now: number): number =>
  watch.startedAt === null
    ? watch.bankedMs
    : watch.bankedMs + Math.max(0, now - watch.startedAt);

export const isRunning = (watch: Stopwatch): boolean => watch.startedAt !== null;

/** One item's time, clamped the way the server will clamp it. */
export const itemMs = (watch: Stopwatch, now: number): number =>
  Math.min(MAX_ITEM_MS, elapsed(watch, now));

/**
 * `m:ss`, or `h:mm:ss` past an hour.
 *
 * Fixed-width minutes and seconds so the display does not jitter as the
 * digits change — a number that shifts the layout every second is a number
 * that pulls the eye away from the question.
 */
export function format(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  const mm = String(minutes).padStart(hours > 0 ? 2 : 1, "0");
  return hours > 0
    ? `${hours}:${mm}:${String(seconds).padStart(2, "0")}`
    : `${mm}:${String(seconds).padStart(2, "0")}`;
}

/** How the pace reads against the type's budget (§4).
 *
 * Three states, not a percentage: a student mid-question does not need a
 * ratio, they need to know whether to hurry. `over` is deliberately
 * generous — the budget is a guide, and nagging someone who is thinking is
 * the opposite of what a study tool should do.
 */
export type Pace = "ahead" | "on-track" | "over";

export function pace(spentMs: number, budgetMs: number): Pace {
  if (budgetMs <= 0) return "on-track";
  const ratio = spentMs / budgetMs;
  if (ratio < 0.5) return "ahead";
  return ratio > 1.5 ? "over" : "on-track";
}
