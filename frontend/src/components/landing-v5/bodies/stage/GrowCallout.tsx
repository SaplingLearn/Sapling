'use client';

/**
 * Grow's change, written where it happens: a small solid label by the
 * thread concept's node on the graph, in sentence case ("Struggling to
 * learning", or "Still struggling"), each tier with its graph colour. One
 * line at every width. It arrives once the graph has taken the new value and
 * the node has changed colour and grown, and it follows the node (the
 * layout settling, a zoom, a resize, the node's own mark growing) by
 * watching the graph's own transforms and transitions, measured at most
 * once a frame, and only while the layout moves: once it has held still it
 * stops watching until a resize, a drag or a transition. At landing scale
 * (18 px), the section's payoff.
 *
 * Its place is the one, of a ring round the node, that covers the least of
 * the graph: the node and its name worst, then the other concepts and their
 * names, then the links and their arrowheads (each link as its segment
 * between two node centres), each with a margin round it, so the label never
 * sits against another mark; and never within a few pixels of the lane's
 * edge. In a narrow lane (a phone) the places above the node are preferred:
 * under it the concept's own name already sits. Decorative: the foot of the
 * graph says the same in a sentence, and so does the graph's description.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { MASTERY_PALETTE, TIER_LABEL, type MasteryTier } from '@/lib/graph/nodeStyle';
import { THREAD_CONCEPT_ID } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';

/** Room between the node and the label, and the label and the lane's edge. */
const GAP = 12;
const EDGE = 10;
/** What a link crossing the label costs, per pixel of its length inside it
 *  (as if the line were this many pixels wide), and what covering another
 *  concept or its name costs, per pixel of area: a name covered is worse
 *  than a line crossed. */
const LINK_WEIGHT = 14;
const OTHER_WEIGHT = 4;
/** The air kept round the label: from another concept, its name or a link. */
const MARGIN = 8;
/** Below this lane width the places above the node cost less. */
const NARROW = 600;
const SIDE_COST = 1.6;

/** Once the node has changed colour and grown (graphClasses: 700 ms), so
 *  it is placed by the grown mark and never moves once shown; out at once. */
const ON = 'opacity-100 translate-y-0 [transition:opacity_var(--dur-slower)_var(--ease-out)_720ms,translate_var(--dur-slower)_var(--ease-out)_720ms] motion-reduce:transition-none';
const OFF = 'opacity-0 translate-y-1 [transition:opacity_var(--dur)_var(--ease-out),translate_0s_linear_var(--dur)]';

export type Box = { left: number; top: number; right: number; bottom: number };
export type Segment = { x1: number; y1: number; x2: number; y2: number };

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

const inside = (b: Box, x: number, y: number) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;

/** How much of a segment lies in a box, in pixels (sampled). */
export function lengthIn(box: Box, s: Segment): number {
  const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
  const n = Math.max(2, Math.ceil(len / 6));
  let hits = 0;
  for (let i = 0; i <= n; i++) if (inside(box, s.x1 + ((s.x2 - s.x1) * i) / n, s.y1 + ((s.y2 - s.y1) * i) / n)) hits++;
  return (hits / (n + 1)) * len;
}

/**
 * Where the label goes in the lane (lane coordinates). `node` is the thread
 * concept's mark, `own` the mark with its name and ring, `others` every
 * other concept's, `links` the links; all page coordinates.
 */
export function placeLabel(lane: Box, node: Box, own: Box, others: readonly Box[], links: readonly Segment[], w: number, h: number): { x: number; y: number } {
  const width = lane.right - lane.left;
  const height = lane.bottom - lane.top;
  const cx = (node.left + node.right) / 2 - lane.left;
  const cy = (node.top + node.bottom) / 2 - lane.top;
  const fitX = (x: number) => Math.min(Math.max(EDGE, x), Math.max(EDGE, width - w - EDGE));
  const fitY = (y: number) => Math.min(Math.max(EDGE, y), Math.max(EDGE, height - h - EDGE));
  const right = node.right - lane.left + GAP;
  const left = node.left - lane.left - GAP - w;
  const above = own.top - lane.top - GAP - h;
  const below = own.bottom - lane.top + GAP;
  const far = 2.5 * GAP;
  // `up`: above the node, where a narrow lane prefers it.
  const candidates = [
    { x: cx - w / 2, y: above - far, up: true },
    { x: cx - w / 2, y: below + far, up: false },
    { x: right + far, y: cy - h / 2, up: false },
    { x: left - far, y: cy - h / 2, up: false },
    { x: right, y: cy - h / 2, up: false },
    { x: left, y: cy - h / 2, up: false },
    { x: cx - w / 2, y: above, up: true },
    { x: cx - w / 2, y: below, up: false },
    { x: right, y: above + h / 2, up: true },
    { x: left, y: above + h / 2, up: true },
    { x: right, y: below - h / 2, up: false },
    { x: left, y: below - h / 2, up: false },
    { x: own.left - lane.left, y: above, up: true },
    { x: own.right - lane.left - w, y: above, up: true },
    { x: own.left - lane.left, y: below, up: false },
    { x: own.right - lane.left - w, y: below, up: false },
    // The corners, clear of the node's own links when they run sideways.
    { x: right + far, y: above, up: true },
    { x: left - far, y: above, up: true },
    { x: right + far, y: below, up: false },
    { x: left - far, y: below, up: false },
  ].map(({ x, y, up }) => ({ x: fitX(x), y: fitY(y), up }));
  const narrow = width < NARROW;
  let best = candidates[0];
  let least = Infinity;
  for (const c of candidates) {
    const box = { left: lane.left + c.x - MARGIN, top: lane.top + c.y - MARGIN, right: lane.left + c.x + w + MARGIN, bottom: lane.top + c.y + h + MARGIN };
    const raw =
      10 * overlap(box, own) +
      OTHER_WEIGHT * others.reduce((sum, o) => sum + overlap(box, o), 0) +
      LINK_WEIGHT * links.reduce((sum, s) => sum + lengthIn(box, s), 0);
    const cost = narrow && !c.up ? raw * SIDE_COST : raw;
    if (cost < least) {
      least = cost;
      best = c;
    }
  }
  return { x: Math.round(best.x), y: Math.round(best.y) };
}

