'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { departureAt } from '@/lib/landing/engine/tree/departure';
import type { TreeScene } from '@/lib/landing/engine/tree/scene';
import type { TreeFrame } from '@/lib/landing/engine/tree/viewFit';

/**
 * The hero's 3D procedural tree (lib/landing/engine/tree), mounted into the
 * element given `treeRef`. It is loaded after first paint so three.js stays
 * out of the landing's first bundle; until it arrives the hero shows its
 * plain ground. It grows only once the intro overlay has cleared
 * (`heroMounted`), so it starts from nothing in front of the visitor rather
 * than behind the loader. `setFrame` tells it where the layout lets it stand.
 */
export function useHeroTree(heroMounted: boolean, fog?: string) {
  const treeRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TreeScene | null>(null);
  const frameRef = useRef<TreeFrame | null>(null);
  const departRef = useRef(0);
  // Read by the async mount: the scene can arrive before or after the intro.
  const heroMountedRef = useRef(heroMounted);
  heroMountedRef.current = heroMounted;

  useEffect(() => {
    const el = treeRef.current;
    if (!el) return;
    let cancelled = false;
    void import('@/lib/landing/engine/tree/scene').then(({ mountTreeScene }) => {
      if (cancelled) return;
      const scene = mountTreeScene(el, { fog });
      sceneRef.current = scene;
      scene.frame(frameRef.current);
      scene.depart(departRef.current);
      if (heroMountedRef.current) scene.start();
    });
    return () => {
      cancelled = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [fog]);

  useEffect(() => {
    if (heroMounted) sceneRef.current?.start();
  }, [heroMounted]);

  const setFrame = useCallback((frame: TreeFrame | null) => {
    frameRef.current = frame;
    sceneRef.current?.frame(frame);
  }, []);

  const setDepart = useCallback((p: number) => {
    departRef.current = p;
    sceneRef.current?.depart(p);
  }, []);

  return { treeRef, setFrame, setDepart };
}

/** How far the copy rises (vh) and how soft it goes (px of blur) as it
 *  fades. */
const COPY_RISE_VH = 3;
const COPY_BLUR_PX = 6;

/**
 * Plays the hero out as the page scrolls through its runway (HeroSection;
 * the timeline is lib/landing/engine/tree/departure.ts): `copy` (the copy,
 * the drag hint) fades, rising a little and going soft, and is hidden once
 * gone; `ground` (the fade over the meadow's foot) goes with the meadow, so
 * the tree's points spread to the window's foot unmasked; `depart` hands the
 * tree the same progress. Under reduced motion the hero has no runway and
 * nothing here moves.
 */
export function useDeparture(
  section: RefObject<HTMLElement | null>,
  parts: { copy: readonly RefObject<HTMLElement | null>[]; ground: readonly RefObject<HTMLElement | null>[] },
  depart: (p: number) => void,
) {
  const partsRef = useRef(parts);
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    const apply = () => {
      raf = 0;
      // The scroll the pinned screen holds for: the runway less that screen.
      const run = el.offsetHeight - ((el.firstElementChild as HTMLElement | null)?.offsetHeight ?? el.offsetHeight);
      const p = reduce.matches || !(run > 1) ? 0 : Math.max(0, -el.getBoundingClientRect().top) / run;
      const { copy: gone, ground } = departureAt(p);
      for (const ref of partsRef.current.ground) {
        if (ref.current) ref.current.style.opacity = ground > 0 ? String(1 - ground) : '';
      }
      for (const ref of partsRef.current.copy) {
        const f = ref.current;
        if (!f) continue;
        f.style.opacity = gone > 0 ? String(1 - gone) : '';
        f.style.translate = gone > 0 ? `0 ${(-COPY_RISE_VH * gone).toFixed(3)}vh` : '';
        f.style.filter = gone > 0 ? `blur(${(COPY_BLUR_PX * gone).toFixed(2)}px)` : '';
        f.style.visibility = gone >= 0.999 ? 'hidden' : '';
      }
      depart(p);
    };
    // Scroll fires far more often than the compositor paints: one write
    // per frame.
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    reduce.addEventListener('change', queue);
    apply();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      reduce.removeEventListener('change', queue);
    };
  }, [section, depart]);
}

/**
 * Sizes a line of text to a share of a box's width: writes `--fit` on `box`,
 * the font size (px) at which `sample` is `share` of the box wide. `sample`
 * is a hidden copy of the line in its final wording and its own typeface, so
 * the size is right whichever face loads (the heading face differs by host)
 * and does not jump while the visible line types itself in. Re-measured when
 * the box resizes and when the fonts arrive.
 */
export function useFitLine(
  box: RefObject<HTMLElement | null>,
  sample: RefObject<HTMLElement | null>,
  share: number,
) {
  useEffect(() => {
    const el = box.current, probe = sample.current;
    if (!el || !probe) return;
    const fit = () => {
      const perPx = probe.offsetWidth / parseFloat(getComputedStyle(probe).fontSize || '1');
      if (perPx > 0 && el.clientWidth > 0) el.style.setProperty('--fit', `${((el.clientWidth * share) / perPx).toFixed(2)}px`);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    void document.fonts?.ready.then(fit);
    fit();
    return () => ro.disconnect();
  }, [box, sample, share]);
}

/**
 * Keeps the tree's frame in step with the layout: `measure` reads the
 * layout's boxes (null while there is nothing to read) and runs again
 * whenever one of the `watch`ed elements resizes. Read layout boxes only
 * (offsetTop and friends), so neither the scroll shift nor the entrance
 * transforms move the tree.
 */
export function useMeasuredFrame(
  setFrame: (frame: TreeFrame | null) => void,
  measure: () => TreeFrame | null,
  watch: readonly RefObject<HTMLElement | null>[],
) {
  // The latest `measure`, for the observer below: it closes over the
  // layout's refs, which never change, so it only has to be current.
  const measureRef = useRef(measure);
  useEffect(() => {
    measureRef.current = measure;
  });
  const watchRef = useRef(watch);
  useEffect(() => {
    const run = () => setFrame(measureRef.current());
    const ro = new ResizeObserver(run);
    for (const ref of watchRef.current) if (ref.current) ro.observe(ref.current);
    run();
    return () => ro.disconnect();
  }, [setFrame]);
}

/**
 * True once the page has been scrolled most of a screen down: the hero, and
 * its large wordmark, are leaving. The bar's own small wordmark waits for
 * that on a hero that already shows the name large beside it (the split).
 */
export function usePastHero(): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const next = window.scrollY > window.innerHeight * 0.6;
      setPast((was) => (was === next ? was : next));
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    window.addEventListener('scroll', queue, { passive: true });
    queue();
    return () => {
      window.removeEventListener('scroll', queue);
      cancelAnimationFrame(raf);
    };
  }, []);
  return past;
}

/** The split hero needs a wide, landscape window; anything else gets the
 *  stacked hero. */
const WIDE_QUERY = '(min-width: 1200px) and (min-aspect-ratio: 7/5) and (min-height: 660px)';

function subscribeWide(onChange: () => void) {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

/** False on the server and for the first client render (the page is behind
 *  its intro overlay then), the window's answer after. */
export function useWideHero(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches, () => false);
}
