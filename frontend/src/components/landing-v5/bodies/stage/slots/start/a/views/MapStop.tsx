/**
 * The map fills in: the knowledge graph at the end of each of the first
 * three weeks (lib/landing/slots/start-a/views mapWeek), stepped through
 * once when the stop opens. The graph is laid out once, as week 3 has it,
 * and every week is drawn on that layout: a concept no lecture had added
 * yet is there but not drawn (KnowledgeGraph `hiddenIds`), and fades in
 * (--dur-slow) in the week its lecture came, so the concepts each week
 * added arrive on the map that was there and nothing already on it moves.
 * Each concept is coloured by its mastery that week. Under reduced motion,
 * week 3 at once. The day beside the frame follows the week (../mapWeek).
 *
 * The app's own graph (graph/KnowledgeGraph, legible and bare, in mastery
 * colours, as the stage draws it): each course's hub in its colour, the
 * quizzed concepts by mastery, the rest unexplored. On a phone, MA 242's
 * part alone, as the stage frames it there. Under it the graph's key, as
 * the stage's frame writes it, not pressable. This module is its own chunk,
 * so the graph comes with it.
 */
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { KnowledgeGraph } from '@/components/graph/KnowledgeGraph';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { MASTERY_PALETTE, TIER_LABEL, type MasteryTier } from '@/lib/graph/nodeStyle';
import { MA242 } from '@/lib/landing/slots/start-a/term';
import { mapWeek } from '@/lib/landing/slots/start-a/views';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { cn } from '@/lib/cn';
import { LAST_WEEK, setMapWeek, useMapWeek } from '../mapWeek';

const TIERS: MasteryTier[] = ['mastered', 'learning', 'struggling', 'unexplored'];
const WIDE_BLEED = { top: 20, right: 24, bottom: 8, left: 24 };
/* The lane's margins are the bleed: the graph draws into them, so no label
   meets the frame's edge. */
const PHONE_BLEED = { top: 12, right: 12, bottom: 6, left: 12 };
/** A week on the map: the fade, then time to read what it added. */
const WEEK_MS = 1600;

/** The week shown: from week 1 each in turn once, or the last at once. */
function useWeek(): number {
  const still = usePrefersReducedMotion();
  const week = useMapWeek();
  // Before the first paint, so the day beside the frame never shows another week.
  useLayoutEffect(() => setMapWeek(still ? LAST_WEEK : 0), [still]);
  useEffect(() => {
    if (still || week >= LAST_WEEK) return;
    const id = window.setTimeout(() => setMapWeek(week + 1), WEEK_MS);
    return () => window.clearTimeout(id);
  }, [still, week]);
  return week;
}

export function MapStop({ compact }: { compact: boolean }) {
  // On a phone the whole semester would draw its labels too small to read:
  // the course the page follows, framed to the screen, as the stage does.
  const week = useWeek();
  const { nodes, edges, hidden, concepts, courses } = useMemo(() => mapWeek(week, compact ? MA242 : undefined), [compact, week]);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 900, h: 380 });
  return (
    <div className="flex h-full flex-col">
      <div
        ref={laneRef}
        className={cn(
          'relative min-h-0 flex-1 [&_[data-testid="graph-zoom-controls"]]:hidden',
          // A halo in the frame's colour under every label, so an edge that
          // runs under a caption never cuts through its letters; and no
          // arrowheads, which land on the caption under the concept they
          // point at (a caption sits under its concept, and most
          // prerequisites come up from below).
          '[&_text]:stroke-bg-panel [&_text]:[paint-order:stroke] [&_text]:[stroke-linejoin:round] [&_text]:[stroke-width:4px] [&_line]:[marker-end:none]',
          compact ? 'mx-3 mt-3' : 'mx-6 mt-5',
        )}
      >
        {size && (
          <KnowledgeGraph
            legible
            bare
            tooltip={false}
            colorMode="mastery"
            nodes={nodes}
            edges={edges}
            hiddenIds={hidden}
            refreshKey={week}
            width={size.w}
            height={size.h}
            bleed={compact ? PHONE_BLEED : WIDE_BLEED}
            initialZoom={3}
            labelMinPx={13}
          />
        )}
      </div>
      <div className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-2', compact ? 'px-4 pb-4 pt-2' : 'px-7 pb-5 pt-3')}>
        <p className="h-serif m-0 text-[20px] leading-[1.2] text-text">
          <span className="text-text-dim">Week {week + 1} · </span>
          {courses > 1 ? `${concepts} concepts across ${courses} courses` : `${concepts} concepts in MA 242`}
        </p>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium text-text-dim">
          {TIERS.map((t) => (
            <span key={t} className="flex items-center gap-1.5">
              <span aria-hidden className="h-[11px] w-[11px] rounded-full" style={{ background: MASTERY_PALETTE[t] }} />
              {TIER_LABEL[t]}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
