"use client";

import { IS_TEST_MODE } from "@/lib/testMode";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

/** The hand-drawn highlight ring is drawn at `r + 8`; its pulse is that outline scaled to `r + pad`. */
const ringScale = (r: number, pad: number) => ((r + pad) / (r + 8)).toFixed(3);

/**
 * The highlight ring's breath (out and fainter, then back), as children of
 * the ring's own shape. SVG animation is outside the stylesheet's
 * reduced-motion reset, so it is gated here: with reduced motion, or in a
 * test build, there is none and the ring rests as it is drawn.
 */
export function RingPulse({ r, organic }: { r: number; organic: boolean }) {
  const reduced = usePrefersReducedMotion();
  if (IS_TEST_MODE || reduced) return null;
  if (!organic) {
    return <animate attributeName="r" values={`${r + 5};${r + 11};${r + 5}`} dur="2.4s" repeatCount="indefinite" />;
  }
  return (
    <>
      <animateTransform
        attributeName="transform"
        type="scale"
        values={`${ringScale(r, 5)};${ringScale(r, 11)};${ringScale(r, 5)}`}
        dur="2.4s"
        repeatCount="indefinite"
      />
      <animate attributeName="opacity" values="0.7;0.4;0.7" dur="2.4s" repeatCount="indefinite" />
    </>
  );
}
