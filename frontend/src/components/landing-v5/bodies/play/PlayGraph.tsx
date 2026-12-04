'use client';

/**
 * The workspace's graph: the app's own KnowledgeGraph (the one the
 * dashboard's stage mounts), legible and bare, in mastery colours, on the
 * sample semester, with the three quizzable concepts at their mastery now
 * (lib/landing/bodies/play/mastery). So an answer in the panel recolours its
 * node here, where the visitor can see it, over the same 420 ms as the
 * verdict's mark and the chip's dot.
 *
 *   - It opens on the whole semester and, once the frame is half in view,
 *     eases into the chosen concept's course (at once under reduced motion);
 *     every later pick eases to that concept's course, the other courses
 *     fade back (the graph's own course focus), and the chosen concept
 *     carries the graph's own highlight ring.
 *   - In a lane too small for a course the graph is drawn on a larger
 *     canvas that slides to frame the course, the chosen concept always in
 *     the lane; nothing is sliced at the lane's edge: a label the edge would
 *     cut is left out, and so is another course's node (graphView).
 *   - Every course hub is drawn in the one hub brown, as the act draws them
 *     and the key shows, so a hub never reads as a mastery tier.
 *   - `compact`: a phone's quiz, where the graph is a short lane above the
 *     question that stays at the top of the screen while the visitor answers
 *     (Workspace), so the node an answer moves is in view.
 *   - A click on a concept picks it; a click on a course's hub zooms to that
 *     course. A drag is not a click. The graph's own node list stays a plain
 *     list (no onNodeClick), so a keyboard is not walked through 25 unseen
 *     buttons: the chips are the keyboard's and the finger's way to pick.
 *   - On a touch screen a finger on the graph scrolls the page (the frame is
 *     scroll-through) and its zoom buttons are hidden; the wheel scrolls the
 *     page everywhere.
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { MASTERY_PALETTE, TIER_LABEL, type MasteryTier } from '@/lib/graph/nodeStyle';
import { GRAPH_CONCEPT_COUNT, PLAY_CONCEPTS, courseNodeIds, nodeOf } from '@/lib/landing/bodies/play/concepts';
import { tierSignature, useMasteries, withMasteries, withNeutralHubs } from '@/lib/landing/bodies/play/mastery';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { cn } from '@/lib/cn';
import type { StageState } from '../../kit';
import { canvasFor, useFraming } from './graphView';

type Graph = typeof import('@/components/graph/KnowledgeGraph').KnowledgeGraph;

/** The graph component, once fetched (its renderer is a chunk of its own). */
let LoadedGraph: Graph | null = null;

/** Whether the graph component is in. Loaded by hand rather than through
 *  next/dynamic so a zoom is asked for only once the graph has mounted (the
 *  kit's GraphFrame does the same, for the same reason). */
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

const TIERS: MasteryTier[] = ['mastered', 'learning', 'struggling', 'unexplored'];
/** Room round the graph's box, to the lane's edges: it draws into it, so no
 *  concept is cut at an edge the eye cannot see. */
const BLEED = { top: 16, right: 16, bottom: 16, left: 16 };
const HUB = 'subject_root__';
/** Further than this between press and release (px), a click was a drag. */
const DRAG_PX = 6;
/** A node's colour, and its highlight ring's, change with the verdict's
 *  mark (ConceptNode's growth: --dur-slow). */
const FILL_EASE = 'motion-safe:[&_[data-testid=graph-node]_path]:[transition:fill_var(--dur-slow)_var(--ease-out),stroke_var(--dur-slow)_var(--ease-out)]';
const HIDE_ZOOM = '[&_[data-testid=graph-zoom-controls]]:hidden';
/** What graphView leaves out at the lane's edge: a label (eased), or a
 *  whole node of another course (the graph's own 150 ms opacity). */
const TRIM =
  '[&_[data-trim-label]>text]:opacity-0 [&_[data-trim-node]]:pointer-events-none [&_[data-trim-node]]:opacity-0! motion-safe:[&_[data-testid=graph-node]>text]:[transition:opacity_var(--dur-fast)_var(--ease-out)]';

/** Asks the graph to frame a course: `seq` changes on every pick. */
export interface GraphFocus {
  courseId: string;
  seq: number;
}

/** Under the graph, as a band of its own (so no concept is drawn under
 *  it): the mastery key, the course hub's mark, and the honest line about
 *  what can be replayed (left out of a phone's quiz, where the band sits
 *  between the graph and the question). On a wide window it is level with
 *  the chat panel's composer beside it. */
function Key({ compact }: { compact: boolean }) {
  return (
    <div className={cn('flex flex-col justify-center gap-1.5 border-t border-border bg-bg-panel px-5 py-3 max-sm:px-4 lg:min-h-[91px]', compact && 'max-lg:py-2')}>
      <ul aria-label="Graph key" className={cn('m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm text-text-dim', compact && 'max-lg:gap-x-3')}>
        {TIERS.map((t) => (
          <li key={t} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-[9px] w-[9px] rounded-full" style={{ background: MASTERY_PALETTE[t] }} />
            {TIER_LABEL[t]}
          </li>
        ))}
        {/* A phone's quiz keeps the key to one line: the hub is labelled
            with its course on the graph above. */}
        <li className={cn('flex items-center gap-1.5', compact && 'max-lg:hidden')}>
          <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: MASTERY_PALETTE.hub }} />
          Course
        </li>
      </ul>
      <p className={cn('m-0 text-sm text-text-dim', compact && 'max-lg:hidden')}>
        Recorded sessions for {PLAY_CONCEPTS.length} of {GRAPH_CONCEPT_COUNT} concepts. The rest need your own materials.
      </p>
    </div>
  );
}

