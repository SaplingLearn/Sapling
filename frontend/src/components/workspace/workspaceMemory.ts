/**
 * What this browser remembers of a student's tabs: which documents, in what
 * order, which are side by side, and how far down each was scrolled. Ids and
 * numbers only. Names are
 * read from the Library, so none is left behind on a shared computer.
 */
import { sideOf, pairOf, tabFor, type Pair, type Tab, type Workspace } from "./workspaceModel";

/** One key for each account; cleared at sign-out (lib/userScopedStorage.ts). */
export const TABS_PREFIX = "sapling.library-tabs.v1:";

/** How far down a tab is scrolled, from 0 to 1. */
export type Scrolls = Record<string, number>;

/** `p`: it is beside the next one, with this share of the width. */
interface Stored { d: string; v: "o" | "n"; s?: number; p?: number }

const isStored = (x: unknown): x is Stored =>
  typeof x === "object" && x !== null
  && typeof (x as Stored).d === "string" && ["o", "n"].includes((x as Stored).v);

export function readTabs(userId: string): { tabs: Tab[]; pairs: Pair[]; scrolls: Scrolls } {
  const scrolls: Scrolls = {};
  const pairs: Pair[] = [];
  /** The left half of a pair whose right half comes next. */
  let left: { id: string; share: number } | null = null;
  const tabs: Tab[] = [];
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(TABS_PREFIX + userId) ?? "[]");
    for (const x of Array.isArray(raw) ? raw.filter(isStored) : []) {
      const tab = tabFor(x.d, x.v === "n" ? "notes" : "original");
      if (tabs.some(t => t.id === tab.id)) continue;
      tabs.push(tab);
      if (left) pairs.push({ ids: [left.id, tab.id], share: left.share });
      left = !left && typeof x.p === "number" && x.p > 0 && x.p < 1 ? { id: tab.id, share: x.p } : null;
      if (typeof x.s === "number") scrolls[tab.id] = x.s;
    }
  } catch { /* storage blocked, or not ours: start with no tabs */ }
  return { tabs, pairs, scrolls };
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;

export function writeTabs(userId: string, w: Workspace, scrolls: Scrolls): void {
  // Library tabs hold nothing to bring back: one opens when it is asked for.
  const kept = w.tabs.filter(t => t.view !== "library");
  const stored: Stored[] = kept.map((t, i) => ({
    d: t.docId, v: t.view === "notes" ? "n" : "o",
    ...(sideOf(w, t.id) === "left" && pairOf(w, t.id)!.ids.includes(kept[i + 1]?.id ?? "")
      ? { p: round(pairOf(w, t.id)!.share) } : {}),
    ...(scrolls[t.id] ? { s: round(scrolls[t.id]) } : {}),
  }));
  try {
    if (stored.length) localStorage.setItem(TABS_PREFIX + userId, JSON.stringify(stored));
    else localStorage.removeItem(TABS_PREFIX + userId);
  } catch { /* storage full or blocked: the tabs still work until a reload */ }
}
