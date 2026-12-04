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

/** The right edge of what `el` draws: its words, else its box. */
function rightOf(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const words = range.getBoundingClientRect();
  return words.width ? words.right : el.getBoundingClientRect().right;
}

/** What the card uncovers, measured (pinned window px; `dy`: how far the
 *  stage's screen is from its pinned place): the rail's blocks in reading
 *  order (`data-reveal` is each one's rank: label, heading, chip, steps,
 *  step lines; the page's order within a rank) and the column's right edge;
 *  the scope line; the semester graph's key (`data-reveal-foot`, under its
 *  lane): its top, where the card lands, and its words' top. */
export function measureReveal(screen: HTMLElement, frame: HTMLElement, dy: number) {
  const found = [...screen.querySelectorAll<HTMLElement>('[data-reveal]')];
  const rank = (el: HTMLElement) => Number(el.dataset.reveal) || 9;
  const blocks = found.map((el, i) => ({ el, i })).sort((a, b) => rank(a.el) - rank(b.el) || a.i - b.i).map(({ el }) => el);
  const right = Math.max(0, ...blocks.map(rightOf));
  const scopeEl = screen.querySelector<HTMLElement>('[data-reveal-scope]');
  const scope = scopeEl ? { el: scopeEl, top: scopeEl.getBoundingClientRect().top - dy } : null;
  const footEl = laneOf(frame).lane?.parentElement?.querySelector<HTMLElement>('[data-reveal-foot]');
  const words = footEl?.firstElementChild ?? footEl;
  const foot = footEl && words ? { el: footEl, top: footEl.getBoundingClientRect().top - dy, words: words.getBoundingClientRect().top - dy } : null;
  return { blocks, right, gate: 1, scope, foot };
}
export type Reveal = ReturnType<typeof measureReveal>;

const fade = (set: Write, el: HTMLElement, shown: number, rise = false) => {
  set(el, 'opacity', shown >= 1 ? '' : shown.toFixed(3));
  if (rise) set(el, 'translate', shown >= 1 ? '' : `0 ${((1 - shown) * 8).toFixed(1)}px`);
};

/** What the card uncovers at this moment of the move (`h`, `e`, the card
 *  `clip`), or (null) as the page draws it: the rail's blocks in sequence,
 *  each rising 8 px, once the card's edge has passed the column; the scope
 *  line and the graph's key once the card's foot is above them. */
export function writeReveal(set: Write, reveal: Reveal, at: { h: number; e: number; clip: Rect } | null) {
  reveal.blocks.forEach((el, i) => fade(set, el, at ? railShown(at.h, reveal.gate, i) : 1, true));
  const bottom = at ? at.clip.top + at.clip.height : 0;
  if (reveal.scope) fade(set, reveal.scope.el, at ? scopeShown(at.e, bottom, reveal.scope.top) : 1);
  if (reveal.foot) fade(set, reveal.foot.el, at ? footShown(at.h, bottom, reveal.foot.words) : 1);
}

/** The semester graph's lane in the frame, and whether its camera is at
 *  rest on the whole semester (StageGraph `data-settled`). */
export function laneOf(frame: HTMLElement) {
  const lane = frame.querySelector<HTMLElement>('[data-landing-graph-lane][data-view="semester"]');
  return { lane, settled: Boolean(lane && lane.dataset.course === '' && lane.hasAttribute('data-settled')) };
}

/** Holds the graph's own timed motion (the followed concept's ring) still
 *  while the card is over it, so the card can land on it exactly. */
export function holdGraphMotion(lane: HTMLElement | null, hold: boolean) {
  const svg = lane?.querySelector('svg');
  if (!(svg instanceof SVGSVGElement) || typeof svg.pauseAnimations !== 'function') return;
  if (hold && !svg.animationsPaused()) svg.pauseAnimations();
  else if (!hold && svg.animationsPaused()) svg.unpauseAnimations();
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