/** Zooms: into `focus` once the frame is half in view (and on every pick
 *  after), to a hub's course on a click, and again on a resize. */
function useZoom(ready: boolean, size: { w: number; h: number } | null, focus: GraphFocus) {
  const [zoom, setZoom] = useState<{ courseId: string | null; seq: number } | null>(null);
  const honoured = useRef(-1);
  const w = size?.w, h = size?.h;
  useEffect(() => {
    if (!ready || !w || !h || honoured.current === focus.seq) return;
    const id = requestAnimationFrame(() => {
      honoured.current = focus.seq;
      setZoom((z) => ({ courseId: focus.courseId, seq: (z?.seq ?? 0) + 1 }));
    });
    return () => cancelAnimationFrame(id);
  }, [ready, w, h, focus.seq, focus.courseId]);
  useEffect(() => {
    if (!w || !h) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a resize re-asks the last zoom
    setZoom((z) => (z ? { ...z, seq: z.seq + 1 } : z));
  }, [w, h]);
  const zoomTo = (courseId: string) => setZoom((z) => ({ courseId, seq: (z?.seq ?? 0) + 1 }));
  return [zoom, zoomTo] as const;
}

export function PlayGraph({ stage, selected, focus, onPick, compact = false, className }: {
  stage: StageState;
  selected: string;
  focus: GraphFocus;
  onPick: (id: string) => void;
  /** Below lg: a short lane, above a phone's quiz. */
  compact?: boolean;
  className?: string;
}) {
  const masteries = useMasteries();
  const nodes = useMemo(() => withNeutralHubs(withMasteries(SAMPLE_GRAPH.nodes, masteries)), [masteries]);
  const remerge = tierSignature(masteries) / 1000;
  const [laneRef, lane] = useGraphSize<HTMLDivElement>({ w: 640, h: 460 });
  const canvas = useMemo(() => (lane ? canvasFor(lane) : null), [lane]);
  const loaded = useGraphLoaded();
  const [zoom, zoomTo] = useZoom((stage === 'visible' || stage === 'static') && loaded, canvas, focus);
  const canvasRef = useRef<HTMLDivElement>(null);
  // A zoom frames its course, always with the chosen concept in the lane
  // (a hub's zoom to another course keeps that hub in it instead).
  const courseInView = zoom?.courseId ?? null;
  const course = useMemo(() => (courseInView ? courseNodeIds(courseInView) : null), [courseInView]);
  const keep = !courseInView || nodeOf(selected).course_id === courseInView ? selected : `${HUB}${courseInView}`;
  // After the visitor's own drag or zoom button, the edges are trimmed again.
  const [retrim, setRetrim] = useState(0);
  const pan = useFraming(canvasRef, lane, canvas, keep, course, zoom?.seq ?? 0, retrim);
  const pressedAt = useRef<{ x: number; y: number } | null>(null);

  const onPress = (e: PointerEvent) => {
    pressedAt.current = { x: e.clientX, y: e.clientY };
  };
  const onClick = (e: MouseEvent) => {
    const id = e.target instanceof Element ? e.target.closest('[data-testid="graph-node"]')?.getAttribute('data-node-id') : null;
    const at = pressedAt.current;
    if (!id || (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > DRAG_PX)) return;
    if (id.startsWith(HUB)) zoomTo(id.slice(HUB.length));
    else onPick(id);
  };

  return (
    <div className={cn('flex min-w-0 flex-col', className)}>
      <div
        ref={laneRef}
        className={cn(
          'relative overflow-hidden lg:h-auto lg:min-h-[clamp(500px,_60svh,_600px)] lg:flex-1',
          compact ? 'h-[200px] sm:h-[260px]' : 'h-[320px] sm:h-[400px]',
        )}
      >
        {canvas && (
          <div
            ref={canvasRef}
            data-testid="landing-play-graph"
            data-panned={pan ? '' : undefined}
            // The wheel belongs to the page here; the graph's own handler would
            // zoom on every scroll past it.
            onWheelCapture={(e) => e.stopPropagation()}
            onPointerDownCapture={onPress}
            onPointerUpCapture={() => setRetrim((r) => r + 1)}
            onClickCapture={onClick}
            className={cn(
              'absolute [@media(pointer:coarse)]:[&_[data-testid=graph-zoom-controls]]:hidden',
              FILL_EASE,
              TRIM,
              pan ? cn('left-0 top-0 motion-safe:[transition:transform_600ms_var(--ease-out)]', HIDE_ZOOM) : 'inset-4',
            )}
            // Panned: a canvas larger than the lane, slid to the chosen concept.
            style={pan ? { width: canvas.w, height: canvas.h, transform: `translate(${pan.x}px, ${pan.y}px)` } : undefined}
          >
            {loaded && LoadedGraph && (
              <LoadedGraph
                legible
                bare
                nodes={nodes}
                edges={SAMPLE_GRAPH.edges}
                width={canvas.w + remerge}
                height={canvas.h}
                colorMode="mastery"
                bleed={BLEED}
                highlightId={selected}
                focusCourseId={courseInView}
                // A fixed-position tooltip would sit off its node on a slid canvas.
                tooltip={!pan}
                zoomRequest={zoom}
              />
            )}
          </div>
        )}
      </div>
      <Key compact={compact} />
    </div>
  );
}
