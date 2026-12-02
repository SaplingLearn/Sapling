'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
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

  return { treeRef, setFrame };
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
 * Moves `ref` by `rate` pixels per scrolled pixel while the hero is on
 * screen: negative rises faster than the page (the copy), positive lags it.
 */
export function useScrollShift(ref: RefObject<HTMLElement | null>, rate: number) {
  useEffect(() => {
    const apply = () => {
      const sy = window.scrollY;
      if (ref.current && sy < window.innerHeight) ref.current.style.transform = `translateY(${sy * rate}px)`;
    };
    // Scroll fires far more often than the compositor paints, and each call
    // writes inline styles. Coalesce to one write per frame.
    let queued = 0;
    const onScroll = () => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        apply();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    apply();
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(queued);
    };
  }, [ref, rate]);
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

/** The wide compositions need a wide, landscape window; anything else gets
 *  the stacked hero. */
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

/* ── Design comparison (temporary) ────────────────────────────────────────
   Three wide compositions are being compared; `/?hero=a|b|c` picks one, and
   the switcher on the page changes it in place. When one is chosen, delete
   the other two layouts, this hook and DesignSwitch. */
export type HeroDesign = 'a' | 'b' | 'c';
export const HERO_DESIGNS: { value: HeroDesign; label: string }[] = [
  { value: 'a', label: 'A · Split' },
  { value: 'b', label: 'B · Centred' },
  { value: 'c', label: 'C · Stage' },
];
const DEFAULT_DESIGN: HeroDesign = 'b';
const isDesign = (v: string | null): v is HeroDesign => v === 'a' || v === 'b' || v === 'c';

/** The design to show, a setter that also records it in the address bar, and
 *  whether the address asked for one (a shared comparison link). */
export function useHeroDesign(): [HeroDesign, (d: HeroDesign) => void, boolean] {
  const [design, setDesign] = useState<HeroDesign>(DEFAULT_DESIGN);
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('hero');
    if (!isDesign(raw)) return;
    // The URL is only readable after mount (the page is server-rendered), so
    // this one-shot read has to set state from the effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDesign(raw);
    setAsked(true);
  }, []);

  const pick = useCallback((d: HeroDesign) => {
    setDesign(d);
    setAsked(true);
    const url = new URL(window.location.href);
    url.searchParams.set('hero', d);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  return [design, pick, asked];
}
