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

/** Writes the frame's lean for where it stands in the window: from its top
 *  at the window's foot (leaning back 10°, at 90%) to its top 15% down
 *  (upright, full size, no transform). Far off screen it is left alone. */
function lean(el: HTMLElement, still: boolean) {
  const r = el.getBoundingClientRect();
  const vh = window.innerHeight;
  if (!still && (r.top > vh + 200 || r.bottom < -200)) return;
  const p = still ? 1 : ease(clamp01((vh - r.top) / (0.85 * vh)));
  el.style.transform = p >= 1 ? '' : `rotateX(${((1 - p) * 10).toFixed(2)}deg) scale(${(0.9 + 0.1 * p).toFixed(4)})`;
}

export function useReel(frame: RefObject<HTMLDivElement | null>) {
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
      if (frame.current) lean(frame.current, reduce);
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
  }, [frame, reduce]);

  const run = runFor(onScreen, choice, reduce);
  const playing = run === 'play';
  /** The visitor's Pause / Play: holds for the rest of the visit. */
  const toggle = () => setChoice(playing ? 'pause' : 'play');

  return { near, run, playing, toggle };
}
