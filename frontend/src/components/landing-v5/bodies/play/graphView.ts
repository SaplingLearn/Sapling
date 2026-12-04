'use client';

/**
 * The workspace's graph, framed in its lane (the arithmetic is graphFrame's).
 *
 *   - Each time the graph zooms (`ask`), the canvas of a lane too small for a
 *     course slides to frame that course. It does not wait for the zoom to
 *     end: the graph eases its view by a fixed share each frame, so a few
 *     frames in, where every node will settle can be read off how far it
 *     moved in the last two (predictSettle), and the slide starts then,
 *     with the zoom, as one camera move. Once the chosen concept's mark has
 *     held still, the frame is checked against where things really are and
 *     the slide retargets if it is off.
 *   - Each time the view may have changed (a zoom, or `retrim` after the
 *     visitor's own drag or zoom button), once it holds still, the marks the
 *     lane's edge would slice are left out (data attributes PlayGraph's
 *     styles read).
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { framePan, trimFor, type Box, type Canvas, type DrawnNode, type Offset, type Rect } from './graphFrame';

export { MIN_CANVAS, canvasFor, type Box, type Canvas } from './graphFrame';

/** Frames a mark must hold still for before the lane is checked (the zoom
 *  eases over about 30), and the most frames to wait. */
const STILL_FRAMES = 4;
const MAX_FRAMES = 120;
/** A frame-to-frame step smaller than this (px) says too little of the ease. */
const MIN_STEP = 2;
/** The slide is retargeted at the end only if it is off by more (px). */
const OFF_PX = 1.5;
/** The attributes that leave a node's label, or the whole node, out. */
export const TRIM_LABEL = 'data-trim-label';
export const TRIM_NODE = 'data-trim-node';

const NODE = '[data-testid="graph-node"]';
const MARK = '[data-testid="graph-node-circle"]';

function rectIn(el: Element | null, at: DOMRect): Rect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { l: r.left - at.left, t: r.top - at.top, r: r.right - at.left, b: r.bottom - at.top };
}

/** The nodes as drawn (all, or only those `only` holds), in the canvas's
 *  coordinates, with their elements and the zoom buttons' box. */
function measure(canvasEl: HTMLElement, only?: ReadonlySet<string>) {
  const at = canvasEl.getBoundingClientRect();
  const els = new Map<string, Element>();
  const drawn: DrawnNode[] = [];
  canvasEl.querySelectorAll(NODE).forEach((g) => {
    const id = g.getAttribute('data-node-id') ?? '';
    if (only && !only.has(id)) return;
    els.set(id, g);
    drawn.push({ id, mark: rectIn(g.querySelector(MARK), at), label: rectIn(g.querySelector(':scope > text'), at) });
  });
  return { drawn, els, zoom: rectIn(canvasEl.querySelector('[data-testid="graph-zoom-controls"]'), at) };
}

function applyTrim(els: Map<string, Element>, labels: ReadonlySet<string>, nodes: ReadonlySet<string>) {
  els.forEach((g, id) => {
    g.toggleAttribute(TRIM_LABEL, labels.has(id));
    g.toggleAttribute(TRIM_NODE, nodes.has(id));
  });
}

/** A mark's centre: where the view puts a node, whatever size it draws. */
const centre = (r: Rect) => ({ x: (r.l + r.r) / 2, y: (r.t + r.b) / 2 });

/** The ease's ratio over three frames of one point (each step that share
 *  of the last), read off the axis it moves most on; null if it moved too
 *  little to tell, or not as an ease does. */
function easeRatio(a: Rect, b: Rect, c: Rect): number | null {
  const [p, q, r] = [centre(a), centre(b), centre(c)];
  const axis = Math.abs(q.x - p.x) >= Math.abs(q.y - p.y) ? 'x' : 'y';
  const first = q[axis] - p[axis];
  const next = r[axis] - q[axis];
  if (Math.abs(first) < MIN_STEP) return null;
  const k = next / first;
  return k > 0.5 && k < 0.95 ? k : null;
}

const ahead = (b: Rect | null, c: Rect | null, f: number): Rect | null =>
  b && c ? { l: c.l + (c.l - b.l) * f, t: c.t + (c.t - b.t) * f, r: c.r + (c.r - b.r) * f, b: c.b + (c.b - b.b) * f } : c;

/**
 * Where the nodes measured frame by frame will settle, once the chosen
 * one's mark moves as an ease does (each step the same share `k` of the
 * last, over the last four frames): each node is as far again ahead as its
 * last step times k / (1 - k). Null while that cannot be told yet.
 */
