'use client';

/**
 * The knowledge graph, live: the app's own graph (components/graph/
 * KnowledgeGraph, the one the dashboard's stage mounts, legible and bare, in
 * mastery colours) on the sample semester, in a ProductFrame. Two fits:
 *
 *   - `semester` (default): the whole semester is drawn, and once the frame
 *     is half in view it eases into `course` (the app's zoom-to-course, the
 *     dashboard key's); at once under reduced motion. The course buttons
 *     zoom, and pressed again zoom out. Neighbouring courses show at the
 *     frame's edges.
 *   - `course`: only `course` is drawn (its hub, concepts and edges), and the
 *     graph frames it to fill the frame (its own opening frame, which follows
 *     the layout as it settles), so no other course's label is ever cut at an
 *     edge. The course buttons switch which course is drawn. On a frame
 *     narrower than 640 px the whole course fits the width, concept labels
 *     never draw under 12 px, and the graph's box ends above the key, so no
 *     node sits under it.
 *
 * In both, the followed concept (`highlight`, Eigenvalues) is ringed and,
 * with `lead`, its label is the largest and heaviest; its mastery comes from
 * the page's thread store, so a submitted quiz recolours it (the graph's
 * `refreshKey`, no re-layout). Each hub wears its course colour, as the act
 * paints it, and the key has a "Course" entry for it. There is no hover
 * tooltip (the app's wears course colours). The wheel scrolls the page; on a
 * touch screen a finger on the graph scrolls the page too, the zoom buttons
 * are hidden, and the course buttons (44 px tall) do the zooming.
 *
 * Hooks for a body: data-landing-graph-lane (with data-fit and data-course,
 * the course framed or zoomed to), data-landing-graph-key and
 * data-landing-graph-courses; each course button has data-course.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { TIER_LABEL, tierFor, type GraphColorMode } from '@/lib/graph/nodeStyle';
import { SAMPLE_CONCEPT_COUNT, SAMPLE_COURSE_COUNT, SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_ID, useThreadMastery, withThreadMastery } from '@/lib/landing/thread';
import { CourseButtons, TierKeyButton, courseGraph, courseOf } from './graphFrameParts';
import { ProductFrame } from './ProductFrame';
import type { StageState } from './types';

type Graph = typeof import('@/components/graph/KnowledgeGraph').KnowledgeGraph;

/** The graph component, once fetched (d3-force and the renderer are a chunk
 *  of their own, fetched when a frame first comes within a screen). */
let LoadedGraph: Graph | null = null;

/** Whether the graph component is in. Loaded by hand rather than through
 *  next/dynamic so the frame knows when the graph has mounted: a zoom asked
 *  for before then would land in the graph's own mount. */
function useGraphLoaded(): boolean {
  const [loaded, setLoaded] = useState(LoadedGraph !== null);
  useEffect(() => {
    if (LoadedGraph) return;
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

/** Room round the graph's box: it draws into it, so no concept is cut at an
 *  edge the eye cannot see. Semester: the bottom is the key's, drawn over. */
const SEMESTER_BLEED = { top: 28, right: 28, bottom: 120, left: 28 };
const COURSE_BLEED = { top: 20, right: 24, bottom: 8, left: 24 };
const PHONE_BLEED = { top: 12, right: 12, bottom: 6, left: 12 };
/** A course framed alone opens no closer than this. */
const COURSE_ZOOM_CAP = 1.8;
/** Below this frame width the course fit is a phone's. */
const PHONE = 640;

export type GraphFit = 'semester' | 'course';

export interface GraphFrameProps {
  /** The course it frames (default the thread's, MA 242). With fit
   *  `semester`, null keeps the whole semester. */
  course?: string | null;
  /** `semester` (default) or `course`: see above. */
  fit?: GraphFit;
  /** The concept the graph rings (default the thread concept). */
  highlight?: string;
  /** The ringed concept's label leads: larger and heavier (default true). */
  lead?: boolean;
  /** The frame's reserved box (ProductFrame `reserve`). */
  reserve?: string;
  className?: string;
}

interface StageProps {
  stage: StageState;
  course: string | null;
  highlight: string;
  lead: boolean;
}

/** The thread store's mastery on the sample nodes, and the key to redraw
 *  them by: the concept's tier (its colour). */
function useThreadNodes(nodes: typeof SAMPLE_GRAPH.nodes) {
  const mastery = useThreadMastery();
  return { nodes: useMemo(() => withThreadMastery(nodes, mastery), [nodes, mastery]), refreshKey: tierFor(mastery) };
}

function Key({ label, mode, hubColor, onMode, buttons }: { label: string; mode: GraphColorMode; hubColor: string; onMode: () => void; buttons: ReactNode }) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="h-serif m-0 text-[20px] leading-[1.2] text-text">{label}</p>
        <TierKeyButton mastery={mode === 'mastery'} hubColor={hubColor} onToggle={onMode} />
      </div>
      {buttons}
    </>
  );
}

function SemesterStage({ stage, course, highlight, lead }: StageProps) {
  const { nodes, refreshKey } = useThreadNodes(SAMPLE_GRAPH.nodes);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 1100, h: 460 });
  const loaded = useGraphLoaded();
  const [colorMode, setColorMode] = useState<GraphColorMode>('mastery');
  const [zoom, setZoom] = useState<{ courseId: string | null; seq: number } | null>(null);
  const opened = useRef(false);

  // The one explanatory motion: into the course once the frame is half in
  // view (at once under reduced motion), and only once the graph is in. A
  // visitor's own pick comes first. Asked again if the frame resizes.
  const ready = (stage === 'visible' || stage === 'static') && loaded;
  const w = size?.w, h = size?.h;
  useEffect(() => {
    if (!ready || !w || !h || !course || opened.current) return;
    const id = requestAnimationFrame(() => {
      opened.current = true;
      setZoom({ courseId: course, seq: 1 });
    });
    return () => cancelAnimationFrame(id);
  }, [ready, w, h, course]);
  useEffect(() => {
    if (!w || !h) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a resize re-asks the last zoom
    setZoom((z) => (z ? { ...z, seq: z.seq + 1 } : z));
  }, [w, h]);

  const zoomed = zoom?.courseId ?? null;
  const press = (courseId: string) => {
    opened.current = true;
    setZoom((z) => ({ courseId: z?.courseId === courseId ? null : courseId, seq: (z?.seq ?? 0) + 1 }));
  };

  return (
    <>
      <div
        ref={laneRef}
        data-landing-graph-lane
        data-fit="semester"
        data-course={zoomed ?? ''}
        // The wheel belongs to the page here.
        onWheelCapture={(e) => e.stopPropagation()}
        className="absolute inset-x-7 bottom-44 top-7 sm:bottom-32 [@media(pointer:coarse)]:[&_[data-testid=graph-zoom-controls]]:hidden"
      >
        {size && loaded && LoadedGraph && (
          <LoadedGraph
            legible bare tooltip={false} nodes={nodes} edges={SAMPLE_GRAPH.edges} width={size.w} height={size.h}
            colorMode={colorMode} bleed={SEMESTER_BLEED} highlightId={highlight} highlightLabel={lead} refreshKey={refreshKey} zoomRequest={zoom}
          />
        )}
      </div>
      <div data-landing-graph-key className="pointer-events-none absolute inset-x-7 bottom-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <Key
          label={`${SAMPLE_CONCEPT_COUNT} concepts across ${SAMPLE_COURSE_COUNT} courses`}
          mode={colorMode}
          hubColor={(courseOf(zoomed) ?? courseOf(THREAD_COURSE_ID))?.color ?? ''}
          onMode={() => setColorMode((m) => (m === 'mastery' ? 'course' : 'mastery'))}
          buttons={<CourseButtons pressed={zoomed} onPress={press} />}
        />
      </div>
    </>
  );
}

