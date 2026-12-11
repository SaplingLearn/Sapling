'use client';

/**
 * Where a product frame stands relative to the window (types.ts StageState),
 * from two IntersectionObservers the whole page shares: one says a frame is
 * within a screen ("near"), the other that at least half of it is in view
 * (or it fills half the window). One observer per question for every frame,
 * not one per call.
 */
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import type { StageState } from './types';

type Watch = (entry: IntersectionObserverEntry) => void;

/** One lazily built observer and the callbacks of the elements it watches. */
function shared(options: IntersectionObserverInit) {
  let io: IntersectionObserver | null = null;
  const watchers = new Map<Element, Set<Watch>>();
  return (el: Element, watch: Watch): (() => void) => {
    io ??= new IntersectionObserver((entries) => {
      for (const entry of entries) watchers.get(entry.target)?.forEach((w) => w(entry));
    }, options);
    const set = watchers.get(el) ?? new Set<Watch>();
    if (!set.size) io.observe(el);
    set.add(watch);
    watchers.set(el, set);
    return () => {
      set.delete(watch);
      if (set.size) return;
      watchers.delete(el);
      io?.unobserve(el);
    };
  };
}

/** Within a screen above or below the window. */
const watchNear = shared({ rootMargin: '100% 0px' });
/** How much is in view, in tenths. */
const watchHalf = shared({ threshold: Array.from({ length: 11 }, (_, i) => i / 10) });

const halfInView = (e: IntersectionObserverEntry) =>
  e.isIntersecting &&
  (e.intersectionRatio >= 0.5 || (e.rootBounds !== null && e.intersectionRect.height >= e.rootBounds.height * 0.5));

/**
 * The stage state of `ref`, and whether it has ever been near (a frame
 * mounts its component the first time, and keeps it from then on).
 * Everything is near and half in view at once where there is no
 * IntersectionObserver.
 */
export function useStage<T extends Element>(ref: RefObject<T | null>): { stage: StageState; seen: boolean } {
  const reduced = usePrefersReducedMotion();
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  const [half, setHalf] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      const id = requestAnimationFrame(() => {
        setNear(true);
        setSeen(true);
        setHalf(true);
      });
      return () => cancelAnimationFrame(id);
    }
    const offNear = watchNear(el, (e) => {
      setNear(e.isIntersecting);
      if (e.isIntersecting) setSeen(true);
    });
    const offHalf = watchHalf(el, (e) => setHalf(halfInView(e)));
    return () => {
      offNear();
      offHalf();
    };
  }, [ref]);

  const stage: StageState = !near ? 'far' : reduced ? 'static' : half ? 'visible' : 'near';
  return { stage, seen };
}

const COARSE_QUERY = '(pointer: coarse)';

function subscribeCoarse(onChange: () => void) {
  const mq = window.matchMedia(COARSE_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

/** True on a touch screen (the primary pointer is coarse). False on the
 *  server and in the first client render. */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribeCoarse, () => window.matchMedia(COARSE_QUERY).matches, () => false);
}
