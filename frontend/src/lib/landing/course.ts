/**
 * The landing page's mastery tier colours. The constellation's `landing`
 * palette (engine/constellation/palette.ts) paints its points with them.
 */

export type MasteryTier = 'mastered' | 'learning' | 'struggling' | 'unexplored';

/**
 * The four tier colours, mirrored by `--ld-tier-*` in styles/components.css.
 *
 * `unexplored` equals the app's `--fallback-muted` (#9a9a9a; the app's
 * `--state-neutral` moved to `--ink-400`), kept literal here for the same
 * reason `--fallback-muted` exists: it is a distinct concept, so a change to
 * the app's neutral state does not move a landing-page mastery tier.
 */
export const XTIER: Record<MasteryTier, string> = {
  mastered: '#68951F',
  learning: '#7B9E51',
  struggling: '#E27A63',
  unexplored: '#9a9a9a',
};
