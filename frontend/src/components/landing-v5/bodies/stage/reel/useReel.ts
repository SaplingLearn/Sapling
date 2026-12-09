'use client';

/**
 * The dashboard reel's playback and its one motion (StageReel).
 *
 * Playback: the clip plays while a third of its frame is on screen and
 * pauses when it leaves, so it never runs unseen. A keyboard visitor's
 * Pause (the only control: StageReel) holds for the rest of the visit;
 * their Play lets it run again whenever it is on screen. Under reduced motion it waits on its poster until they press Play.
 *
 * Motion: as the frame comes up the window it stands up from a slight
 * backward lean and grows to full size (rotateX 10° to 0, scale 0.9 to 1),
 * scrubbed by the scroll, written to the node per frame and only while it is
 * near the window. Reduced motion: flat and full size.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';

type Choice = 'auto' | 'play' | 'pause';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (t: number) => 1 - (1 - t) ** 3;

/** Plays or pauses `v`: on screen and not paused by the visitor (nor, until
 *  they press Play, by reduced motion). `failed` hears a refused play. */
function playback(v: HTMLVideoElement, onScreen: boolean, choice: Choice, failed: () => void) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const want = onScreen && (choice === 'play' || (choice === 'auto' && !reduce));
  if (want && v.paused) void v.play().catch(failed);
  else if (!want && !v.paused) v.pause();
}

/** Writes the frame's lean for where it stands in the window: from its top
 *  at the window's foot (leaning back 10°, at 90%) to its top 15% down
 *  (upright, full size). Far off screen it is left alone. */
function lean(el: HTMLElement, still: boolean) {
  if (still) {
    el.style.transform = '';
    return;
  }
  const r = el.getBoundingClientRect();
  const vh = window.innerHeight;
  if (r.top > vh + 200 || r.bottom < -200) return;
  const p = ease(clamp01((vh - r.top) / (0.85 * vh)));
  el.style.transform = `rotateX(${((1 - p) * 10).toFixed(2)}deg) scale(${(0.9 + 0.1 * p).toFixed(4)})`;
}

export function useReel(frame: RefObject<HTMLDivElement | null>, video: RefObject<HTMLVideoElement | null>) {
  const [playing, setPlaying] = useState(false);
  const choice = useRef<Choice>('auto');
  const seen = useRef(false);

  // Plays while on screen; the element's own events say what it is doing.
  useEffect(() => {
    const el = frame.current, v = video.current;
    if (!el || !v || typeof IntersectionObserver === 'undefined') return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const failed = () => setPlaying(!v.paused);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    const io = new IntersectionObserver(([e]) => {
      seen.current = e.intersectionRatio >= 0.33;
      playback(v, seen.current, choice.current, failed);
    }, { threshold: [0, 0.33, 0.66] });
    io.observe(el);
    return () => {
      io.disconnect();
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, [frame, video]);

  // The frame standing up as it arrives.
  useEffect(() => {
    if (!frame.current) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    const draw = () => {
      raf = 0;
      if (frame.current) lean(frame.current, reduce.matches);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    draw();
    window.addEventListener('scroll', kick, { passive: true });
    window.addEventListener('resize', kick);
    reduce.addEventListener('change', kick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', kick);
      window.removeEventListener('resize', kick);
      reduce.removeEventListener('change', kick);
    };
  }, [frame]);

  /** The visitor's Pause / Play: holds for the rest of the visit. */
  const toggle = () => {
    const v = video.current;
    choice.current = playing ? 'pause' : 'play';
    // Pressed, it is on screen, however little of it shows.
    if (v) playback(v, true, choice.current, () => setPlaying(!v.paused));
  };

  return { playing, toggle };
}