export function predictSettle(frames: readonly (readonly DrawnNode[])[], targetId: string): DrawnNode[] | null {
  if (frames.length < 4) return null;
  const marks = frames.slice(-4).map((f) => f.find((n) => n.id === targetId)?.mark ?? null);
  if (marks.some((m) => !m)) return null;
  const [a, b, c, d] = marks as Rect[];
  const k1 = easeRatio(a, b, c);
  const k2 = easeRatio(b, c, d);
  if (k1 === null || k2 === null || Math.abs(k1 - k2) > 0.04) return null;
  const f = k2 / (1 - k2);
  const [prev, last] = frames.slice(-2);
  const before = new Map(prev.map((n) => [n.id, n]));
  return last.map((n) => ({ id: n.id, mark: ahead(before.get(n.id)?.mark ?? null, n.mark, f), label: ahead(before.get(n.id)?.label ?? null, n.label, f) }));
}

/** Watches node `targetId`'s mark frame by frame: `onFrame` each frame
 *  until it returns true, `onStill` once the mark has held still (or after
 *  MAX_FRAMES). Returns the cancel. */
function watch(canvasEl: HTMLElement, targetId: string, onStill: () => void, onFrame?: () => boolean): () => void {
  let raf = 0;
  let frames = 0;
  let still = 0;
  let last: DOMRect | null = null;
  let framing = Boolean(onFrame);
  const tick = () => {
    const mark = canvasEl.querySelector(`${NODE}[data-node-id="${CSS.escape(targetId)}"] ${MARK}`);
    const now = mark?.getBoundingClientRect() ?? null;
    still = now && last && Math.abs(now.x - last.x) < 0.5 && Math.abs(now.y - last.y) < 0.5 ? still + 1 : 0;
    last = now;
    if (framing && onFrame?.()) framing = false;
    if (mark && (still >= STILL_FRAMES || frames >= MAX_FRAMES)) {
      onStill();
      return;
    }
    if (++frames <= MAX_FRAMES) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

const near = (a: Offset | null, b: Offset) => Boolean(a) && Math.abs(a!.x - b.x) <= OFF_PX && Math.abs(a!.y - b.y) <= OFF_PX;

/**
 * Frames the lane on node `targetId`'s course (`course`, null for the whole
 * semester) as each zoom (`ask`) runs, and trims what the edge would slice
 * once the view holds still after each zoom or `retrim`. Returns the
 * canvas's place in a lane too small for a course, or null in a roomy one.
 */
export function useFraming(
  canvasRef: RefObject<HTMLDivElement | null>,
  lane: Box | null,
  canvas: Canvas | null,
  targetId: string,
  course: ReadonlySet<string> | null,
  ask: number,
  retrim: number,
): Offset | null {
  const [pan, setPan] = useState<Offset | null>(null);
  const panRef = useRef<Offset | null>(null);
  // What the canvas was last framed for: a zoom, in a lane of this size.
  const framed = useRef('');
  const panning = Boolean(lane && canvas && !canvas.roomy);

  useEffect(() => {
    const el = canvasRef.current;
    if (!lane || !canvas || !el) return;
    // Only a zoom, or a lane of a new size (a phone's quiz shortens it while
    // the canvas, and so the zoom, stay the same), slides the canvas: after
    // the visitor's own drag the lane stays where they left it.
    const key = `${ask}:${lane.w}x${lane.h}`;
    const fresh = panning && course !== null && framed.current !== key;
    const place = (at: Offset) => {
      panRef.current = at;
      setPan(at);
    };
    const frames: DrawnNode[][] = [];
    const onFrame = () => {
      frames.push(measure(el, course ?? undefined).drawn);
      const settle = predictSettle(frames, targetId);
      if (settle && course) place(framePan(settle, targetId, course, lane, canvas));
      return Boolean(settle);
    };
    const onStill = () => {
      const { drawn, els, zoom } = measure(el);
      let at: Offset = panRef.current ?? { x: canvas.x, y: canvas.y };
      if (fresh && course) {
        const exact = framePan(drawn, targetId, course, lane, canvas);
        if (!near(panRef.current, exact)) place(exact);
        at = panRef.current ?? exact;
        framed.current = key;
      }
      if (!panning) at = { x: canvas.x, y: canvas.y };
      const { labels, nodes } = trimFor(drawn, at, lane, course, zoom);
      applyTrim(els, labels, nodes);
    };
    return watch(el, targetId, onStill, fresh ? onFrame : undefined);
    // The canvas is read by value: its size changing asks a new zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panning, targetId, course, ask, retrim, canvasRef, lane?.w, lane?.h]);

  if (!panning || !canvas || !lane) return null;
  // The pan is good for this canvas only while it keeps it within the lane.
  const fits = pan && pan.x >= lane.w - canvas.w && pan.x <= 0 && pan.y >= lane.h - canvas.h && pan.y <= 0;
  return fits ? pan : { x: canvas.x, y: canvas.y };
}
