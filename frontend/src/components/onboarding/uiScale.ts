/**
 * The widest window that gets onboarding's phone layout: the compact header,
 * the thumb-row of actions and the screens at their own size. The same
 * width is the `max-width` of onboarding.css's small-screen block and the
 * `max-[720px]:` classes on the screens: change them together.
 */
export const COMPACT_MAX = 720;

/** A window this wide gets the phone layout (COMPACT_MAX). */
export function isCompact(width: number): boolean {
  return width <= COMPACT_MAX;
}

/**
 * Onboarding's UI scale for a window of this size: it shrinks on small
 * screens and grows only slightly on large ones. The screens zoom by it
 * (`--uiz`, Frame.tsx) and the graph lays its plant out in the margin it
 * leaves (chapterLayer.ts), so both read it from here.
 *
 * A phone is not shrunk: its CSS pixels are already sized for it, and the
 * floor of 0.7 (for a small laptop window) took the text there down to 10px
 * and the controls under a finger's width. It gets the phone layout instead.
 */
export function uiScale(width: number, height: number): number {
  if (isCompact(width)) return 1;
  return Math.max(0.7, Math.min(1.15, Math.min(width / 1440, height / 900)));
}
