/**
 * How far a graph draws (and takes the pointer) past its box on each side,
 * so nodes are never cut off at an invisible edge. Layout, fit and zoom
 * still work in the box: the bleed is margin around it (KnowledgeGraph2D).
 */
export type Bleed = { top: number; right: number; bottom: number; left: number };

export const NO_BLEED: Bleed = { top: 0, right: 0, bottom: 0, left: 0 };

/** The wrapper's style and the svg's size and viewBox for a bleed. With none,
 *  exactly the plain graph's markup (no viewBox, no offset). */
export function bleedBox(bleed: Bleed, width: number, height: number) {
  const w = width + bleed.left + bleed.right;
  const h = height + bleed.top + bleed.bottom;
  if (bleed === NO_BLEED) return { style: { width, height }, svg: { width, height } };
  return {
    style: { width: w, height: h, left: -bleed.left, top: -bleed.top },
    svg: { width: w, height: h, viewBox: `${-bleed.left} ${-bleed.top} ${w} ${h}` },
  };
}
