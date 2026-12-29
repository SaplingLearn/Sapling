/**
 * The Library's tabs as plain data: which are open, in what order, and which
 * is in front. No React and no browser, so every rule here can be read and
 * tested alone.
 *
 * A Library tab is like a browser's new tab: a document picked in it takes its
 * place. Any number can be open, and one is left when everything is closed.
 *
 * The address says which tab is in front, so links and reloads need no rules
 * of their own. Library tabs share one, so Back between them also needs the id
 * kept with each history entry (useWorkspace).
 *
 * There are one to four windows: one or two columns, each with one or two on top
 * of each other. Each has a row of tabs of its own and one of them on its page.
 * A tab is in one window at a time. A window goes when its last tab does.
 */

/** What a tab can show of a document. */
export type View = "original" | "notes";

export interface Tab {
  /** One tab for each view of a document, and `library:1`, `library:2`, … */
  id: string;
  /** Empty for a Library tab. */
  docId: string;
  view: View | "library";
}

const libraryTab = (n: number): Tab => ({ id: `library:${n}`, docId: "", view: "library" });

/** The most tabs that can be opened. */
export const MAX_TABS = 20;

/** How many tabs behind the one in front stay in the page, as they were left. */
const KEPT = 4;
/** How many closed tabs can be opened again. */
const REMEMBERED = 10;
const HALF = 0.5;

/** Where a new window goes, seen from another. */
export type Edge = "left" | "right" | "top" | "bottom";

export interface Window {
  /** Its own for as long as it is there. */
  id: number;
  /** 0 is the left one. */
  col: 0 | 1;
  tabs: Tab[];
  /** The one on this window's page. */
  active: string;
}

interface Parts {
  /** The left column from the top, then the right one. */
  windows: Window[];
  /** The window being worked in: its place in `windows`. */
  front: number;
  /** How much of the width the left column has, from 0 to 1. */
  share: number;
  /** How much of its column's height the upper window has, for each column. */
  rows: readonly [number, number];
  /** Tab ids, the last used first, for deciding what stays in the page. */
  recent: string[];
  /** Tabs that were closed, the last one first, and where each stood: the
   *  window's id, and the place in its row. */
  closed: { tab: Tab; window: number; at: number }[];
}

export interface Workspace extends Parts {
  /** Every open tab, window after window. */
  tabs: Tab[];
  /** The tab in front: the active one of the window in front. */
  active: string;
}

/** The whole from its parts. Windows with nothing in them go, and a right column
 *  with nothing on its left is the only one. */
function made(p: Parts): Workspace {
  const left = p.windows.filter(win => win.tabs.length);
  const front = Math.max(0, left.indexOf(p.windows[p.front]));
  const moved = left.length > 0 && left.every(win => win.col === 1);
  const windows = moved ? left.map(win => ({ ...win, col: 0 as const })) : left;
  return {
    windows, front, share: p.share, rows: moved ? [p.rows[1], HALF] : p.rows, recent: p.recent, closed: p.closed,
    tabs: windows.flatMap(win => win.tabs), active: windows[front]?.active ?? "",
  };
}

export const tabFor = (docId: string, view: View): Tab => ({ id: `${view}:${docId}`, docId, view });

export function hrefOf(tab: Tab): string {
  if (tab.view === "library") return "/library";
  const base = `/library/${encodeURIComponent(tab.docId)}`;
  return tab.view === "notes" ? `${base}/notes` : base;
}

/** The tab an address names. */
export function tabAt(pathname: string): Tab {
  const [, , docId, rest] = pathname.split("/");
  if (!docId) return libraryTab(1);
  let id = docId;
  try { id = decodeURIComponent(docId); } catch { /* a stray % in a typed address */ }
  return tabFor(id, rest === "notes" ? "notes" : "original");
}

export const tabOf = (w: Workspace, id: string): Tab | null => w.tabs.find(t => t.id === id) ?? null;

/** Which window `id` is in; -1 for none. */
export const windowOf = (w: Workspace, id: string): number =>
  w.windows.findIndex(win => win.tabs.some(t => t.id === id));

/** Whether `id` is on its window's page. */
export const onPage = (w: Workspace, id: string): boolean => w.windows.some(win => win.active === id);

const first = (id: string, ids: string[]) => [id, ...ids.filter(x => x !== id)];

/** The windows with the one at `at` changed. */
const change = (w: Workspace, at: number, to: (win: Window) => Window): Window[] =>
  w.windows.map((win, i) => (i === at ? to(win) : win));

/** `win` without some tabs. What was next to the one on its page takes over. */
function less(win: Window, gone: (t: Tab) => boolean): Window {
  const at = win.tabs.findIndex(t => t.id === win.active);
  const next = [win.tabs[at], ...win.tabs.slice(at + 1), ...win.tabs.slice(0, at).reverse()].find(t => !gone(t));
  return { ...win, tabs: win.tabs.filter(t => !gone(t)), active: next?.id ?? "" };
}

