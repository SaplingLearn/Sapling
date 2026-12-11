"use client";
import React from "react";

/**
 * What the student has earned but not looked at yet, kept per browser.
 *
 * `ids` are achievement ids: each one's tile wears a "new" dot until it is
 * opened. `ping` is the sidebar's dot on Achievements: it comes on when a
 * badge is earned and goes off when the student opens the Achievements page
 * (the tiles keep their dots). Browser storage only, so it never holds
 * anything the server needs; a blocked or full store just forgets.
 */
export interface Unseen {
  ids: string[];
  ping: boolean;
}

const KEY = "ach:unseen";
const EMPTY: Unseen = { ids: [], ping: false };
const listeners = new Set<() => void>();
let cache: Unseen | null = null;

function read(): Unseen {
  if (cache) return cache;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) || "null");
    const p = parsed as Partial<Unseen> | null;
    cache = {
      ids: Array.isArray(p?.ids) ? p!.ids.filter((x): x is string => typeof x === "string") : [],
      ping: p?.ping === true,
    };
  } catch {
    cache = EMPTY;
  }
  return cache;
}

function write(next: Unseen) {
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage blocked or full: the state still holds for this tab.
  }
  listeners.forEach((l) => l());
}

export function addUnseen(ids: string[]) {
  if (!ids.length) return;
  const cur = read();
  write({ ids: [...new Set([...cur.ids, ...ids])], ping: true });
}

export function markSeen(id: string) {
  const cur = read();
  if (cur.ids.includes(id)) write({ ...cur, ids: cur.ids.filter((x) => x !== id) });
}

export function clearPing() {
  const cur = read();
  if (cur.ping) write({ ...cur, ping: false });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    cache = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useUnseen(): Unseen {
  return React.useSyncExternalStore(subscribe, read, () => EMPTY);
}

/** For tests: forget the cached state. */
export function resetUnseenForTests() {
  cache = null;
}
