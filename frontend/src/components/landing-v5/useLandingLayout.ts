'use client';

import { useSyncExternalStore } from 'react';

/**
 * Which body the landing page shows. Temporary: the stacked page ("Product
 * Stack") is the default, and `/?page=classic` shows the scroll-cinema page
 * it is being judged against. When one is chosen, delete this hook and the
 * other body (stack/StackSections or ClassicSections and what only it uses).
 */
export type LandingLayout = 'stack' | 'classic';

const read = (): LandingLayout =>
  new URLSearchParams(window.location.search).get('page') === 'classic' ? 'classic' : 'stack';

// The address only changes this through a full navigation, so there is
// nothing to subscribe to.
const subscribe = () => () => {};

/** 'stack' on the server and for the first client render, then the address's
 *  answer. */
export function useLandingLayout(): LandingLayout {
  return useSyncExternalStore(subscribe, read, () => 'stack');
}
