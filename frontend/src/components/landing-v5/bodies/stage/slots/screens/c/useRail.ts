'use client';

/**
 * The rail's behaviour, on native horizontal scroll (a trackpad's swipe, a
 * finger, shift and the wheel all just work):
 *
 *   - paddles: `go(1)` / `go(-1)` bring the next or previous tile to the
 *     rail's start, the one way across for a mouse without a trackpad
 *     (WCAG 2.5.7: a single pointer, no drag needed);
 *   - keys: on a focused tile, the arrows move focus to the next or
 *     previous tile and bring it in at once; Home and End go to the ends;
 *   - drag, on a mouse only: the rail follows the hand, then settles on the
 *     tile nearest where the throw would end (snapping is off while it
 *     moves, so the two never fight);
 *   - progress: a thumb on a hairline says how much there is and where the
 *     rail stands, written to the node (no re-render per scroll frame);
 *     `ends` says whether either paddle has anywhere to go.
 *
 * Under reduced motion every programmatic scroll is instant and a throw
 * does not carry.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { nearestIndex, stepIndex, keyTarget } from './railMath';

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
  const railRef = useRef<HTMLUListElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const drag = useRef<Drag | null>(null);
  const reduced = usePrefersReducedMotion();
  const [ends, setEnds] = useState({ start: true, end: false });
  const behavior: ScrollBehavior = reduced ? 'auto' : 'smooth';

  const sync = useCallback(() => {
    const rail = railRef.current;
    if (!rail) return;
    const max = rail.scrollWidth - rail.clientWidth;
    const shown = rail.scrollWidth > 0 ? rail.clientWidth / rail.scrollWidth : 1;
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
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    sync();
    rail.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(rail);
    return () => {
      cancelAnimationFrame(frame);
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
    (e: KeyboardEvent<HTMLUListElement>) => {
      const rail = railRef.current;
      const tile = (e.target as HTMLElement).closest<HTMLElement>('[data-tile]');
      if (!rail || !tile) return;
      const tiles = tilesOf(rail);
      const next = keyTarget(e.key, tiles.indexOf(tile), tiles.length);
      if (next === null) return;
      // The key is the rail's: no page-level listener acts on it as well.
      // React listens on the document itself (the App Router's root), so
      // only an immediate stop keeps the document's other listeners out.
      e.preventDefault();
      e.nativeEvent.stopImmediatePropagation();
      tiles[next].querySelector<HTMLElement>('figure')?.focus({ preventScroll: true });
      // A key's move is instant, as the browser's own focus scroll is: the
      // reader is already looking where focus lands.
      scrollToTile(next, 'auto');
    },
    [scrollToTile],
  );

  /** Snapping back on once the settle has finished (or a beat later where
   *  there is no scrollend). */
  const settle = useCallback(
    (rail: HTMLElement, left: number) => {
      const done = () => {
        delete rail.dataset.dragging;
        rail.removeEventListener('scrollend', done);
      };
      const starts = startsOf(rail, tilesOf(rail));
      const target = starts[nearestIndex(starts, left)] ?? 0;
      if (Math.abs(target - rail.scrollLeft) < 1) {
        done();
        return;
      }
      rail.addEventListener('scrollend', done);
      window.setTimeout(done, 700);
      rail.scrollTo({ left: target, behavior });
    },
    [behavior],
  );

  const onPointerDown = useCallback((e: PointerEvent<HTMLUListElement>) => {
    const rail = railRef.current;
    if (!rail || e.pointerType !== 'mouse' || e.button !== 0) return;
    drag.current = { x: e.clientX, left: rail.scrollLeft, moved: false, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
  }, []);

  const onPointerMove = useCallback((e: PointerEvent<HTMLUListElement>) => {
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
    (e: PointerEvent<HTMLUListElement>) => {
      const rail = railRef.current;
      const d = drag.current;
      drag.current = null;
      if (!rail || !d?.moved) return;
      if (rail.hasPointerCapture(e.pointerId)) rail.releasePointerCapture(e.pointerId);
      settle(rail, rail.scrollLeft - (reduced ? 0 : d.v * THROW_MS));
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
