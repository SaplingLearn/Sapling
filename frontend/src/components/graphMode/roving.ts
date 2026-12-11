/**
 * The map's nodes are one tab stop (a roving tabindex): the arrow keys move
 * between them by where they sit, Home and End go to the first and the last.
 */
export type Spot = { id: string; x: number; y: number };

const AXES: Record<string, { dx: number; dy: number }> = {
  ArrowRight: { dx: 1, dy: 0 },
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowDown: { dx: 0, dy: 1 },
  ArrowUp: { dx: 0, dy: -1 },
};

/** Keys the map's nodes answer to. */
export const isRovingKey = (key: string) => key in AXES || key === "Home" || key === "End";

/**
 * The node a key moves to from `fromId`, or null when there is none that way.
 * An arrow picks the nearest node within 45° of it (a step off its line
 * counting twice a step along it), so Right stays on roughly the same row.
 */
export function nextSpot(spots: readonly Spot[], fromId: string | null, key: string): string | null {
  if (!spots.length) return null;
  if (key === "Home") return spots[0].id;
  if (key === "End") return spots[spots.length - 1].id;
  const axis = AXES[key];
  const from = spots.find((s) => s.id === fromId);
  if (!axis) return null;
  if (!from) return spots[0].id;
  // Nodes within 45° of the arrow first; any node on that side when none are.
  let best: { id: string; score: number } | null = null;
  for (const s of spots) {
    const along = (s.x - from.x) * axis.dx + (s.y - from.y) * axis.dy;
    if (s.id === from.id || along <= 0) continue;
    const across = Math.abs((s.x - from.x) * axis.dy + (s.y - from.y) * axis.dx);
    const score = along + 2 * across + (across > along ? OFF_CONE : 0);
    if (!best || score < best.score) best = { id: s.id, score };
  }
  return best?.id ?? null;
}

/** Ranks a node outside the arrow's cone after every node inside it. */
const OFF_CONE = 1e6;