const add = (win: Window, tab: Tab, at: number): Window =>
  ({ ...win, tabs: win.tabs.toSpliced(at, 0, tab), active: tab.id });

export const documentsIn = (w: Workspace): Tab[] => w.tabs.filter(t => t.view !== "library");

/** The windows from last time. */
export const start = (windows: Window[], share = HALF, rows: Workspace["rows"] = [HALF, HALF]): Workspace =>
  made({ windows, share, rows, front: 0, recent: [], closed: [] });

/** An id no window has, or had when a tab in it was closed. */
const newId = (w: Workspace) => 1 + Math.max(0, ...w.windows.map(win => win.id), ...w.closed.map(c => c.window));

/** One more Library tab. */
export function newLibrary(w: Workspace): Tab {
  let n = 1;
  while (tabOf(w, libraryTab(n).id)) n += 1;
  return libraryTab(n);
}

/** The Library tab that `/library` means: the one named, the one in front, the
 *  last in this window's row, the last in another's, or a new one. */
export function libraryIn(w: Workspace, id?: string): Tab {
  const isLibrary = (t: Tab) => t.view === "library";
  return w.tabs.find(t => t.id === id && isLibrary(t)) ?? w.tabs.find(t => t.id === w.active && isLibrary(t))
    ?? w.windows[w.front]?.tabs.findLast(isLibrary) ?? w.tabs.findLast(isLibrary) ?? newLibrary(w);
}

/** Bring `tab` to the front, in the window it is in. A new one goes in window
 *  `into`, after the tab on its page; a Library tab goes last, beside the plus. */
export function visit(w: Workspace, tab: Tab, into = w.front): Workspace {
  const recent = first(tab.id, w.recent);
  const at = windowOf(w, tab.id);
  if (at >= 0) return made({ ...w, recent, front: at, windows: change(w, at, win => ({ ...win, active: tab.id })) });
  if (!w.windows.length) return made({ ...w, recent, front: 0, windows: [{ id: newId(w), col: 0, tabs: [tab], active: tab.id }] });
  const windows = change(w, into, win => add(
    win, tab, tab.view === "library" ? win.tabs.length : win.tabs.findIndex(t => t.id === win.active) + 1,
  ));
  return made({ ...w, recent, front: into, windows });
}

/** A document opened from the tab in front takes its place if that is a
 *  Library tab. */
export const takesPlace = (w: Workspace): boolean => tabOf(w, w.active)?.view === "library";

/** What is on another window's page is only gone to: the Library stays. */
export const open = (w: Workspace, tab: Tab): Workspace =>
  takesPlace(w) && !onPage(w, tab.id) ? swap(w, w.active, tab) : visit(w, tab);

/** `ids` closed. The caller also has to move the address. The next tab of the
 *  same window comes to the front, or another window; one is always left. */
export function close(w: Workspace, ids: string[]): Workspace {
  const gone = (t: Tab) => ids.includes(t.id);
  if (!w.tabs.some(gone)) return w;
  const documents = w.windows.flatMap(win => win.tabs.map((tab, at) => ({ tab, window: win.id, at })))
    .filter(c => gone(c.tab) && c.tab.view !== "library").reverse();
  const left = made({
    ...w,
    windows: w.windows.map(win => less(win, gone)),
    recent: w.recent.filter(id => !ids.includes(id)),
    closed: [...documents, ...w.closed].slice(0, REMEMBERED),
  });
  return left.active ? left : visit(left, newLibrary(left));
}

/** The last closed tab back where it stood, unless it is open already. */
export function reopen(w: Workspace): { next: Workspace; tab: Tab | null } {
  const closed = w.closed.filter(c => !tabOf(w, c.tab.id));
  const [last, ...rest] = closed;
  if (!last) return { next: { ...w, closed }, tab: null };
  // Its window may be gone: then it goes last in the one in front.
  const own = w.windows.findIndex(win => win.id === last.window);
  const into = own < 0 ? w.front : own;
  const at = own < 0 ? Infinity : last.at;
  const windows = change(w, into, win => ({ ...win, tabs: win.tabs.toSpliced(at, 0, last.tab) }));
  return { next: made({ ...w, windows, closed: rest }), tab: last.tab };
}

/** `id` moved to position `to` in the row of window `into`. In another window it
 *  comes to the front there. */
export function move(w: Workspace, id: string, to: number, into = windowOf(w, id)): Workspace {
  const from = windowOf(w, id);
  const tab = tabOf(w, id);
  if (!tab || !w.windows[into]) return w;
  if (from === into) {
    const { tabs } = w.windows[from];
    const was = tabs.indexOf(tab);
    const at = Math.max(0, Math.min(tabs.length - 1, to));
    if (was === at) return w;
    return made({ ...w, windows: change(w, from, win => ({ ...win, tabs: tabs.toSpliced(was, 1).toSpliced(at, 0, tab) })) });
  }
  const windows = w.windows.map((win, i) =>
    (i === from ? less(win, t => t.id === id) : i === into ? add(win, tab, Math.max(0, to)) : win));
  return made({ ...w, windows, front: into, recent: first(id, w.recent) });
}

