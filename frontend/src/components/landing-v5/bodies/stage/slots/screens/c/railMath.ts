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

/** Where a key moves focus from tile `index` of `count`, or null when the
 *  key is not the rail's or would go nowhere. */
export function keyTarget(key: string, index: number, count: number): number | null {
  if (index < 0 || count === 0) return null;
  const to = key === 'ArrowRight' ? index + 1 : key === 'ArrowLeft' ? index - 1 : key === 'Home' ? 0 : key === 'End' ? count - 1 : null;
  if (to === null || to < 0 || to >= count || to === index) return null;
  return to;
}
