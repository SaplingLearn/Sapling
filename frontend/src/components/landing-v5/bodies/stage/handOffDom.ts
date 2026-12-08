/**
 * The frame hand-off's DOM side (useHandOff): a writer that touches a style
 * only when its value changes, what the card uncovers (the rail, the scope
 * line, the graph's key), the semester graph's lane, and the
 * keyboard-only jump past the zone. Measuring happens on mount and resize,
 * never per frame.
 */

type Prop = 'opacity' | 'zIndex' | 'pointerEvents' | 'clipPath' | 'backgroundColor' | 'translate' | 'scale' | 'transformOrigin';

/** Inline styles written only when they change. */
export function styleWriter() {
  const last = new Map<HTMLElement, Partial<Record<Prop, string>>>();
  return (el: HTMLElement | null | undefined, prop: Prop, value: string) => {
    if (!el) return;
    const was = last.get(el) ?? {};
    if (was[prop] === value) return;
    el.style[prop] = value;
    last.set(el, { ...was, [prop]: value });
  };
}
export type Write = ReturnType<typeof styleWriter>;

/** How far the view holding `el` in `frame` stands from its place, inside
 *  the frame's border (a layer not shown is moved 8 px down, ready to
 *  rise: pinnedParts Layer). */
function layerShift(frame: HTMLElement, el: Element): number {
  let layer: Element | null = el;
  while (layer && layer.parentElement !== frame) layer = layer.parentElement;
  return layer ? layer.getBoundingClientRect().top - frame.getBoundingClientRect().top - frame.clientTop : 0;
}

/** What to take off a viewport y inside `frame`'s view holding `el` to have
 *  it in the pinned window's px, its view in place (`screen`: the stage's
 *  pinned screen, wherever the page is). */
export function pinnedDy(screen: HTMLElement, frame: HTMLElement, el: Element): number {
  return screen.getBoundingClientRect().top + layerShift(frame, el);
}

/** The right edge of `el`'s words (not its box: a heading's box may be
 *  wider than its longest line), viewport px. */
function wordsRight(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()];
  return rects.length ? Math.max(...rects.map((r) => r.right)) : el.getBoundingClientRect().right;
}

/** What the card uncovers (measured on mount and resize): the rail's
 *  heading and its label (`data-reveal` 1 and 2), the heading's words'
 *  right edge (the gate's: handOffTimeline gateAt), the rest of the rail
 *  (chip, steps, their lines); the semester graph's key
 *  (`data-reveal-foot`, under its lane). */
export function measureReveal(screen: HTMLElement, frame: HTMLElement) {
  const found = [...screen.querySelectorAll<HTMLElement>('[data-reveal]')];
  const rank = (el: HTMLElement) => Number(el.dataset.reveal) || 9;
  const label = found.filter((el) => rank(el) === 1);
  const heading = found.filter((el) => rank(el) === 2);
  const rest = found.filter((el) => rank(el) > 2);
  const right = Math.max(0, ...heading.map(wordsRight));
  const labelRight = Math.max(0, ...label.map(wordsRight));
  const foot = laneOf(frame).lane?.parentElement?.querySelector<HTMLElement>('[data-reveal-foot]') ?? null;
  return { label, heading, rest, right, labelRight, foot };
}
export type Reveal = ReturnType<typeof measureReveal>;

/** `el` at `shown`, rising `rise` px into place as it comes in (negative:
 *  rising out of place as it goes). */
export const fade = (set: Write, el: HTMLElement | null | undefined, shown: number, rise = 0) => {
  set(el, 'opacity', shown >= 1 ? '' : shown.toFixed(3));
  if (rise) set(el, 'translate', shown >= 1 ? '' : `0 ${((1 - shown) * rise).toFixed(1)}px`);
};

