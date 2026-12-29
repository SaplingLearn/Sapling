/**
 * Where every page sits in a scrolling column, worked out from the pages'
 * sizes alone, so only the ones near the screen are drawn and the scrollbar
 * is right from the start.
 */

export interface PageShape { width: number; height: number }

export interface PageLayout {
  /** Each page's top edge in the column, from the first page's 0. */
  tops: number[];
  heights: number[];
  total: number;
}

export function layoutPages(shapes: readonly PageShape[], width: number, gap: number): PageLayout {
  const tops: number[] = [];
  const heights: number[] = [];
  let y = 0;
  for (const s of shapes) {
    const h = Math.round((width * s.height) / s.width);
    tops.push(y);
    heights.push(h);
    y += h + gap;
  }
  return { tops, heights, total: Math.max(0, y - gap) };
}

/** The last page that starts at or above `y`, from 1. */
export function pageAt(layout: PageLayout, y: number): number {
  let lo = 0;
  let hi = layout.tops.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (layout.tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** The page being read: the topmost one with at least half of it still in view. */
export function pageRead(layout: PageLayout, y: number): number {
  const page = pageAt(layout, y);
  const gone = y - layout.tops[page - 1] > layout.heights[page - 1] / 2;
  return Math.min(layout.tops.length, gone ? page + 1 : page);
}

/** The pages worth drawing: those on screen, and a screen's worth either side. */
export function pagesNear(layout: PageLayout, scrollTop: number, viewHeight: number): [number, number] {
  return [pageAt(layout, scrollTop - viewHeight), pageAt(layout, scrollTop + 2 * viewHeight)];
}
