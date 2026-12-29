/**
 * What this browser remembers of a student's tabs: which documents, in which
 * window, in what order, and how far down each was scrolled. Ids and numbers
 * only. Names are read from the Library, so none is left behind on a shared
 * computer.
 */
import { onPage, tabFor, windowOf, type Tab, type Window, type Workspace } from "./workspaceModel";

/** One key for each account; cleared at sign-out (lib/userScopedStorage.ts). */
export const TABS_PREFIX = "sapling.library-tabs.v1:";

/** How far down a tab is scrolled, from 0 to 1. */
export type Scrolls = Record<string, number>;

interface Stored {
  /** The document's id, or a Library tab's own. */
  d: string;
  v: "o" | "n" | "l";
  s?: number;
  /** In the right-hand window; and on the page of its window. */
  w?: 1;
  a?: 1;
  /** On the first of the right-hand window: the left one's share of the width. */
  p?: number;
}

const isStored = (x: unknown): x is Stored =>
  typeof x === "object" && x !== null
  && typeof (x as Stored).d === "string" && ["o", "n", "l"].includes((x as Stored).v)
  && ((x as Stored).v !== "l" || /^library:\d+$/.test((x as Stored).d));

const tabIn = (x: Stored): Tab =>
  (x.v === "l" ? { id: x.d, docId: "", view: "library" } : tabFor(x.d, x.v === "n" ? "notes" : "original"));

export function readTabs(userId: string): { windows: Window[]; share: number; scrolls: Scrolls } {
  const scrolls: Scrolls = {};
  const windows: Window[] = [{ tabs: [], active: "" }, { tabs: [], active: "" }];
  let share = 0.5;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(TABS_PREFIX + userId) ?? "[]");
    for (const x of Array.isArray(raw) ? raw.filter(isStored) : []) {
      const tab = tabIn(x);
      if (windows.some(win => win.tabs.some(t => t.id === tab.id))) continue;
      const win = windows[x.w === 1 ? 1 : 0];
      win.tabs.push(tab);
      if (x.a === 1 || !win.active) win.active = tab.id;
      if (typeof x.s === "number") scrolls[tab.id] = x.s;
      if (x.w === 1 && typeof x.p === "number" && x.p > 0 && x.p < 1) share = x.p;
    }
  } catch { /* storage blocked, or not ours: start with no tabs */ }
  return { windows: windows.filter(win => win.tabs.length), share, scrolls };
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;

export function writeTabs(userId: string, w: Workspace, scrolls: Scrolls): void {
  const two = w.windows.length > 1;
  // A Library tab holds nothing to bring back: one opens when it is asked for.
  // On the page of one of two windows it is what keeps that window.
  const kept = w.tabs.filter(t => t.view !== "library" || (two && onPage(w, t.id)));
  const right = two ? kept.find(t => windowOf(w, t.id) === 1) : undefined;
  const stored: Stored[] = kept.map(t => ({
    d: t.docId || t.id, v: t.view === "notes" ? "n" : t.view === "original" ? "o" : "l",
    ...(scrolls[t.id] ? { s: round(scrolls[t.id]) } : {}),
    ...(two && windowOf(w, t.id) === 1 ? { w: 1 } : {}),
    ...(two && onPage(w, t.id) ? { a: 1 } : {}),
    ...(t === right ? { p: round(w.share) } : {}),
  }));
  try {
    if (stored.length) localStorage.setItem(TABS_PREFIX + userId, JSON.stringify(stored));
    else localStorage.removeItem(TABS_PREFIX + userId);
  } catch { /* storage full or blocked: the tabs still work until a reload */ }
}
