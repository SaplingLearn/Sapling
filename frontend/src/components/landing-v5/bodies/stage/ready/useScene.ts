'use client';

/**
 * The pin's progress, damped, handed to `paint` once per frame it changes.
 *
 * `outer` is the pin's track: a box one screen taller than the travel T, so
 * its sticky screen rests while the page scrolls T. Raw progress is how far
 * its top has gone above the window's, over T (below 0 while it approaches,
 * down to -APPROACH). The picture follows it through two first-order lags in
 * a row (time constant TAU each, critically damped): a fast scroll reads as
 * a camera on a damped arm, with no step in its speed when a wheel tick
 * lands, never a jump.
 * Every value on screen is a function of that one number, so the way back
 * up plays the same frames in reverse, and a new scroll mid-move simply
 * retargets.
 *
 * The frame loop runs only while the track is within a screen of the window
 * and only until the picture has caught up; a scroll or a resize starts it
 * again. Nothing re-renders: `paint` writes styles on refs.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** Each lag's time constant, seconds (together about the constellation's
 *  143 ms). */
export const TAU = 0.075;
/** How far before the pin the progress reads (the map draws in there). */
export const APPROACH = 0.6;
/** Close enough to stop: the picture is where the scroll is. */
const SETTLE = 1e-4;

/** The raw progress of a track whose top is `top` px from the window's,
 *  `height` tall, in a window `vh` tall. */
export function progressOf(top: number, height: number, vh: number): number {
  const travel = height - vh;
  return travel > 0 ? Math.max(-APPROACH, Math.min(1, (0 - top) / travel)) : top < 0 ? 1 : 0;
}

/** One step of one lag over `dt` seconds. */
export function damp(shown: number, target: number, dt: number): number {
  const next = shown + (target - shown) * (1 - Math.exp(-Math.max(0, dt) / TAU));
  return Math.abs(target - next) < SETTLE ? target : next;
}

export function useScene(outer: RefObject<HTMLElement | null>, paint: (shown: number) => void, on: boolean) {
  const paintRef = useRef(paint);
  useLayoutEffect(() => {
    paintRef.current = paint;
  });

  useEffect(() => {
    const el = outer.current;
    if (!on || !el) return;
    let raf = 0;
    let last = 0;
    let near = false;
    const read = () => {
      const r = el.getBoundingClientRect();
      return progressOf(r.top, r.height, window.innerHeight);
    };
    let shown = read();
    let mid = shown;
    paintRef.current(shown);

    const frame = (now: number) => {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
      last = now;
      const target = read();
      mid = damp(mid, target, dt);
      const next = damp(shown, mid, dt);
      if (next !== shown) paintRef.current(next);
      shown = next;
      raf = next === target && mid === target ? 0 : requestAnimationFrame(frame);
    };
    const wake = () => {
      if (!near || raf) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting;
      if (near) wake();
    }, { rootMargin: '100% 0px' });
    io.observe(el);
    // A resize changes the travel and the sizes the painter measured.
    const onResize = () => {
      shown = mid = read();
      paintRef.current(shown);
    };
    window.addEventListener('scroll', wake, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', wake);
      window.removeEventListener('resize', onResize);
    };
  }, [outer, on]);
}
