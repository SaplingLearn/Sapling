/**
 * The client-side read cache: a screen you have visited shows its last data
 * on the first render and refreshes it in the background (stale-while-
 * revalidate), so moving between the sidebar's screens is instant.
 *
 * - Memory only. The responses carry decrypted private data, so nothing here
 *   ever touches localStorage or sessionStorage, and the cache belongs to one
 *   signed-in student: `clearReadCache` runs from `clearUserScopedStorage`
 *   (sign-out, a dead session, account deletion, a sign-in as someone else).
 *   It bumps a generation, so a read that resolves after the clear is dropped.
 * - A key is the GET path the read hits (`/api/graph/<user>?semester=…`), so
 *   the write rules in `readCacheRules.ts` can drop what a write touches by
 *   prefix. Only the list/overview reads a screen passes to `useCachedRead`
 *   are cached; chat transcripts and per-message reads never are.
 * - Every mount (and key change) re-runs the read. One read per key is in
 *   flight at a time: a mount during a hover prefetch joins it, while a
 *   screen's explicit `reload()` supersedes an older read (it may predate the
 *   change the screen is reloading for).
 * - A write drops the keys it touches. A key a mounted screen is showing
 *   keeps its data and refreshes in place instead, so the screen never falls
 *   back to its skeleton under the student's own edit.
 *
 * Kept outside `@/lib/api` on purpose: the screen tests mock that module
 * wholesale, and the cache must stay real under them.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

export type CachedRead<T> = {
  /** The last good answer; `undefined` until the first one arrives. */
  data: T | undefined;
  /** The last refresh's failure (cleared when the next refresh starts). */
  error: unknown;
  /** A read for this key is in flight. */
  refreshing: boolean;
  /** Re-run the read now. It supersedes a read already in flight (which may
   *  predate a write), unless that one is a write's own refresh. */
  reload: () => Promise<void>;
};

type Snapshot = { data: unknown; error: unknown; refreshing: boolean; hasData: boolean };
type Reader = () => Promise<unknown>;
/** A read in flight. `fresh`: started by a write's in-place refresh, so it is
 *  already newer than anything a screen's `reload()` could be asking for. */
type Flight = { version: string; promise: Promise<void>; fresh: boolean };
/** How a read joins one in flight: a mount joins any; a `reload()` joins only
 *  a fresh one (it supersedes an older read, which may predate a write); a
 *  write's refresh starts its own. */
type Mode = "mount" | "reload" | "write";

/** How many keys stay cached; the least recently used one goes first. */
export const READ_CACHE_LIMIT = 50;

const EMPTY: Snapshot = Object.freeze({ data: undefined, error: undefined, refreshing: false, hasData: false });

const snapshots = new Map<string, Snapshot>(); // insertion order = recency
const readers = new Map<string, Reader>(); // the last reader per key, for in-place refreshes
const inflight = new Map<string, Flight>();
const versions = new Map<string, number>(); // bumped when a write drops a key
const listeners = new Map<string, Set<() => void>>();
let generation = 0;

const onServer = () => typeof window === "undefined";
const versionOf = (key: string) => `${generation}:${versions.get(key) ?? 0}`;

function notify(key: string): void {
  for (const listener of [...(listeners.get(key) ?? [])]) listener();
}

function touch(key: string, snap: Snapshot): void {
  snapshots.delete(key);
  snapshots.set(key, snap);
  evict();
  notify(key);
}

/** Drop the least recently used keys past the cap; a key on screen stays. */
function evict(): void {
  if (snapshots.size <= READ_CACHE_LIMIT) return;
  for (const key of snapshots.keys()) {
    if (snapshots.size <= READ_CACHE_LIMIT) return;
    if (listeners.get(key)?.size) continue;
    snapshots.delete(key);
    readers.delete(key);
  }
}

function settle(key: string, version: string, next: Partial<Snapshot>): void {
  if (versionOf(key) !== version) return; // cleared or dropped meanwhile
  touch(key, { ...(snapshots.get(key) ?? EMPTY), ...next, refreshing: false });
}

/** `read()`, with a synchronous throw turned into a rejection. */
function attempt(read: Reader): Promise<unknown> {
  try {
    return read();
  } catch (error) {
    return Promise.reject(error);
  }
}

function joinable(running: Flight | undefined, version: string, mode: Mode): running is Flight {
  if (!running || running.version !== version) return false;
  return mode === "mount" || (mode === "reload" && running.fresh);
}

