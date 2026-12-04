'use client';

/**
 * The map fills in: the knowledge graph at the end of each of the first
 * three weeks (lib/landing/slots/start-a/views MAP_WEEKS, history graphOn),
 * stepped through once when the stop opens, so the concepts each week's
 * lectures added arrive on the map that was there; under reduced motion,
 * week 3 at once. The app's own graph
 * (graph/KnowledgeGraph, legible and bare, in mastery colours, as the
 * stage draws it). Each course's hub in its colour; the concepts the
 * student has been quizzed on coloured by mastery, the rest unexplored.
 * On a phone, MA 242's part alone, as the stage frames it there.
 * Under it the graph's key, as the stage's frame writes it, not pressable.
 * This module is its own chunk (fetched when the stop is first picked), so
 * the graph comes with it.
 */
import { useEffect, useMemo, useState } from 'react';
import { KnowledgeGraph } from '@/components/graph/KnowledgeGraph';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { MASTERY_PALETTE, TIER_LABEL, type MasteryTier } from '@/lib/graph/nodeStyle';
import { graphOn } from '@/lib/landing/slots/start-a/history';
import { MA242 } from '@/lib/landing/slots/start-a/term';
import { MAP_WEEKS } from '@/lib/landing/slots/start-a/views';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { cn } from '@/lib/cn';

const TIERS: MasteryTier[] = ['mastered', 'learning', 'struggling', 'unexplored'];
const WIDE_BLEED = { top: 24, right: 40, bottom: 8, left: 40 };
/* The lane's margins are the bleed: the graph draws into them, so no label
   meets the frame's edge. */
const PHONE_BLEED = { top: 12, right: 12, bottom: 6, left: 12 };
/** A week on the map: long enough for the new concepts to settle. */
const WEEK_MS = 1400;
const LAST = MAP_WEEKS.length - 1;

/** The week shown: each in turn once, or the last at once. */
function useWeek(): number {
  const still = usePrefersReducedMotion();
  const [week, setWeek] = useState(0);
  useEffect(() => {
    if (still || week >= LAST) return;
    const id = window.setTimeout(() => setWeek((w) => w + 1), WEEK_MS);
    return () => window.clearTimeout(id);
  }, [still, week]);
  return still ? LAST : week;
}

export function MapStop({ compact }: { compact: boolean }) {
  // On a phone the whole semester would draw its labels too small to read:
  // the course the page follows, framed to the screen, as the stage does.
  const week = useWeek();
  const { nodes, edges } = useMemo(() => graphOn(MAP_WEEKS[week], compact ? MA242 : undefined), [compact, week]);
  const concepts = nodes.filter((n) => !n.is_subject_root).length;
  const courses = nodes.length - concepts;
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 900, h: 380 });
  return (
    <div className="flex h-full flex-col">
      <div
        ref={laneRef}
        className={cn('relative min-h-0 flex-1 [&_[data-testid="graph-zoom-controls"]]:hidden', compact ? 'mx-3 mt-3' : 'mx-10 mt-6')}
      >
        {size && (
          <KnowledgeGraph
            legible
            bare
            tooltip={false}
            colorMode="mastery"
            nodes={nodes}
            edges={edges}
            width={size.w}
            height={size.h}
            bleed={compact ? PHONE_BLEED : WIDE_BLEED}
            initialZoom={1.6}
            labelMinPx={compact ? 12 : 0}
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
