'use client';

/**
 * The landing page's own state: the intro (the overlay, its counter, the
 * tagline scrambling into place) and the beta sign-up.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { humanizeError } from '@/lib/errorMessage';
import { SCRAMBLE } from '@/lib/landing/content';
import { IS_TEST_MODE } from '@/lib/testMode';
import { prefersReducedMotion } from './anim';

/** How long the intro overlay holds before the hero takes over. */
const INTRO_MS = 1900;
const SCRAMBLE_TICK_MS = 30;

/**
 * No motion: the reader asked for less, or this is a browser-test build. Read
 * on every tick, not once: either interval then parks on its last frame when
 * the preference changes while it runs.
 */
const still = () => IS_TEST_MODE || prefersReducedMotion();

/** One text slot scrambling into place during the intro cascade. */
export interface ScrambleStep {
  /** Which of the three hero text slots this step drives. */
  slot: 0 | 1 | 2;
  /** The string it settles on. */
  text: string;
  durationMs: number;
  /** Offset from the moment the hero mounts. Defaults to 0. */
  delayMs?: number;
}

/**
 * v5's cascade — the tagline leads and the wordmark follows 260ms behind.
 *
 * This is the reverse of v4's order, and both durations are shorter. The
 * v4 title screen it replaced has been deleted; the cascade stays a prop
 * so the sequence is stated at the call site rather than buried here.
 */
const DEFAULT_CASCADE: ScrambleStep[] = [
  { slot: 0, text: 'Grow Your Knowledge', durationMs: 760 },
  { slot: 1, text: 'Sapling', durationMs: 1000, delayMs: 260 },
];

export interface LandingProps {
  /** Bypass the intro entirely (0ms delay). */
  skipIntro?: boolean;
  /** The intro scramble cascade. Defaults to v5's. */
  cascade?: ScrambleStep[];
  /** Run the `LOADING 000→100` counter behind the intro overlay. */
  loadCounter?: boolean;
}

