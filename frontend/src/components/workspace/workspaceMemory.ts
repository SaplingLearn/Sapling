/**
 * What this browser remembers of a student's tabs: which documents, in what
 * order, and how far down each was scrolled. Ids and numbers only. Names are
 * read from the Library, so none is left behind on a shared computer.
 */
import { tabFor, type Tab } from "./workspaceModel";

/** One key for each account; cleared at sign-out (lib/userScopedStorage.ts). */
export const TABS_PREFIX = "sapling.library-tabs.v1:";

/** How far down a tab is scrolled, from 0 to 1. */
export type Scrolls = Record<string, number>;

interface Stored { d: string; v: "o" | "n"; s?: number }

const isStored = (x: unknown): x is Stored =>
  typeof x === "object" && x !== null
  && typeof (x as Stored).d === "string" && ["o", "n"].includes((x as Stored).v);

export function readTabs(userId: string): { tabs: Tab[]; scrolls: Scrolls } {
  const scrolls: Scrolls = {};
  const tabs: Tab[] = [];
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(TABS_PREFIX + userId) ?? "[]");
    for (const x of Array.isArray(raw) ? raw.filter(isStored) : []) {
      const tab = tabFor(x.d, x.v === "n" ? "notes" : "original");
      if (tabs.some(t => t.id === tab.id)) continue;
      tabs.push(tab);
      if (typeof x.s === "number") scrolls[tab.id] = x.s;
    }
  } catch { /* storage blocked, or not ours: start with no tabs */ }
  return { tabs, scrolls };
}

export function writeTabs(userId: string, tabs: Tab[], scrolls: Scrolls): void {
  // Library tabs hold nothing to bring back: one opens when it is asked for.
  const stored: Stored[] = tabs.filter(t => t.view !== "library").map(t => ({
    d: t.docId, v: t.view === "notes" ? "n" : "o",
    ...(scrolls[t.id] ? { s: Math.round(scrolls[t.id] * 1e5) / 1e5 } : {}),
  }));
  try {
    if (stored.length) localStorage.setItem(TABS_PREFIX + userId, JSON.stringify(stored));
    else localStorage.removeItem(TABS_PREFIX + userId);
  } catch { /* storage full or blocked: the tabs still work until a reload */ }
}
