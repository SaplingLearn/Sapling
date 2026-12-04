'use client';

/**
 * The tour's autoplay: while the frame is at least half in view and the
 * visitor has not touched the section, the selected tab's hairline fills
 * over DWELL_MS and the next tab is picked when it is full (Linear's and
 * Raycast's feature tabs). It goes round once: after the last tool it comes
 * back to the first and rests there. The fill is a Web Animation on a
 * transform (compositor only), paused, not restarted, while the frame is out
 * of view or the page is hidden.
 *
 * Any click, key or focus in the section, or the mouse moving over the
 * frame, is the visitor taking over: autoplay stops for good (WCAG 2.2.2's
 * "stop"). The Pause button (data-autoplay-toggle) stops it too, and is the
 * one way to start it again. Inside the frame's picture (inert) a visitor
 * can press nothing, so a press there is the page's own (a pane replaying
 * its controls), never a takeover. Under reduced motion there is no
 * autoplay at all: the tabs wait to be picked.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type SyntheticEvent } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';

/** How long each tool is shown before the next. */
export const DWELL_MS = 6500;

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
};
const pageShown = () => document.visibilityState !== 'hidden';

/** An event the visitor made, outside the Pause button and the picture. */
const takesOver = (e: SyntheticEvent) =>
  !(e.target instanceof Element && e.target.closest('[data-autoplay-toggle], [inert]'));

export interface Autoplay {
  /** Advancing (not taken over, and motion allowed). */
  playing: boolean;
  /** Autoplay exists here at all (false under reduced motion). */
  available: boolean;
  /** The selected tab's fill element. */
  fillRef: (el: HTMLElement | null) => void;
  /** The Pause / Play button. */
  toggle: () => void;
  /** The visitor took over some other way (a swipe): stop for good. */
  stop: () => void;
  /** Spread on the section: clicks, keys and focus take over. */
  sectionHandlers: {
    onClickCapture: (e: SyntheticEvent) => void;
    onKeyDownCapture: (e: SyntheticEvent) => void;
    onFocusCapture: (e: SyntheticEvent) => void;
  };
  /** Spread on the frame: the mouse moving over it takes over. */
  frameHandlers: { onPointerMove: (e: PointerEvent) => void };
}

export function useAutoplay({ index, count, inView, onAdvance }: { index: number; count: number; inView: boolean; onAdvance: (next: number) => void }): Autoplay {
  const reduced = usePrefersReducedMotion();
  const shown = useSyncExternalStore(subscribeVisibility, pageShown, () => true);
  const [stopped, setStopped] = useState(false);
  const [fill, setFill] = useState<HTMLElement | null>(null);
  const anim = useRef<Animation | null>(null);
  const advance = useRef(onAdvance);
  useEffect(() => {
    advance.current = onAdvance;
  }, [onAdvance]);

  const available = !reduced;
  const playing = available && !stopped;

  // One fill per selected tab while playing: built paused, then run below.
  useEffect(() => {
    if (!playing || !fill || typeof fill.animate !== 'function') return;
    const a = fill.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: DWELL_MS, easing: 'linear', fill: 'forwards' });
    a.pause();
    a.onfinish = () => {
      const next = (index + 1) % count;
      advance.current(next);
      // One round: back on the first tool, it rests.
      if (next === 0) setStopped(true);
    };
    anim.current = a;
    return () => {
      a.onfinish = null;
      a.cancel();
      anim.current = null;
    };
  }, [playing, fill, index, count]);

  // Runs only while the frame is half in view and the page is shown.
  useEffect(() => {
    const a = anim.current;
    if (!a) return;
    if (inView && shown) a.play();
    else a.pause();
  }, [inView, shown, playing, fill, index]);

  const stop = useCallback(() => setStopped(true), []);
  const onTakeOver = useCallback((e: SyntheticEvent) => {
    if (takesOver(e)) stop();
  }, [stop]);

  return {
    playing,
    available,
    fillRef: setFill,
    toggle: () => setStopped((s) => !s),
    stop,
    sectionHandlers: { onClickCapture: onTakeOver, onKeyDownCapture: onTakeOver, onFocusCapture: onTakeOver },
    frameHandlers: {
      onPointerMove: (e) => {
        if (e.pointerType === 'mouse' && (e.movementX !== 0 || e.movementY !== 0)) stop();
      },
    },
  };
}
