'use client';

/**
 * MA 242's knowledge tree in the app's own graph, played like a screen
 * recording of a student using it (./script): the dashboard's knowledge
 * graph (components/graph/KnowledgeGraph, legible, in mastery colours) on
 * the sample semester's Linear Algebra alone, close up, with the stage's
 * own concept card (components/dashboard/ConceptCard) beside a node, its
 * concept search and zoom controls in a bar, and its tier key under the
 * tree. A pointer goes to Eigenvalues, struggling, and the graph lights its
 * neighbours and peeks its card; a click opens the card; the pointer reads
 * its quizzes and presses Quiz; the quiz lands and Eigenvalues turns from
 * struggling to learning on the tree and in its card; the card is closed
 * and the pointer rests on Diagonalization, next. Then it fades and starts
 * again.
 *
 * Nothing is faked: the pointer's hover and click are events on the graph's
 * own nodes and the card's own buttons, wired as the dashboard wires them
 * (components/dashboard/ConceptGraph: useStageConcepts holds the open and
 * peeked card), so the graph lights a concept's neighbours, the card peeks
 * and opens, and the quiz's result is a fresh read of the nodes (the graph's
 * `refreshKey`), exactly as in the app. The card's history is the sample's
 * (nothing is fetched), its study actions go nowhere (no route changes), and
 * nothing is written to this device.
 *
 * The page is laid out at the app's size and scaled to the window (a
 * transform, as the dashboard recording does, so the card's popover places
 * itself correctly inside it). Nothing in it can be reached or clicked
 * (inert): it is a picture, named as one.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { ConceptCard } from '@/components/dashboard/ConceptCard';
import { StageSearch } from '@/components/dashboard/StageSearch';
import { useStageConcepts } from '@/components/dashboard/useStageConcepts';
import { cardMastery } from '@/components/graph/concept/conceptModel';
import type { ConceptHistory } from '@/components/graph/concept/useConceptActions';
import { KnowledgeGraph } from '@/components/graph/KnowledgeGraph';
import { useGraphSize } from '@/components/graph/useGraphSize';
import { cn } from '@/lib/cn';
import { treeDemo, type TreeDemo } from '@/lib/landing/features/tree';
import { THREAD_CONCEPT_ID, THREAD_COURSE_COLOR, THREAD_COURSE_ID } from '@/lib/landing/thread';
import { TierKeyButton, courseOf } from '../../../../../kit/graphFrameParts';
import { EASED, HUB_DOWN, LABEL_HALO, NO_ARROWS } from '../../../graphClasses';
import { ONE_PALETTE } from '../../../ready/GuideLayer';
import { RecordingWindow } from '../recording/RecordingWindow';
import { useCardRecording } from '../recording/useCardRecording';
import { BEATS, GLIDE_EASING, TREE_REEL, hoverable, parseStep, type Spot } from './script';

export const TREE_LABEL =
  'A recording of MA 242 on the knowledge tree in Sapling: Eigenvalues, struggling, lights up the concepts around it and opens its card, and after a quiz it turns from struggling to learning, with Diagonalization next.';

const still = () => {};

/** Whether the visitor asks for reduced motion: then the recording never
 *  plays, and its still is the tree after the quiz (Eigenvalues learning). */
const motionQuery = '(prefers-reduced-motion: reduce)';
const watchMotion = (onChange: () => void) => {
  const q = window.matchMedia(motionQuery);
  q.addEventListener('change', onChange);
  return () => q.removeEventListener('change', onChange);
};
const reducedNow = () => window.matchMedia(motionQuery).matches;
const reducedOnServer = () => false;

/** The page's width at the window's width over this: a laptop's graph, a
 *  little narrower than its stage. Never drawn smaller than MIN_SCALE (text
 *  stays readable on a phone's card) nor larger than MAX_SCALE. */
const DESIGN_W = 600;
const MIN_SCALE = 0.54;
const MAX_SCALE = 0.7;

/** How far the graph draws past its lane: to every edge of the page,
 *  wherever the lane has glided (the page clips the rest). */
