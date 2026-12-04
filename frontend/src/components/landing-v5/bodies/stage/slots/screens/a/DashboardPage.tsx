'use client';

/**
 * The tour's dashboard page. Where the window is wide enough for the
 * dashboard's own stage (its graph lane beside the 360 px Today column),
 * that stage (./DashboardStagePage). Narrower, the dashboard's graph alone:
 * the app's own knowledge graph (components/graph/KnowledgeGraph, legible
 * and bare, as the stage mounts it) on the sample semester (lib/landing/
 * sampleCourse: CS 112, MA 242, STAT 101), in mastery colours, Eigenvalues
 * ringed and where the page's thread store has it (a quiz submitted above
 * recolours it here too), over the stage's key: the concept count and the
 * tier key (kit graphFrameParts). A picture: nothing in it is pressed, and
 * the zoom buttons (a mouse's) are not drawn. As in the app, a concept's
 * name shows only on hover or zoomed in (the legible graph), so at the
 * whole term only the courses are named.
 */
import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useIsMobile } from '@/lib/useIsMobile';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { SAMPLE_CONCEPT_COUNT, SAMPLE_COURSE_COUNT, SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT_ID, THREAD_COURSE_ID, useThreadMastery, withThreadMastery } from '@/lib/landing/thread';
import { tierFor } from '@/lib/graph/nodeStyle';
import { TierKeyButton, courseOf } from '../../../../../kit/graphFrameParts';

type Graph = typeof import('@/components/graph/KnowledgeGraph').KnowledgeGraph;

/** The graph component, once fetched (the stage's frames share the chunk). */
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

const BLEED = { top: 24, right: 24, bottom: 8, left: 24 };
const still = () => {};

/** The stage wants its graph lane at least ~600 px beside the column: a
 *  window from this wide gives the page that. */
const STAGE_MIN_VIEWPORT = 1200;

const StagePage = dynamic(() => import('./DashboardStagePage').then((m) => m.DashboardStagePage), {
  ssr: false,
  loading: () => null,
});

/** `onReady`: told once the page has something to show. */
export function DashboardPage({ onReady }: { onReady: () => void }) {
  const narrow = useIsMobile(STAGE_MIN_VIEWPORT);
  return narrow ? <GraphPage onReady={onReady} /> : <StagePage onReady={onReady} />;
}

/** The dashboard's graph and key alone, for a narrower window. */
function GraphPage({ onReady }: { onReady: () => void }) {
  const mastery = useThreadMastery();
  const nodes = useMemo(() => withThreadMastery(SAMPLE_GRAPH.nodes, mastery), [mastery]);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 960, h: 520 });
  const loaded = useGraphLoaded();
  const drawn = Boolean(size && loaded && LoadedGraph);
  useEffect(() => {
    if (drawn) onReady();
  }, [drawn, onReady]);
  return (
    <div inert aria-hidden className="flex h-full flex-col bg-bg">
      <div ref={laneRef} className='relative mx-8 mt-6 min-h-0 flex-1 max-sm:mx-3 max-sm:mt-3 [&_[data-testid="graph-zoom-controls"]]:hidden'>
        {size && loaded && LoadedGraph && (
          <LoadedGraph
            legible bare tooltip={false} nodes={nodes} edges={SAMPLE_GRAPH.edges} width={size.w} height={size.h}
            colorMode="mastery" bleed={BLEED} highlightId={THREAD_CONCEPT_ID} refreshKey={tierFor(mastery)}
          />
        )}
      </div>
      <div className="flex flex-col gap-2 px-8 pb-6 pt-2 max-sm:px-4 max-sm:pb-4">
        <p className="h-serif m-0 text-xl leading-tight text-text">
          {SAMPLE_CONCEPT_COUNT} concepts across {SAMPLE_COURSE_COUNT} courses
        </p>
        <TierKeyButton mastery hubColor={courseOf(THREAD_COURSE_ID)?.color ?? ''} onToggle={still} />
      </div>
    </div>
  );
}
