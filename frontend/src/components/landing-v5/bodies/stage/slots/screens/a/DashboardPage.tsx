'use client';

/**
 * The tour's dashboard page: the app's own knowledge graph (components/
 * graph/KnowledgeGraph, legible and bare, as the dashboard's stage mounts
 * it) on the sample semester (lib/landing/sampleCourse: CS 112, MA 242,
 * STAT 101), in mastery colours, Eigenvalues ringed and where the page's
 * thread store has it (a quiz submitted above recolours it here too), over
 * the dashboard's key: the concept count and the tier key (kit
 * graphFrameParts, the dashboard stage's). A picture: nothing in it is
 * pressed. On a phone the labels are held at 12 px, and on a touch screen
 * the zoom buttons (a mouse's) are not drawn, as the kit's graph frame does.
 */
import { useEffect, useMemo, useState } from 'react';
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
const PHONE = 640;
const still = () => {};

/** `onReady`: told once the graph is in (the pane fades the page in then). */
export function DashboardPage({ onReady }: { onReady: () => void }) {
  const mastery = useThreadMastery();
  const nodes = useMemo(() => withThreadMastery(SAMPLE_GRAPH.nodes, mastery), [mastery]);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 960, h: 520 });
  const loaded = useGraphLoaded();
  const drawn = Boolean(size && loaded && LoadedGraph);
  useEffect(() => {
    if (drawn) onReady();
  }, [drawn, onReady]);
  const phone = Boolean(size && size.w < PHONE);
  return (
    <div inert aria-hidden className="flex h-full flex-col bg-bg">
      <div ref={laneRef} className="relative mx-8 mt-6 min-h-0 flex-1 max-sm:mx-3 max-sm:mt-3 [@media(pointer:coarse)]:[&_[data-testid=graph-zoom-controls]]:hidden">
        {size && loaded && LoadedGraph && (
          <LoadedGraph
            legible bare tooltip={false} nodes={nodes} edges={SAMPLE_GRAPH.edges} width={size.w} height={size.h}
            colorMode="mastery" bleed={BLEED} highlightId={THREAD_CONCEPT_ID} highlightLabel refreshKey={tierFor(mastery)}
            labelMinPx={phone ? 12 : 0}
          />
        )}
      </div>
      <div className="flex flex-col gap-2 px-8 pb-6 pt-2 max-sm:px-4 max-sm:pb-4">
        <p className="h-serif m-0 text-[20px] leading-[1.2] text-text">
          {SAMPLE_CONCEPT_COUNT} concepts across {SAMPLE_COURSE_COUNT} courses
        </p>
        <TierKeyButton mastery hubColor={courseOf(THREAD_COURSE_ID)?.color ?? ''} onToggle={still} />
      </div>
    </div>
  );
}