function CourseStage({ course, highlight, lead }: StageProps) {
  const [shown, setShown] = useState(course ?? THREAD_COURSE_ID);
  const graph = useMemo(() => courseGraph(shown), [shown]);
  const { nodes, refreshKey } = useThreadNodes(graph.nodes);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 900, h: 420 });
  const loaded = useGraphLoaded();
  const [colorMode, setColorMode] = useState<GraphColorMode>('mastery');
  const info = courseOf(shown);
  const phone = Boolean(size && size.w < PHONE);

  return (
    <div className="flex h-full flex-col">
      <div
        ref={laneRef}
        data-landing-graph-lane
        data-fit="course"
        data-course={shown}
        onWheelCapture={(e) => e.stopPropagation()}
        className="relative mx-7 mt-7 min-h-0 flex-1 max-sm:mx-3 max-sm:mt-3 [@media(pointer:coarse)]:[&_[data-testid=graph-zoom-controls]]:hidden"
      >
        {size && loaded && LoadedGraph && (
          <LoadedGraph
            // A new course is a new graph, framed afresh.
            key={shown}
            legible bare tooltip={false} nodes={nodes} edges={graph.edges} width={size.w} height={size.h}
            colorMode={colorMode} bleed={phone ? PHONE_BLEED : COURSE_BLEED} initialZoom={COURSE_ZOOM_CAP}
            highlightId={highlight} highlightLabel={lead} refreshKey={refreshKey} labelMinPx={phone ? 12 : 0}
          />
        )}
      </div>
      <div data-landing-graph-key className="relative flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-7 pb-5 pt-3 max-sm:px-4 max-sm:pb-4">
        <Key
          label={`${info?.concepts ?? 0} concepts in ${info?.code ?? 'this course'}`}
          mode={colorMode}
          hubColor={info?.color ?? ''}
          onMode={() => setColorMode((m) => (m === 'mastery' ? 'course' : 'mastery'))}
          buttons={<CourseButtons pressed={shown} onPress={setShown} />}
        />
      </div>
    </div>
  );
}

export function GraphFrame({
  course = THREAD_COURSE_ID,
  fit = 'semester',
  highlight = THREAD_CONCEPT_ID,
  lead = true,
  reserve = 'h-[clamp(500px,_66svh,_660px)] max-sm:h-[min(620px,_140vw)]',
  className,
}: GraphFrameProps) {
  const mastery = useThreadMastery();
  const byCourse = fit === 'course' && course !== null;
  const code = courseOf(course)?.code ?? 'one course';
  const where = byCourse ? `${code}’s concepts` : `${SAMPLE_CONCEPT_COUNT} concepts in ${SAMPLE_COURSE_COUNT} courses${course ? `, zoomed to ${code}` : ''}`;
  const Stage = byCourse ? CourseStage : SemesterStage;
  return (
    <ProductFrame
      name="Knowledge graph"
      summary={`A knowledge graph of ${where}, colored by mastery; ${THREAD_CONCEPT} is ${TIER_LABEL[tierFor(mastery)].toLowerCase()}.`}
      role="operable"
      touch="scroll-through"
      offscreen="keep"
      reserve={reserve}
      className={className}
      testid="landing-graph-frame"
    >
      {(stage) => <Stage stage={stage} course={course} highlight={highlight} lead={lead} />}
    </ProductFrame>
  );
}