/** The same where all windows' tabs are in one row, for want of room. Between
 *  two windows, it stays in its own. */
export function moveInOne(w: Workspace, id: string, to: number): Workspace {
  const others = w.tabs.filter(t => t.id !== id);
  const at = Math.max(0, Math.min(others.length, to));
  const beside = [others[at - 1], others[at]].filter(Boolean).map(t => windowOf(w, t.id));
  const own = windowOf(w, id);
  const into = beside.includes(own) || !beside.length ? own : beside[0];
  return move(w, id, others.slice(0, at).filter(t => windowOf(w, t.id) === into).length, into);
}

/** `id` in a window of its own at an edge of window `onto`: left and right are
 *  new columns, top and bottom are in that window's. The same workspace where
 *  there are two of those already. A window left with no tab goes, but if it is
 *  the one split it gets a Library tab, to pick a document in. */
export function split(w: Workspace, id: string, edge: Edge, onto = windowOf(w, id)): Workspace {
  const tab = tabOf(w, id);
  const from = windowOf(w, id);
  if (!tab || !w.windows[onto]) return w;
  let kept = less(w.windows[from], t => t.id === id);
  // The one used before it, if it was on the page itself.
  const last = w.windows[from].active === id ? w.recent.find(x => kept.tabs.some(t => t.id === x)) : undefined;
  if (last) kept = { ...kept, active: last };
  if (!kept.tabs.length && from === onto) {
    const library = newLibrary(w);
    kept = { ...kept, tabs: [library], active: library.id };
  }
  const others = change(w, from, () => kept).filter(win => win.tabs.length);
  const by = from === onto ? kept : w.windows[onto];
  const across = edge === "left" || edge === "right";
  if (across ? new Set(others.map(win => win.col)).size > 1 : others.filter(win => win.col === by.col).length > 1) return w;

  const before = edge === "left" || edge === "top";
  const mine: Window = { id: newId(w), col: across ? (before ? 0 : 1) : by.col, tabs: [tab], active: id };
  const recent = first(id, first(by.active, w.recent));
  if (across) {
    const rest = others.map(win => ({ ...win, col: before ? 1 as const : 0 as const }));
    const windows = before ? [mine, ...rest] : [...rest, mine];
    const height = w.rows[by.col];
    return made({
      ...w, windows, recent, front: windows.indexOf(mine), share: HALF, rows: before ? [HALF, height] : [height, HALF],
    });
  }
  const windows = others.toSpliced(others.indexOf(by) + (before ? 0 : 1), 0, mine);
  const rows = by.col ? [w.rows[0], HALF] as const : [HALF, w.rows[1]] as const;
  return made({ ...w, windows, recent, front: windows.indexOf(mine), rows });
}

/** All in one window again, with the same tab in front. */
export const merge = (w: Workspace): Workspace =>
  made({ ...w, front: 0, windows: [{ ...w.windows[w.front], col: 0, tabs: w.tabs }] });

/** `tab` in the place of `id`. If it is open in this row, or on another
 *  window's page, that one is gone to; from behind another's page it is
 *  brought here. */
export function swap(w: Workspace, id: string, tab: Tab): Workspace {
  const here = windowOf(w, id);
  if (here < 0) return w;
  const there = windowOf(w, tab.id);
  const recent = first(tab.id, w.recent.filter(x => x !== id));
  const front = w.active === id;
  if (there === here || (there >= 0 && onPage(w, tab.id))) {
    const next = made({ ...w, recent, windows: change(w, here, win => less(win, t => t.id === id)) });
    return front ? visit(next, tab) : next;
  }
  const windows = w.windows.map((win, i) => (i === here ? {
    ...win, tabs: win.tabs.map(t => (t.id === id ? tab : t)), active: win.active === id ? tab.id : win.active,
  } : less(win, t => t.id === tab.id)));
  return made({ ...w, recent, windows });
}

/** Drop the tabs of documents that are gone. They cannot be opened again. */
export function without(w: Workspace, docIds: string[]): Workspace {
  const ids = w.tabs.filter(t => docIds.includes(t.docId)).map(t => t.id);
  const next = close(w, ids);
  return { ...next, closed: next.closed.filter(c => !docIds.includes(c.tab.docId)) };
}

/**
 * The tabs that stay in the page: the one on each window's page, the last few
 * used, and any that must not be cut off (`busy`: Clov is writing, or an edit is
 * not saved yet). In a fixed order: moving one in the page would lose its place.
 */
export function mounted(w: Workspace, busy: (id: string) => boolean): Tab[] {
  const keep = new Set(w.recent.filter(id => !onPage(w, id)).slice(0, KEPT));
  return w.tabs
    .filter(t => onPage(w, t.id) || keep.has(t.id) || busy(t.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}
