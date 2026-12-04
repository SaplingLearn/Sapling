/**
 * The semester timeline's shared pieces: its type (the stage rail's voice,
 * one step smaller, so five names share a line), the stops' positions on
 * the rule, and the state a pick leaves behind.
 */
import { STOPS } from '@/lib/landing/slots/start-a/stops';

/** A stop's name: the kit's list-name face, at 18 to 22 px. */
export const STOP_NAME = 'font-display text-[length:clamp(1.125rem,_1.5vw,_1.375rem)] font-semibold leading-[1.25] tracking-[-0.01em]';
/** A stop's week, over its mark. */
export const STOP_WEEK = 'text-base font-medium leading-5 text-moss-700 tabular-nums';

/** Where a stop sits on the rule (0..1): the first four a fifth apart from
 *  the left, finals at the far end, so the long run from week 6 to week 15
 *  reads as the longest stretch. */
export const stopAt = (i: number) => (i >= STOPS.length - 1 ? 1 : i / STOPS.length);

/** The fill's travel, and the mark's change, in ms: the page's slow step. */
export const FILL_MS = 420;

/**
 * When a mark changes on a pick from stop `from` to stop `to`: as the fill's
 * end passes it (forward, it fills; back, it empties). The fill eases out
 * (fast first), so the delay is about the time the curve takes to cover
 * that share of the distance; the last few percent, which the eye does not
 * see, are left out, so the picked stop's mark lands as the line does.
 */
export function markDelay(k: number, from: number, to: number): number {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  if (from === to || k < lo || k > hi) return 0;
  const span = Math.abs(stopAt(to) - stopAt(from));
  const share = Math.min(0.95, Math.abs(stopAt(k) - stopAt(from)) / span);
  return Math.round(FILL_MS * (1 - Math.pow(1 - share, 0.25)));
}

/** A stop's mark: passed or the one shown (filled), or still ahead. */
export const markClass = (k: number, active: number) =>
  k < active
    ? 'border-moss-900 bg-moss-900'
    : k === active
      ? 'border-moss-900 bg-moss-900 ring-4 ring-moss-200'
      : 'border-moss-300 bg-bg group-hover:border-moss-700';
