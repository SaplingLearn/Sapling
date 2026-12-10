/**
 * Where a tour step draws: the spotlight around its target, and the card
 * beside it. Pure geometry in viewport pixels, so every rule is tested
 * without a page.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  w: number;
  h: number;
}

export type Side = "bottom" | "top" | "right" | "left";

export interface Placement {
  x: number;
  y: number;
  /** The card's side of the spotlight; null when nothing fits and the card is
   *  pinned to the bottom of the screen, over the spotlight. */
  side: Side | null;
  /** Where the arrow meets the card, from its left edge (top/bottom) or top
   *  edge (left/right). */
  arrow: number;
}

/** Room between the target and the spotlight's edge. */
export const SPOT_PAD = 6;
/** Between the spotlight and the card: the arrow's reach and a breath. */
export const CARD_GAP = 14;
/** The least room left between the card, or the spotlight, and the screen's edge. */
export const EDGE = 12;
/** The arrow never sits on the card's rounded corner. */
const ARROW_INSET = 20;

const ORDER: readonly Side[] = ["bottom", "top", "right", "left"];

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** The spotlight: the target and its padding, kept on screen. */
export function spotFor(target: Box, view: Size, pad = SPOT_PAD): Box {
  const inset = EDGE / 2;
  const x0 = Math.max(inset, target.x - pad);
  const y0 = Math.max(inset, target.y - pad);
  const x1 = Math.min(view.w - inset, target.x + target.w + pad);
  const y1 = Math.min(view.h - inset, target.y + target.h + pad);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

function fits(side: Side, spot: Box, card: Size, view: Size): boolean {
  switch (side) {
    case "bottom":
      return spot.y + spot.h + CARD_GAP + card.h <= view.h - EDGE;
    case "top":
      return spot.y - CARD_GAP - card.h >= EDGE;
    case "right":
      return spot.x + spot.w + CARD_GAP + card.w <= view.w - EDGE && card.h <= view.h - 2 * EDGE;
    case "left":
      return spot.x - CARD_GAP - card.w >= EDGE && card.h <= view.h - 2 * EDGE;
  }
}

function at(side: Side, spot: Box, card: Size, view: Size): Placement {
  if (side === "bottom" || side === "top") {
    const centre = spot.x + spot.w / 2;
    const x = clamp(centre - card.w / 2, EDGE, view.w - card.w - EDGE);
    const y = side === "bottom" ? spot.y + spot.h + CARD_GAP : spot.y - CARD_GAP - card.h;
    return { x, y, side, arrow: clamp(centre - x, ARROW_INSET, card.w - ARROW_INSET) };
  }
  const middle = spot.y + spot.h / 2;
  const y = clamp(middle - card.h / 2, EDGE, view.h - card.h - EDGE);
  const x = side === "right" ? spot.x + spot.w + CARD_GAP : spot.x - CARD_GAP - card.w;
  return { x, y, side, arrow: clamp(middle - y, ARROW_INSET, card.h - ARROW_INSET) };
}

/** What else the card should stay off. */
export interface KeepClear {
  /** The control to press, when it is smaller than the spotlight. */
  clear?: Box;
  /** Other controls the student may still need (a dialog's Cancel). */
  controls?: readonly Box[];
  /** A dialog the step points into: the card sits outside it when it can. */
  within?: Box;
}

/** How much of `b` a card at `p` hides. */
function hidden(p: Placement, card: Size, b: Box): number {
  const w = Math.min(p.x + card.w, b.x + b.w) - Math.max(p.x, b.x);
  const h = Math.min(p.y + card.h, b.y + b.h) - Math.max(p.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * The card's place: the preferred side when it fits, then below, above,
 * right and left (with `only`, the preferred side alone), passing over a
 * side that would hide one of `keep.controls`, then one that sits more over
 * `keep.within`. When no side has room (a target as big as the screen, or a
 * phone), the card is pinned to the bottom edge with no arrow: centred, or
 * under the spotlight with `only`.
 */
export function placeCard(spot: Box, card: Size, view: Size, prefer?: Side, only = false, keep: KeepClear = {}): Placement {
  const order = only && prefer ? [prefer] : prefer ? [prefer, ...ORDER.filter(s => s !== prefer)] : ORDER;
  const { clear, controls = [], within } = keep;
  // The first side that fits, among those hiding the fewest controls, then
  // the least of the dialog: with nothing to keep clear, simply the first.
  let best: Placement | null = null;
  let bestCost = Infinity;
  for (const side of order) {
    if (!fits(side, spot, card, view)) continue;
    const p = at(side, spot, card, view);
    const cost = controls.filter(c => hidden(p, card, c) > 0).length * view.w * view.h + (within ? hidden(p, card, within) : 0);
    if (cost < bestCost) {
      best = p;
      bestCost = cost;
    }
    if (cost === 0) break;
  }
  // Every side hides one of the dialog's controls: beside the dialog itself,
  // with no arrow, when that hides none and leaves the target clear.
  if (within && bestCost >= view.w * view.h) {
    for (const p of besideBox(within, spot, card, view)) {
      if (hidden(p, card, spot) > 0 || controls.some(c => hidden(p, card, c) > 0)) continue;
      return p;
    }
  }
  if (best) return best;
  // Pinned to the bottom edge: under the spotlight when the card must stay
  // on that side of it, else in the middle. Never over `clear` (the control
  // to press) when the top edge leaves it free.
  const centre = only ? spot.x + spot.w / 2 : view.w / 2;
  const x = clamp(centre - card.w / 2, EDGE, view.w - card.w - EDGE);
  const bottom = Math.max(EDGE, view.h - card.h - EDGE);
  const covers = (y: number) => !!clear && y < clear.y + clear.h && y + card.h > clear.y;
  const y = covers(bottom) && !covers(EDGE) ? EDGE : bottom;
  return { x, y, side: null, arrow: 0 };
}

/** Left of a dialog, right of it, above, then below: level with the spotlight, kept on screen. */
function besideBox(box: Box, spot: Box, card: Size, view: Size): Placement[] {
  const x = (v: number) => clamp(v, EDGE, view.w - card.w - EDGE);
  const y = (v: number) => clamp(v, EDGE, view.h - card.h - EDGE);
  const level = y(spot.y + spot.h / 2 - card.h / 2);
  const under = x(spot.x + spot.w / 2 - card.w / 2);
  return [
    { x: x(box.x - CARD_GAP - card.w), y: level, side: null, arrow: 0 },
    { x: x(box.x + box.w + CARD_GAP), y: level, side: null, arrow: 0 },
    { x: under, y: y(box.y - CARD_GAP - card.h), side: null, arrow: 0 },
    { x: under, y: y(box.y + box.h + CARD_GAP), side: null, arrow: 0 },
  ];
}

/** A welcome in the middle of the screen: no side, no arrow. */
export function centerCard(card: Size, view: Size): Placement {
  return {
    x: clamp((view.w - card.w) / 2, EDGE, view.w - card.w - EDGE),
    y: clamp((view.h - card.h) / 2, EDGE, view.h - card.h - EDGE),
    side: null,
    arrow: 0,
  };
}

/** The focal point's reach: how far its rings grow out past the control's own frame. */
export const RIPPLE = 10;

/** Whether the whole target is on screen (with a margin), so nothing needs scrolling. */
export function onScreen(target: Box, view: Size): boolean {
  return target.y >= EDGE && target.x >= 0 && target.y + target.h <= view.h - EDGE && target.x + target.w <= view.w;
}

/** Two measurements of the same place: within half a pixel. */
export function sameBox(a: Box, b: Box): boolean {
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
}
