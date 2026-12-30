/** Zoom of a document's pages. 100% is the file's own size. */

export const ZOOM_STEPS = [50, 75, 100, 125, 150, 200, 300] as const;

/** Filling the width, one whole page on screen, or a percentage. */
export type ZoomMode = "width" | "page" | number;

/** CSS pixels in a point, which a page is measured in. */
export const POINT = 96 / 72;

export interface Size { width: number; height: number }

/** The next step above (1) or below (-1) `percent`; null at the end. */
export function nextZoomStep(percent: number, direction: 1 | -1): number | null {
  // Fits are fractional: 99.8 counts as already at 100.
  const steps = direction === 1
    ? ZOOM_STEPS.filter(step => step > percent + 0.5)
    : ZOOM_STEPS.filter(step => step < percent - 0.5).reverse();
  return steps[0] ?? null;
}

/** How wide a page is drawn. `fit` fills the column, `room` is the height there is. */
export function zoomedWidth(mode: ZoomMode, page: Size, fit: number, room: number): number {
  if (typeof mode === "number") return Math.round((page.width * POINT * mode) / 100);
  if (mode === "width" || room <= 0) return fit;
  return Math.max(1, Math.min(fit, Math.floor((room * page.width) / page.height)));
}

export const percentOf = (width: number, page: Size) => (width / (page.width * POINT)) * 100;
