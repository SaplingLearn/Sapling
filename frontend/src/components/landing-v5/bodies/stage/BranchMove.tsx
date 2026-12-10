'use client';

/**
 * Branch, the loop's fifth step, played on Grow's own graph (StageGraph),
 * so the picture carries on from Grow's instead of cutting to a copy of it:
 *
 *   1. a branch grows along the link from Eigenvalues (just turned
 *      learning) to the concept that builds on it, Diagonalization;
 *   2. the ring moves onto Diagonalization, its name leading, and the
 *      camera follows the branch, only as far as the card needs room;
 *   3. the app's own concept card (components/dashboard/ConceptCard) peeks
 *      beside it: unexplored, 0%, not studied yet;
 *   4. and opens: its study actions, and no quizzes yet.
 *
 * Leaving Branch (back up to Grow) plays it home: the card goes at once,
 * the ring returns to Eigenvalues, the camera glides back, the branch
 * withdraws. When the visitor's own quiz left Eigenvalues in its tier there
 * is no branch (story nextPick): the ring stays on Eigenvalues and nothing
 * moves, the foot says why.
 *
 * The card is a picture: drawn in an inert container (no focus, no
 * pointer), its history the honest empty one, its actions going nowhere,
 * nothing fetched. A lane too narrow for the card beside the node (a
 * phone's) grows the branch and moves the ring, without the card. Reduced
 * motion: the last picture, at once.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ConceptCard } from '@/components/dashboard/ConceptCard';
import type { ConceptHistory } from '@/components/graph/concept/useConceptActions';
import { cn } from '@/lib/cn';
import type { GraphNode } from '@/lib/data';
import { THREAD_CONCEPT_ID } from '@/lib/landing/thread';

/** When each beat starts, in ms after Branch becomes the step (its graph
 *  drawn): the branch, the ring and the camera, the card's peek, its open. */
export const BRANCH_AT = [80, 620, 1240, 1900] as const;
export const BRANCH_LAST = BRANCH_AT.length;

/** The card beside its node: ConceptCard's w-72 and sideOffset 14, its
 *  alignOffset (12 above the node's mark), and its open height with the
 *  actions, the empty quizzes and the footer (measured: about 290). */
export const CARD_ROOM = { w: 288 + 14, h: 300, above: 12 } as const;
/** Air kept between the card and the lane's edge. */
const EDGE = 12;
/** Below this lane width the card is left out. */
export const CARD_MIN_LANE = 600;

export type Point = { x: number; y: number };
/** A concept's dot (centre and radius) and how far right of its centre its
 *  name reaches (`reach`; the name sits centred under the dot). */
export type Mark = Point & { r: number; reach: number };

/** The card's gap from the dot: clear of the concept's name. */
export const cardGap = (to: Mark) => Math.max(14, Math.round(to.reach - to.r + 12));

/** The camera's move for the card to fit beside `to` in a lane `w`×`h`:
 *  no move at all when it already fits, and never further than it needs
 *  (so the branch's other end stays in the picture where it can). */
export function branchCamera(lane: { w: number; h: number }, to: Mark): Point {
  const right = to.x + to.r + cardGap(to) + CARD_ROOM.w - 14 + EDGE;
  const bottom = to.y - to.r - CARD_ROOM.above + CARD_ROOM.h + EDGE;
  return { x: Math.min(0, lane.w - right), y: Math.min(0, lane.h - bottom) };
}

/** The branch: from the edge of one mark to the edge of the other. */
export function branchLine(from: Mark, to: Mark): { x1: number; y1: number; x2: number; y2: number } | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const a = from.r + 4;
  const b = to.r + 4;
  if (len <= a + b) return null;
  const ux = dx / len;
  const uy = dy / len;
  return { x1: from.x + ux * a, y1: from.y + uy * a, x2: to.x - ux * b, y2: to.y - uy * b };
}

/** Which beat Branch is on (0: none). `live`: Branch is the step, the
 *  concept moved and the graph is drawn and at rest. */
export function useBranchPhase(live: boolean, instant: boolean): number {
  const [state, setState] = useState({ live, phase: 0 });
  if (state.live !== live) setState({ live, phase: 0 });
  useEffect(() => {
    if (!live || instant) return;
    const ids = BRANCH_AT.map((t, i) => setTimeout(() => setState((s) => (s.live ? { ...s, phase: Math.max(s.phase, i + 1) } : s)), t));
    return () => ids.forEach(clearTimeout);
  }, [live, instant]);
  return live && instant ? BRANCH_LAST : state.phase;
}

const markOf = (wrap: DOMRect, g: Element): Mark => {
  const c = (g.querySelector('[data-testid="graph-node-circle"]') ?? g).getBoundingClientRect();
  const x = (c.left + c.right) / 2 - wrap.left;
  const r = Math.max(c.width, c.height) / 2;
  const name = g.querySelector('text')?.getBoundingClientRect();
  return { x, y: (c.top + c.bottom) / 2 - wrap.top, r, reach: Math.max(r, name ? name.right - wrap.left - x : r) };
};

interface Geometry {
  from: Mark;
  to: Mark;
  lane: { w: number; h: number };
}

