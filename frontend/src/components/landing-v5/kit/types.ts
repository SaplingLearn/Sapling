import type { ReactNode } from 'react';

/**
 * The kit's shared shapes: what every body below the hero is handed, and the
 * stage state a product frame hands its real component.
 */

/** What the page hands every body below the hero. */
export interface BodyProps {
  /** Opens the beta sign-up (the waitlist dialog, or sign-in under open
   *  access). */
  onBeta: () => void;
  /** The button's label when the page has one to impose ("Sign up" while
   *  open access is on); without it the kit says "Join the beta". */
  ctaLabel?: string;
  /** The page's footer: the body's call to action and it share the last
   *  screen (bodies/stage/tail/StageClosing). */
  footer?: ReactNode;
}

/**
 * Where a product frame stands, for the real component inside it:
 *   - `far`: more than a screen away. Not mounted yet, or kept with its
 *     state but stopped (React's <Activity mode="hidden">).
 *   - `near`: within a screen, or on screen but less than half in view.
 *     Mounted, at rest.
 *   - `visible`: at least half in view. The frame's one explanatory motion
 *     (a zoom, a replay) runs now.
 *   - `static`: near or visible under reduced motion. Render the end state.
 */
export type StageState = 'far' | 'near' | 'visible' | 'static';
