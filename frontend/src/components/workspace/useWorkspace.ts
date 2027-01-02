"use client";
/**
 * The Library's open tabs: the model (`workspaceModel`), kept in step with
 * the address and with what this browser remembers.
 *
 * The address names the tab in front. Changing tabs starts the address with
 * the History API, which Next follows without asking the server for a page,
 * so the switch is immediate and Back goes to the tab before. All Library tabs
 * have one address, so a history entry of theirs also carries the tab's id.
 */
import React from "react";
import { usePathname } from "next/navigation";

import { titleOf } from "../library/libraryModel";
import { useToast } from "../ToastProvider";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { Document as Doc } from "@/lib/types";
import { useIsMobile } from "@/lib/useIsMobile";

import { inColumn } from "./layout";
import { useRoom } from "./useRoom";
import type { NotesState } from "@/lib/original/notesAction";
import type { TabHandle, TabInfo, WorkspaceActions } from "./WorkspaceContext";
import {
  MAX_TABS, close, documentsIn, hrefOf, libraryIn, merge, mounted, move, moveInOne, newLibrary, onPage, open, reopen, split,
  start, swap, tabAt, tabFor, tabOf, takesPlace, visit, without, type Edge, type Tab, type Workspace,
} from "./workspaceModel";
import { readTabs, writeTabs } from "./workspaceMemory";

const SCROLL_SAVE_MS = 400;

const same = (a: TabInfo, b: TabInfo) =>
  a.name === b.name && a.writing === b.writing && a.unsaved === b.unsaved && a.failed === b.failed;

/** The tab an address names. */
function addressed(w: Workspace, pathname: string): Tab {
  const at = tabAt(pathname);
  return at.view === "library" ? libraryIn(w, window.history.state?.tab) : at;
}

/** Whether the history entry the browser is on is for `tab`. */
const isAt = (tab: Tab) => window.location.pathname === hrefOf(tab)
  && (tab.view !== "library" || window.history.state?.tab === tab.id);

/** An open document's name for its tab, as the Library starts it; undefined
 *  until it is known. Notes have a title of their own once it is changed. */
function nameOf(tab: Tab, doc: Doc | undefined, info: TabInfo | undefined): string | undefined {
  if (tab.view === "library") return "Library";
  const own = tab.view === "notes" && info?.name !== doc?.file_name ? info?.name : undefined;
  return own || (doc ? titleOf(doc) : info?.name);
}

