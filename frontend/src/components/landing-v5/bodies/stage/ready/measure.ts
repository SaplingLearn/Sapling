/**
 * What the morph starts from and lands on, read from the page once (and
 * again after a resize; never per frame): each of the guide's four nodes as
 * the map draws it (centre, mean radius, opacity, and copies of its outline
 * and its name, so the puppet that takes its place is drawn by the same
 * path and the same text, pixel for pixel), each segment of the guide's
 * space bar (the app's SpaceBar, in the page GuideRecording draws, laid out
 * where it will be shown) with its fill and its corner, and where each
 * entry of the bar's key starts its text. All in the frame's px, from the
 * corner of its padding box (where the puppets are placed from).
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
  /** Where each entry of the bar's key starts its text: the name lands
   *  there. */
  keys: { x: number; y: number; h: number }[];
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

/** Where the text of a key entry starts: its first run of text, after the
 *  swatch. */
function keyText(li: Element, at: { left: number; top: number }) {
  const text = Array.from(li.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
  if (!text) return null;
  const range = document.createRange();
  range.selectNodeContents(text);
  const r = range.getBoundingClientRect();
  return r.width ? { x: r.left - at.left, y: r.top - at.top, h: r.height } : null;
}

/** The four nodes (by id, in the bar's order), the space bar's segments
 *  and its key in `page`, or null while any is not laid out. */
export function measure(frame: Element, lane: Element, page: Element, ids: readonly string[]): Measured | null {
  const at = origin(frame);
  const nodes = ids.map((id) => readNode(lane, id, at));
  const space = page.querySelector('[data-testid="guide-space-bar"]');
  const bar = space?.querySelector('[role="img"]');
  const spans = Array.from(bar?.children ?? []) as HTMLElement[];
  const keys = Array.from(space?.querySelectorAll('li') ?? []).map((li) => keyText(li, at));
  if (nodes.some((n) => !n) || spans.length !== ids.length || keys.length !== ids.length || keys.some((k) => !k)) return null;
  const segments = spans.map((span) => {
    // The page paints a box's fill on whole pixels: the puppet lands there.
    const b = span.getBoundingClientRect();
    const r = { left: Math.round(b.left), top: Math.round(b.top), width: Math.round(b.right) - Math.round(b.left), height: Math.round(b.bottom) - Math.round(b.top) };
    const cs = getComputedStyle(span);
    const zoom = (span as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const round = (parseFloat(cs.borderTopLeftRadius) || 0) * zoom;
    const fill = cs.backgroundColor;
    return { x: r.left - at.left, y: r.top - at.top, w: r.width, h: r.height, round, fill };
  });
  if (segments.some((s) => !s.w)) return null;
  const ok = nodes as NonNullable<(typeof nodes)[number]>[];
  return {
    seats: ok.map((n) => n.seat),
    outlines: ok.map((n) => n.outline),
    names: ok.map((n) => n.name),
    segments,
    keys: keys as Measured['keys'],
  };
}
