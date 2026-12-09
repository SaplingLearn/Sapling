'use client';

/**
 * The knowledge graph as the loop stage shows it at Map and at Grow: the
 * app's own graph (components/graph/KnowledgeGraph, the one the dashboard's
 * stage mounts: legible, bare, in mastery colours, the followed concept
 * ringed and its label leading) on the sample semester. The kit's GraphFrame
 * draws the same graph; the stage draws its own so that the scroll, not the
 * frame's visibility, moves the camera, and so that Map always shows Monday
 * while Grow shows the change (the caller says what mastery to draw).
 *
 *   semester       every course, as the act leaves the map; `zoomed` eases
 *                  the camera onto MA 242 (the app's zoom-to-course, as the
 *                  dashboard key asks for it, a step closer: CAMERA_CLOSER)
 *                  and the other courses leave the picture; never before
 *                  the picture has been at rest on the whole semester once
 *                  (the act's hand-off reads its seats there).
 *   course         MA 242 alone, framed to fill the lane (a phone's Map,
 *                  labels never under 12 px).
 *   neighbourhood  Eigenvalues, its neighbours and one concept further out
 *                  on two sides, close up: Grow, so the change sits in a
 *                  full frame and Map and Grow are never the same picture.
 *
 * Presentation choices of the stage's own, all CSS on the app's marks
 * (graphClasses): names never under 13 px, each with a paper halo; no
 * arrowheads (a head never meets a name or the ring); the whole semester a
 * step larger, its hubs full size as the act drew them, until the camera
 * moves; then each hub's mark at half size and toned back, and Eigenvalues'
 * name always drawn, so Eigenvalues, ringed, is what the picture is about;
 * no zoom stack (the scroll drives the camera). The foot
 * is the map's key, Grow's words or Branch's (graphFoot); the change is written beside
 * the node at Grow (GrowCallout). The graph takes no pointer (no drag, no
 * click), so the wheel and a finger on it scroll the page.
 *
 * The colour key a visitor switches at Map is put back once Map is left.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefCallback, type RefObject } from 'react';
import { useGraphSize } from '@/components/graph/useGraphSize';
import type { GraphColorMode } from '@/lib/graph/nodeStyle';
import { stageGraph, type GraphView } from '@/lib/landing/bodies/stage/graphData';
import { growCallout, nextPick, type GrowAction } from '@/lib/landing/bodies/stage/story';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { THREAD_CONCEPT_ID, THREAD_COURSE_ID, useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { GrowCallout } from './GrowCallout';
import { CAMERA_CLOSER, CUT, EASED, FADED_COURSES, HUB_DOWN, LABEL_HALO, LEAD_NAME, NO_ARROWS, NO_ZOOM_STACK, SEMESTER_CLOSER, STILL } from './graphClasses';
import { BranchStage } from './BranchMove';
import { BranchFoot, GrowFoot, MapKey } from './graphFoot';
import { measureMapCamera, type CameraApplied } from './handOffDom';
import { mapCameraAt, mapCameraE, type MapCamera } from './handOffTimeline';
import { LOOP_STEPS } from './steps';
import { useSettled } from './useSettled';

type Graph = typeof import('@/components/graph/KnowledgeGraph').KnowledgeGraph;

/** The graph component, once fetched (d3-force and the renderer are a chunk
 *  of their own), shared by every StageGraph on the page. */
let LoadedGraph: Graph | null = null;

