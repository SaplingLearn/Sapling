/**
 * Where the reading graphic looks: which part of a page fills the sheet, and
 * the arc a lifted word takes to the tree. Pure geometry (ReadingScene draws).
 */
import type { PageBox } from "@/lib/pdf/openPdf";

export interface Size { width: number; height: number }

/** The page is drawn as wide as the sheet, moved by (x, y) px and scaled from its top left. */
export interface Camera { x: number; y: number; scale: number }

/** A tall page is shown through a window this shape: near enough to read. */
export const SHEET_MIN_ASPECT = 4 / 3;
/** Pages are drawn this much larger than the sheet, so a close-up stays sharp. */
export const MAX_ZOOM = 1.8;
/** How tall, in px, a line of words should be in a close-up. */
const READABLE_LINE = 24;
/** Words never fill more of the sheet's width than this. */
const WIDEST = 0.86;

export function sheetAspect(page: Size): number {
  return Math.max(SHEET_MIN_ASPECT, page.width / page.height);
}

/** The largest sheet of `aspect` that fits. */
export function fitSheet(room: Size, aspect: number): Size {
  const width = Math.max(0, Math.min(room.width, room.height * aspect));
  return { width, height: width / aspect };
}

/** How far a page taller than the sheet has to move up to show its end. */
export function readTo(page: Size, sheet: Size): Camera {
  const drawn = (sheet.width * page.height) / page.width;
  return { x: 0, y: Math.min(0, sheet.height - drawn), scale: 1 };
}

/** Moves in on the words until they can be read, without leaving the page. */
export function closeUp(boxes: readonly PageBox[], page: Size, sheet: Size): Camera {
  if (!boxes.length || !sheet.width) return { x: 0, y: 0, scale: 1 };
  const drawn = (sheet.width * page.height) / page.width;
  const x0 = Math.min(...boxes.map(b => b.x)) * sheet.width;
  const x1 = Math.max(...boxes.map(b => b.x + b.w)) * sheet.width;
  const y0 = Math.min(...boxes.map(b => b.y)) * drawn;
  const y1 = Math.max(...boxes.map(b => b.y + b.h)) * drawn;
  const line = Math.max(...boxes.map(b => b.h)) * drawn;
  const scale = Math.max(1, Math.min(
    MAX_ZOOM, READABLE_LINE / Math.max(1, line), (sheet.width * WIDEST) / Math.max(1, x1 - x0),
  ));
  const within = (wanted: number, full: number, room: number) =>
    Math.min(0, Math.max(Math.min(0, room - full), wanted));
  return {
    x: within(sheet.width / 2 - ((x0 + x1) / 2) * scale, sheet.width * scale, sheet.width),
    y: within(sheet.height / 2 - ((y0 + y1) / 2) * scale, drawn * scale, sheet.height),
    scale,
  };
}

export interface Point { x: number; y: number }

/** The arc's height as a share of its length, and its most, in px. */
const ARC_RISE = 0.24;
const ARC_MAX = 96;
const ARC_STEPS = 16;
/** The size words shrink to as they become a leaf. */
const LANDED_SCALE = 0.22;

/** Keyframes that carry something from where it is, by `to`, along a gentle arc. */
export function arcFrames(to: Point): { transform: string; opacity: number; offset: number }[] {
  const rise = Math.min(ARC_MAX, Math.hypot(to.x, to.y) * ARC_RISE);
  const bend = { x: to.x / 2, y: to.y / 2 - rise };
  return Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const t = i / ARC_STEPS;
    const x = 2 * (1 - t) * t * bend.x + t * t * to.x;
    const y = 2 * (1 - t) * t * bend.y + t * t * to.y;
    // Held at reading size for the first half, then down to a leaf.
    const s = t < 0.5 ? 1 : 1 - (1 - LANDED_SCALE) * ((t - 0.5) / 0.5) ** 1.5;
    return {
      transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(3)})`,
      opacity: t < 0.85 ? 1 : Number(((1 - t) / 0.15).toFixed(2)),
      offset: t,
    };
  });
}
