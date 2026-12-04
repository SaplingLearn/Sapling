'use client';

/**
 * Temporary comparison harness: which variant a slot shows, read from its
 * address parameter (`?<slot>=<variant>`, default the slot's first). A pick
 * is recorded with replaceState, so a reload or a shared link shows the same
 * page. The server and the first client render show the default.
 */
import { useCallback, useState, useSyncExternalStore } from 'react';
import { SLOTS, isVariant, type SlotKey } from './registry';

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('popstate', onChange);
  };
}

const first = (slot: SlotKey) => SLOTS[slot].variants[0].key;

export function useSlot(slot: SlotKey) {
  const read = useCallback(() => {
    const raw = new URLSearchParams(window.location.search).get(slot);
    return isVariant(slot, raw) ? raw : first(slot);
  }, [slot]);
  const server = useCallback(() => first(slot), [slot]);
  const variant = useSyncExternalStore(subscribe, read, server);
  const [mount, setMount] = useState(0);

  const pick = useCallback(
    (key: string) => {
      const url = new URL(window.location.href);
      url.searchParams.set(slot, key);
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
      listeners.forEach((l) => l());
    },
    [slot],
  );
  const replay = useCallback(() => setMount((m) => m + 1), []);
  return { variant, pick, mount, replay };
}
