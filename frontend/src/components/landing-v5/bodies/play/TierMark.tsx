'use client';

/**
 * The app's concept mark (components/graph/ConceptNode) drawn in the
 * workspace's one mastery encoding: the tier's own colour at full strength,
 * as the graph's mastery mode fills the node and the chip shows its dot, so
 * one concept reads the same in all three places (the app's quiz draws the
 * mark as a shade of its course instead). Its size still follows mastery,
 * and a growth mark still grows; a change of tier recolours it over the
 * same 420 ms as the node on the graph.
 */
import { ConceptNode, type ConceptNodeVariant } from '@/components/graph/ConceptNode';
import { tierFor, type MasteryTier } from '@/lib/graph/nodeStyle';
import { markColor } from '@/lib/landing/bodies/play/mastery';

export function TierMark({ size, mastery, nodeId, tier, variant, animate }: {
  size: number;
  mastery: number;
  nodeId: string;
  /** The graph's tier, where it has one; else the tier `mastery` is in. */
  tier?: MasteryTier;
  variant?: ConceptNodeVariant;
  animate?: boolean;
}) {
  const shown = variant?.kind === 'growth' ? tierFor(variant.after) : (tier ?? tierFor(mastery));
  return (
    <span className="inline-flex shrink-0 [&_path:not([stroke-dasharray])]:opacity-100 motion-safe:[&_path]:[transition:fill_var(--dur-slow)_var(--ease-out),stroke_var(--dur-slow)_var(--ease-out)]">
      <ConceptNode size={size} mastery={mastery} tier={shown} courseColor={markColor(shown)} nodeId={nodeId} variant={variant} animate={animate} />
    </span>
  );
}
