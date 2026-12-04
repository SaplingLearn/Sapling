'use client';

/**
 * The rail's behaviour, on native horizontal scroll (a trackpad's swipe, a
 * finger, shift and the wheel all just work):
 *
 *   - paddles: `go(1)` / `go(-1)` bring the next or previous tile to the
 *     rail's start, the one way across for a mouse without a trackpad
 *     (WCAG 2.5.7: a single pointer, no drag needed);
 *   - keys: the rail is one focusable scroll region; on it the arrows
 *     bring the next or previous tile to the start, Home and End go to the
 *     ends (Tab leaves it, as from any control: no trap);
 *   - drag, on a mouse only: the rail follows the hand, then settles on the
 *     tile nearest where the throw would end, and a drag past a short way
 *     always goes on in its direction (railMath `settleIndex`);
 *   - progress: a thumb on a hairline says how much there is and where the
 *     rail stands, written to the node (no re-render per scroll frame; the
 *     rail's widths are read on resize, not per frame);
 *     `ends` says whether either paddle has anywhere to go.
 *
 * Under reduced motion every programmatic scroll is instant and a throw
 * does not carry.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { railKey, settleIndex, stepIndex } from './railMath';

const tilesOf = (rail: HTMLElement) => Array.from(rail.querySelectorAll<HTMLElement>('[data-tile]'));

/** Each tile's scroll position at the rail's start: its left edge less the
 *  first tile's (the rail's leading inset), within the scroll range. */
function startsOf(rail: HTMLElement, tiles: HTMLElement[]): number[] {
  const lead = tiles[0]?.offsetLeft ?? 0;
  const max = rail.scrollWidth - rail.clientWidth;
  return tiles.map((t) => Math.max(0, Math.min(max, t.offsetLeft - lead)));
}

interface Drag {
  x: number;
  left: number;
  moved: boolean;
  /** The last two samples, for the throw's speed (px per ms). */
  lastX: number;
  lastT: number;
  v: number;
}

/** How far a throw carries per px/ms of speed at release. */
const THROW_MS = 220;
/** Movement under this is a click, not a drag. */
const SLOP = 4;

export function useRail() {
  const railRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const drag = useRef<Drag | null>(null);
  const reduced = usePrefersReducedMotion();
  const [ends, setEnds] = useState({ start: true, end: false });
  const behavior: ScrollBehavior = reduced ? 'auto' : 'smooth';

  /** The rail's widths, read on mount and resize only. */
  const size = useRef({ max: 0, shown: 1 });
  /** The pending settle's fallback timer, cleared on unmount. */
  const settleTimer = useRef(0);

  const sync = useCallback(() => {
    const rail = railRef.current;
    if (!rail) return;
    const { max, shown } = size.current;
    const at = max > 0 ? rail.scrollLeft / max : 0;
    const thumb = thumbRef.current;
    if (thumb) {
      thumb.style.width = `${shown * 100}%`;
      thumb.style.transform = `translateX(${at * (1 / shown - 1) * 100}%)`;
    }
    const start = rail.scrollLeft <= 2;
    const end = rail.scrollLeft >= max - 2;
    setEnds((e) => (e.start === start && e.end === end ? e : { start, end }));
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    let frame = 0;
    const measure = () => {
      size.current = {
        max: rail.scrollWidth - rail.clientWidth,
        shown: rail.scrollWidth > 0 ? rail.clientWidth / rail.scrollWidth : 1,
      };
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    const onResize = () => {
      measure();
      onScroll();
    };
    measure();
    sync();
    rail.addEventListener('scroll', onScroll, { passive: true });
    // The row's size changes as pieces mount, as well as with the window.
    const ro = new ResizeObserver(onResize);
    ro.observe(rail);
    const row = rail.firstElementChild;
    if (row) ro.observe(row);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer.current);
      rail.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [sync]);

  const scrollToTile = useCallback(
    (index: number, how: ScrollBehavior = behavior) => {
      const rail = railRef.current;
      if (!rail) return;
      const starts = startsOf(rail, tilesOf(rail));
      rail.scrollTo({ left: starts[index] ?? 0, behavior: how });
    },
    [behavior],
  );

  const go = useCallback(
    (dir: 1 | -1) => {
      const rail = railRef.current;
      if (!rail) return;
      scrollToTile(stepIndex(startsOf(rail, tilesOf(rail)), rail.scrollLeft, dir));
    },
    [scrollToTile],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const rail = railRef.current;
      const move = railKey(e.key);
      if (!rail || !move || e.target !== rail || e.altKey || e.ctrlKey || e.metaKey) return;
      // The key is the rail's: no page-level listener acts on it as well.
      // React listens on the document itself (the App Router's root), so
      // only an immediate stop keeps the document's other listeners out.
      e.preventDefault();
      e.nativeEvent.stopImmediatePropagation();
      if (move === 'next' || move === 'prev') go(move === 'next' ? 1 : -1);
      else scrollToTile(move === 'first' ? 0 : tilesOf(rail).length - 1);
    },
    [go, scrollToTile],
  );

  /** The drag's settle: to the tile `settleIndex` picks, the dragging
   *  state cleared once it has arrived (or a beat later where there is no
   *  scrollend). */
  const settle = useCallback(
    (rail: HTMLElement, from: number, to: number) => {
      const done = () => {
        window.clearTimeout(settleTimer.current);
        delete rail.dataset.dragging;
        rail.removeEventListener('scrollend', done);
      };
      const starts = startsOf(rail, tilesOf(rail));
      const target = starts[settleIndex(starts, from, to)] ?? 0;
      if (Math.abs(target - rail.scrollLeft) < 1) {
        done();
        return;
      }
      rail.addEventListener('scrollend', done);
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(done, 700);
      rail.scrollTo({ left: target, behavior });
    },
    [behavior],
  );

  const onPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const rail = railRef.current;
    if (!rail || e.pointerType !== 'mouse' || e.button !== 0) return;
    drag.current = { x: e.clientX, left: rail.scrollLeft, moved: false, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
  }, []);

  const onPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const rail = railRef.current;
    const d = drag.current;
    if (!rail || !d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < SLOP) return;
    if (!d.moved) {
      d.moved = true;
      rail.setPointerCapture(e.pointerId);
      rail.dataset.dragging = '';
    }
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = (e.clientX - d.lastX) / dt;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    rail.scrollLeft = d.left - dx;
  }, []);

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const rail = railRef.current;
      const d = drag.current;
      drag.current = null;
      if (!rail || !d?.moved) return;
      if (rail.hasPointerCapture(e.pointerId)) rail.releasePointerCapture(e.pointerId);
      settle(rail, d.left, rail.scrollLeft - (reduced ? 0 : d.v * THROW_MS));
    },
    [reduced, settle],
  );

  return {
    railRef,
    thumbRef,
    ends,
    go,
    handlers: { onKeyDown, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}
