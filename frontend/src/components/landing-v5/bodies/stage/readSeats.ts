/**
 * What the frame's real graph draws for the act's map to land on
 * (useHandOff): each node's mark, its name (place, size as drawn, colour
 * and face), its ring, and each link (its ends, width, opacity, gradient
 * colours, dashes), in the pinned window's px (`dy`: how far the stage's
 * screen is from its pinned place). Reads only; called once the graph has
 * settled, never per frame.
 */
import type { Point, Seat, SeatLink, Seats } from '@/lib/landing/engine/constellation/handOff';

const rgb = (css: string) => (css.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
const centre = (r: DOMRect, dy: number): Point => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 - dy });

/** A node's name: its box, size (its font's, as drawn), colour, opacity,
 *  face and paper halo. */
function readLabel(g: Element, dy: number, scale: number): Seat['label'] {
  const text = g.querySelector('text');
  if (!text) return undefined;
  const cs = getComputedStyle(text);
  const alpha = Number(cs.opacity) * (Number(cs.fillOpacity) || 1);
  if (alpha <= 0.5) return undefined;
  const t = text.getBoundingClientRect();
  const face = { family: cs.fontFamily, weight: cs.fontWeight, spacing: cs.letterSpacing };
  const stroked = cs.paintOrder.startsWith('stroke') && cs.stroke !== 'none';
  const halo = stroked ? { width: (parseFloat(cs.strokeWidth) || 0) * scale, color: cs.stroke } : undefined;
  return { ...centre(t, dy), size: (parseFloat(cs.fontSize) || 13) * scale, width: t.width, color: cs.fill, alpha, face, halo };
}

/** The ring: the highlight's stroke, its middle's radius (an SVG box is
 *  its shape's, without the stroke) and half width. */
function readRing(g: Element, scale: number): Seat['ring'] {
  const ring = g.querySelector('[data-testid="graph-node-highlight"]');
  if (!ring) return undefined;
  const cs = getComputedStyle(ring);
  const r = ring.getBoundingClientRect();
  return { r: (r.width + r.height) / 4, half: ((parseFloat(cs.strokeWidth) || 2) * scale) / 2, alpha: Number(cs.opacity) || 0.7 };
}

/** A mark's radius as seen: its shape's, and half its stroke when drawn. */
function markRadius(mark: Element, box: DOMRect, scale: number): number {
  const cs = getComputedStyle(mark);
  const stroke = Number(cs.strokeOpacity) > 0.5 && cs.stroke !== 'none' ? ((parseFloat(cs.strokeWidth) || 0) * scale) / 2 : 0;
  return (box.width + box.height) / 4 + stroke;
}

/** The scale from the drawing's units to the window's px. */
function scaleOf(el: SVGGraphicsElement): number {
  const m = el.getScreenCTM();
  return m ? Math.hypot(m.a, m.b) : 1;
}

function readNodes(lane: Element, dy: number) {
  const nodes = new Map<string, Seat>();
  for (const g of lane.querySelectorAll<SVGGElement>('[data-testid="graph-node"][data-node-id]')) {
    const mark = g.querySelector('[data-testid="graph-node-circle"]');
    const box = mark?.getBoundingClientRect();
    if (!mark || !box?.width || Number(getComputedStyle(g).opacity) < 0.5) continue;
    const scale = scaleOf(g);
    const seat: Seat = { ...centre(box, dy), r: markRadius(mark, box, scale) };
    seat.label = readLabel(g, dy, scale);
    seat.ring = readRing(g, scale);
    nodes.set(g.dataset.nodeId ?? '', seat);
  }
  return nodes;
}

/** The node whose rim `p` is on (a link's end), if one is close. */
function nodeAt(p: Point, nodes: ReadonlyMap<string, Seat>): string | null {
  let best: string | null = null;
  let gap = 14;
  for (const [id, s] of nodes) {
    const off = Math.abs(Math.hypot(p.x - s.x, p.y - s.y) - s.r);
    if (off < gap) [best, gap] = [id, off];
  }
  return best;
}

/** A gradient stroke's two end colours (url(#id) → its stops). */
function strokeColors(line: SVGLineElement, stroke: string): [number[], number[]] {
  const id = stroke.match(/url\("?#([^")]+)"?\)/)?.[1];
  const stops = id ? line.ownerSVGElement?.querySelectorAll(`[id="${id}"] stop`) : null;
  if (stops && stops.length >= 2) return [rgb(getComputedStyle(stops[0]).stopColor), rgb(getComputedStyle(stops[stops.length - 1]).stopColor)];
  const solid = rgb(stroke);
  return [solid, solid];
}

function readLinks(lane: Element, dy: number, nodes: ReadonlyMap<string, Seat>): SeatLink[] {
  const links: SeatLink[] = [];
  for (const line of lane.querySelectorAll<SVGLineElement>('[data-testid="graph-edge"]')) {
    const m = line.getScreenCTM();
    if (!m) continue;
    const at = (x: number, y: number) => {
      const q = new DOMPoint(x, y).matrixTransform(m);
      return { x: q.x, y: q.y - dy };
    };
    const from = at(line.x1.baseVal.value, line.y1.baseVal.value);
    const to = at(line.x2.baseVal.value, line.y2.baseVal.value);
    const a = nodeAt(from, nodes), b = nodeAt(to, nodes);
    const cs = getComputedStyle(line);
    const alpha = Number(cs.strokeOpacity) * Number(cs.opacity);
    if (!a || !b || a === b || alpha <= 0.01) continue;
    const scale = Math.hypot(m.a, m.b);
    const dash = cs.strokeDasharray === 'none' ? [] : (cs.strokeDasharray.match(/[\d.]+/g) ?? []).map((v) => Number(v) * scale);
    links.push({ a, b, from, to, width: (parseFloat(cs.strokeWidth) || 1) * scale, alpha, colors: strokeColors(line, cs.stroke), dash });
  }
  return links;
}

/** Everything the semester's graph in `lane` draws, or null if nothing. */
export function readSeats(lane: Element, dy: number): Seats | null {
  const nodes = readNodes(lane, dy);
  if (!nodes.size) return null;
  return { nodes, links: readLinks(lane, dy, nodes) };
}
