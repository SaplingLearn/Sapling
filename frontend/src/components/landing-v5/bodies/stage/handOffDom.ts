/**
 * The frame hand-off's DOM side (useHandOff): a writer that touches a style
 * only when its value changes, the rail's blocks and the scope line
 * revealed by the card's moving edge, the semester graph's lane, and the
 * keyboard-only jump past the zone. Measuring happens on mount and resize,
 * never per frame.
 */
import type { Rect } from '@/lib/landing/engine/constellation/handOff';
import { blockShown, scopeShown } from './handOffTimeline';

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

/** A rail block (`data-reveal`): where its words end on the right. */
interface Block {
  el: HTMLElement;
  right: number;
}

/** The right edge of what `el` draws: its words, else its box. */
function rightOf(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const words = range.getBoundingClientRect();
  return words.width ? words.right : el.getBoundingClientRect().right;
}

/** The rail's blocks and the scope line, measured (pinned window px; `dy`:
 *  how far the stage's screen is from its pinned place). */
export function measureReveal(screen: HTMLElement, dy: number) {
  const blocks: Block[] = [...screen.querySelectorAll<HTMLElement>('[data-reveal]')].map((el) => ({ el, right: rightOf(el) }));
  const scopeEl = screen.querySelector<HTMLElement>('[data-reveal-scope]');
  const scope = scopeEl ? { el: scopeEl, top: scopeEl.getBoundingClientRect().top - dy } : null;
  return { blocks, scope };
}
export type Reveal = ReturnType<typeof measureReveal>;

/** The rail's blocks and the scope line at this moment of the move (`clip`
 *  the card, `frame` the frame), or (null) as the page draws them. */
export function writeReveal(set: Write, reveal: Reveal, at: { clip: Rect; frame: Rect; e: number } | null) {
  for (const { el, right } of reveal.blocks) {
    const shown = at ? blockShown(at.clip.left, right, at.frame.left) : 1;
    set(el, 'opacity', shown >= 1 ? '' : shown.toFixed(3));
    set(el, 'translate', shown >= 1 ? '' : `0 ${((1 - shown) * 8).toFixed(1)}px`);
  }
  if (!reveal.scope) return;
  const shown = at ? scopeShown(at.e, at.clip.top + at.clip.height, reveal.scope.top) : 1;
  set(reveal.scope.el, 'opacity', shown >= 1 ? '' : shown.toFixed(3));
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
