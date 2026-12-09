/**
 * The section's storyboard, as pure functions of `p` (the damped scroll
 * progress through the pin, 0..1, below 0 while the frame approaches;
 * useScene). Every value on screen is one of these, so scrolling back up
 * plays the same frames backwards, and nothing here knows about the DOM.
 * The pin is 1.05 screens of scroll (a phone's 0.9), so 0.1 of `p` is
 * about a tenth of a screen.
 *
 *  -0.44-0.00  the map draws in once the Stage's graph has left the window,
 *              framed close on Eigenvalues (as Grow left it), and pulls back
 *              to the course view as the frame docks
 *   0.00-0.08  isolate: everything but the guide's four concepts fades
 *   0.08-0.46  fall: three concepts (all but the mastered one) fall
 *              together, each with its name, into the bar low in the frame,
 *              and open into their segments
 *   0.43-0.81  arc: the mastered concept travels alone over them on an arc
 *              and drops into the narrow last slot: mastered gets one line
 *   0.81-0.89  the real bar takes over; its tiers and the guide's caption
 *              fade in; the label becomes "Study guide"
 *   0.86-0.97  the page: the guide's title and countdown come in over the
 *              bar, then its three takeaways under the caption (GuidePage),
 *              each where the frame has room for it
 *
 * From the isolate on, a camera keeps what the morph shows (the four nodes
 * where they are, the bar, its names and its caption) centred in the frame
 * (`cameraAt`), so the bar is never left low under an emptied map: as the
 * nodes come down into it, the whole group drifts to the frame's middle.
 *
 * The wide layout (a laptop's "after": the words a header over a stage as
 * wide as the page) plays the same beats. Its label slot is a row of two
 * steps: the same two opacities, plus a dot each and a rule between them
 * that fills over the morph.
 */

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smootherstep of `x` over [a, b]: zero speed and acceleration at both ends. */
export function S(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Smoothstep (the page's travel curve: peak speed 1.5 times the mean). */
export function E(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** The beats' edges. */
export const BEAT = {
  /** The map's draw-in, as the frame comes up (the Stage's graph is off the
   *  window by its start), and the pull-back from Eigenvalues to the course
   *  view, which settles as the frame docks. */
  approach: [-0.44, -0.19],
  pull: [-0.44, 0],
  /** A phone's frame docks with nothing above it left on screen: its map
   *  draws in earlier, as the frame comes up, not just as it docks. */
  approachEarly: [-0.56, -0.2],
  pullEarly: [-0.56, 0],
  isolate: [0, 0.08],
  fall: [0.08, 0.46],
  arc: [0.43, 0.81],
  head: [0.81, 0.89],
  tiersFall: [0.4, 0.49],
  toGuide: [0.81, 0.89],
  /** The rest of the guide's first screen: its title over the bar, then
   *  its takeaways under it. */
  pageTop: [0.86, 0.93],
  pageFoot: [0.9, 0.97],
} as const;

type Edge = readonly [number, number];
const on = (b: Edge, p: number) => S(b[0], b[1], p);

export interface SceneFrame {
  /** The map lane (it draws in as the frame docks). */
  lane: number;
  /** The close-up the map starts from: 1 framed on Eigenvalues, 0 the
   *  course view. */
  pull: number;
  /** The map's other nodes and every link. */
  rest: number;
  /** The four nodes are drawn by their puppets. */
  swapped: boolean;
  /** Travel of the three that fall, and of the one on the arc (0..1, eased). */
  fall: number;
  arc: number;
  /** The real bar is drawn (the puppets are gone). */
  bar: boolean;
  /** The tier under each fallen name, and under the arc's. */
  tiersFall: number;
  tiersArc: number;
  /** The guide's caption under the bar. */
  head: number;
  /** The guide's title over the bar and its takeaways under it. */
  page: [number, number];
  /** The label slot: each label's opacity and its rise (px; none wide). */
  labels: [number, number];
  lift: [number, number];
  /** Wide only (0 otherwise): each step's dot (filled once the step is
   *  reached) and the rule between the two (its fill, 0..1). */
  dots: [number, number];
  links: [number];
}

export function frameAt(p: number, early = false, wide = false): SceneFrame {
  const gm = (BEAT.toGuide[0] + BEAT.toGuide[1]) / 2;
  const out0 = S(BEAT.toGuide[0], gm, p);
  const in1 = S(gm, BEAT.toGuide[1], p);
  const arcEnd = BEAT.arc[1];
  return {
    lane: on(early ? BEAT.approachEarly : BEAT.approach, p),
    pull: 1 - on(early ? BEAT.pullEarly : BEAT.pull, p),
    rest: 1 - on(BEAT.isolate, p),
    swapped: p > BEAT.fall[0],
    fall: E(BEAT.fall[0], BEAT.fall[1], p),
    arc: E(BEAT.arc[0], BEAT.arc[1], p),
    bar: p >= BEAT.arc[1],
    tiersFall: on(BEAT.tiersFall, p),
    tiersArc: on([arcEnd - 0.015, arcEnd + 0.06], p),
    head: on(BEAT.head, p),
    page: [on(BEAT.pageTop, p), on(BEAT.pageFoot, p)],
    labels: [1 - out0, in1],
    lift: wide ? [0, 0] : [-6 * out0, 6 * (1 - in1)],
    dots: wide ? [1, in1] : [0, 0],
    // The rule fills over the morph: the pin's start to the guide's label.
    links: wide ? [clamp01(p / gm)] : [0],
  };
}

/** A node as the map draws it: centre and mean radius (px, in the frame),
 *  and how opaque its mark is. */
export interface NodeSeat {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

/** A segment of the bar: its box in the frame (px), and its corner. */
export interface SegmentBox {
  x: number;
  y: number;
  w: number;
  h: number;
  round?: number;
}

/** The segment's corner (px) at zoom 1: the app's --r-xs. */
export const SEGMENT_RADIUS = 4;

/** A puppet's fixed box: the segment's, grown about its centre to hold the
 *  node's circle where the circle is the larger, by whole pixels a side. */
export function puppetBox(seat: NodeSeat, seg: SegmentBox): SegmentBox {
  const grow = (side: number) => Math.ceil(Math.max(0, 2 * seat.r - side) / 2);
  const gx = grow(seg.w);
  const gy = grow(seg.h);
  return { x: seg.x - gx, y: seg.y - gy, w: seg.w + 2 * gx, h: seg.h + 2 * gy };
}

/** How high over the bar the arc's traveller passes (px, frame). */
export const ARC_CLEAR = 96;

/** The centre of a puppet at travel `t` (eased): a straight fall, or (`arc`)
 *  a curve that keeps its height while it crosses the landed segments and
 *  drops into its slot at the end. */
export function centreAt(seat: NodeSeat, seg: SegmentBox, t: number, arc: boolean) {
  const ex = seg.x + seg.w / 2;
  const ey = seg.y + seg.h / 2;
  if (!arc) return { x: lerp(seat.x, ex, t), y: lerp(seat.y, ey, t) };
  // A quadratic curve, its control point over the slot at the traveller's
  // height (or ARC_CLEAR over the bar, whichever is higher).
  const cx = ex;
  const cy = Math.min(seat.y, seg.y - ARC_CLEAR);
  const u = 1 - t;
  return { x: u * u * seat.x + 2 * u * t * cx + t * t * ex, y: u * u * seat.y + 2 * u * t * cy + t * t * ey };
}

/** A puppet at travel `t`: its offset from its segment's centre, its body's
 *  clip (a circle of the node's mean radius opening into the segment), the
 *  body's and the outline copy's opacity (they cross while it moves). */
export function puppetAt(seat: NodeSeat, seg: SegmentBox, t: number, arc: boolean) {
  const box = puppetBox(seat, seg);
  const c = centreAt(seat, seg, t, arc);
  const open = S(0.5, 1, t);
  const vw = lerp(2 * seat.r, seg.w, open);
  const vh = lerp(2 * seat.r, seg.h, open);
  const ix = (box.w - vw) / 2;
  const iy = (box.h - vh) / 2;
  // The body rises under the opaque outline, then the outline goes: the
  // two never both stand half-clear, so the shape never thins as it moves.
  const cross = S(0, 0.3, t);
  return {
    dx: c.x - (seg.x + seg.w / 2),
    dy: c.y - (seg.y + seg.h / 2),
    inset: { top: iy, right: ix, bottom: iy, left: ix },
    round: lerp(seat.r, seg.round ?? SEGMENT_RADIUS, open),
    body: clamp01(2 * cross) * lerp(seat.alpha, 1, open),
    outline: 1 - clamp01(2 * cross - 1),
  };
}

/** A name's box: where it starts (the graph's label) and its size. */
export interface NameBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where each name lands: under its segment, from the segment's left edge
 *  (a column's label), kept inside [minX, maxX] (so the narrow last one ends
 *  where the bar ends), pushed right past its left neighbour if they would
 *  touch. When they do not all fit on one row, the first row keeps as many
 *  as fit, in the bar's order, and the rest go on a second row packed to
 *  the bar's end (the narrow last one still under its own segment), so the
 *  two rows read in the bar's order. Returns each box's top-left and the
 *  rows used. */
export function layoutNames(segs: readonly SegmentBox[], sizes: readonly { w: number; h: number }[], top: number, minX: number, maxX: number, rowH: number, gap = 14) {
  const xs: number[] = [];
  let end = -Infinity;
  let split = segs.length;
  for (let i = 0; i < segs.length; i++) {
    const w = sizes[i].w;
    const x = Math.min(Math.max(segs[i].x, minX, end + gap), maxX - w);
    if (x < end + gap) {
      split = i;
      break;
    }
    xs.push(x);
    end = x + w;
  }
  // The second row, from the bar's end back.
  let next = Infinity;
  for (let i = segs.length - 1; i >= split; i--) {
    const w = sizes[i].w;
    xs[i] = Math.max(minX, Math.min(Math.max(segs[i].x, minX), maxX - w, next - gap - w));
    next = xs[i];
  }
  const at = segs.map((_, i) => ({ x: xs[i], y: top + (i < split ? 0 : rowH) }));
  return { at, rows: split < segs.length ? 2 : 1 };
}

/** The guide's panel as laid out (bar, names, caption), in the frame's px,
 *  and how far its title reaches over it and its takeaways under it (0 for
 *  a part the frame has no room for). */
export interface Block {
  top: number;
  bottom: number;
  above?: number;
  below?: number;
}

/** The camera: how far (px; negative is up) the frame's contents move so
 *  that what the morph shows stays centred in the frame. That is the four
 *  nodes where they are now (each with its name under it until it lands,
 *  the arc's traveller at its height) and the guide's panel, with its title
 *  and takeaways as they come in. Nothing moves
 *  while the whole map is shown: the camera comes in as the map's other
 *  nodes fade (`rest`), and it is still once every node has landed and the page is in. */
export function cameraAt(seats: readonly NodeSeat[], segs: readonly SegmentBox[], names: readonly NameBox[], block: Block, f: SceneFrame, solo: number, frameH: number): number {
  // The page's parts join the group as they come in.
  let top = block.top - (block.above ?? 0) * f.page[0];
  let bottom = block.bottom + (block.below ?? 0) * f.page[1];
  seats.forEach((seat, i) => {
    const t = i === solo ? f.arc : f.fall;
    const c = centreAt(seat, segs[i], t, i === solo);
    const under = Math.max(seat.r, names[i].y + names[i].h - seat.y);
    top = Math.min(top, c.y - seat.r);
    bottom = Math.max(bottom, c.y + lerp(under, seat.r, t));
  });
  return (frameH / 2 - (top + bottom) / 2) * (1 - f.rest);
}

/** A name at travel `t`: its offset from where the graph drew it. It rides
 *  with its puppet's centre, its place relative to the centre easing from
 *  under the node to under the segment. */
export function nameAt(seat: NodeSeat, seg: SegmentBox, name: NameBox, land: { x: number; y: number }, t: number, arc: boolean) {
  const c = centreAt(seat, seg, t, arc);
  const ex = seg.x + seg.w / 2;
  const ey = seg.y + seg.h / 2;
  const ox = lerp(name.x - seat.x, land.x - ex, t);
  const oy = lerp(name.y - seat.y, land.y - ey, t);
  return { dx: c.x + ox - name.x, dy: c.y + oy - name.y };
}
