/**
 * What the morph starts from and lands on, read from the page once (and
 * again after a resize; never per frame): each of the guide's four nodes as
 * the map draws it (centre, mean radius, opacity, and copies of its outline
 * and its name, so the puppet that takes its place is drawn by the same
 * path and the same text, pixel for pixel), and each section of the guide's
 * page (GuideSheet), laid out (invisible) where it will be drawn, with its
 * fill and its corner. All in the frame's px, from the corner of its padding box
 * (where the puppets are placed from).
 */
import type { NameBox, NodeSeat, SegmentBox } from './scene';

const SVG = 'http://www.w3.org/2000/svg';

export interface Measured {
  seats: NodeSeat[];
  /** Each node's outline, as a group centred on (0, 0) in px. */
  outlines: SVGGElement[];
  /** Each node's name: its box in the frame, and a copy of its text drawn
   *  from the box's corner. */
  names: (NameBox & { alpha: number; text: SVGGElement })[];
  segments: (SegmentBox & { fill: string })[];
  /** The bar's box in the frame. */
  bar: { left: number; right: number; top: number; bottom: number };
}

/** The frame's padding-box corner, in the viewport. */
function origin(frame: Element) {
  const r = frame.getBoundingClientRect();
  return { left: r.left + frame.clientLeft, top: r.top + frame.clientTop };
}

/** A copy of `el`, drawn through the screen matrix `m` moved by (dx, dy):
 *  the copy lands where `el` is, wherever its own group is placed. */
function copyAt(el: Element, m: DOMMatrix, dx: number, dy: number): SVGGElement {
  const g = document.createElementNS(SVG, 'g');
  g.setAttribute('transform', `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e - dx} ${m.f - dy})`);
  const copy = el.cloneNode(true) as Element;
  copy.removeAttribute('data-testid');
  copy.removeAttribute('style');
  g.appendChild(copy);
  return g;
}

function readNode(lane: Element, id: string, at: { left: number; top: number }) {
  const g = lane.querySelector<SVGGElement>(`[data-testid="graph-node"][data-node-id="${CSS.escape(id)}"]`);
  const mark = g?.querySelector('[data-testid="graph-node-circle"]');
  const text = g?.querySelector('text');
  const m = g?.getScreenCTM();
  if (!g || !mark || !text || !m) return null;
  const box = mark.getBoundingClientRect();
  const tb = text.getBoundingClientRect();
  if (!box.width || !tb.width) return null;
  // The mark's own opacity (its attribute: the swap hides it with CSS).
  const op = Number(mark.getAttribute('opacity') ?? 1);
  const alpha = (Number.isFinite(op) ? op : 1) * (Number(getComputedStyle(g).opacity) || 1);
  const seat: NodeSeat = { x: m.e - at.left, y: m.f - at.top, r: (box.width + box.height) / 4, alpha };
  // The halo the lane's CSS gives a name (MapLayer), as attributes.
  const label = copyAt(text, m, tb.left, tb.top);
  const t = label.firstElementChild;
  t?.setAttribute('paint-order', 'stroke');
  t?.setAttribute('stroke', 'var(--color-bg-panel)');
  t?.setAttribute('stroke-width', '6');
  t?.setAttribute('stroke-linejoin', 'round');
  t?.removeAttribute('opacity');
  return {
    seat,
    outline: copyAt(mark, m, m.e, m.f),
    // The label's own opacity is carried by the copy's box (the painter
    // takes it to 1 as the name travels: at rest, no dimmed text).
    name: { x: tb.left - at.left, y: tb.top - at.top, w: tb.width, h: tb.height, alpha: Number(text.getAttribute('opacity') ?? 1) || 1, text: label },
  };
}

/** The four nodes (by id, in the bar's order) and the bar's segments, or
 *  null while either is not laid out. */
export function measure(frame: Element, lane: Element, bar: Element, ids: readonly string[]): Measured | null {
  const at = origin(frame);
  const nodes = ids.map((id) => readNode(lane, id, at));
  const spans = Array.from(bar.children) as HTMLElement[];
  if (nodes.some((n) => !n) || spans.length !== ids.length) return null;
  const segments = spans.map((span) => {
    // The page paints a box's fill on whole pixels: the puppet lands there.
    const b = span.getBoundingClientRect();
    const r = { left: Math.round(b.left), top: Math.round(b.top), width: Math.round(b.right) - Math.round(b.left), height: Math.round(b.bottom) - Math.round(b.top) };
    const cs = getComputedStyle(span);
    const zoom = (span as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const round = (parseFloat(cs.borderTopLeftRadius) || 0) * zoom;
    // A row that turns to paper keeps its colour in --fill: the puppet is
    // that colour whatever the row shows now.
    const fill = cs.getPropertyValue('--fill').trim() || cs.backgroundColor;
    return { x: r.left - at.left, y: r.top - at.top, w: r.width, h: r.height, round, fill };
  });
  if (segments.some((s) => !s.w)) return null;
  const bb = bar.getBoundingClientRect();
  const ok = nodes as NonNullable<(typeof nodes)[number]>[];
  return {
    seats: ok.map((n) => n.seat),
    outlines: ok.map((n) => n.outline),
    names: ok.map((n) => n.name),
    segments,
    bar: { left: bb.left - at.left, right: bb.right - at.left, top: bb.top - at.top, bottom: bb.bottom - at.top },
  };
}
