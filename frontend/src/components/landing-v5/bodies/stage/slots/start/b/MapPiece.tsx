'use client';

/**
 * Step 3, map: the app's own knowledge graph (components/graph/
 * KnowledgeGraph, legible and bare, in mastery colours, as the stage above
 * draws it) on MA 242 as the syllabus left it: the course's hub, its seven
 * concepts and the hub's spokes, every concept unexplored, since an
 * upload's concepts start at mastery 0 and only a submitted quiz moves one
 * (lib/landing/slots/start-b/upload). Its one change: the map appears, hub
 * first, then the concepts, then the spokes (mapClasses). The foot says how
 * many concepts, and that none is explored yet.
 *
 * The graph is a chunk of its own, fetched when the frame first comes near;
 * the step plays once it is in and laid out, so the change is never missed.
 */
import { useEffect, useMemo, useState } from 'react';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { MASTERY_PALETTE, TIER_LABEL } from '@/lib/graph/nodeStyle';
import { START_CONCEPT_COUNT, START_COURSE, startGraph } from '@/lib/landing/slots/start-b/upload';
import { cn } from '@/lib/cn';
import { LABEL_HALO, NO_ARROWS, NO_ZOOM_STACK } from '../../../graphClasses';
import { ARMED, ARRIVAL, HUB, STILL, WAVE } from './mapClasses';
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

const BLEED = { top: 16, right: 24, bottom: 8, left: 24 };
const PHONE_BLEED = { top: 12, right: 10, bottom: 6, left: 10 };
/** The course alone, opened close: as close as its lane's width lets the
 *  outermost names stay inside (about 135 px of lane per step of zoom). */
const MAX_ZOOM = 2.3;
const zoomFor = (w: number) => Math.min(MAX_ZOOM, w / 135);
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
          'relative mx-6 mt-6 min-h-0 flex-1 max-sm:mx-3 max-sm:mt-3',
          LABEL_HALO, NO_ZOOM_STACK, NO_ARROWS, ARMED, ARRIVAL, WAVE, HUB, STILL,
        )}
      >
        {ready && LoadedGraph && size && (
          <LoadedGraph
            legible bare tooltip={false} nodes={graph.nodes} edges={graph.edges} width={size.w} height={size.h}
            colorMode="mastery" bleed={phone ? PHONE_BLEED : BLEED} initialZoom={zoomFor(size.w)} labelMinPx={phone ? 12 : 13}
          />
        )}
      </div>
      <div
        className={cn(
          'flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-6 pb-5 pt-3 max-sm:px-4 max-sm:pb-4',
          '[transition:opacity_520ms_var(--ease-out)_640ms] motion-reduce:transition-none',
          shown ? 'opacity-100' : 'opacity-0',
        )}
      >
        <p className="h-serif m-0 text-[20px] leading-[1.2] text-text">
          {START_CONCEPT_COUNT} concepts in {START_COURSE.course_code}
        </p>
        <p className="m-0 flex items-center gap-1.5 text-sm font-medium text-text-dim">
          <span aria-hidden className="h-[9px] w-[9px] rounded-full" style={{ background: MASTERY_PALETTE.unexplored }} />
          All {TIER_LABEL.unexplored.toLowerCase()}
        </p>
      </div>
    </div>
  );
}
