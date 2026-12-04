/**
 * The frame hand-off's DOM side (useHandOff): a writer that touches a style
 * only when its value changes, what the card uncovers (the rail, the scope
 * line, the graph's key), the semester graph's lane, and the
 * keyboard-only jump past the zone. Measuring happens on mount and resize,
 * never per frame.
 */
import type { Rect } from '@/lib/landing/engine/constellation/handOff';
import { footShown, railShown, scopeShown } from './handOffTimeline';

type Prop = 'opacity' | 'zIndex' | 'pointerEvents' | 'clipPath' | 'backgroundColor' | 'translate';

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

/** Where `el`'s words end (its content, not its box, which may run the
 *  column's width), viewport px. */
function wordsRight(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const right = range.getBoundingClientRect().right;
  return right > 0 ? right : el.getBoundingClientRect().right;
}

/** What to take off a viewport y inside `frame`'s view holding `el` to have
 *  it in the pinned window's px, its view in place (`screen`: the stage's
 *  pinned screen, wherever the page is). */
export function pinnedDy(screen: HTMLElement, frame: HTMLElement, el: Element): number {
  return screen.getBoundingClientRect().top + layerShift(frame, el);
}

/** What the card uncovers, measured (pinned window px; `dy`: how far the
 *  stage's screen is from its pinned place): the rail's blocks in reading
 *  order (`data-reveal` is each one's rank: label, heading, chip, steps,
 *  step lines; the page's order within a rank) and its words' right edge
 *  (its gate, railGates, is set once the card's landing is known); the
 *  scope line; the semester graph's key (`data-reveal-foot`, under its
 *  lane): its top, where the card lands, and its words' top. */
export function measureReveal(screen: HTMLElement, frame: HTMLElement, dy: number) {
  const found = [...screen.querySelectorAll<HTMLElement>('[data-reveal]')];
  const rank = (el: HTMLElement) => Number(el.dataset.reveal) || 9;
  const blocks = found.map((el, i) => ({ el, i })).sort((a, b) => rank(a.el) - rank(b.el) || a.i - b.i).map(({ el }) => el);
  const rights = blocks.map(wordsRight);
  const scopeEl = screen.querySelector<HTMLElement>('[data-reveal-scope]');
  const scope = scopeEl ? { el: scopeEl, top: scopeEl.getBoundingClientRect().top - dy } : null;
  const footEl = laneOf(frame).lane?.parentElement?.querySelector<HTMLElement>('[data-reveal-foot]');
  const words = footEl?.firstElementChild ?? footEl;
  const fdy = footEl ? dy + layerShift(frame, footEl) : dy;
  const foot = footEl && words ? { el: footEl, top: footEl.getBoundingClientRect().top - fdy, words: words.getBoundingClientRect().top - fdy } : null;
  return { blocks, rights, gates: [] as number[], scope, foot };
}
export type Reveal = ReturnType<typeof measureReveal>;

const fade = (set: Write, el: HTMLElement, shown: number, rise = false) => {
  set(el, 'opacity', shown >= 1 ? '' : shown.toFixed(3));
  if (rise) set(el, 'translate', shown >= 1 ? '' : `0 ${((1 - shown) * 8).toFixed(1)}px`);
};

/** What the card uncovers at this moment of the move (`h`, `e`, the card
 *  `clip`), or (null) as the page draws it: the rail's blocks in sequence,
 *  each rising 8 px, once the card's edge has passed it; the scope
 *  line and the graph's key once the card's foot is above them (the key
 *  only while the graph is on the whole semester, `key`: never a key for
 *  MA 242 under the semester's card). */
export function writeReveal(set: Write, reveal: Reveal, at: { h: number; e: number; clip: Rect; key: boolean } | null) {
  reveal.blocks.forEach((el, i) => fade(set, el, at ? railShown(at.h, reveal.gates[i] ?? 0) : 1, true));
  const bottom = at ? at.clip.top + at.clip.height : 0;
  if (reveal.scope) fade(set, reveal.scope.el, at ? scopeShown(at.e, bottom, reveal.scope.top) : 1);
  if (reveal.foot) fade(set, reveal.foot.el, at ? (at.key ? footShown(at.h, bottom, reveal.foot.words) : 0) : 1);
}

/** The semester graph's lane in the frame, and whether its camera is at
 *  rest on the whole semester (StageGraph `data-settled`). */
export function laneOf(frame: HTMLElement) {
  const lane = frame.querySelector<HTMLElement>('[data-landing-graph-lane][data-view="semester"]');
  return { lane, settled: Boolean(lane && lane.dataset.course === '' && lane.hasAttribute('data-settled')) };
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