function centre(el: Element): { x: number; y: number } {
  const r = (el.querySelector('[data-testid="graph-node-circle"]') ?? el).getBoundingClientRect();
  return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
}

/** How long the layout must hold still before the label stops watching it
 *  (a resize, a drag or a transition watches it again). */
const IDLE_MS = 800;

/** Where the label goes for the graph as it stands (null: no node yet).
 *  `nodes` is the lane's node list, kept between frames. */
function measure(lane: HTMLElement, label: HTMLElement, nodes: readonly Element[], links: readonly (readonly [string, string])[]) {
  const g = nodes.find((n) => n.getAttribute('data-node-id') === THREAD_CONCEPT_ID);
  if (!g) return null;
  const body = g.querySelector('[data-testid="graph-node-circle"]') ?? g;
  // Grow's view draws its fragment whole: no faded course to leave out.
  const others = nodes.filter((n) => n !== g).map((n) => n.getBoundingClientRect());
  const at = new Map(nodes.map((n) => [n.getAttribute('data-node-id'), centre(n)]));
  const segments = links.flatMap(([a, b]) => {
    const p = at.get(a), q = at.get(b);
    return p && q ? [{ x1: p.x, y1: p.y, x2: q.x, y2: q.y }] : [];
  });
  return placeLabel(lane.getBoundingClientRect(), body.getBoundingClientRect(), g.getBoundingClientRect(), others, segments, label.offsetWidth, label.offsetHeight);
}

function useFollowNode(laneRef: RefObject<HTMLElement | null>, labelRef: RefObject<HTMLElement | null>, links: readonly (readonly [string, string])[], on: boolean) {
  useEffect(() => {
    const lane = laneRef.current;
    const label = labelRef.current;
    if (!lane || !label || !on) return;
    let raf = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    let nodes: Element[] = [];
    let watching = false;
    const moves = new MutationObserver(() => queue());
    const watch = () => {
      if (!watching) moves.observe(lane, { subtree: true, attributes: true, attributeFilter: ['transform', 'd', 'cx', 'cy'] });
      watching = true;
    };
    const rest = () => {
      moves.disconnect();
      watching = false;
    };
    const place = () => {
      raf = 0;
      // The node list is read once, and again only if the graph redrew.
      if (!nodes[0]?.isConnected) nodes = [...lane.querySelectorAll('[data-testid="graph-node"]')];
      const to = measure(lane, label, nodes, links);
      if (!to) return;
      const next = `translate(${to.x}px, ${to.y}px)`;
      if (label.style.transform === next) return;
      label.style.transform = next;
      // Moved: keep watching until the layout has held still a while.
      clearTimeout(idle);
      idle = setTimeout(rest, IDLE_MS);
    };
    function queue() {
      if (!raf) raf = requestAnimationFrame(place);
    }
    const wake = () => {
      watch();
      queue();
      clearTimeout(idle);
      idle = setTimeout(rest, IDLE_MS);
    };
    const sizes = new ResizeObserver(wake);
    sizes.observe(lane);
    // The mark growing at Grow is CSS (graphClasses EASED): placed again
    // once it has grown. A drag moves the layout too.
    lane.addEventListener('transitionend', wake);
    lane.addEventListener('pointerdown', wake);
    wake();
    return () => {
      moves.disconnect();
      sizes.disconnect();
      lane.removeEventListener('transitionend', wake);
      lane.removeEventListener('pointerdown', wake);
      cancelAnimationFrame(raf);
      clearTimeout(idle);
    };
  }, [laneRef, labelRef, links, on]);
}

const Dot = ({ tier }: { tier: MasteryTier }) => (
  <span aria-hidden className="h-3 w-3 shrink-0 rounded-full max-sm:h-2.5 max-sm:w-2.5" style={{ background: MASTERY_PALETTE[tier] }} />
);

export interface GrowCalloutProps {
  laneRef: RefObject<HTMLElement | null>;
  /** The graph is at Grow and has taken its new value. */
  on: boolean;
  /** The words and the two tiers (story `growCallout`). */
  change: { from: MasteryTier; to: MasteryTier; text: string };
  /** The links drawn, as [source, target] node ids. */
  links: readonly (readonly [string, string])[];
}

export function GrowCallout({ laneRef, on, change, links }: GrowCalloutProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFollowNode(laneRef, ref, links, on);
  const same = change.from === change.to;
  return (
    <div
      ref={ref}
      aria-hidden
      data-testid="landing-stage-grow-callout"
      className={cn(
        'pointer-events-none absolute left-0 top-0 z-1 flex items-center gap-2.5 whitespace-nowrap rounded-full border border-border bg-bg-panel px-4 py-2 text-lg font-semibold text-text shadow-sm max-sm:gap-1.5 max-sm:px-2.5 max-sm:py-1 max-sm:text-sm',
        on ? ON : OFF,
      )}
    >
      {same ? (
        <>
          <Dot tier={change.to} />
          {change.text}
        </>
      ) : (
        <>
          <Dot tier={change.from} />
          {TIER_LABEL[change.from]}
          <span className="font-normal text-text-dim">to</span>
          <Dot tier={change.to} />
          {TIER_LABEL[change.to].toLowerCase()}
        </>
      )}
    </div>
  );
}
