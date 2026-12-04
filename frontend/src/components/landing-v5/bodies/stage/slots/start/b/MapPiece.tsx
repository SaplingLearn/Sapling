'use client';

/**
 * Step 3, map: the app's own knowledge graph (components/graph/
 * KnowledgeGraph, legible and bare, in course colours, the bare graph's own
 * default) on MA 242 as the syllabus left it: the course's hub linked to
 * each of its six concepts, every concept unexplored, since an upload's
 * concepts start at mastery 0 and only a submitted quiz moves one
 * (lib/landing/slots/start-b/upload). Six, because the app draws a hub
 * linked to at most six concepts: with more, one would float unlinked. Its
 * one change: the map appears, the hub there first, then the concepts, then
 * the spokes (mapClasses). The foot says how many concepts, and that none
 * is explored yet (the colour is the course's, so the words say it).
 *
 * The graph is a chunk of its own, fetched when the frame first comes near;
 * the step plays once it is in and laid out, so the change is never missed.
 */
import { useEffect, useMemo, useState } from 'react';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { TIER_LABEL } from '@/lib/graph/nodeStyle';
import { START_CONCEPT_COUNT, START_COURSE, startGraph } from '@/lib/landing/slots/start-b/upload';
import { cn } from '@/lib/cn';
import { LABEL_HALO, NO_ARROWS, NO_ZOOM_STACK } from '../../../graphClasses';
import { ARMED, ARRIVAL, LEGIBLE, STILL, WAVE } from './mapClasses';
import { useSeeWhenVisible, type PieceProps } from './piece';

type Graph = typeof import('@/components/graph/KnowledgeGraph').KnowledgeGraph;

let LoadedGraph: Graph | null = null;

function useGraphLoaded(): boolean {
  const [loaded, setLoaded] = useState(LoadedGraph !== null);
  useEffect(() => {
    let live = true;
    void import('@/components/graph/KnowledgeGraph').then((m) => {
      LoadedGraph = m.KnowledgeGraph;
      if (live) setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return loaded;
}

/** The names hang past the outermost marks: the lane is inset from the
 *  frame, and the graph may draw into that inset (bleed), so a name at the
 *  edge is never cut. */
const BLEED = { top: 16, right: 24, bottom: 8, left: 24 };
const PHONE_BLEED = { top: 20, right: 32, bottom: 6, left: 32 };
/** The course framed alone opens close. */
const FRAMED_ZOOM = 2.3;
const PHONE = 600;

export function MapPiece(props: PieceProps) {
  const { stage, phase } = props;
  const graph = useMemo(() => startGraph(), []);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 640, h: 420 });
  const loaded = useGraphLoaded();
  const ready = Boolean(loaded && size);
  useSeeWhenVisible(props, ready);
  const shown = stage === 'static' || phase !== 'idle';
  const phone = Boolean(size && size.w < PHONE);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div
        ref={laneRef}
        data-appear={shown ? 'in' : 'armed'}
        onWheelCapture={(e) => e.stopPropagation()}
        className={cn(
          'relative mx-6 mt-6 min-h-0 flex-1 max-sm:mx-9 max-sm:mt-6',
          LABEL_HALO, NO_ZOOM_STACK, NO_ARROWS, ARMED, ARRIVAL, WAVE, LEGIBLE, STILL,
        )}
      >
        {ready && LoadedGraph && size && (
          <LoadedGraph
            legible bare tooltip={false} nodes={graph.nodes} edges={graph.edges} width={size.w} height={size.h}
            colorMode="course" bleed={phone ? PHONE_BLEED : BLEED} initialZoom={FRAMED_ZOOM} labelMinPx={phone ? 12 : 13}
          />
        )}
      </div>
      <div
        className={cn(
          'flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-6 pb-5 pt-3 max-sm:px-4 max-sm:pb-4',
          '[transition:opacity_var(--dur-slower)_var(--ease-out)_var(--dur-slower)] motion-reduce:transition-none',
          shown ? 'opacity-100' : 'opacity-0',
        )}
      >
        <p className="h-serif m-0 text-2xl leading-[1.2] text-text">
          {START_CONCEPT_COUNT} concepts in {START_COURSE.course_code}
        </p>
        <p className="m-0 text-sm font-medium text-text-dim">All {TIER_LABEL.unexplored.toLowerCase()}</p>
      </div>
    </div>
  );
}