/** The words and chrome round the card at this moment, or (null) as the
 *  page draws them: the heading and its label, then the rest of the rail as
 *  one block, each rising 8 px; the graph's key with the
 *  chrome, which comes in once the card has given way (the key only while
 *  the graph's camera is on, or heading home to, the whole semester, `key`:
 *  never MA 242's key on the semester's picture). */
export function writeReveal(set: Write, reveal: Reveal, at: { label: number; heading: number; rail: number; chrome: number; key: boolean } | null) {
  reveal.label.forEach((el) => fade(set, el, at ? at.label : 1, 8));
  reveal.heading.forEach((el) => fade(set, el, at ? at.heading : 1, 8));
  reveal.rest.forEach((el) => fade(set, el, at ? at.rail : 1, 8));
  fade(set, reveal.foot, at ? (at.key ? at.chrome : 0) : 1);
}

/** The semester graph's lane in the frame, and whether its camera is at
 *  rest on the whole semester (StageGraph `data-settled`). */
export function laneOf(frame: HTMLElement) {
  const lane = frame.querySelector<HTMLElement>('[data-landing-graph-lane][data-view="semester"]');
  // (Not while Map's scrubbed camera has moved it: StageGraph `data-camera`.)
  return { lane, settled: Boolean(lane && lane.dataset.course === '' && lane.hasAttribute('data-settled') && !lane.hasAttribute('data-camera')) };
}

/** The moment each graph's timed motion was first held at. */
const heldAt = new WeakMap<SVGSVGElement, number>();

/** Holds the graph's own timed motion (the followed concept's ring) still
 *  while the card is over it, so the card can land on it exactly; always at
 *  the moment it was first held, so what was read there still holds. The
 *  frame's other graphs (Grow's, out of sight) are held with it, so nothing
 *  restyles while the reader rests in the hand-off. True when it is held
 *  for the first time (read it). */
export function holdGraphMotion(frame: HTMLElement, lane: HTMLElement | null, hold: boolean): boolean {
  const svg = lane?.querySelector('svg');
  if (!(svg instanceof SVGSVGElement) || typeof svg.pauseAnimations !== 'function') return false;
  if (hold === svg.animationsPaused()) return false;
  holdOthers(frame, svg, hold);
  if (!hold) {
    svg.unpauseAnimations();
    return false;
  }
  svg.pauseAnimations();
  const at = heldAt.get(svg);
  if (at === undefined) heldAt.set(svg, svg.getCurrentTime());
  else svg.setCurrentTime(at);
  return at === undefined;
}

/** The frame's graphs other than `lead` held (or let go) with it. */
function holdOthers(frame: HTMLElement, lead: SVGSVGElement, hold: boolean) {
  frame.querySelectorAll('[data-landing-graph-lane] svg').forEach((svg) => {
    if (svg === lead || !(svg instanceof SVGSVGElement) || typeof svg.pauseAnimations !== 'function') return;
    if (hold) svg.pauseAnimations();
    else svg.unpauseAnimations();
  });
}

/** Calls `jump` when keyboard focus enters `section` (Tab from the act),
 *  not when a pointer press focuses something in it (a rail step clicked
 *  mid-move scrolls smoothly on its own). Returns the cleanup. */
export function onKeyboardFocus(section: HTMLElement, jump: () => void): () => void {
  let pressed = -Infinity;
  const onPress = () => {
    pressed = performance.now();
  };
  const onFocus = (e: FocusEvent) => {
    const el = e.target;
    const keyboard = el instanceof Element && el.matches(':focus-visible');
    if (keyboard && performance.now() - pressed > 600) jump();
  };
  section.addEventListener('pointerdown', onPress, true);
  section.addEventListener('focusin', onFocus);
  return () => {
    section.removeEventListener('pointerdown', onPress, true);
    section.removeEventListener('focusin', onFocus);
  };
}

/** The course Map's camera closes on (handOffTimeline MAP_CAMERA). */
const CAMERA_COURSE = 'sample-ma242';
/** Room MA 242's names need round its marks when the camera is on it
 *  (px: beside, above, below). */