/** Run `read` for `key`, or join the read in flight when `mode` allows. */
function revalidate(key: string, read: Reader, mode: Mode = "mount"): Promise<void> {
  if (onServer()) return Promise.resolve();
  readers.set(key, read);
  const running = inflight.get(key);
  if (joinable(running, versionOf(key), mode)) return running.promise;
  // A superseded read still lands, but nothing takes its answer.
  if (running) versions.set(key, (versions.get(key) ?? 0) + 1);
  const version = versionOf(key);
  touch(key, { ...(snapshots.get(key) ?? EMPTY), error: undefined, refreshing: true });
  const promise = attempt(read).then(
    (data) => settle(key, version, { data, error: undefined, hasData: true }),
    (error: unknown) => settle(key, version, { error }),
  ).finally(() => {
    if (inflight.get(key)?.promise === promise) inflight.delete(key);
  });
  inflight.set(key, { version, promise, fresh: mode === "write" });
  return promise;
}

function subscribe(key: string, listener: () => void): () => void {
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(key);
  };
}

const snapshotOf = (key: string): Snapshot => snapshots.get(key) ?? EMPTY;

/**
 * Read `key` through the cache: the cached answer is there on the first
 * render, and every mount refreshes it. `key === null` reads nothing (no
 * user yet). `read` is the api function that fetches it (`() => getGraph(u)`).
 * A failed refresh keeps the data and reports the error.
 */
export function useCachedRead<T>(key: string | null, read: () => Promise<T>): CachedRead<T> {
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  });
  const sub = useCallback((listener: () => void) => (key ? subscribe(key, listener) : () => {}), [key]);
  const get = useCallback(() => (key ? snapshotOf(key) : EMPTY), [key]);
  const snap = useSyncExternalStore(sub, get, () => EMPTY);
  const reload = useCallback(
    () => (key ? revalidate(key, () => readRef.current(), "reload") : Promise.resolve()),
    [key],
  );
  useEffect(() => {
    if (key) void revalidate(key, () => readRef.current(), "mount");
  }, [key]);
  return {
    data: snap.hasData ? (snap.data as T) : undefined,
    error: snap.error,
    refreshing: snap.refreshing,
    reload,
  };
}

/** Warm `key` before its screen mounts (a hovered nav link). A key already
 *  cached or in flight is left alone: the screen's mount refreshes it. */
export function prefetchRead<T>(key: string, read: () => Promise<T>): void {
  if (onServer() || snapshots.get(key)?.hasData || inflight.has(key)) return;
  void revalidate(key, read);
}

/** An optimistic edit to a cached answer (a rename, a removed row). An
 *  updater returning `undefined` leaves the key as it was. */
export function setCached<T>(key: string, update: (prev: T | undefined) => T | undefined): void {
  if (onServer()) return;
  const prev = snapshots.get(key);
  const next = update(prev?.hasData ? (prev.data as T) : undefined);
  if (next === undefined) return;
  touch(key, { ...(prev ?? EMPTY), data: next, hasData: true });
}

/** A key matcher: a path prefix, or a pattern for keys a prefix can't name. */
export type KeyMatcher = string | RegExp;

const matches = (key: string, matcher: KeyMatcher) =>
  typeof matcher === "string" ? key.startsWith(matcher) : matcher.test(key);

/**
 * Drop every key a matcher names. A key a mounted screen shows keeps its
 * data and refreshes in place (with its last reader); the rest are dropped,
 * and a read already in flight for any of them is discarded when it lands.
 */
export function invalidateReads(matchers: readonly KeyMatcher[] | "all"): void {
  const keys = new Set([...snapshots.keys(), ...inflight.keys()]);
  for (const key of keys) {
    if (matchers !== "all" && !matchers.some((m) => matches(key, m))) continue;
    versions.set(key, (versions.get(key) ?? 0) + 1);
    inflight.delete(key);
    const reader = readers.get(key);
    if (listeners.get(key)?.size && reader) {
      void revalidate(key, reader, "write");
      continue;
    }
    snapshots.delete(key);
    readers.delete(key);
    notify(key);
  }
}

/** Forget everything: the identity this cache belonged to has ended. */
export function clearReadCache(): void {
  generation += 1;
  snapshots.clear();
  readers.clear();
  inflight.clear();
  versions.clear();
  for (const key of [...listeners.keys()]) notify(key);
}

/** The cached keys, least recently used first (tests). */
export const cachedKeys = (): string[] => [...snapshots.keys()];

/** A cached read: its key (the GET path it hits) and the call that fetches it. */
export type ReadSpec<T> = { key: string; read: () => Promise<T> };

const noRead = () => Promise.resolve(undefined as never);

/** `useCachedRead` over a spec from lib/screenReads.ts; `null` reads nothing. */
export function useRead<T>(spec: ReadSpec<T> | null): CachedRead<T> {
  return useCachedRead<T>(spec?.key ?? null, spec?.read ?? noRead);
}

/** Warm every spec (a hovered nav link). */
export function prefetchReads(specs: ReadonlyArray<ReadSpec<unknown>>): void {
  for (const spec of specs) prefetchRead(spec.key, spec.read);
}

/** The cached answer for `key`, if there is one (after a `reload()` settles). */
export function peekCached<T>(key: string): T | undefined {
  const snap = snapshots.get(key);
  return snap?.hasData ? (snap.data as T) : undefined;
}
