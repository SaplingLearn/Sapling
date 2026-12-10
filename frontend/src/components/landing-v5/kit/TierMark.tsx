'use client';

/**
 * A concept's mark (components/graph/ConceptNode, the quiz's own) drawn in
 * the graph's mastery colours, so a concept is the same colour in the quiz as
 * on every graph of the page: coral while struggling, amber once learning,
 * never its course's colour. The app's mark takes a course colour and shades
 * it, with the tier as opacity; here the "course colour" is the tier's
 * colour, passed as a custom property (a `var()` is never shaded), and the
 * body is solid, as the graph's mastery mode draws a node. A tier change
 * fades the colour.
 *
 * TIER_VAR and TIER_SOLID do the same for a ConceptNode the kit does not
 * draw itself (the quiz screen's header mark): set the variable on an
 * ancestor, pass `var(--landing-tier)` as the course colour, and put
 * TIER_SOLID on the ancestor.
 */
import type { CSSProperties } from 'react';
import { ConceptNode, type ConceptNodeVariant } from '@/components/graph/ConceptNode';
import { MASTERY_PALETTE, tierFor } from '@/lib/graph/nodeStyle';
import { THREAD_CONCEPT_ID } from '@/lib/landing/thread';

/** The course colour to hand a ConceptNode that should wear its tier. */
export const TIER_COLOR = 'var(--landing-tier)';
/** Classes for an ancestor of such a mark: its body solid, its colour fading. */
export const TIER_SOLID = '[&_svg_path:last-of-type]:opacity-100 [&_svg_path:last-of-type]:[transition:fill_700ms_var(--ease-out)]';

/** The custom property that carries the tier colour of `mastery`. */
export const tierVar = (mastery: number) => ({ '--landing-tier': MASTERY_PALETTE[tierFor(mastery)] }) as CSSProperties;

export interface TierMarkProps {
  size: number;
  mastery: number;
  variant?: ConceptNodeVariant;
  animate?: boolean;
  /** The graph node it stands for (its outline follows the id). */
  conceptId?: string;
}

export function TierMark({ size, mastery, variant = { kind: 'node' }, animate = true, conceptId = THREAD_CONCEPT_ID }: TierMarkProps) {
  const shown = variant.kind === 'growth' ? variant.after : mastery;
  const tier = tierFor(shown);
  return (
    <span aria-hidden style={tierVar(shown)} data-tier={tier} className={`flex shrink-0 ${TIER_SOLID}`}>
      <ConceptNode size={size} mastery={mastery} tier={tier} courseColor={TIER_COLOR} nodeId={conceptId} variant={variant} animate={animate} />
    </span>
  );
}
