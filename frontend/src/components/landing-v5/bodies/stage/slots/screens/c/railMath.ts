/**
 * The rail's arithmetic, pure so it is tested without a browser. `starts`
 * are the scroll positions that bring each tile to the rail's start, in
 * order (never decreasing: the last few may share the end of the range).
 */

/** Positions closer than this are the same place (sub-pixel layout). */
const SAME = 2;

/** The tile whose start is nearest `left`. */
export function nearestIndex(starts: readonly number[], left: number): number {
  let best = 0;
  starts.forEach((s, i) => {
    if (Math.abs(s - left) < Math.abs(starts[best] - left)) best = i;
  });
  return best;
}

/** Movement past this, released, always carries to a new tile. */
export const CARRY = 48;

/** Where a mouse drag that started at `from` and would end at `to` (its
 *  throw included) settles: the tile nearest `to`, but never back where it
 *  started once it has moved past CARRY (a short, deliberate drag goes on
 *  in its direction instead of being pulled back). */
export function settleIndex(starts: readonly number[], from: number, to: number): number {
  const near = nearestIndex(starts, to);
  if (Math.abs(to - from) < CARRY || near !== nearestIndex(starts, from)) return near;
  return stepIndex(starts, from, to > from ? 1 : -1);
}

/** The tile a paddle brings in: the first that starts past `left` going
 *  on, the last that starts before it going back. At either end, the end. */
export function stepIndex(starts: readonly number[], left: number, dir: 1 | -1): number {
  if (dir === 1) {
    const i = starts.findIndex((s) => s > left + SAME);
    return i === -1 ? starts.length - 1 : i;
  }
  for (let i = starts.length - 1; i >= 0; i--) if (starts[i] < left - SAME) return i;
  return 0;
}

/** What a key does on the focused rail, or null when it is not the rail's. */
export type RailMove = 'next' | 'prev' | 'first' | 'last';

export function railKey(key: string): RailMove | null {
  switch (key) {
    case 'ArrowRight':
      return 'next';
    case 'ArrowLeft':
      return 'prev';
    case 'Home':
      return 'first';
    case 'End':
      return 'last';
    default:
      return null;
  }
}