const BLEED = { top: 20, right: 400, bottom: 112, left: 400 };

/** The lane is laid out this share of the page short of its right edge and
 *  glided right by half of it, so the tree opens in the middle of the page
 *  (the dashboard stage's lane beside its cards, centred while they are
 *  hidden), small enough to glide aside for a card. */
const LANE_SHORT = 0.34;
const laneInset = (fit: Fit) => Math.round(fit.w * LANE_SHORT);

/** The page's scale and size in its own px, from the window's. */
interface Fit {
  scale: number;
  w: number;
  h: number;
  /** The window's own size, on screen. */
  outerW: number;
  outerH: number;
}

function useFit(windowRef: RefObject<HTMLDivElement | null>): Fit | null {
  const [fit, setFit] = useState<Fit | null>(null);
  useLayoutEffect(() => {
    const el = windowRef.current;
    if (!el) return;
    const measure = () => {
      const outerW = el.clientWidth;
      const outerH = el.clientHeight;
      if (!outerW || !outerH) return;
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, outerW / DESIGN_W));
      setFit((f) => (f && f.outerW === outerW && f.outerH === outerH ? f : { scale, w: outerW / scale, h: outerH / scale, outerW, outerH }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [windowRef]);
  return fit;
}

interface Point {
  x: number;
  y: number;
}

/** Where the pointer rests: open paper low on the page, right of the key. */
const restOf = (fit: Fit | null): Point => (fit ? { x: fit.w * 0.82, y: fit.h - 165 } : { x: 0, y: 0 });

/** The element a spot is on, in the page (the card is drawn inside it). */
function elementOf(page: HTMLElement, spot: Spot): Element | null {
  switch (spot.kind) {
    case 'node':
      return page.querySelector(`[data-testid="graph-node"][data-node-id="${spot.id}"] [data-testid="graph-node-circle"]`);
    case 'quizzes':
      return page.querySelector('[data-testid="stage-concept-card-quizzes"] ul');
    case 'action':
      return page.querySelector(`[data-testid="tree-node-action-${spot.key}"]`);
    case 'mastery':
      return page.querySelector('[data-testid="stage-concept-card"] .origin-left')?.parentElement ?? null;
    case 'close':
      return page.querySelector('[data-testid="stage-concept-card"] button[aria-label="Close"]');
    default:
      return null;
  }
}

/** Where on its element the pointer lands, as a share of its box. */
const AIM: Record<Spot['kind'], Point> = {
  rest: { x: 0.5, y: 0.5 },
  node: { x: 0.5, y: 0.5 },
  quizzes: { x: 0.3, y: 0.5 },
  action: { x: 0.5, y: 0.55 },
  mastery: { x: 0.62, y: 0.5 },
  close: { x: 0.5, y: 0.5 },
};

/** A spot's place in page px; null when it is not on the page. */
function pointOf(page: HTMLElement, spot: Spot, fit: Fit): Point | null {
  if (spot.kind === 'rest') return restOf(fit);
  const el = elementOf(page, spot);
  if (!el) return null;
  const box = page.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const aim = AIM[spot.kind];
  return { x: (r.left + r.width * aim.x - box.left) / fit.scale, y: (r.top + r.height * aim.y - box.top) / fit.scale };
}

/** The concept card's width and its gap from the node (ConceptCard: w-72,
 *  sideOffset 14), and the room kept past it. */
const CARD_REACH = 288 + 14 + 30;

/** How much further left the tree glides so the card of the beat's concept
 *  fits beside its node (the card's popover, inside a scaled page, does
 *  not see the window's edge to flip). `in`: never so far that the tree's
 *  leftmost name leaves (on a laptop's page); `past`: as far as it takes (a hovered concept
 *  fades the far side anyway). */
function panFor(page: HTMLElement, fit: Fit, spot: Spot, mode: 'in' | 'past'): number {
  if (spot.kind !== 'node') return 0;
  const box = page.getBoundingClientRect();
  const x = (r: DOMRect, side: 'left' | 'right') => (r[side] - box.left) / fit.scale;
  const circle = page.querySelector(`[data-testid="graph-node"][data-node-id="${spot.id}"] [data-testid="graph-node-circle"]`);
  const need = circle ? x(circle.getBoundingClientRect(), 'right') + CARD_REACH - fit.w : 0;
  if (mode === 'past') return Math.max(0, need);
  const left = Math.min(...[...page.querySelectorAll('[data-testid="graph-node"]')].map((g) => x(g.getBoundingClientRect(), 'left')));
  // A phone's narrow page lets the far side's last name slip part way out:
  // the card never fits otherwise.
  const slack = Math.max(0, (DESIGN_W - fit.w) * 1.5);
  return Math.max(0, Math.min(need, left - 8 + slack));
}

/** A hand's path between two points bows a little to one side. */
function along(a: Point, b: Point, p: number): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const c = { x: (a.x + b.x) / 2 + dy * 0.1, y: (a.y + b.y) / 2 - dx * 0.1 };
  const q = 1 - p;
  return { x: q * q * a.x + 2 * q * p * c.x + p * p * b.x, y: q * q * a.y + 2 * q * p * c.y + p * p * b.y };
}

const at = (p: Point) => `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`;

/** The pointer entering (`on`) or leaving a node, as the browser tells
 *  React: one `pointerout` from the element left, naming the one entered
 *  (off a node the pointer is on the page). */
function hover(page: HTMLElement, spot: Spot, on: boolean) {
  const el = elementOf(page, spot);
  if (!el) return;
  const [from, to] = on ? [page, el] : [el, page];
  from.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: to }));
}

