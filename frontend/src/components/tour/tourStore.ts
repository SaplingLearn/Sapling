/**
 * What this device remembers about the guided tours (flag `guided_onboarding`),
 * per student: whether the dashboard's first pointer has shown, and the tour a
 * Getting started step queued for the page it opens.
 *
 * A queued tour waits in localStorage rather than in memory or the URL, so it
 * survives the navigation that carries the student to its page, and expires
 * (PENDING_TTL_MS) so a step clicked and abandoned doesn't start a tour on a
 * visit much later. The key is cleared at sign-out with the student's other
 * keys (lib/userScopedStorage.ts).
 */
import { useMemo, useSyncExternalStore } from "react";

/**
 * The dashboard's two: `start`, the one pointer at the Getting started card's
 * next step, which runs by itself once, and `welcome`, the whole
 * walk-through, which only "Show me around" starts. Then one tour per Getting
 * started step that opens a page.
 */
export type TourId = "start" | "welcome" | "file" | "tutor" | "study" | "deadlines";

export const TOUR_IDS: readonly TourId[] = ["start", "welcome", "file", "tutor", "study", "deadlines"];

export interface TourMemory {
  /** The dashboard's pointer (or its welcome) has shown on this device: the
   *  pointer never runs by itself again. */
  welcomeSeen: boolean;
  /** The tour to run on its page, when it was asked for (ms since epoch),
   *  and the browser tab that asked: another tab already on that page must
   *  not take it. */
  pending: { id: TourId; at: number; tab?: string } | null;
}

export const TOUR_KEY_PREFIX = "sapling.tour.v1:";

/** Long enough for a slow page to open, short enough that a later visit isn't ambushed. */
export const PENDING_TTL_MS = 10 * 60 * 1000;

const EMPTY: TourMemory = { welcomeSeen: false, pending: null };

export function tourKey(userId: string): string {
  return `${TOUR_KEY_PREFIX}${userId}`;
}

function isTourId(value: unknown): value is TourId {
  return typeof value === "string" && (TOUR_IDS as readonly string[]).includes(value);
}

/** Anything unreadable is a device that remembers nothing. */
export function parseTourMemory(raw: string | null): TourMemory {
  if (!raw) return EMPTY;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return EMPTY;
    const v = value as Record<string, unknown>;
    const p = v.pending as Record<string, unknown> | null | undefined;
    const pending = p && isTourId(p.id) && typeof p.at === "number"
      ? { id: p.id, at: p.at, ...(typeof p.tab === "string" ? { tab: p.tab } : {}) }
      : null;
    return { welcomeSeen: v.welcomeSeen === true, pending };
  } catch {
    return EMPTY;
  }
}

/** The queued tour, if it is still fresh at `now`. */
export function freshPending(memory: TourMemory, now: number): TourId | null {
  const p = memory.pending;
  return p && now - p.at >= 0 && now - p.at <= PENDING_TTL_MS ? p.id : null;
}

const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readRaw(userId: string): string | null {
  try {
    return window.localStorage.getItem(tourKey(userId));
  } catch {
    return null;
  }
}

function write(userId: string, update: (m: TourMemory) => TourMemory) {
  const next = update(parseTourMemory(readRaw(userId)));
  try {
    window.localStorage.setItem(tourKey(userId), JSON.stringify(next));
  } catch {
    // Storage full or blocked: no tour is queued, and the page opens as usual.
  }
  notify();
}

let thisTab: string | null = null;

/**
 * This browser tab's id: kept in sessionStorage, which is the tab's own and
 * outlives a reload, so a tour queued just before one still runs after it.
 */
export function tabId(): string {
  if (thisTab) return thisTab;
  const KEY = "sapling.tab";
  try {
    thisTab = window.sessionStorage.getItem(KEY);
    if (!thisTab) {
      thisTab = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(KEY, thisTab);
    }
  } catch {
    thisTab ??= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return thisTab;
}

/** A queued tour is this tab's to run: queued here, or before tabs were told apart. */
export function queuedHere(pending: TourMemory["pending"]): boolean {
  return !!pending && (!pending.tab || pending.tab === tabId());
}

/** Queue a page's tour: the page runs it when the student lands there, in this tab. */
export function queueTour(userId: string, id: TourId, now = Date.now()) {
  write(userId, m => ({ ...m, pending: { id, at: now, tab: tabId() } }));
}

/** The dashboard's pointer is queued once per device, and never over a tour already waiting. */
export function queueWelcome(userId: string, now = Date.now()) {
  const m = parseTourMemory(readRaw(userId));
  if (m.welcomeSeen || freshPending(m, now)) return;
  queueTour(userId, "start", now);
}

export function clearPending(userId: string) {
  write(userId, m => ({ ...m, pending: null }));
}

export function markWelcomeSeen(userId: string) {
  write(userId, m => ({ ...m, welcomeSeen: true }));
}

/** Nothing remembered: the pointer runs again (Settings' "Show again"). */
export function forgetTours(userId: string) {
  write(userId, () => EMPTY);
}

/** The student's memory, re-read when this tab or another one writes it. */
export function useTourMemory(userId: string | null | undefined): TourMemory | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => (userId ? readRaw(userId) : null),
    () => null,
  );
  return useMemo(() => (userId ? parseTourMemory(raw) : null), [userId, raw]);
}
