'use client';

/**
 * The dashboard recording's playback and the frame's one motion (StageReel).
 *
 * Playback: the recording's chunk loads once the frame comes within a
 * couple of screens (`near`, and it stays), and the recording plays while a
 * quarter of the frame is on screen. Off screen it goes back to its start.
 * A keyboard visitor's Pause (the only control: StageReel) holds it where it
 * is for the rest of the visit; their Play lets it run again whenever it is
 * on screen. Under reduced motion it stands still at its start until they
 * press Play.
 *
 * Motion: as the frame comes up the window it stands up from a slight
 * backward lean and grows to full size (rotateX 10° to 0, scale 0.9 to 1),
 * scrubbed by the scroll, written to the node per frame and only while it is
 * near the window. Upright, it carries no transform at all, so the page in
 * it is drawn sharp. Reduced motion: flat and full size.
 *
 * The hold (StageReel HOLD, on a window that pins): the statement and the
 * frame sit in a block that sticks for a runway's worth of scroll, and
 * here they are moved up through it as the runway goes, so the page slows
 * over the recording and never stops (`driftAt`). The frame is upright by
 * the time the hold begins.
 */
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import type { RecordingRun } from './DashboardRecording';

type Choice = 'auto' | 'play' | 'pause';

const REDUCE = '(prefers-reduced-motion: reduce)';
const watchReduce = (change: () => void) => {
  const media = window.matchMedia(REDUCE);
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (t: number) => 1 - (1 - t) ** 3;

/** What the recording does: on screen and not paused by the visitor (nor,
 *  until they press Play, by reduced motion) it plays. */
export function runFor(onScreen: boolean, choice: Choice, reduce: boolean): RecordingRun {
  if (!onScreen) return 'off';
  if (choice === 'pause') return 'pause';
  return choice === 'play' || !reduce ? 'play' : 'off';
}

/** How fast the held statement and frame move while the runway scrolls by,
 *  as a share of the scroll's own speed: slowed, never stopped. */
export const HOLD_SPEED = 0.25;

/** How far the held block's top still is from the window's top, as a share
 *  of the window, when the frame starts to stand up; it is upright as the
 *  hold begins. */
const STANDS_OVER = 0.6;

/** Where the held body sits in its block (px, down positive) when the
 *  runway's top is `top` from the window's top: the body moves `runway *
 *  HOLD_SPEED` up through the hold, half of it before the centre and half
 *  after, and stays at each end outside it, so nothing jumps as the block
 *  sticks or lets go. */
export function driftAt(top: number, runway: number, vh: number): number {
  if (runway <= 0) return 0;
  const through = clamp01((vh - top) / runway);
  return (0.5 - through) * runway * HOLD_SPEED;
}

/** How far the frame has stood up (0 leaning, 1 upright). Held, it is
 *  upright as the block reaches the window's top (`blockTop` 0); else when
 *  its own top is 15% down the window. */
export function stoodUp(vh: number, frameTop: number, blockTop: number | null): number {
  const t = blockTop === null ? (vh - frameTop) / (0.85 * vh) : 1 - blockTop / (STANDS_OVER * vh);
  return ease(clamp01(t));
}

/** Writes the frame's lean for where it stands in the window (leaning back
 *  10°, at 90%, to upright, full size, no transform), and the held body's
 *  place in its block. Far off screen the frame is left alone. */
function place(el: HTMLElement, still: boolean, body: HTMLElement | null | undefined, runway: HTMLElement | null | undefined) {
  const vh = window.innerHeight;
  // The runway has a height only on a window that holds.
  const room = runway?.offsetHeight ?? 0;
  const runwayTop = room > 0 && runway ? runway.getBoundingClientRect().top : null;
  if (body) {
    const y = runwayTop === null ? 0 : driftAt(runwayTop, room, vh);
    body.style.translate = y ? `0 ${y.toFixed(1)}px` : '';
  }
  const r = el.getBoundingClientRect();
  if (!still && (r.top > vh + 200 || r.bottom < -200)) return;
  // The block is one window tall and ends where the runway starts.
  const p = still ? 1 : stoodUp(vh, r.top, runwayTop === null ? null : runwayTop - vh);
  el.style.transform = p >= 1 ? '' : `rotateX(${((1 - p) * 10).toFixed(2)}deg) scale(${(0.9 + 0.1 * p).toFixed(4)})`;
}

/** `body` and `runway`: the held statement and frame, and the runway after
 *  their block (StageReel HOLD). */
export function useReel(frame: RefObject<HTMLDivElement | null>, body?: RefObject<HTMLElement | null>, runway?: RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const reduce = useSyncExternalStore(watchReduce, () => window.matchMedia(REDUCE).matches, () => false);
  const [choice, setChoice] = useState<Choice>('auto');

  // Near (loads the recording, for good) and on screen (plays it).
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const ahead = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) setNear(true);
    }, { rootMargin: '150% 0px' });
    const seen = new IntersectionObserver(([e]) => setOnScreen(e.intersectionRatio >= 0.25), { threshold: [0, 0.25, 0.5] });
    ahead.observe(el);
    seen.observe(el);
    return () => {
      ahead.disconnect();
      seen.disconnect();
    };
  }, [frame]);

  // The frame standing up as it arrives.
  useEffect(() => {
    if (!frame.current) return;
    let raf = 0;
    const draw = () => {
      raf = 0;
      if (frame.current) place(frame.current, reduce, body?.current, runway?.current);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    draw();
    window.addEventListener('scroll', kick, { passive: true });
    window.addEventListener('resize', kick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', kick);
      window.removeEventListener('resize', kick);
    };
  }, [frame, reduce, body, runway]);

  const run = runFor(onScreen, choice, reduce);
  const playing = run === 'play';
  /** The visitor's Pause / Play: holds for the rest of the visit. */
  const toggle = () => setChoice(playing ? 'pause' : 'play');

  return { near, run, playing, toggle };
}
