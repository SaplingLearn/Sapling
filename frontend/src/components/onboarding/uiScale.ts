/**
 * Onboarding's UI scale for a window of this size: it shrinks on small
 * screens and grows only slightly on large ones. The screens zoom by it
 * (`--uiz`, Frame.tsx) and the graph lays its plant out in the margin it
 * leaves (chapterLayer.ts), so both read it from here.
 */
export function uiScale(width: number, height: number): number {
  return Math.max(0.7, Math.min(1.15, Math.min(width / 1440, height / 900)));
}
