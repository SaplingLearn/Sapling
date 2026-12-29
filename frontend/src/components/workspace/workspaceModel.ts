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

export interface Workspace {
  tabs: Tab[];
  /** The tab in front: the id of one of `tabs`. */
  active: string;
  /** Tab ids, the last used first, for deciding what stays in the page. */
  recent: string[];
  /** Tabs that were closed, the last one first, and where each stood. */
  closed: { tab: Tab; at: number }[];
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

const first = (id: string, ids: string[]) => [id, ...ids.filter(x => x !== id)];

export const documentsIn = (w: Workspace): Tab[] => w.tabs.filter(t => t.view !== "library");

export const start = (tabs: Tab[], at: Tab): Workspace =>
  visit({ tabs, active: "", recent: [], closed: [] }, at);

/** One more Library tab. */
export function newLibrary(w: Workspace): Tab {
  let n = 1;
  while (tabOf(w, libraryTab(n).id)) n += 1;
  return libraryTab(n);
}

/** The Library tab that `/library` means: the one named, the one in front, the
 *  last in the row, or a new one. */
export function libraryIn(w: Workspace, id?: string): Tab {
  const all = w.tabs.filter(t => t.view === "library");
  return all.find(t => t.id === id) ?? all.find(t => t.id === w.active) ?? all.at(-1) ?? newLibrary(w);
}

/** Bring `tab` to the front. A new one goes after the tab it was opened from;
 *  a Library tab goes last, beside the plus. */
export function visit(w: Workspace, tab: Tab): Workspace {
  const next = { ...w, active: tab.id, recent: first(tab.id, w.recent) };
  if (tabOf(w, tab.id)) return next;
  const from = tab.view === "library" ? -1 : w.tabs.findIndex(t => t.id === w.active);
  const at = from < 0 ? w.tabs.length : from + 1;
  return { ...next, tabs: [...w.tabs.slice(0, at), tab, ...w.tabs.slice(at)] };
}

/** A document opened from the tab in front takes its place if that is a
 *  Library tab. */
export const takesPlace = (w: Workspace): boolean => tabOf(w, w.active)?.view === "library";

export const open = (w: Workspace, tab: Tab): Workspace =>
  takesPlace(w) ? swap(w, w.active, tab) : visit(w, tab);

/** What comes to the front when `ids` close: the nearest tab that stays. */
export function afterClose(w: Workspace, ids: string[]): Tab | null {
  const stays = (t: Tab) => !ids.includes(t.id);
  const at = w.tabs.findIndex(t => t.id === w.active);
  if (at < 0) return null;
  if (stays(w.tabs[at])) return w.tabs[at];
  return w.tabs.slice(at + 1).find(stays) ?? w.tabs.slice(0, at).findLast(stays) ?? null;
}

/** `ids` closed. The caller also has to move the address (`afterClose`). */
export function close(w: Workspace, ids: string[]): Workspace {
  const gone = w.tabs.flatMap((tab, at) => (ids.includes(tab.id) ? [{ tab, at }] : []));
  if (!gone.length) return w;
  const documents = gone.filter(g => g.tab.view !== "library").reverse();
  const left = {
    tabs: w.tabs.filter(t => !ids.includes(t.id)),
    active: afterClose(w, ids)?.id ?? "",
    recent: w.recent.filter(id => !ids.includes(id)),
    closed: [...documents, ...w.closed].slice(0, REMEMBERED),
  };
  return left.active ? left : visit(left, newLibrary(left));
}

/** The last closed tab back where it stood, unless it is open already. */
export function reopen(w: Workspace): { next: Workspace; tab: Tab | null } {
  const closed = w.closed.filter(c => !tabOf(w, c.tab.id));
  const [last, ...rest] = closed;
  if (!last) return { next: { ...w, closed }, tab: null };
  const tabs = w.tabs.toSpliced(last.at, 0, last.tab);
  return { next: { ...w, tabs, closed: rest }, tab: last.tab };
}

/** `id` moved to position `to` in the row. */
export function move(w: Workspace, id: string, to: number): Workspace {
  const from = w.tabs.findIndex(t => t.id === id);
  const at = Math.max(0, Math.min(w.tabs.length - 1, to));
  if (from < 0 || from === at) return w;
  return { ...w, tabs: w.tabs.toSpliced(from, 1).toSpliced(at, 0, w.tabs[from]) };
}

/** `tab` in the place of `id`, or where it is already open. */
export function swap(w: Workspace, id: string, tab: Tab): Workspace {
  const tabs = tabOf(w, tab.id)
    ? w.tabs.filter(t => t.id !== id)
    : w.tabs.map(t => (t.id === id ? tab : t));
  return {
    ...w, tabs,
    active: w.active === id ? tab.id : w.active,
    recent: first(tab.id, w.recent.filter(x => x !== id)),
  };
}

/** Drop the tabs of documents that are gone. They cannot be opened again. */
export function without(w: Workspace, docIds: string[]): Workspace {
  const ids = w.tabs.filter(t => docIds.includes(t.docId)).map(t => t.id);
  const next = close(w, ids);
  return { ...next, closed: next.closed.filter(c => !docIds.includes(c.tab.docId)) };
}

/**
 * The tabs that stay in the page: the one in front, the last few used, and
 * any that must not be cut off (`busy`: Clov is writing, or an edit is not
 * saved yet). In a fixed order: moving one in the page would lose its place.
 */
export function mounted(w: Workspace, busy: (id: string) => boolean): Tab[] {
  const keep = new Set(w.recent.filter(id => id !== w.active).slice(0, KEPT));
  return w.tabs
    .filter(t => t.id === w.active || keep.has(t.id) || busy(t.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}