function click(page: HTMLElement, spot: Spot) {
  elementOf(page, spot)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

/** The pointer's arrow, drawn at page scale. */
function Arrow() {
  return (
    <svg aria-hidden width="20" height="28" viewBox="0 0 20 28" className="block overflow-visible [filter:drop-shadow(0_1.5px_2px_rgb(0_0_0/0.35))]">
      <path d="M2 2 L2 22.5 L7.1 17.6 L10.6 25.6 L14 24.1 L10.5 16.3 L17.4 16.3 Z" className="fill-text stroke-bg-panel" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/** The pointer's size over the page's: a little bigger on a small frame. */
const pointerSize = (scale: number) => Math.min(1.8, Math.max(1.1, 0.8 / scale));

/** The card's mastery bar fills to the new score, and a quiz added to its
 *  list comes in from above (the card shows both at once). */
const CARD_MOTION =
  '[&_[data-testid=stage-concept-card]_.origin-left]:[transition:transform_900ms_var(--ease-out)] [&_[data-testid^=stage-concept-card-quiz-]]:[transition:opacity_420ms_var(--ease-out),translate_420ms_var(--ease-out)] [&_[data-testid^=stage-concept-card-quiz-]]:starting:opacity-0 [&_[data-testid^=stage-concept-card-quiz-]]:starting:-translate-y-1.5';

/** The card without its editing row (Add related concept, Delete): the
 *  recording is about reading a concept, and the window keeps the card
 *  whole once its new quiz is listed. */
const CARD_TRIM = '[&_[data-testid=stage-concept-card]_div:has(>[data-testid=graph-add-concept])]:hidden';

/** The tree's presentation (the stage graph's, ../../../graphClasses):
 *  names on a paper halo, no arrowheads, the course's hub at half size and
 *  toned back (the concepts are the picture), a concept's colour easing as
 *  its mastery moves. The graph takes no pointer. */
const LANE = cn(
  'pointer-events-none absolute left-6 top-5 bottom-28 [transition:translate_900ms_var(--ease-in-out)]',
  LABEL_HALO, NO_ARROWS, HUB_DOWN, EASED);

/** The stage's bottom bar (components/dashboard/DashboardStage): concept
 *  search, then the graph's zoom controls. */
const BAR = 'absolute right-6 bottom-4.5 flex items-center gap-0.5 rounded-md border border-border bg-bg-panel p-0.75 shadow-md';

const MA242 = courseOf(THREAD_COURSE_ID);

interface PageProps {
  demo: TreeDemo;
  landed: boolean;
  /** How far the tree has glided left (page px). */
  pan: number;
  /** A still (reduced motion): no pointer. */
  still: boolean;
  fit: Fit;
  pageRef: (el: HTMLDivElement | null) => void;
  pointerRef: (el: HTMLDivElement | null) => void;
  ringRef: (el: HTMLDivElement | null) => void;
}

/** One take of the page: the tree, its card, its key and bar. */
function TreePage({ demo, landed, pan, still: isStill, fit, pageRef, pointerRef, ringRef }: PageProps) {
  const state = landed ? demo.after : demo.before;
  const concepts = useStageConcepts({ nodes: state.nodes, edges: demo.edges, focusNodeId: null });
  const history = useMemo<ConceptHistory>(() => ({ attempts: state.attempts, quizSessions: [], sessions: demo.sessions, ensure: still }), [state, demo]);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 560, h: 380 });
  const [cards, setCards] = useState<HTMLDivElement | null>(null);
  const [zoomSlot, setZoomSlot] = useState<HTMLDivElement | null>(null);
  const rest = restOf(fit);
  const card = concepts.card;

  return (
    <div
      ref={pageRef}
      className={cn('absolute left-0 top-0 origin-top-left overflow-hidden [background:var(--surface-stage)]', CARD_MOTION, CARD_TRIM)}
      style={{ width: fit.w, height: fit.h, transform: `scale(${fit.scale})` }}
    >
      <div
        ref={laneRef}
        data-testid="feature-tree-graph"
        data-hubs="down"
        className={LANE}
        style={{ right: laneInset(fit), translate: `${laneInset(fit) / 2 - 12 - pan}px 0` }}
      >
        {size && (
          <KnowledgeGraph
            legible
            bare
            colorMode="mastery"
            nodes={concepts.graph.nodes}
            edges={concepts.graph.edges}
            width={size.w}
            height={size.h}
            highlightId={concepts.selected?.id ?? THREAD_CONCEPT_ID}
            onNodeClick={concepts.setSelected}
            onNodeHover={concepts.hover}
            tooltip={false}
            zoomControlsSlot={zoomSlot}
            bleed={BLEED}
            initialZoom={1.8}
            conceptLabels={{ lead: true, minPx: 15 }}
            refreshKey={landed ? 1 : 0}
            wheelZoom="pinch"
          />
        )}
      </div>

      {card && cards && (
        <ConceptCard
          key={card.node.id}
          scope="feature-tree-graph"
          node={card.node}
          state={card.state}
          mastery={cardMastery(card.node, state.nodes)}
          userId={null}
          reload={still}
          onClose={() => concepts.setSelected(null)}
          history={history}
          container={cards}
          navigate={still}
        />
      )}

      {/* How much the tree holds, and the tier key, as the stage draws them
          under its graph. */}
      <section aria-label="Your knowledge graph" className="pointer-events-none absolute bottom-6 left-8 flex max-w-[340px] flex-col gap-2">
        <p className="m-0 h-serif text-[20px] leading-[1.2]">{`${MA242?.concepts ?? 0} concepts in ${MA242?.code ?? ''}`}</p>
        <TierKeyButton mastery hubColor={MA242?.color ?? THREAD_COURSE_COLOR} onToggle={still} />
      </section>

      <div data-testid="feature-tree-bar" className={BAR}>
        <StageSearch nodes={state.nodes} query={concepts.query} onQuery={concepts.setQuery} onOpen={concepts.setSelected} />
        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />
        <div ref={setZoomSlot} />
      </div>

      <div ref={setCards} />

      <div ref={ringRef} aria-hidden className="pointer-events-none absolute -left-6 -top-6 z-400 size-12 rounded-full border-2 border-text/40 opacity-0" />
      <div ref={pointerRef} aria-hidden className={cn('pointer-events-none absolute left-0 top-0 z-400', isStill && 'hidden')} style={{ translate: at(rest) }}>
        <div className="origin-top-left" style={{ scale: pointerSize(fit.scale).toFixed(3) }}>
          <Arrow />
        </div>
      </div>
    </div>
  );
}

export function TreeRecording({ playing }: { playing: boolean }) {
  const [nowMs] = useState(() => Date.now());
  const demo = useMemo(() => treeDemo(nowMs), [nowMs]);
  const [landed, setLanded] = useState(false);
  const [pan, setPan] = useState(0);
  const page = useRef<HTMLDivElement | null>(null);
  const pointer = useRef<HTMLDivElement | null>(null);
  const ring = useRef<HTMLDivElement | null>(null);
  const fitRef = useRef<Fit | null>(null);
  // Where the pointer is (page px): where its last glide went.
  const here = useRef<Point>({ x: 0, y: 0 });

  const onAct = useCallback((name: string) => {
    const step = parseStep(name);
    const el = page.current;
    const arrow = pointer.current;
    const fit = fitRef.current;
    if (!step) return;
    if (step.kind === 'result') {
      setLanded(true);
      return;
    }
    if (!el || !arrow || !fit) return;
    const beat = BEATS[step.beat];
    if (step.kind === 'go') {
      // The tree glides as the pointer sets off; it aims where its node
      // will be.
      const shift = beat.pan === 'in' || beat.pan === 'past' ? panFor(el, fit, beat.to, beat.pan) : 0;
      if (beat.pan === 'out') setPan(0);
      else if (shift) setPan((p) => p + shift);
      const from = here.current;
      const aim = pointOf(el, beat.to, fit);
      const to = aim ? { x: aim.x - shift, y: aim.y } : from;
      here.current = to;
      arrow.getAnimations().forEach((a) => a.cancel());
      arrow.style.translate = at(to);
      arrow.animate?.(
        Array.from({ length: 13 }, (_, k) => ({ translate: at(along(from, to, k / 12)) })),
        { duration: beat.move * 1000, easing: GLIDE_EASING },
      );
    } else if (step.kind === 'click') {
      click(el, beat.to);
      const hand = arrow.firstElementChild as HTMLElement | null;
      const size = pointerSize(fit.scale);
      hand?.animate?.([{ scale: size }, { scale: size * 0.86 }, { scale: size }], { duration: 180, easing: 'ease-out' });
      ring.current?.style.setProperty('translate', at(here.current));
      ring.current?.animate?.([{ scale: 0.3, opacity: 0.55 }, { scale: 1, opacity: 0 }], { duration: 460, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    } else if (hoverable(beat.to)) {
      hover(el, beat.to, step.kind === 'land');
    }
  }, []);

  const onRestart = useCallback(() => {
    setLanded(false);
    setPan(0);
    here.current = restOf(fitRef.current);
  }, []);

  const rec = useCardRecording({ reel: TREE_REEL, playing, onAct, onRestart });
  const reduced = useSyncExternalStore(watchMotion, reducedNow, reducedOnServer);
  const fit = useFit(rec.windowRef);
  useLayoutEffect(() => {
    fitRef.current = fit;
    here.current = restOf(fit);
  }, [fit, rec.take]);

  const setPage = useCallback((el: HTMLDivElement | null) => {
    page.current = el;
  }, []);
  const setPointer = useCallback((el: HTMLDivElement | null) => {
    pointer.current = el;
  }, []);
  const setRing = useCallback((el: HTMLDivElement | null) => {
    ring.current = el;
  }, []);

  return (
    <RecordingWindow
      label={TREE_LABEL}
      scale=""
      windowRef={rec.windowRef}
      pageRef={rec.pageRef}
      className="px-0 [mask-image:none]"
      style={ONE_PALETTE}
    >
      <div className="relative overflow-hidden" style={fit ? { width: fit.outerW, height: fit.outerH } : undefined}>
        {fit && <TreePage key={rec.take} demo={demo} landed={landed || reduced} pan={pan} still={reduced} fit={fit} pageRef={setPage} pointerRef={setPointer} ringRef={setRing} />}
      </div>
    </RecordingWindow>
  );
}
