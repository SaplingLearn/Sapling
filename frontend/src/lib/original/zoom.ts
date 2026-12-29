// Zoom and page-number arithmetic for the original-document page. Zoom is a
// percentage of the file's own size.

export const ZOOM_STEPS = [50, 75, 100, 125, 150, 200] as const;

export type ZoomMode = "width" | "page" | number;

export interface Size {
  width: number;
  height: number;
}

/** The next menu step above (1) or below (-1) `percent`; null at the end. */
export function nextZoomStep(percent: number, direction: 1 | -1): number | null {
  // Fit zooms are fractional: 99.8 counts as already at 100.
  const steps = direction === 1
    ? ZOOM_STEPS.filter((step) => step > percent + 0.5)
    : ZOOM_STEPS.filter((step) => step < percent - 0.5).reverse();
  return steps[0] ?? null;
}

/** An image's percentage for a zoom mode. A fit never enlarges past 100%. */
export function imagePercent(mode: ZoomMode, natural: Size, box: Size): number {
  if (typeof mode === "number") return mode;
  if (natural.width <= 0 || box.width <= 0) return 100;
  const byWidth = box.width / natural.width;
  const byHeight = natural.height > 0 && box.height > 0 ? box.height / natural.height : byWidth;
  return Math.min(1, mode === "width" ? byWidth : Math.min(byWidth, byHeight)) * 100;
}

/** The page a typed number means, or null when it is not a number. */
export function parsePageInput(value: string, total: number): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed) || total < 1) return null;
  return Math.min(total, Math.max(1, Number(trimmed)));
}
