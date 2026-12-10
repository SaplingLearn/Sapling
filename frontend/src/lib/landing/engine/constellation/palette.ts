/**
 * The colours the constellation gives its points when mastery colours them
 * in. Two palettes, picked per mount (scene.ts, `mountConstellation`):
 *
 *   - `landing`: the node scene's own colours (lib/landing/course XTIER),
 *     course hubs in their course colour and the unnamed filler points in
 *     random tiers. The shipped stacked page keeps these.
 *   - `app`: the app's mastery palette (lib/graph/nodeStyle MASTERY_PALETTE),
 *     exactly as the real graph draws it in its legible mastery mode (the
 *     dashboard's, the kit's GraphFrame): concepts in their tier's colour,
 *     each course hub in its course colour (KnowledgeGraph2D keeps the
 *     course dot's own colour there), and the filler points unexplored, so
 *     the only points that take colour are the semester's own concepts. The
 *     act's last frame and the real graph's first frame then agree, hub for
 *     hub.
 */
import { MASTERY_PALETTE, type MasteryTier } from '@/lib/graph/nodeStyle';
import { XTIER } from '@/lib/landing/course';

export type ConstellationPalette = 'landing' | 'app';

/** What a point is, for its colour. */
export interface PointKind {
  tier: MasteryTier;
  /** A course's own node. */
  hub?: boolean;
  /** An unnamed point added round a course (not one of its concepts). */
  filler?: boolean;
  /** The course's colour (hubs, in both palettes). */
  courseColor: string;
}

/** The four tier colours a palette paints with. */
export function tierColors(palette: ConstellationPalette): Record<MasteryTier, string> {
  if (palette === 'landing') return { ...XTIER };
  const { mastered, learning, struggling, unexplored } = MASTERY_PALETTE;
  return { mastered, learning, struggling, unexplored };
}

/** One point's colour under `palette`. */
export function pointColor(point: PointKind, palette: ConstellationPalette): string {
  if (palette === 'landing') return point.hub ? point.courseColor : XTIER[point.tier];
  if (point.hub) return point.courseColor;
  return MASTERY_PALETTE[point.filler ? 'unexplored' : point.tier];
}