/** The two marks, in the camera's own coordinates (its move does not
 *  change them), measured at each beat (the ringed name leads, bolder and
 *  wider, once the ring has moved) and on a resize. */
function useGeometry(cam: React.RefObject<HTMLDivElement | null>, toId: string, phase: number): Geometry | null {
  const on = phase >= 1;
  const [geo, setGeo] = useState<Geometry | null>(null);
  useEffect(() => {
    const el = cam.current;
    if (!on || !el) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const wrap = el.getBoundingClientRect();
      const find = (id: string) => el.querySelector(`[data-testid="graph-node"][data-node-id="${id.replace(/["\\]/g, '\\$&')}"]`);
      const a = find(THREAD_CONCEPT_ID);
      const b = find(toId);
      if (!a || !b) return;
      setGeo({ from: markOf(wrap, a), to: markOf(wrap, b), lane: { w: el.clientWidth, h: el.clientHeight } });
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    queue();
    const ro = new ResizeObserver(queue);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [cam, toId, on, phase]);
  return geo;
}

const GLIDE = '[transition:translate_820ms_var(--ease-out)] motion-reduce:transition-none';
/** Once the ring has moved, every concept but the branch's two ends steps
 *  back, so the branch is what the picture is about (the marks inside each
 *  node: the graph writes the node's own opacity inline). */
const FOCUS =
  'data-[focus]:[&_[data-testid=graph-node]>*]:[transition:opacity_600ms_var(--ease-out),fill_700ms_var(--ease-out)] data-[focus]:[&_[data-testid=graph-node]:not([data-node-id="sample-ma242:Eigenvalues"]):not([data-node-id="sample-ma242:Diagonalization"])>*]:opacity-35';
const GROW = '[transition:stroke-dashoffset_720ms_var(--ease-out),opacity_200ms_var(--ease-out)] motion-reduce:transition-none';
const WITHDRAW = '[transition:stroke-dashoffset_320ms_var(--ease-out),opacity_320ms_var(--ease-out)]';
const still = () => {};

export interface BranchStageProps {
  /** Branch is the step and the concept moved (the branch plays). */
  on: boolean;
  /** The graph is drawn and at rest. */
  ready: boolean;
  /** Everything at once (reduced motion, the act's hand-off). */
  instant: boolean;
  /** The concept the branch grows to. */
  toId: string;
  /** The graph's nodes (the card reads its concept off them). */
  nodes: readonly GraphNode[];
  /** The camera's testid: the card finds its node through it. */
  scope: string;
  /** The graph, given the concept to ring. */
  children: (highlight: string) => ReactNode;
}

/** The graph inside Branch's camera, the branch under it, the card over it. */
export function BranchStage({ on, ready, instant, toId, nodes, scope, children }: BranchStageProps) {
  const cam = useRef<HTMLDivElement | null>(null);
  const phase = useBranchPhase(on && ready, instant);
  const geo = useGeometry(cam, toId, phase);
  const wide = Boolean(geo && geo.lane.w >= CARD_MIN_LANE);
  const move = geo && wide && phase >= 2 ? branchCamera(geo.lane, geo.to) : { x: 0, y: 0 };
  const line = geo ? branchLine(geo.from, geo.to) : null;
  const node = useMemo(() => nodes.find((n) => n.id === toId) ?? null, [nodes, toId]);
  const grown = phase >= 1;

  return (
    <>
      <div
        ref={cam}
        data-testid={scope}
        data-branch={phase || undefined}
        data-focus={phase >= 2 || undefined}
        className={cn('absolute inset-0', FOCUS, instant || phase === BRANCH_LAST ? '' : GLIDE)}
        style={{ translate: `${move.x}px ${move.y}px` }}
      >
        {/* Under the graph, so the names' halos and the marks sit over it. */}
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          {line && (
            <line
              {...line}
              pathLength={1}
              strokeDasharray="1 1"
              className={cn('fill-none stroke-brand-forest [stroke-linecap:round] [stroke-width:4]', grown ? GROW : WITHDRAW, instant && '!transition-none')}
              style={{ strokeDashoffset: grown ? 0 : 1, opacity: grown ? 1 : 0 }}
            />
          )}
        </svg>
        {children(phase >= 2 ? toId : THREAD_CONCEPT_ID)}
      </div>
      {node && geo && wide && phase >= 3 && <BranchCard node={node} scope={scope} open={phase >= 4} gap={cardGap(geo.to)} />}
    </>
  );
}

const EMPTY_HISTORY: ConceptHistory = { attempts: [], quizSessions: [], sessions: [], ensure: still };

/** The app's concept card for the next concept, as a picture. */
function BranchCard({ node, scope, open, gap }: { node: GraphNode; scope: string; open: boolean; gap: number }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setBox} aria-hidden inert className="pointer-events-none absolute inset-0 z-10" data-testid="landing-stage-branch-card">
      {box && (
        <ConceptCard
          scope={scope}
          node={node}
          state={open ? 'open' : 'peek'}
          mastery={node.mastery_score}
          userId={null}
          reload={still}
          onClose={still}
          history={EMPTY_HISTORY}
          container={box}
          navigate={still}
          sideOffset={gap}
        />
      )}
    </div>
  );
}
