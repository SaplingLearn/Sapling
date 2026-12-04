'use client';

/**
 * The loop stage's clock: the page's own scroll. Native scroll only (no
 * smoothing library, no scroll snapping): the stage is a sticky frame inside
 * a tall track, and how far the track has scrolled past the top of the
 * window picks the step. Each step's underline is written straight to its
 * node every frame (no React state per frame); React hears only when the
 * step changes.
 *
 * Picking a step in the rail scrolls the page to it (smoothly: the pinned
 * stage only exists without reduced motion). While that scroll is in flight
 * the frame shows the picked step at once and the underlines hold where that
 * step begins, so neither flickers through the steps in between; the jump
 * ends when the scroll arrives, or the moment the reader scrolls, touches or
 * presses a key that scrolls. Tab, Shift and the quiz's own keys do not end
 * it: a keyboard reader moving on from the step's button keeps the step.
 *
 * It also says when Map's camera is on MA 242 (`zoomed`): once the scroll is
 * MAP_ZOOM_AT through Map, and at every later step (scrolling back up, it
 * leaves sooner, MAP_UNZOOM_UP: zoomedAt); and when the views after
 * Map should mount (`warm`): once the scroll is WARM_AT through Map, after
 * the camera's move, so their first layout never competes with it.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { PINNED_SCREENS, WARM_AT, fillsAt, stepAt, stepStart, zoomedAt } from './steps';

/** A jump that never arrives (the page could not scroll that far) gives up. */
const JUMP_GIVE_UP_MS = 1600;
/** The keys that scroll the page, and so take a jump back. */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

export interface LoopScroll {
  /** The step the frame shows. */
  index: number;
  /** How far into its step the scroll was when it became the step (0..1):
   *  a step entered from below is entered late. */
  enteredAt: number;
  /** A step was picked in the rail and the page is scrolling to it. */
  jumping: boolean;
  /** Map's camera is on MA 242. */
  zoomed: boolean;
  /** The views after Map may mount. */
  warm: boolean;
  /** The page is above the stage's own pin (the act's hand-off). */
  before: boolean;
  /** Scrolls to step `i`. */
  jump: (i: number) => void;
}

/** Screens of the track (its top `top` px down the page) scrolled past the
 *  window's top, 0..PINNED_SCREENS. */
function screensInto(top: number): number {
  const vh = window.innerHeight || 1;
  return Math.min(PINNED_SCREENS, Math.max(0, (window.scrollY - top) / vh));
}

function writeFills(fills: (HTMLElement | null)[], screens: number) {
  fillsAt(screens).forEach((v, i) => {
    const el = fills[i];
    if (el) el.style.transform = `scaleX(${v.toFixed(4)})`;
  });
}

export function useLoopScroll(trackRef: RefObject<HTMLElement | null>, fillsRef: RefObject<(HTMLElement | null)[]>): LoopScroll {
  const [scrolled, setScrolled] = useState({ index: 0, enteredAt: 0, zoomed: false, warm: false, before: true });
  /** What React was last told, so state changes only when it does. */
  const told = useRef({ index: 0, zoomed: false, warm: false, before: true });
  const [target, setTarget] = useState<number | null>(null);
  const targetRef = useRef<number | null>(null);
  const giveUp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Asks for a measure on the next frame (set by the effect). */
  const remeasure = useRef<() => void>(() => {});

  const endJump = useCallback(() => {
    clearTimeout(giveUp.current);
    if (targetRef.current === null) return;
    targetRef.current = null;
    setTarget(null);
    remeasure.current();
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let raf = 0;
    let top = 0;
    let lastY = window.scrollY;
    const place = () => {
      top = track.getBoundingClientRect().top + window.scrollY;
      queue();
    };
    const measure = () => {
      raf = 0;
      const screens = screensInto(top);
      const before = window.scrollY < top - 0.5;
      // In flight, the underlines hold at the picked step's start.
      const jumping = targetRef.current;
      writeFills(fillsRef.current, jumping === null ? screens : stepStart(jumping));
      const { index, local } = stepAt(screens);
      const was = told.current;
      const dir = Math.sign(window.scrollY - lastY);
      lastY = window.scrollY;
      const zoomed = zoomedAt(index, local, dir, was.zoomed);
      // Once warm, always warm: a view mounted is kept.
      const warm = was.warm || index > 0 || local >= WARM_AT;
      if (index !== was.index || zoomed !== was.zoomed || warm !== was.warm || before !== was.before) {
        const entered = index !== was.index;
        told.current = { index, zoomed, warm, before };
        setScrolled((s) => ({ index, enteredAt: entered ? local : s.enteredAt, zoomed, warm, before }));
      }
      if (targetRef.current === index) endJump();
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    remeasure.current = queue;
    // The reader taking the scroll back ends a jump.
    const takeOver = () => endJump();
    const onKey = (e: KeyboardEvent) => {
      if (SCROLL_KEYS.has(e.key) && !(e.target instanceof Element && e.target.closest('[role="radiogroup"], button, input, textarea'))) endJump();
    };
    const ro = new ResizeObserver(place);
    ro.observe(document.documentElement);
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', place);
    window.addEventListener('wheel', takeOver, { passive: true });
    window.addEventListener('touchstart', takeOver, { passive: true });
    window.addEventListener('keydown', onKey);
    place();
    return () => {
      ro.disconnect();
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', place);
      window.removeEventListener('wheel', takeOver);
      window.removeEventListener('touchstart', takeOver);
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(raf);
      clearTimeout(giveUp.current);
      remeasure.current = () => {};
    };
  }, [trackRef, fillsRef, endJump]);

  const jump = useCallback(
    (i: number) => {
      const track = trackRef.current;
      if (!track) return;
      const top = track.getBoundingClientRect().top + window.scrollY + stepStart(i) * window.innerHeight;
      clearTimeout(giveUp.current);
      targetRef.current = i;
      setTarget(i);
      giveUp.current = setTimeout(endJump, JUMP_GIVE_UP_MS);
      remeasure.current();
      window.scrollTo({ top: Math.round(top), behavior: 'smooth' });
    },
    [trackRef, endJump],
  );

  // A picked step is entered at its start (it plays from there). Above
  // the pin, the frame is Map on the whole semester whatever was picked.
  const { before } = scrolled;
  return {
    index: before ? 0 : target ?? scrolled.index,
    enteredAt: target === null || before ? scrolled.enteredAt : 0,
    jumping: target !== null,
    zoomed: !before && (target === null ? scrolled.zoomed : target > 0),
    warm: scrolled.warm || target !== null,
    before,
    jump,
  };
}