function useGraphLoaded(): boolean {
  const [loaded, setLoaded] = useState(LoadedGraph !== null);
  useEffect(() => {
    // Asked even when another instance has the module already: one that
    // mounted before it arrived would otherwise wait for it forever.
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

/** Room round the graph's box it may draw into, up to the frame's edge
 *  (on a phone, the screen's: the lane keeps the page's gutter). */
const BLEED = { top: 20, right: 24, bottom: 8, left: 24 };
const PHONE_BLEED = { top: 12, right: 8, bottom: 6, left: 8 };
/** A view framed on its own nodes opens no closer than this. */
const FRAMED_ZOOM: Record<GraphView, number> = { semester: 1, course: 1.8, neighbourhood: 1.7 };
/** Below this lane width a framed view is a phone's: labels held at 12 px. */
const PHONE = 600;
/** Eigenvalues' label leads; no concept label under 12 px (13 off a phone). */
const PHONE_LABELS = { lead: true, minPx: 12 };
const WIDE_LABELS = { lead: true, minPx: 13 };

export interface StageGraphProps {
  view: GraphView;
  /** The thread concept's mastery as drawn. */
  mastery: number;
  /** Semester: the camera is on MA 242. */
  zoomed?: boolean;
  /** Which foot shows: the map's key, Grow's words, or Branch's (Branch
   *  also plays its move on the graph: BranchMove). */
  foot: 'map' | 'grow' | 'branch';
  /** The testid of Branch's camera (BranchMove): a graph Branch plays on
   *  has one. */
  branchScope?: string;
  /** The graph is on screen (the pinned stage hides Map's at every other
   *  step): leaving Map puts back the colour key. */
  shown?: boolean;
  /** Grow's change is on the graph: the callout shows, the node leads. */
  grown?: boolean;
  /** A colour change cuts instead of fading (Grow's graph going back to
   *  Monday out of sight). */
  cut?: boolean;
  /** Grow's next steps (the visitor's turn, back to the tutor, another go). */
  onAction?: (a: GrowAction) => void;
  /** Every change cuts, the camera's too (Map under the act's card). */
  instant?: boolean;
}

/** The camera: on MA 242 while `zoomed`, else the whole semester; `seq`
 *  makes each ask a new request. `instant`: there at once, and a move
 *  still under way (`settled` false) is finished at once. */
function useCamera(zoomed: boolean, ready: boolean, instant: boolean, settled: boolean) {
  const [zoom, setZoom] = useState<{ courseId: string | null; seq: number; instant: boolean } | null>(null);
  const asked = zoomed && ready;
  useEffect(() => {
    if (!ready) return;
    // A frame later: a request the graph's own mount would swallow.
    const id = requestAnimationFrame(() => {
      const courseId = asked ? THREAD_COURSE_ID : null;
      setZoom((z) => {
        // Already there (or on its way, and it may ease there).
        const same = (z?.courseId ?? null) === courseId;
        if (same && (!instant || settled || z?.instant)) return z;
        return { courseId, seq: (z?.seq ?? 0) + 1, instant };
      });
    });
    return () => cancelAnimationFrame(id);
  }, [asked, ready, instant, settled]);
  return zoom;
}

/** useCamera, once the picture has first come to rest on the whole
 *  semester, wherever the page is (a reload below the stage): the act's
 *  hand-off reads its seats there, so they are known before the reader
 *  comes back up. */
function usePrimedCamera(zoomed: boolean, ready: boolean, instant: boolean, settled: boolean) {
  const [primed, setPrimed] = useState(false);
  const zoom = useCamera(zoomed && primed, ready, instant, settled);
  if (!primed && settled && (zoom?.courseId ?? null) === null) setPrimed(true);
  return zoom;
}

/** The colours: mastery, or the course colours the key switches to at Map;
 *  back to mastery whenever Map is left. */
function useColours(atMap: boolean) {
  const [mode, setMode] = useState<GraphColorMode>('mastery');
  const [was, setWas] = useState(atMap);
  if (was !== atMap) {
    setWas(atMap);
    if (!atMap && mode !== 'mastery') setMode('mastery');
  }
  return { mode, toggle: () => setMode((m) => (m === 'mastery' ? 'course' : 'mastery')) };
}

/** The lane's state, as the presentation's CSS reads it (graphClasses):
 *  the camera's course, the hubs toned back once the picture is about one
 *  course, the whole semester drawn a step larger before the camera moves. */
function laneData(view: GraphView, course: string | null, growing: boolean, settled: boolean) {
  const wide = view === 'semester' && !course;
  return {
    'data-view': view,
    'data-course': course ?? '',
    'data-settled': settled || undefined,
    'data-grown': growing || undefined,
    'data-hubs': wide ? undefined : 'down',
    'data-wide': wide || undefined,
  };
}

/** Map's camera on the pinned stage (useMapCamera), as CSS the scroll
 *  drives through the lane's variables, only while it has moved (the
 *  lane's `data-camera`): the other courses' marks and links fading
 *  (`--cam-other`), MA 242's names coming in (`--cam-names`) and growing
 *  only a little as the picture closes in (`--cam-ts`, about each name's
 *  top, so it stays under its mark), its hub toning back (`--cam-hub`,
 *  `--cam-hub-s`). Nothing in the picture runs on a clock (the app's own
 *  fades, the presentation's 700 ms moves), but a colour switched at the
 *  key still eases. Whole literals, for Tailwind's class scanner. */
const MAP_CAMERA_CLASSES =
  '[&_svg[role=img]]:![transition:none] [&_[data-testid=graph-node]]:![transition:none] [&_[data-testid=graph-node-circle]]:[transition:fill_700ms_var(--ease-out)] ' +
  'data-[camera]:[&_[data-testid=graph-node]:not([data-node-id*=sample-ma242])]:![opacity:var(--cam-other)] data-[camera]:[&_[data-cam=other]]:![opacity:var(--cam-other)] ' +
  'data-[camera]:[&_[data-node-id*=sample-ma242]:not([data-node-id^=subject]):not([data-node-id="sample-ma242:Eigenvalues"])_text]:![opacity:var(--cam-names)] ' +
  'data-[camera]:[&_[data-node-id^=subject][data-node-id*=sample-ma242]_[data-testid=graph-node-circle]]:![opacity:var(--cam-hub)] data-[camera]:[&_[data-node-id^=subject][data-node-id*=sample-ma242]_[data-testid=graph-node-circle]]:[scale:var(--cam-hub-s)] ' +
  'data-[camera]:[&_[data-node-id*=sample-ma242]_text]:[scale:var(--cam-ts)] [&_[data-node-id*=sample-ma242]_text]:[transform-box:fill-box] [&_[data-node-id*=sample-ma242]_text]:[transform-origin:50%_0%]';

/** The lane's classes: its air, and every presentation rule (`camera`:
 *  Map's scrubbed camera, the pinned stage's semester). */
function laneClasses(view: GraphView, cut: boolean, instant: boolean, camera = false) {
  return cn(
    // On a phone the names it draws past the lane stay inside the page's
    // 22 px gutter. The graph takes no pointer: the scroll moves its camera
    // to seats it measured, so a drag (the app's rope physics) would fling
    // a course out of the frame and leave the camera on empty paper.
    'pointer-events-none relative mx-7 min-h-0 flex-1 max-sm:mx-[30px] max-sm:mt-3',
    view === 'neighbourhood' ? 'mt-4 max-sm:mt-0' : 'mt-7',
    LABEL_HALO, NO_ZOOM_STACK, NO_ARROWS, HUB_DOWN, LEAD_NAME, FADED_COURSES, SEMESTER_CLOSER, CAMERA_CLOSER,
    cut ? CUT : camera ? MAP_CAMERA_CLASSES : instant ? STILL : EASED,
  );
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const CAMERA_VARS = ['--cam-other', '--cam-names', '--cam-hub', '--cam-hub-s', '--cam-ts'] as const;

/** The graph's lane: its element (for the hooks that measure it), its
 *  ref (which feeds useGraphSize too), and whether it sits in the pinned
 *  stage's frame (the frame the act's hand-off lands on, PinnedLoop's
 *  `data-stage-frame`): there Map's camera is the scroll's (useMapCamera),
 *  never the graph's own eased zoom. The stacked page keeps its eased zoom. */
function useLane(sizeRef: RefCallback<HTMLDivElement>) {
  const lane = useRef<HTMLDivElement | null>(null);
  const [inFrame, setInFrame] = useState(false);
  const laneRef = useCallback(
    (el: HTMLDivElement | null) => {
      lane.current = el;
      sizeRef(el);
      if (el) setInFrame(Boolean(el.closest('[data-stage-frame]')));
    },
    [sizeRef],
  );
  return { lane, laneRef, inFrame };
}

/** What the graph is fitted with on a phone's lane and on a wider one. */
const FIT = {
  phone: { bleed: PHONE_BLEED, conceptLabels: PHONE_LABELS },
  wide: { bleed: BLEED, conceptLabels: WIDE_LABELS },
} as const;

/** The course the key names: on the pinned stage the camera's, else the
 *  zoom's on the semester, else MA 242 (a course or neighbourhood view). */
function keyCourse(pinned: boolean, camOnCourse: boolean, view: GraphView, zoomCourse: string | null): string | null {
  if (pinned) return camOnCourse ? THREAD_COURSE_ID : null;
  return view === 'semester' ? zoomCourse : THREAD_COURSE_ID;
}

/** What, changed, the graph has to come to rest again for (useSettled). */
const restKey = (drawn: boolean, size: { w: number; h: number } | null, zoomSeq: number | undefined, mode: GraphColorMode, mastery: number) =>
  `${drawn}|${size?.w}x${size?.h}|${zoomSeq ?? 0}|${mode}|${mastery}`;

/** Map's camera on the pinned stage (handOffTimeline MAP_CAMERA): the
 *  semester picture moved onto MA 242 by the scroll alone (a zoom about
 *  its centre, written to the picture; the rest through the lane's
 *  variables, MAP_CAMERA_CLASSES), both ways, nothing on a clock, so a
 *  reader can stop it, reverse it, and it is still at rest. Measured on
 *  mount, when the graph comes to rest and on resize, never per frame.
 *  True once the camera is past half its move (the key then names
 *  MA 242). */
function useMapCamera(lane: RefObject<HTMLDivElement | null>, on: boolean): boolean {
  const [onCourse, setOnCourse] = useState(false);
  useEffect(() => {
    const el = lane.current;
    const section = el?.closest('section');
    if (!on || !el || !section) return;
    let raf = 0, top = 0, vh = 1, base = 1, hubBase = 1;
    let cam: MapCamera | null = null;
    let applied: CameraApplied = { k: 1, dx: 0, dy: 0 };
    let lastE = -1, told = false;
    const svgOf = () => el.querySelector<SVGSVGElement>('svg[role=img]');

    const clear = () => {
      const svg = svgOf();
      if (svg) {
        svg.style.scale = '';
        svg.style.translate = '';
      }
      applied = { k: 1, dx: 0, dy: 0 };
      el.removeAttribute('data-camera');
      CAMERA_VARS.forEach((v) => el.style.removeProperty(v));
    };

    const write = () => {
      raf = 0;
      const local = clamp01((window.scrollY - top) / (vh * LOOP_STEPS[0].weight));
      const e = cam ? mapCameraE(local) : 0;
      if (e === lastE) return;
      lastE = e;
      const svg = svgOf();
      if (!cam || !svg || e <= 0) clear();
      else {
        const at = mapCameraAt(cam, e);
        svg.style.scale = (base * at.k).toFixed(4);
        svg.style.translate = `${at.dx.toFixed(2)}px ${at.dy.toFixed(2)}px`;
        applied = { k: at.k, dx: at.dx, dy: at.dy };
        el.style.setProperty('--cam-other', at.others.toFixed(3));
        el.style.setProperty('--cam-names', at.names.toFixed(3));
        el.style.setProperty('--cam-hub', (hubBase * at.hub).toFixed(3));
        el.style.setProperty('--cam-hub-s', at.hubSize.toFixed(4));
        el.style.setProperty('--cam-ts', at.text.toFixed(4));
        el.setAttribute('data-camera', '');
      }
      const nowOn = e >= 0.5;
      if (nowOn !== told) {
        told = nowOn;
        setOnCourse(nowOn);
      }
    };
    function queue() {
      if (!raf) raf = requestAnimationFrame(write);
    }

    const place = () => {
      top = section.getBoundingClientRect().top + window.scrollY;
      vh = window.innerHeight || 1;
      const svg = svgOf();
      if (svg && !svg.style.scale) base = parseFloat(getComputedStyle(svg).scale) || 1;
      const hub = el.querySelector('[data-node-id^=subject][data-node-id*=sample-ma242] [data-testid="graph-node-circle"]');
      if (hub && !el.hasAttribute('data-camera')) hubBase = Number(getComputedStyle(hub).opacity) || 1;
      cam = measureMapCamera(el, applied);
      lastE = -1;
      queue();
    };

    const mo = new MutationObserver(place);
    mo.observe(el, { attributes: true, attributeFilter: ['data-settled'] });
    const ro = new ResizeObserver(place);
    ro.observe(el);
    ro.observe(document.documentElement);
    window.addEventListener('scroll', queue, { passive: true });
    place();
    return () => {
      mo.disconnect();
      ro.disconnect();
      window.removeEventListener('scroll', queue);
      cancelAnimationFrame(raf);
      clear();
    };
  }, [lane, on]);
  return on && onCourse;
}

export function StageGraph({ view, mastery, zoomed = false, foot, branchScope, shown = true, grown = false, cut = false, onAction, instant = false }: StageGraphProps) {
  const graph = useMemo(() => stageGraph(view, mastery), [view, mastery]);
  const links = useMemo(() => graph.edges.map((e) => [e.source, e.target] as const), [graph.edges]);
  const [sizeRef, size] = useGraphSize<HTMLDivElement>({ w: 620, h: 520 });
  const { lane, laneRef, inFrame } = useLane(sizeRef);
  const loaded = useGraphLoaded();
  const atMap = foot === 'map' && shown;
  const colours = useColours(atMap);
  const drawn = Boolean(loaded && size);
  const [settled, settleKey] = useSettled(lane, instant);
  const pinned = view === 'semester' && inFrame;
  const camOnCourse = useMapCamera(lane, pinned && drawn);
  const zoom = usePrimedCamera(view === 'semester' && zoomed && !pinned, drawn, instant, settled);
  const course = zoom?.courseId ?? null;
  settleKey(restKey(drawn, size, zoom?.seq, colours.mode, mastery));
  const phone = Boolean(size && size.w < PHONE);
  const storeMastery = useThreadMastery();
  const growing = foot === 'grow' && grown;
  const pick = nextPick(storeMastery);
  const reduced = usePrefersReducedMotion();
  const drawGraph = (ringed: string) =>
    size && LoadedGraph && (
      <LoadedGraph
        legible bare tooltip={false} nodes={graph.nodes} edges={graph.edges} width={size.w} height={size.h}
        colorMode={colours.mode} {...FIT[phone ? 'phone' : 'wide']} initialZoom={FRAMED_ZOOM[view]} highlightId={ringed} refreshKey={Math.round(mastery * 100)}
        zoomRequest={zoom} focusCourseId={view === 'semester' ? course : null}
      />
    );

  return (
    // Branch's camera moves the picture up (BranchMove): what it carries past
    // the frame's top fades out there instead of being cut.
    <div className={cn('flex h-full min-h-0 flex-1 flex-col', branchScope && '[mask-image:linear-gradient(to_bottom,transparent,black_40px)]')}>
      <div
        ref={laneRef}
        data-landing-graph-lane
        {...laneData(view, course, growing, settled)}
        // The wheel belongs to the page (it drives the stage).
        onWheelCapture={(e) => e.stopPropagation()}
        className={laneClasses(view, cut, instant, pinned)}
      >
        {size && loaded && LoadedGraph && (branchScope ? (
          <BranchStage on={foot === 'branch' && pick.moved} ready={drawn && settled} instant={instant || reduced} toId={pick.id} nodes={graph.nodes} scope={branchScope}>
            {(ringed) => drawGraph(ringed)}
          </BranchStage>
        ) : drawGraph(THREAD_CONCEPT_ID))}
        <GrowCallout laneRef={lane} on={growing} change={growCallout(storeMastery)} links={links} />
      </div>
      {/* The key: uncovered by the act's card as it lands (useHandOff). */}
      <div data-reveal-foot className="relative grid px-7 pb-5 pt-3 max-sm:px-[22px] max-sm:pb-4 [&>*]:[grid-area:1/1]">
        <MapKey on={foot === 'map'} course={keyCourse(pinned, camOnCourse, view, course)} colorMode={colours.mode} onColors={colours.toggle} />
        <GrowFoot on={foot === 'grow'} mastery={storeMastery} onAction={onAction} />
        <BranchFoot on={foot === 'branch'} mastery={storeMastery} />
      </div>
    </div>
  );
}
