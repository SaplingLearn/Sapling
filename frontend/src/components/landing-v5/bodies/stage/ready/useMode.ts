'use client';

/**
 * Which form the section takes:
 *
 *   pin    a laptop or larger (the Stage's own query: from 1024 x 680), motion
 *          allowed: words beside the frame, pinned for 1.3 screens
 *   phone  narrower, at least 640 tall (room for the map and the bar in the
 *          frame), motion allowed: the words over the frame, pinned for
 *          1.15 screens
 *   still  reduced motion, or a window too short to pin: the end state in
 *          normal flow (the guide's recording plays only where motion is
 *          allowed)
 *
 * The server and the first client render are `still` (complete, and safe).
 */
import { useSyncExternalStore } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';

export type Mode = 'pin' | 'phone' | 'still';

export const PIN_QUERY = '(min-width: 1024px) and (min-height: 680px)';
export const PHONE_QUERY = '(max-width: 1023px) and (min-height: 640px)';

function subscribe(onChange: () => void) {
  const lists = [PIN_QUERY, PHONE_QUERY].map((q) => window.matchMedia(q));
  lists.forEach((l) => l.addEventListener('change', onChange));
  return () => lists.forEach((l) => l.removeEventListener('change', onChange));
}

const room = (): 'pin' | 'phone' | 'none' =>
  window.matchMedia(PIN_QUERY).matches ? 'pin' : window.matchMedia(PHONE_QUERY).matches ? 'phone' : 'none';

export function useMode(): Mode {
  const reduced = usePrefersReducedMotion();
  const fits = useSyncExternalStore(subscribe, room, () => 'none' as const);
  return reduced || fits === 'none' ? 'still' : fits;
}
