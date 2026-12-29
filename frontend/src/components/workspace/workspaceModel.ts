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
 * Two tabs can be shown side by side (a `Pair`). They are neighbours in the
 * row, and the row's order says which is on the left. So moving one past the
 * other changes sides, and moving it away takes it out of the pair.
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

export interface Pair {
  /** The two tabs' ids, in no order: the row has it. */
  ids: readonly [string, string];
  /** How much of the width the left one has, from 0 to 1. */
  share: number;
}

export interface Workspace {
  tabs: Tab[];
  /** Tabs shown side by side. A tab is in one pair at most. */
  pairs: Pair[];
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

export const start = (tabs: Tab[], at: Tab, pairs: Pair[] = []): Workspace =>
  visit(tidy({ tabs, pairs, active: "", recent: [], closed: [] }), at);

export const pairOf = (w: Workspace, id: string): Pair | null =>
  w.pairs.find(p => p.ids.includes(id)) ?? null;

/** The tab shown beside `id`. */
export function partnerOf(w: Workspace, id: string): Tab | null {
  const other = pairOf(w, id)?.ids.find(x => x !== id);
  return other ? tabOf(w, other) : null;
}

/** Which side of its pair `id` is on. */
export function sideOf(w: Workspace, id: string): Side | null {
  const other = partnerOf(w, id);
  if (!other) return null;
  return w.tabs.findIndex(t => t.id === id) < w.tabs.indexOf(other) ? "left" : "right";
}

/** Only pairs whose two tabs are still open and still neighbours. */
function tidy(w: Workspace): Workspace {
  const pairs = w.pairs.filter(({ ids: [a, b] }) => {
    const [i, j] = [a, b].map(id => w.tabs.findIndex(t => t.id === id));
    return i >= 0 && j >= 0 && Math.abs(i - j) === 1;
  });
  return pairs.length === w.pairs.length ? w : { ...w, pairs };
}

/** Whether a tab put at `at` would come between the two of a pair. */
const splits = (w: Workspace, tabs: Tab[], at: number): boolean =>
  at > 0 && at < tabs.length && !!pairOf(w, tabs[at].id)?.ids.includes(tabs[at - 1].id);

/** The first place from `at` on that is not between the two of a pair. */
const clear = (w: Workspace, at: number): number => (splits(w, w.tabs, at) ? at + 1 : at);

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
  const at = from < 0 ? w.tabs.length : clear(w, from + 1);
  return { ...next, tabs: [...w.tabs.slice(0, at), tab, ...w.tabs.slice(at)] };
}

/** A document opened from the tab in front takes its place if that is a
 *  Library tab. */
export const takesPlace = (w: Workspace): boolean => tabOf(w, w.active)?.view === "library";

/** What is already beside the Library is only gone to: the Library stays. */
export const open = (w: Workspace, tab: Tab): Workspace =>
  takesPlace(w) && partnerOf(w, w.active)?.id !== tab.id ? swap(w, w.active, tab) : visit(w, tab);

/** What comes to the front when `ids` close: the tab beside it, or the nearest
 *  that stays. */
export function afterClose(w: Workspace, ids: string[]): Tab | null {
  const stays = (t: Tab) => !ids.includes(t.id);
  const at = w.tabs.findIndex(t => t.id === w.active);
  if (at < 0) return null;
  if (stays(w.tabs[at])) return w.tabs[at];
  const beside = partnerOf(w, w.active);
  if (beside && stays(beside)) return beside;
  return w.tabs.slice(at + 1).find(stays) ?? w.tabs.slice(0, at).findLast(stays) ?? null;
}