const NAME_ROOM = { x: 70, top: 14, bottom: 40 };
/** The camera comes no closer than this. */
const CAMERA_MAX = 1.9;

/** What the camera last wrote (its zoom and shift on the picture), so a
 *  measure taken mid-move reads the picture back where it rests. */
export interface CameraApplied {
  k: number;
  dx: number;
  dy: number;
}

const inCourse = (id: string | undefined) => Boolean(id?.includes(CAMERA_COURSE));

/** Map's camera, measured off the semester graph in `lane` (reads only,
 *  then one attribute per link): the picture's centre, MA 242's marks'
 *  middle and where it lands in the lane, how close the camera comes; and
 *  each link not inside MA 242 marked `data-cam="other"`, to fade with
 *  the other courses. Null until the graph is drawn. */
export function measureMapCamera(lane: HTMLElement, applied: CameraApplied) {
  const svg = lane.querySelector<SVGSVGElement>('svg[role=img]');
  const box = svg?.parentElement?.getBoundingClientRect();
  if (!svg || !box?.width) return null;
  const c = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  // A point as the picture draws it at rest.
  const rest = (x: number, y: number) => ({ x: c.x + (x - c.x - applied.dx) / applied.k, y: c.y + (y - c.y - applied.dy) / applied.k });
  let lo = { x: Infinity, y: Infinity }, hi = { x: -Infinity, y: -Infinity };
  const marks: { id: string; x: number; y: number; r: number }[] = [];
  for (const g of lane.querySelectorAll<SVGGElement>('[data-testid="graph-node"][data-node-id]')) {
    const b = g.querySelector('[data-testid="graph-node-circle"]')?.getBoundingClientRect();
    if (!b?.width) continue;
    const id = g.dataset.nodeId ?? '';
    marks.push({ id, x: b.left + b.width / 2, y: b.top + b.height / 2, r: (b.width + b.height) / 4 });
    if (!inCourse(id)) continue;
    const a = rest(b.left, b.top), z = rest(b.right, b.bottom);
    lo = { x: Math.min(lo.x, a.x), y: Math.min(lo.y, a.y) };
    hi = { x: Math.max(hi.x, z.x), y: Math.max(hi.y, z.y) };
  }
  if (!(hi.x > lo.x)) return null;
  // Each link's two ends: inside MA 242 only when both are.
  const nearest = (p: { x: number; y: number }) => {
    let best: string | null = null, gap = 24;
    for (const m of marks) {
      const off = Math.abs(Math.hypot(p.x - m.x, p.y - m.y) - m.r);
      if (off < gap) [best, gap] = [m.id, off];
    }
    return best;
  };
  for (const line of lane.querySelectorAll<SVGLineElement>('[data-testid="graph-edge"]')) {
    const ctm = line.getScreenCTM();
    if (!ctm) continue;
    const end = (x: number, y: number) => new DOMPoint(x, y).matrixTransform(ctm);
    const a = nearest(end(line.x1.baseVal.value, line.y1.baseVal.value));
    const b = nearest(end(line.x2.baseVal.value, line.y2.baseVal.value));
    const other = !(inCourse(a ?? undefined) && inCourse(b ?? undefined));
    if (other) line.setAttribute('data-cam', 'other');
    else line.removeAttribute('data-cam');
  }
  const lr = lane.getBoundingClientRect();
  const w = hi.x - lo.x, h = hi.y - lo.y;
  const room = { w: lr.width - 2 * NAME_ROOM.x, h: lr.height - NAME_ROOM.top - NAME_ROOM.bottom };
  const k = Math.max(1, Math.min(CAMERA_MAX, room.w / w, room.h / h));
  return {
    c,
    f: { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2 },
    m: { x: lr.left + lr.width / 2, y: lr.top + NAME_ROOM.top + room.h / 2 },
    k,
  };
}
