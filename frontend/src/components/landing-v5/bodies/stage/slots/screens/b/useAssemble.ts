'use client';

/**
 * The desk's one motion (screens variant b): the page's own scroll deals the
 * sheets from a neat stack onto the desk. Native scroll, no smoothing; the
 * frame is sticky inside a taller track, and how far the track has scrolled
 * decides how far each sheet has travelled. Written straight to each
 * sheet's transform every frame (no React state per frame), so only the
 * compositor works; scrolling back up stacks them again.
 *
 * The timeline, in screens of scroll (the frame pins at 0):
 *
 *   -0.30  the frame is a third of the way up the window: the stack, still
 *    0.00  the frame pins
 *   +0.62  the last sheet lands; the desk holds until the pin lets go (0.9)
 *
 * The top sheet leaves first, as a pile is dealt; each leaves at its own
 * delay (layout.ts) and travels the rest of the span on an ease-out, so the
 * first ones out are still settling as the last ones go: one gesture, not a
 * queue. A sheet turns from its slant in the stack to the slight turn it
 * keeps at rest.
 *
 * Off (`active` false: reduced motion, or a window too small to pin) each
 * sheet is simply where it rests. `settle()` jumps the scroll to where the
 * deal is done (for a keyboard arriving on a sheet mid-deal).
 */
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { MAX_DELAY, WINDOWS } from './layout';

/** Screens before the pin when the stack starts to deal, and the span. */
const START = 0.3;
const SPAN = 0.92;

/** The ease-out every sheet travels on (cubic). */
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** How far the deal is (0..1) for the track's place in the window. */
function progress(track: HTMLElement): number {
  const vh = window.innerHeight || 1;
  return clamp01((-track.getBoundingClientRect().top / vh + START) / SPAN);
}

export function write(desk: HTMLElement, wins: (HTMLElement | null)[], p: number) {
  const W = desk.clientWidth;
  const H = desk.clientHeight;
  WINDOWS.forEach((w, i) => {
    const el = wins[i];
    if (!el) return;
    const k = 1 - easeOut(clamp01((p - w.delay) / (1 - MAX_DELAY)));
    // At rest a sheet keeps the slight turn it was put down with.
    const turn = w.rest + (w.stack.rot - w.rest) * k;
    if (k < 1e-3) {
      el.style.transform = w.rest ? `rotate(${w.rest}deg)` : '';
      return;
    }
    // From the pile's centre (the desk's), a little off it, turned.
    const dx = ((0.5 - (w.rect.x + w.rect.w / 2)) * W + w.stack.dx) * k;
    const dy = ((0.5 - (w.rect.y + w.rect.h / 2)) * H + w.stack.dy) * k;
    el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${turn.toFixed(2)}deg)`;
  });
}

export function useAssemble(
  trackRef: RefObject<HTMLElement | null>,
  deskRef: RefObject<HTMLElement | null>,
  winsRef: RefObject<(HTMLElement | null)[]>,
  active: boolean,
): () => void {
  const activeRef = useRef(active);
  useLayoutEffect(() => {
    activeRef.current = active;
    const desk = deskRef.current;
    const wins = winsRef.current;
    if (!desk) return;
    if (!active) {
      write(desk, wins, 1);
      return;
    }
    let frame = 0;
    let last = -1;
    // The track is an ancestor: on the first mount its ref is attached after
    // this effect runs, so it is read when the frame is drawn, not here.
    const apply = () => {
      frame = 0;
      const track = trackRef.current;
      if (!track) {
        frame = requestAnimationFrame(apply);
        return;
      }
      const p = progress(track);
      if (p === last) return;
      last = p;
      write(desk, wins, p);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onResize = () => {
      last = -1;
      onScroll();
    };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      write(desk, wins, 1);
    };
  }, [trackRef, deskRef, winsRef, active]);

  return useCallback(() => {
    const track = trackRef.current;
    if (!activeRef.current || !track || progress(track) >= 1) return;
    const vh = window.innerHeight;
    const top = track.getBoundingClientRect().top + window.scrollY + (SPAN - START) * vh + 1;
    window.scrollTo({ top, behavior: 'instant' });
  }, [trackRef]);
}
