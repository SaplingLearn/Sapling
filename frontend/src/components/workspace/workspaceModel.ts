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
 * There are one or two windows, side by side, each with a row of tabs of its own
 * and one of them on its page. A tab is in one window at a time. A window goes
 * when its last tab does.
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

export type Side = "left" | "right";

export interface Window {
  tabs: Tab[];
  /** The one on this window's page. */
  active: string;
}

interface Parts {
  /** From left to right. */
  windows: Window[];
  /** The window being worked in: its place in `windows`. */
  front: number;
  /** How much of the width the left one has, from 0 to 1. */
  share: number;
  /** Tab ids, the last used first, for deciding what stays in the page. */
  recent: string[];
  /** Tabs that were closed, the last one first, and where each stood. */
  closed: { tab: Tab; window: number; at: number }[];
}

export interface Workspace extends Parts {
  /** Every open tab, window after window. */
  tabs: Tab[];
  /** The tab in front: the active one of the window in front. */
  active: string;
}

/** The whole from its parts. Windows with nothing in them go. */
function made(p: Parts): Workspace {
  const windows = p.windows.filter(win => win.tabs.length);
  const front = Math.max(0, windows.indexOf(p.windows[p.front]));
  return {
    windows, front, share: p.share, recent: p.recent, closed: p.closed,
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
  return { tabs: win.tabs.filter(t => !gone(t)), active: next?.id ?? "" };
}

const add = (win: Window, tab: Tab, at: number): Window =>
  ({ tabs: win.tabs.toSpliced(at, 0, tab), active: tab.id });

export const documentsIn = (w: Workspace): Tab[] => w.tabs.filter(t => t.view !== "library");

/** The windows from last time. */
export const start = (windows: Window[], share = 0.5): Workspace =>
  made({ windows, share, front: 0, recent: [], closed: [] });

/** One more Library tab. */
export function newLibrary(w: Workspace): Tab {
  let n = 1;
  while (tabOf(w, libraryTab(n).id)) n += 1;
  return libraryTab(n);
}

/** The Library tab that `/library` means: the one named, the one in front, the
 *  last in this window's row, the last in the other's, or a new one. */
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
  if (!w.windows.length) return made({ ...w, recent, front: 0, windows: [{ tabs: [tab], active: tab.id }] });
  const windows = change(w, into, win => add(
    win, tab, tab.view === "library" ? win.tabs.length : win.tabs.findIndex(t => t.id === win.active) + 1,
  ));
  return made({ ...w, recent, front: into, windows });
}

/** A document opened from the tab in front takes its place if that is a
 *  Library tab. */
export const takesPlace = (w: Workspace): boolean => tabOf(w, w.active)?.view === "library";

/** What is on the other window's page is only gone to: the Library stays. */
export const open = (w: Workspace, tab: Tab): Workspace =>
  takesPlace(w) && !onPage(w, tab.id) ? swap(w, w.active, tab) : visit(w, tab);

/** `ids` closed. The caller also has to move the address. The next tab of the
 *  same window comes to the front, or the other window; one is always left. */
export function close(w: Workspace, ids: string[]): Workspace {
  const gone = (t: Tab) => ids.includes(t.id);
  if (!w.tabs.some(gone)) return w;
  const documents = w.windows.flatMap((win, window) => win.tabs.map((tab, at) => ({ tab, window, at })))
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
  // Its window may be gone: then it goes last in the one there is.
  const into = w.windows[last.window] ? last.window : w.front;
  const at = into === last.window ? last.at : Infinity;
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

/** The same where both windows' tabs are in one row, for want of width. Between
 *  the two, it stays in its own. */
export function moveInOne(w: Workspace, id: string, to: number): Workspace {
  const others = w.tabs.filter(t => t.id !== id);
  const at = Math.max(0, Math.min(others.length, to));
  const beside = [others[at - 1], others[at]].filter(Boolean).map(t => windowOf(w, t.id));
  const own = windowOf(w, id);
  const into = beside.includes(own) || !beside.length ? own : beside[0];
  return move(w, id, others.slice(0, at).filter(t => windowOf(w, t.id) === into).length, into);
}

/** `id` in a window of its own on `side`, where there is one window. The other
 *  keeps the rest, or gets a Library tab, to pick a document in. */
export function split(w: Workspace, id: string, side: Side): Workspace {
  const tab = tabOf(w, id);
  if (!tab || w.windows.length > 1) return w;
  const kept = less(w.windows[0], t => t.id === id);
  // The one used before it, if it was on the page itself.
  const last = w.active === id ? w.recent.find(x => kept.tabs.some(t => t.id === x)) : undefined;
  const library = newLibrary(w);
  const rest = kept.tabs.length ? { ...kept, active: last ?? kept.active } : { tabs: [library], active: library.id };
  const mine = { tabs: [tab], active: id };
  return made({
    ...w, share: 0.5,
    windows: side === "left" ? [mine, rest] : [rest, mine],
    front: side === "left" ? 0 : 1,
    recent: first(id, first(rest.active, w.recent)),
  });
}

/** All in one window again, with the same tab in front. */
export const merge = (w: Workspace): Workspace =>
  made({ ...w, front: 0, windows: [{ tabs: w.tabs, active: w.active }] });

/** `tab` in the place of `id`. If it is open in this row, or on the other
 *  window's page, that one is gone to; from behind the other's page it is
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
    tabs: win.tabs.map(t => (t.id === id ? tab : t)), active: win.active === id ? tab.id : win.active,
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
