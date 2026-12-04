'use client';

/**
 * A sideways swipe across the frame on a touch screen: left for the next
 * tool, right for the one before. The frame keeps vertical pans for the page
 * (`SWIPE_AREA`, touch-action: pan-y), so a finger that scrolls the page is
 * never read as a swipe; only a mostly sideways stroke of SWIPE_PX or more
 * counts. Mouse and pen are left alone: they have the tabs.
 */
import { useRef, type PointerEvent } from 'react';

/** How far a finger must travel sideways to count. */
export const SWIPE_PX = 48;

/** The frame lets the page have vertical pans and keeps sideways ones. */
export const SWIPE_AREA = 'touch-pan-y';

export function useSwipe(onSwipe: (step: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === 'touch') start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    },
    onPointerUp: (e: PointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
}
