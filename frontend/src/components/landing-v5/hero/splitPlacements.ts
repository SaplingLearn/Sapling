'use client';

/* ── Placement comparison (temporary) ─────────────────────────────────────
   Four placements of the split hero's two groups (the copy, and the tree
   with its meadow), compared live with SplitPicker (`/?hero=a&v=1..4`).
   Each moves one thing. When one is chosen, bake its values into HeroSplit
   and delete this file and SplitPicker. */
import { useCallback, useEffect, useState } from 'react';

export interface SplitPlacement {
  key: string;
  /** The picker's label, and what the placement changes. */
  name: string;
  axis: string;
  /** Classes placing the copy column: its left edge, width, and where its
   *  content stands up and down. */
  column: string;
  /** Where the ground under the tree stands, as a fraction of the height. */
  ground: number;
  /** How much larger than the original's the tree may be drawn. */
  maxScale: number;
  /** True: the tree's room may run under the copy below the copy's last line
   *  (the fit keeps every branch above that line clear of the column). False:
   *  the room never comes nearer the column than its right edge. */
  guard: boolean;
  /** The point the tree turns about and its room's half-width, as fractions
   *  of a `width`-pixel window. */
  tree: (width: number) => { axis: number; reach: number };
}

/** The original column's centre, as a fraction of the width: 9.7vw in, 34vw
 *  (at most 580px) wide. */
const lockupCentre = (w: number) => (Math.max(0.097 * w, 22) + Math.min(0.34 * w, 580) / 2) / w;
/** The size of the room that reaches from the point opposite that centre to
 *  2% short of the window's edge, turned about `shift` left of that point. */
const mirrorRoom = (shift: number) => (w: number) => {
  const c = lockupCentre(w);
  return { axis: 1 - c - shift, reach: c - 0.02 };
};

export const SPLIT_PLACEMENTS: readonly SplitPlacement[] = [
  {
    key: 'now',
    name: 'Now',
    axis: 'What is live: copy a quarter of the way down, tree low on the right',
    column: 'left-[max(9.7vw,_22px)] w-[min(34vw,_580px)] justify-start pt-[24svh]',
    ground: 0.78,
    maxScale: 1.7,
    guard: false,
    tree: mirrorRoom(0.035),
  },
  {
    key: 'level',
    name: 'Level',
    axis: 'Height: both groups centred on one line across the middle',
    column: 'left-[max(9.7vw,_22px)] w-[min(34vw,_580px)] justify-center',
    ground: 0.68,
    maxScale: 1.7,
    guard: false,
    tree: mirrorRoom(0.035),
  },
  {
    key: 'pair',
    name: 'Pair',
    axis: 'Gap: the copy moves in toward the tree, one unit with even outer margins',
    column: 'left-[max(13.5vw,_22px)] w-[min(34vw,_580px)] justify-start pt-[24svh]',
    ground: 0.78,
    maxScale: 1.7,
    guard: true,
    tree: mirrorRoom(0.028),
  },
  {
    key: 'tree',
    name: 'Tree-led',
    axis: 'Scale: smaller copy, a quarter larger tree filling the top right',
    column: 'left-[max(8vw,_22px)] w-[min(28vw,_480px)] justify-start pt-[24svh]',
    ground: 0.76,
    maxScale: 2.4,
    guard: true,
    tree: () => ({ axis: 0.655, reach: 0.3 }),
  },
];

/** The placement shown (an index), a setter that records it in the address
 *  bar (`?v=1..`), and a counter that bumps to re-mount it (replay). */
export function useSplitPlacement(): [number, (i: number) => void, number, () => void] {
  const [index, setIndex] = useState(0);
  const [mount, setMount] = useState(0);
  useEffect(() => {
    const v = Number(new URLSearchParams(window.location.search).get('v'));
    if (!(v >= 1 && v <= SPLIT_PLACEMENTS.length)) return;
    // The URL is only readable after mount (the page is server-rendered).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIndex(v - 1);
  }, []);
  const pick = useCallback((i: number) => {
    if (i < 0 || i >= SPLIT_PLACEMENTS.length) return;
    setIndex(i);
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(i + 1));
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);
  const replay = useCallback(() => setMount((m) => m + 1), []);
  return [index, pick, mount, replay];
}
