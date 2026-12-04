'use client';

/**
 * A phone's window (narrower than 768 px): the panes take the phone's own
 * layouts there (the agenda, not the month; the library's cards one under
 * another) and grow to their own height. The server and the first paint
 * assume a wide window; the panes are not drawn until they are near anyway.
 */
import { useSyncExternalStore } from 'react';

const PHONE = '(max-width: 767px)';

const subscribe = (change: () => void) => {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener('change', change);
  return () => mq.removeEventListener('change', change);
};

export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
}