export function useLanding(props: LandingProps) {
  const { skipIntro = false, cascade = DEFAULT_CASCADE, loadCounter = false } = props;

  // ── discrete state ────────────────────────────────────────────────────
  const [heroMounted, setHeroMounted] = useState(false);
  const [heroText0, setHeroText0] = useState('');
  const [heroText1, setHeroText1] = useState('');
  const [heroText2, setHeroText2] = useState('');
  /** Fake progress behind the intro overlay, 0..100. */
  const [loadPct, setLoadPct] = useState(0);
  /** True once the overlay has faded out and can leave the tree entirely. */
  const [introGone, setIntroGone] = useState(false);
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  /** In flight, so the form can disable rather than double-post. */
  const [subscribing, setSubscribing] = useState(false);
  /** Null unless the last attempt failed; shown next to the field. */
  const [subscribeError, setSubscribeError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);

  // ── intro: overlay holds, then hero scrambles in ──────────────────────
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const intervals: ReturnType<typeof setInterval>[] = [];

    const scramble = (set: (v: string) => void, final: string, duration: number) => {
      if (still()) {
        set(final);
        return;
      }
      const start = Date.now();
      const iv = setInterval(() => {
        const progress = (Date.now() - start) / duration;
        if (progress >= 1 || still()) {
          set(final);
          clearInterval(iv);
          return;
        }
        // characters lock in left-to-right as progress passes their index
        set(
          final
            .split('')
            .map((ch, idx) => {
              if (ch === ' ') return ch;
              if (progress > idx / final.length) return ch;
              return SCRAMBLE[Math.floor(Math.random() * SCRAMBLE.length)];
            })
            .join(''),
        );
      }, SCRAMBLE_TICK_MS);
      intervals.push(iv);
    };

    const setters = [setHeroText0, setHeroText1, setHeroText2];

    timers.push(
      setTimeout(() => {
        setHeroMounted(true);
        // the overlay fades over 700ms; drop it from the tree just after
        timers.push(setTimeout(() => setIntroGone(true), 900));
        cascade.forEach((step) => {
          const run = () => scramble(setters[step.slot], step.text, step.durationMs);
          if (step.delayMs) timers.push(setTimeout(run, step.delayMs));
          else run();
        });
      }, skipIntro ? 0 : INTRO_MS),
    );

    return () => {
      timers.forEach(clearTimeout);
      intervals.forEach(clearInterval);
    };
  }, [skipIntro, cascade]);

  // ── LOADING counter behind the overlay ────────────────────────────────
  // Ticks every 62ms in ragged +4..+12 jumps, exactly as the source does —
  // the unevenness is what makes it read as real work rather than a timer.
  useEffect(() => {
    if (!loadCounter) return;
    if (still()) {
      setLoadPct(100);
      return;
    }
    const iv = setInterval(() => {
      setLoadPct((p) => {
        if (p >= 100 || still()) { clearInterval(iv); return 100; }
        return Math.min(100, p + Math.ceil(Math.random() * 9) + 3);
      });
    }, 62);
    return () => clearInterval(iv);
  }, [loadCounter]);

  // Fade-ups used to live here as a `[data-reveal]` scan on a 900ms interval.
  // They are now the `FadeIn` component in `components/landing/anim`, which
  // declares the entrance where the block is written and shares one observer.
  // It also drops a flash the scan had: it set `opacity:0` in an effect after
  // paint, so a revealed block could show before hiding itself.

  // ── pause CSS animations in off-screen sections ───────────────────────
  // Set directly on the animated nodes: toggling a class on the section
  // forces a full subtree style recalc.
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    let io: IntersectionObserver | null = null;
    const t = setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            const list = (en.target as HTMLElement & { __animEls?: HTMLElement[] }).__animEls;
            if (!list) return;
            const st = en.isIntersecting ? '' : 'paused';
            for (let i = 0; i < list.length; i++) {
              if (list[i].style.animationPlayState !== st) list[i].style.animationPlayState = st;
            }
          });
        },
        { rootMargin: '15% 0px' },
      );
      root.querySelectorAll('section').forEach((sec) => {
        const els = Array.from(sec.querySelectorAll<HTMLElement>('*')).filter((el) => {
          const n = getComputedStyle(el).animationName;
          return n && n !== 'none';
        });
        if (!els.length) return;
        (sec as HTMLElement & { __animEls?: HTMLElement[] }).__animEls = els;
        io!.observe(sec);
      });
    }, 1200);
    return () => {
      clearTimeout(t);
      io?.disconnect();
    };
  }, []);

  // ── newsletter / beta list ────────────────────────────────────────────
  /**
   * POSTs to the real endpoint and only reports success on a 2xx.
   *
   * The backend upserts on `email`, so signing up twice is a no-op there and
   * a second submit lands on the same success state rather than an error.
   */
  const subscribeNow = useCallback(async () => {
    const value = email.trim();
    if (!value.includes('@') || subscribing) return;
    setSubscribing(true);
    setSubscribeError(null);
    try {
      const { subscribeToNewsletter } = await import('@/lib/api');
      await subscribeToNewsletter(value);
      setSubscribed(true);
    } catch (err) {
      // `lib/api.ts` rejects with the raw response body, which is how
      // "Internal Server Error" ends up rendered at a user. humanizeError
      // keeps a server-supplied `detail` when there is one (a 422 on a bad
      // address is worth reading) and swaps anything else for the fallback.
      setSubscribeError(humanizeError(err, 'Could not sign you up just now. Please try again.'));
    } finally {
      setSubscribing(false);
    }
  }, [email, subscribing]);

  // ── navigation ────────────────────────────────────────────────────────
  const scrollTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  return {
    rootRef,
    state: {
      heroMounted, heroText0, heroText1, heroText2, loadPct, introGone,
      email, subscribed, subscribing, subscribeError,
    },
    set: { setEmail },
    actions: { scrollTop, subscribe: subscribeNow },
  };
}
