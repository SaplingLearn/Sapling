'use client';

/**
 * Whether the loop stage pins (a sticky frame that swaps as the rail
 * advances) or stacks (five chapters down the page, each with its own
 * frame). It pins only on a window wide and tall enough to hold the whole
 * rail beside a frame that fits the quiz, answered wrong, without scrolling
 * inside it (checkFit): from 1024 x 680, so a 13-inch laptop's browser
 * (1440 x 790, 1366 x 768, 1280 x 720) pins. And never under reduced motion:
 * there the stage is a plain page, not a shortened animation.
 *
 * The server and the first client render stack. So that the page is the
 * same height before and after the switch (scroll restoration, and links to
 * #also or #cta, land where they should), the same question is asked in CSS:
 * on a window that will pin, the stacked page is hidden and a box as tall as
 * the pinned track holds its place until the pinned stage replaces both.
 */
import { useSyncExternalStore } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';

export const PIN_QUERY = '(min-width: 1024px) and (min-height: 680px)';

/** PIN_QUERY with motion allowed, as Tailwind variants (literals, for the
 *  class scanner; a test holds them to PIN_QUERY). */
export const HIDE_IF_PINS = '[@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:hidden';
export const SHOW_IF_PINS = 'hidden [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:block';

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(PIN_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

export function usePinnedLoop(): boolean {
  const reduced = usePrefersReducedMotion();
  const roomy = useSyncExternalStore(subscribe, () => window.matchMedia(PIN_QUERY).matches, () => false);
  return roomy && !reduced;
}

/** A phone: narrower than Tailwind's `sm`. The landing draws its own two
 *  sections there (phone/PhoneSemester, phone/PhoneSteps), cards you swipe
 *  sideways, in place of the constellation and the stage. Before hydration
 *  both builds are on the page and CSS shows one (`max-sm:hidden` /
 *  `sm:hidden`); after it only the one this hook picks is mounted. */
export const PHONE_QUERY = '(max-width: 639px)';

function subscribePhone(onChange: () => void) {
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

export function usePhoneLanding(): boolean {
  return useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE_QUERY).matches, () => false);
}
