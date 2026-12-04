'use client';

/**
 * Temporary comparison harness: which body the page shows below the hero,
 * read from `?body=<key>` (default 'now'). Picking one records it in the
 * address bar with replaceState, so a reload or a shared link shows the
 * same body. The server and the first client render show the default (the
 * address is only readable in the browser); hydration then switches.
 */
import { useCallback, useState, useSyncExternalStore } from 'react';
import { DEFAULT_BODY, isBodyKey, type BodyKey } from './registry';

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('popstate', onChange);
  };
}

const asked = (): BodyKey | null => {
  const raw = new URLSearchParams(window.location.search).get('body');
  return isBodyKey(raw) ? raw : null;
};
const readBody = (): BodyKey => asked() ?? DEFAULT_BODY;
const readAsked = (): boolean => asked() !== null;
const serverBody = (): BodyKey => DEFAULT_BODY;
const serverAsked = () => false;

export interface UseBody {
  /** The body shown. */
  body: BodyKey;
  /** Shows another body and records it in the address bar. */
  pick: (key: BodyKey) => void;
  /** The address asked for a body (a shared comparison link). */
  asked: boolean;
  /** Bumps to re-mount the current body (the picker's replay). */
  mount: number;
  replay: () => void;
}

export function useBody(): UseBody {
  const body = useSyncExternalStore(subscribe, readBody, serverBody);
  const wasAsked = useSyncExternalStore(subscribe, readAsked, serverAsked);
  const [mount, setMount] = useState(0);

  const pick = useCallback((key: BodyKey) => {
    const url = new URL(window.location.href);
    url.searchParams.set('body', key);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    listeners.forEach((l) => l());
  }, []);
  const replay = useCallback(() => setMount((m) => m + 1), []);

  return { body, pick, asked: wasAsked, mount, replay };
}