/** `ids` closed. The caller also has to move the address (`afterClose`). */
export function close(w: Workspace, ids: string[]): Workspace {
  const gone = w.tabs.flatMap((tab, at) => (ids.includes(tab.id) ? [{ tab, at }] : []));
  if (!gone.length) return w;
  const documents = gone.filter(g => g.tab.view !== "library").reverse();
  const left = tidy({
    pairs: w.pairs,
    tabs: w.tabs.filter(t => !ids.includes(t.id)),
    active: afterClose(w, ids)?.id ?? "",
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
  const tabs = w.tabs.toSpliced(clear(w, last.at), 0, last.tab);
  return { next: { ...w, tabs, closed: rest }, tab: last.tab };
}

/** `id` moved to position `to` in the row, or past a pair it would part. */
export function move(w: Workspace, id: string, to: number): Workspace {
  const from = w.tabs.findIndex(t => t.id === id);
  const at = Math.max(0, Math.min(w.tabs.length - 1, to));
  if (from < 0 || from === at) return w;
  const rest = w.tabs.toSpliced(from, 1);
  const place = !splits(w, rest, at) ? at : at > from ? at + 1 : at - 1;
  return tidy({ ...w, tabs: rest.toSpliced(place, 0, w.tabs[from]) });
}

/** What `id` would be beside if it were put on `side`: the other half of the
 *  pair in front, the tab in front, or (for that one itself) the last used. */
function companion(w: Workspace, id: string, side: Side): Tab | null {
  const beside = partnerOf(w, w.active);
  if (id === w.active) {
    return beside ?? w.recent.map(x => tabOf(w, x)).find(t => t && t.id !== id)
      ?? w.tabs.find(t => t.id !== id) ?? null;
  }
  // Onto a pair: it takes the place of the tab on that side.
  return beside && beside.id !== id && sideOf(w, w.active) === side ? beside : tabOf(w, w.active);
}

/** `id` on `side` of the page, with what is in front on the other. A tab alone
 *  gets a Library tab beside it, to pick the other document in. */
export function putBeside(w: Workspace, id: string, side: Side): Workspace {
  const tab = tabOf(w, id);
  if (!tab) return w;
  const other = companion(w, id, side) ?? newLibrary(w);
  const share = pairOf(w, w.active)?.share ?? 0.5;
  const rest = w.tabs.filter(t => t.id !== id);
  if (!rest.includes(other)) rest.push(other);
  const at = rest.indexOf(other) + (side === "left" ? 0 : 1);
  return tidy({
    ...w,
    tabs: rest.toSpliced(at, 0, tab),
    pairs: [
      ...w.pairs.filter(p => !p.ids.includes(id) && !p.ids.includes(other.id)),
      { ids: [id, other.id], share },
    ],
    active: id,
    recent: first(id, first(other.id, w.recent)),
  });
}

/** `id` and the tab beside it, each on its own again. */
export const separate = (w: Workspace, id: string): Workspace =>
  ({ ...w, pairs: w.pairs.filter(p => !p.ids.includes(id)) });

export const resize = (w: Workspace, id: string, share: number): Workspace =>
  ({ ...w, pairs: w.pairs.map(p => (p.ids.includes(id) ? { ...p, share } : p)) });

/** `tab` in the place of `id`, or where it is already open. In a pair it is
 *  brought to that place, because what is beside it is still wanted there. */
export function swap(w: Workspace, id: string, tab: Tab): Workspace {
  const beside = partnerOf(w, id);
  const keep = beside !== null && beside.id !== tab.id;
  const tabs = tabOf(w, tab.id) && !keep
    ? w.tabs.filter(t => t.id !== id)
    : w.tabs.filter(t => t.id !== tab.id).map(t => (t.id === id ? tab : t));
  const pairs = keep
    ? w.pairs.filter(p => !p.ids.includes(tab.id)).map(p => (p.ids.includes(id) ? { ...p, ids: [tab.id, beside.id] as const } : p))
    : w.pairs;
  return tidy({
    ...w, tabs, pairs,
    active: w.active === id ? tab.id : w.active,
    recent: first(tab.id, w.recent.filter(x => x !== id)),
  });
}

/** Drop the tabs of documents that are gone. They cannot be opened again. */
export function without(w: Workspace, docIds: string[]): Workspace {
  const ids = w.tabs.filter(t => docIds.includes(t.docId)).map(t => t.id);
  const next = close(w, ids);
  return { ...next, closed: next.closed.filter(c => !docIds.includes(c.tab.docId)) };
}

/**
 * The tabs that stay in the page: the one in front and the one beside it, the last few used, and
 * any that must not be cut off (`busy`: Clov is writing, or an edit is not
 * saved yet). In a fixed order: moving one in the page would lose its place.
 */
export function mounted(w: Workspace, busy: (id: string) => boolean): Tab[] {
  const front = [w.active, partnerOf(w, w.active)?.id];
  const keep = new Set(w.recent.filter(id => !front.includes(id)).slice(0, KEPT));
  return w.tabs
    .filter(t => front.includes(t.id) || keep.has(t.id) || busy(t.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}
