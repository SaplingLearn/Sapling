/**
 * What this browser remembers of a student's tabs: which documents, in which
 * window, in what order, and how far down each was scrolled. Ids and numbers
 * only. Names are read from the Library, so none is left behind on a shared
 * computer.
 */
import { tabFor, type Tab, type Window, type Workspace } from "./workspaceModel";

/** One key for each account; cleared at sign-out (lib/userScopedStorage.ts). */
export const TABS_PREFIX = "sapling.library-tabs.v1:";

/** How far down a tab is scrolled, from 0 to 1. */
export type Scrolls = Record<string, number>;

interface Stored {
  /** The document's id, or a Library tab's own. */
  d: string;
  v: "o" | "n" | "l";
  s?: number;
  /** Its window: 0 and 1 in the left column, 2 and 3 in the right one. */
  w?: number;
  /** On that window's page. */
  a?: 1;
}
/** With more than one window, also the shares of the width and the heights. */
interface Kept { t: Stored[]; x?: number; y?: [number, number] }

const isStored = (x: unknown): x is Stored =>
  typeof x === "object" && x !== null
  && typeof (x as Stored).d === "string" && ["o", "n", "l"].includes((x as Stored).v)
  && ((x as Stored).v !== "l" || /^library:\d+$/.test((x as Stored).d));

const tabIn = (x: Stored): Tab =>
  (x.v === "l" ? { id: x.d, docId: "", view: "library" } : tabFor(x.d, x.v === "n" ? "notes" : "original"));

const share = (x: unknown) => (typeof x === "number" && x > 0 && x < 1 ? x : 0.5);

export interface Remembered extends Pick<Workspace, "windows" | "share" | "rows"> { scrolls: Scrolls }

export function readTabs(userId: string): Remembered {
  const scrolls: Scrolls = {};
  const windows: Window[] = [0, 0, 1, 1].map((col, i) => ({ id: i + 1, col: col as 0 | 1, tabs: [], active: "" }));
  let raw: Partial<Kept> = {};
  try {
    const read: unknown = JSON.parse(localStorage.getItem(TABS_PREFIX + userId) ?? "{}");
    raw = (Array.isArray(read) ? { t: read } : read) as Partial<Kept> ?? {};
  } catch { /* storage blocked, or not ours: start with no tabs */ }
  for (const x of Array.isArray(raw.t) ? raw.t.filter(isStored) : []) {
    const tab = tabIn(x);
    if (windows.some(win => win.tabs.some(t => t.id === tab.id))) continue;
    const win = windows[x.w ?? 0] ?? windows[0];
    win.tabs.push(tab);
    if (x.a === 1 || !win.active) win.active = tab.id;
    if (typeof x.s === "number") scrolls[tab.id] = x.s;
  }
  return {
    windows: windows.filter(win => win.tabs.length),
    share: share(raw.x), rows: [share(raw.y?.[0]), share(raw.y?.[1])], scrolls,
  };
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;

export function writeTabs(userId: string, w: Workspace, scrolls: Scrolls): void {
  const many = w.windows.length > 1;
  const stored = w.windows.flatMap((win, i) => {
    const place = win.col * 2 + (w.windows[i - 1]?.col === win.col ? 1 : 0);
    // A Library tab holds nothing to bring back: one opens when it is asked for.
    // On the page of one of several windows it is what keeps that window.
    return win.tabs.filter(t => t.view !== "library" || (many && t.id === win.active)).map((t): Stored => ({
      d: t.docId || t.id, v: t.view === "notes" ? "n" : t.view === "original" ? "o" : "l",
      ...(scrolls[t.id] ? { s: round(scrolls[t.id]) } : {}),
      ...(place ? { w: place } : {}),
      ...(many && t.id === win.active ? { a: 1 } : {}),
    }));
  });
  const kept: Kept = { t: stored, ...(many ? { x: round(w.share), y: [round(w.rows[0]), round(w.rows[1])] } : {}) };
  try {
    if (stored.length) localStorage.setItem(TABS_PREFIX + userId, JSON.stringify(kept));
    else localStorage.removeItem(TABS_PREFIX + userId);
  } catch { /* storage full or blocked: the tabs still work until a reload */ }
}
