/**
 * The dashboard ↔ Graph Mode transition (build spec "The transition", U20,
 * M37), as pure functions: no DOM, no clock of its own. The frame loop hands
 * in `k` (frames at 60fps, `camera.frameK`), the callers do the drawing.
 *
 * One number runs each crossing: `run`, 0 at the click and 1 when it is over,
 * eased like the camera. `graphModeness` turns it into how much of Graph
 * Mode is showing, which is what places, looks and sizes are blended by.
 */
import type { Pt } from "./camera";

/** The dashboard's cards leave: the prototype's `.dash.off`. */
export const CARDS_FADE_MS = 350;
export const CARDS_SLIDE_MS = 450;
export const CARDS_SLIDE_PX = 28;
export const CARDS_EASE = "cubic-bezier(.4,0,1,1)";

/** Going in, the page changes once the cards are invisible. */
export const PAGE_CHANGE_MS = CARDS_FADE_MS;
/** Coming back, it changes when the run is this far. */
export const EXIT_AT = 0.98;
/** A run this far is over: what is left to travel is under a pixel. */
export const SETTLED_AT = 0.999;
/** No hand-off, or the window changed size since entry: a plain fade. */
export const PLAIN_FADE_MS = 250;
/** Reduced motion: cards and panels swap with this fade, nothing travels. */
export const REDUCED_FADE_MS = 150;

export type Direction = "in" | "out";
export type Mode = "morph" | "fade" | "reduced";
export type Size = { w: number; h: number };
export type Box = { left: number; top: number; width: number; height: number };
export type GraphView = { tx: number; ty: number; scale: number };

/** The camera's ease for `k` frames: 1 − .92^k. */
export const progressEase = (k: number) => 1 - Math.pow(0.92, Math.max(0, k));

/** One frame of the run: p += (1 − p)(1 − .92^k). About 95% in 0.6s. */
export function stepProgress(p: number, k: number): number {
  return p + (1 - p) * progressEase(k);
}

/** One frame of the size ease (the prototype's `nsF`), toward 1. */
export function stepSize(nsF: number, k: number): number {
  return nsF + (1 - nsF) * Math.min(1, 0.05 * Math.max(0, k));
}

/** How much of Graph Mode shows: the run going in, what is left of it coming back. */
export function graphModeness(direction: Direction, run: number): number {
  return direction === "in" ? run : 1 - run;
}

/** The two looks' weights: the dashboard's fades out as Graph Mode's fades in. */
export function crossfade(p: number): { dash: number; gm: number } {
  const gm = Math.max(0, Math.min(1, p));
  return { dash: 1 - gm, gm };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function lerpPt(a: Pt, b: Pt, t: number): Pt {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

/** A node's radius on the way: the dashboard's, toward Graph Mode's, by `nsF`. */
export function radiusAt(dashR: number, gmR: number, nsF: number): number {
  return lerp(dashR, gmR, Math.max(0, Math.min(1, nsF)));
}

/** When the page changes: .35s after the click going in, at 98% coming back. */
export function shouldChangePage(direction: Direction, elapsedMs: number, run: number): boolean {
  return direction === "in" ? elapsedMs >= PAGE_CHANGE_MS : run > EXIT_AT;
}

export const sameWindow = (a: Size, b: Size) => Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1;

/** Which crossing to play. */
export function chooseMode(o: { handOff: boolean; windowChanged: boolean; reduced: boolean }): Mode {
  if (o.reduced) return "reduced";
  return o.handOff && !o.windowChanged ? "morph" : "fade";
}

/** How long a crossing without a morph fades for. */
export const fadeMs = (mode: Mode) => (mode === "reduced" ? REDUCED_FADE_MS : PLAIN_FADE_MS);

/** The dashboard graph's own pan and zoom, off its `translate(tx, ty) scale(s)`. */
export function parseView(transform: string | null | undefined): GraphView {
  const t = /translate\(\s*(-?[\d.e+-]+)[\s,]+(-?[\d.e+-]+)\s*\)/.exec(transform ?? "");
  const s = /scale\(\s*(-?[\d.e+-]+)/.exec(transform ?? "");
  const scale = s ? Number(s[1]) : 1;
  return { tx: t ? Number(t[1]) : 0, ty: t ? Number(t[2]) : 0, scale: Number.isFinite(scale) && scale !== 0 ? scale : 1 };
}

/** A window point → the dashboard drawing's own units (inside its pan and zoom). */
export function toGraphUnits(screen: Pt, svg: Pick<Box, "left" | "top">, view: GraphView): Pt {
  return { x: (screen.x - svg.left - view.tx) / view.scale, y: (screen.y - svg.top - view.ty) / view.scale };
}

/** The reverse: the dashboard drawing's units → the window. */
export function fromGraphUnits(p: Pt, svg: Pick<Box, "left" | "top">, view: GraphView): Pt {
  return { x: svg.left + view.tx + p.x * view.scale, y: svg.top + view.ty + p.y * view.scale };
}

/** One drawn link, as it hangs between its two nodes: each end's offset from
 *  its node's centre, and the angle between the centres when it was read. */
export type LinkHold = { source: string; target: string; o1: Pt; o2: Pt; angle: number };

const rot = (p: Pt, a: number): Pt => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });

/** Read a link's hold from its ends and its nodes' centres (all in one space). */
export function holdLink(source: string, target: string, a: Pt, b: Pt, end1: Pt, end2: Pt): LinkHold {
  return {
    source, target,
    o1: { x: end1.x - a.x, y: end1.y - a.y },
    o2: { x: end2.x - b.x, y: end2.y - b.y },
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

/**
 * Where a held link's ends go once its nodes have moved to `a` and `b` and
 * grown by `fa` and `fb`: the offsets turn with the line between the centres
 * and scale with their node. With nothing moved it returns the ends as read.
 */
export function linkEnds(hold: LinkHold, a: Pt, b: Pt, fa = 1, fb = 1): [Pt, Pt] {
  const turn = Math.atan2(b.y - a.y, b.x - a.x) - hold.angle;
  const p1 = rot(hold.o1, turn);
  const p2 = rot(hold.o2, turn);
  return [
    { x: a.x + p1.x * fa, y: a.y + p1.y * fa },
    { x: b.x + p2.x * fb, y: b.y + p2.y * fb },
  ];
}

/**
 * Which two nodes a drawn link runs between, from its ends alone (the
 * dashboard's links carry no ids). Among each end's nearest nodes, the pair
 * whose centres the ends sit closest to in line with.
 */
export function linkNodes(end1: Pt, end2: Pt, nodes: readonly { id: string; x: number; y: number; r: number }[]): [string, string] | null {
  if (nodes.length < 2) return null;
  const near = (p: Pt) => [...nodes].sort((m, n) => Math.hypot(m.x - p.x, m.y - p.y) - m.r - (Math.hypot(n.x - p.x, n.y - p.y) - n.r)).slice(0, 4);
  let best: [string, string] | null = null;
  let score = Infinity;
  for (const a of near(end1)) {
    for (const b of near(end2)) {
      if (a.id === b.id) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      // Each end's distance off the line between the centres, plus how far
      // it sits from its own node's rim.
      const off = (p: Pt) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
      const rim = Math.abs(Math.hypot(end1.x - a.x, end1.y - a.y) - a.r) + Math.abs(Math.hypot(end2.x - b.x, end2.y - b.y) - b.r);
      const sc = off(end1) + off(end2) + rim;
      if (sc < score) {
        score = sc;
        best = [a.id, b.id];
      }
    }
  }
  return best;
}