export function useWorkspace(userId: string) {
  const pathname = usePathname();
  const phone = useIsMobile();
  const room = useRoom();
  const { info: say, warn } = useToast();

  // ── the tabs, and the address ───────────────────────────────────────────
  const [memory] = React.useState(() => readTabs(userId));
  const [w, setW] = React.useState(() => {
    const before = start(memory.windows, memory.share, memory.rows);
    return visit(before, addressed(before, pathname));
  });
  const [seen, setSeen] = React.useState(pathname);
  if (seen !== pathname) {
    // A link, or Back: the address moved first.
    setSeen(pathname);
    if (pathname.startsWith("/library")) setW(visit(w, addressed(w, pathname)));
  }
  const now = React.useRef(w);
  React.useInsertionEffect(() => { now.current = w; }, [w]);
  const set = React.useCallback((next: Workspace) => { now.current = next; setW(next); }, []);

  // Back. From one Library tab to another it leaves the address as it was, and
  // pressed quickly it is over before Next has told of the address it left.
  React.useEffect(() => {
    const onBack = () => {
      const at = window.location.pathname;
      if (at.startsWith("/library")) set(visit(now.current, addressed(now.current, at)));
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [set]);
  // A Library tab reached by a link: its entry does not say which one yet.
  React.useEffect(() => {
    if (window.location.pathname !== "/library" || tabOf(now.current, w.active)?.view !== "library") return;
    if (window.history.state?.tab !== w.active) {
      window.history.replaceState({ tab: w.active }, "", window.location.href);
    }
  }, [w.active]);

  /** The next tab in front takes the keyboard's focus. */
  const focusNext = React.useRef(false);
  const takeFocus = React.useCallback(() => {
    const wanted = focusNext.current;
    focusNext.current = false;
    return wanted;
  }, []);

  /** Put `next` on the page. `replace`: the tab in front is gone, so Back
   *  must not go to it. */
  const show = React.useCallback((next: Workspace, { focus = true, replace = false } = {}) => {
    if (next.active !== now.current.active) {
      focusNext.current = focus;
      // The tab being left notes where its focus and caret were.
      const at = document.activeElement;
      if (at instanceof HTMLElement && at.closest("[data-workspace-pane]")) at.blur();
    }
    const tab = tabOf(next, next.active)!;
    set(next);
    if (isAt(tab)) return;
    const entry = tab.view === "library" ? { tab: tab.id } : null;
    if (replace) window.history.replaceState(entry, "", hrefOf(tab));
    else window.history.pushState(entry, "", hrefOf(tab));
  }, [set]);

  /** Another window comes to the front. Both stay on the page, so this is no
   *  step for Back. `focus`: the focus is not in it yet. */
  const front = React.useCallback((id: string, focus: boolean) => {
    const tab = tabOf(now.current, id);
    if (!tab || id === now.current.active) return;
    focusNext.current = focus;
    set(visit(now.current, tab));
    if (!isAt(tab)) window.history.replaceState(tab.view === "library" ? { tab: id } : null, "", hrefOf(tab));
  }, [set]);

  // ── what is remembered ──────────────────────────────────────────────────
  const scrolls = React.useRef(memory.scrolls);
  const save = React.useCallback(
    () => writeTabs(userId, now.current, scrolls.current), [userId],
  );
  React.useEffect(save, [w.windows, save]);
  const scrollTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const saveSoon = React.useCallback(() => {
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(save, SCROLL_SAVE_MS);
  }, [save]);
  React.useEffect(saveSoon, [w.share, w.rows, saveSoon]);
  React.useEffect(() => {
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      clearTimeout(scrollTimer.current);
      save();
    };
  }, [save]);

  // ── what the pages say ──────────────────────────────────────────────────
  const [infos, setInfos] = React.useState<Record<string, TabInfo>>({});
  const infosNow = React.useRef(infos);
  React.useInsertionEffect(() => { infosNow.current = infos; }, [infos]);
  const [notes, setNotes] = React.useState<Record<string, NotesState>>({});
  /** `notes` as last reported, to compare with outside a state update. */
  const notesSaid = React.useRef<Record<string, NotesState>>({});
  const handles = React.useRef(new Map<string, TabHandle>());
  /** Tabs opened to do something: write notes, or read a file again. */
  const [starts, setStarts] = React.useState<ReadonlySet<string>>(() => new Set(
    ["create", "again"].some(ask => new URLSearchParams(window.location.search).get(ask) === "1") ? [w.active] : [],
  ));

  // The browser asks before a window with writing that could not be saved closes.
  const atRisk = Object.values(infos).some(info => info.failed);
  React.useEffect(() => {
    if (!atRisk) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [atRisk]);

  // ── the documents ───────────────────────────────────────────────────────
  const { data, refreshing, error, reload } = useRead(reads.documents(userId));
  const documents = data?.documents;
  const byId = React.useMemo(
    () => new Map((documents ?? []).map((d: Doc) => [d.id, d])), [documents],
  );
  /** The documents as last read: null until this visit has read them once. */
  const known = React.useRef<Set<string> | null>(null);
  const reading = React.useRef(false);
  React.useEffect(() => {
    if (refreshing) { reading.current = true; return; }
    // What is cached may be older than a tab: wait for this visit's own read.
    if (!documents || error || !reading.current) return;
    const before = known.current;
    known.current = new Set(documents.map((d: Doc) => d.id));
    const gone = documentsIn(now.current).filter(t =>
      t.id !== now.current.active && !known.current!.has(t.docId) && (!before || before.has(t.docId)));
    if (!gone.length) return;
    set(without(now.current, gone.map(t => t.docId)));
    if (!before) {
      say(gone.length === 1
        ? "A tab was closed because its document was deleted."
        : `${gone.length} tabs were closed because their documents were deleted.`);
    }
  }, [documents, refreshing, error, set, say]);

  // ── what a page can ask for ─────────────────────────────────────────────
  const reloadNow = React.useRef(reload);
  React.useInsertionEffect(() => { reloadNow.current = reload; }, [reload]);
  const phoneNow = React.useRef(phone);
  React.useInsertionEffect(() => { phoneNow.current = phone; }, [phone]);

  /** The tabs with room for one more, or null, with the reason said. */
  const withRoom = React.useCallback((from: Workspace): Workspace | null => {
    if (from.tabs.length < MAX_TABS) return from;
    // A phone has no tab row to close one in, so the oldest one goes.
    const oldest = phoneNow.current && from.tabs.find(t => !from.recent.slice(0, 5).includes(t.id));
    if (oldest) return close(from, [oldest.id]);
    warn(`${MAX_TABS} tabs are open. Close one to open another.`);
    return null;
  }, [warn]);

  const actions = React.useMemo<WorkspaceActions>(() => ({
    open: (docId, view, { write = false, again = false } = {}) => {
      const tab = tabFor(docId, view);
      const adds = !tabOf(now.current, tab.id) && !takesPlace(now.current);
      const from = adds ? withRoom(now.current) : now.current;
      if (!from) return;
      if (write || again) {
        const page = handles.current.get(tab.id);
        if (page) page.start();
        else setStarts(prev => new Set(prev).add(tab.id));
      }
      show(open(from, tab));
    },
    toLibrary: () => {
      const from = withRoom(now.current) ?? now.current;
      show(visit(from, libraryIn(from)));
    },
    showInstead: (tabId, docId, view) => show(swap(now.current, tabId, tabFor(docId, view)), { replace: true }),
    report: (tabId, info) => setInfos(prev => (
      prev[tabId] && same(prev[tabId], info) ? prev : { ...prev, [tabId]: info }
    )),
    reportNotes: (docId, state) => {
      const before = notesSaid.current[docId];
      if (before === state) return;
      notesSaid.current[docId] = state;
      setNotes(prev => ({ ...prev, [docId]: state }));
      // The Library's row has a mark for a document with notes.
      if (before !== undefined) void reloadNow.current();
    },
    started: tabId => setStarts(prev => (
      prev.has(tabId) ? new Set([...prev].filter(id => id !== tabId)) : prev
    )),
    handle: (tabId, handle) => {
      handles.current.set(tabId, handle);
      return () => { if (handles.current.get(tabId) === handle) handles.current.delete(tabId); };
    },
    scrollOf: tabId => scrolls.current[tabId] ?? 0,
    saveScroll: (tabId, at) => {
      scrolls.current[tabId] = at;
      saveSoon();
    },
  }), [show, saveSoon, withRoom]);

  // ── what the tab row can ask for ────────────────────────────────────────
  const drop = React.useCallback((ids: string[], focus = true) => {
    if (!ids.length) return;
    const from = now.current;
    const next = close(from, ids);
    // A tab opened again starts over: nothing it said still holds.
    setInfos(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
    setStarts(prev => new Set([...prev].filter(id => !ids.includes(id))));
    show(next, { focus, replace: ids.includes(from.active) });
  }, [show]);

  /** Tabs whose last edit could not be saved, waiting for the student's word. */
  const [unsaved, setUnsaved] = React.useState<string[]>([]);
  /** `focus`: false when the student is moving along the row by keyboard. */
  const closeTabs = React.useCallback((ids: string[], focus = true) => {
    const dirty = ids.filter(id => infosNow.current[id]?.unsaved);
    drop(ids.filter(id => !dirty.includes(id)), focus);
    if (!dirty.length) return;
    void Promise.all(dirty.map(async id => ({ id, ok: await handles.current.get(id)?.saved() ?? true })))
      .then(answers => {
        drop(answers.filter(a => a.ok).map(a => a.id), focus);
        setUnsaved(answers.filter(a => !a.ok).map(a => a.id));
      });
  }, [drop]);

  /** Each window is drawn on its own. Without the room, all tabs are in one. */
  const many = w.windows.length > 1 && room.beside
    && (room.stacked || [0, 1].every(col => inColumn(w, col).length < 2));
  const manyNow = React.useRef(many);
  React.useInsertionEffect(() => { manyNow.current = many; }, [many]);
  const row = React.useMemo(() => ({
    go: (id: string, focus = true) => {
      const tab = tabOf(now.current, id);
      if (!tab) return;
      if (onPage(now.current, id) && manyNow.current) front(id, focus);
      else show(visit(now.current, tab), { focus });
    },
    front,
    /** `id` in a window of its own at an edge of window `onto`. */
    split: (id: string, edge: Edge, onto?: number) => show(split(now.current, id, edge, onto)),
    merge: () => show(merge(now.current)),
    resize: (share: number) => set({ ...now.current, share }),
    /** The two windows of one column. */
    resizeRows: (col: number, share: number) => set({
      ...now.current, rows: col ? [now.current.rows[0], share] : [share, now.current.rows[1]],
    }),
    /** In window `into`, or the one in front. */
    newTab: (into?: number) => {
      const from = withRoom(now.current);
      if (from) show(visit(from, newLibrary(from), into));
    },
    close: closeTabs,
    /** `into`: a window, where each has a row of its own. */
    move: (id: string, to: number, into?: number) =>
      show(into === undefined ? moveInOne(now.current, id, to) : move(now.current, id, to, into)),
    reopen: () => {
      const { next, tab } = reopen(now.current);
      if (tab) show(visit(next, tab));
    },
    keepOpen: () => setUnsaved([]),
    closeAnyway: (ids: string[]) => { setUnsaved([]); drop(ids); },
  }), [show, set, front, closeTabs, drop, withRoom]);

  const canSplit = React.useCallback((id: string, edge: Edge, onto: number) =>
    (room.stacked || edge === "left" || edge === "right") && split(w, id, edge, onto) !== w, [w, room.stacked]);

  return {
    w, actions, row, phone, many,
    // Tabs drawn in one row for want of room are not split any further.
    canSplit: room.beside && (many || w.windows.length === 1) ? canSplit : null, unsaved, notes, takeFocus, starts,
    panes: mounted(w, id => !!(infos[id]?.writing || infos[id]?.unsaved)),
    describe: (tab: Tab) => ({ ...infos[tab.id], name: nameOf(tab, byId.get(tab.docId), infos[tab.id]) }),
  };
}

export type WorkspaceState = ReturnType<typeof useWorkspace>;
