"use client";
/**
 * The Library's open tabs: the model (`workspaceModel`), kept in step with
 * the address and with what this browser remembers.
 *
 * The address names the tab in front. Changing tabs writes the address with
 * the History API, which Next follows without asking the server for a page,
 * so the switch is immediate and Back goes to the tab before.
 */
import React from "react";
import { usePathname } from "next/navigation";

import { titleOf } from "../library/libraryModel";
import { useToast } from "../ToastProvider";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { Document as Doc } from "@/lib/types";
import { useIsMobile } from "@/lib/useIsMobile";

import type { NotesState, TabHandle, TabInfo, WorkspaceActions } from "./WorkspaceContext";
import {
  MAX_TABS, close, hrefOf, mounted, move, reopen, start, swap, tabAt, tabFor,
  tabOf, visit, without, type Tab, type Workspace,
} from "./workspaceModel";
import { readTabs, writeTabs } from "./workspaceMemory";

const SCROLL_SAVE_MS = 400;

const same = (a: TabInfo, b: TabInfo) =>
  a.name === b.name && a.writing === b.writing && a.unsaved === b.unsaved && a.failed === b.failed;

/** An open document's name for its tab, as the Library writes it; undefined
 *  until it is known. Notes have a title of their own once it is changed. */
function nameOf(tab: Tab, doc: Doc | undefined, info: TabInfo | undefined): string | undefined {
  const own = tab.view === "notes" && info?.name !== doc?.file_name ? info?.name : undefined;
  return own || (doc ? titleOf(doc) : info?.name);
}

export function useWorkspace(userId: string) {
  const pathname = usePathname();
  const phone = useIsMobile();
  const { info: say, warn } = useToast();

  // ── the tabs, and the address ───────────────────────────────────────────
  const [memory] = React.useState(() => readTabs(userId));
  const [w, setW] = React.useState(() => start(memory.tabs, tabAt(pathname)));
  const [seen, setSeen] = React.useState(pathname);
  if (seen !== pathname) {
    // A link, or Back: the address moved first.
    setSeen(pathname);
    if (pathname.startsWith("/library")) setW(visit(w, tabAt(pathname)));
  }
  const now = React.useRef(w);
  React.useInsertionEffect(() => { now.current = w; }, [w]);
  const set = React.useCallback((next: Workspace) => { now.current = next; setW(next); }, []);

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
    const href = hrefOf(tabOf(next, next.active));
    set(next);
    if (href === window.location.pathname) return;
    if (replace) window.history.replaceState(null, "", href);
    else window.history.pushState(null, "", href);
  }, [set]);

  // ── what is remembered ──────────────────────────────────────────────────
  const scrolls = React.useRef(memory.scrolls);
  const save = React.useCallback(
    () => writeTabs(userId, now.current.tabs, scrolls.current), [userId],
  );
  React.useEffect(save, [w.tabs, save]);
  const scrollTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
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
  const handles = React.useRef(new Map<string, TabHandle>());
  /** Tabs opened by a Create Notes button. */
  const [writes, setWrites] = React.useState<ReadonlySet<string>>(() => new Set(
    new URLSearchParams(window.location.search).get("create") === "1" ? [w.active] : [],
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
    const gone = now.current.tabs.filter(t =>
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

  const actions = React.useMemo<WorkspaceActions>(() => ({
    open: (docId, view, { write = false } = {}) => {
      const tab = tabFor(docId, view);
      let from = now.current;
      if (!tabOf(from, tab.id) && from.tabs.length >= MAX_TABS) {
        // A phone has no tab row to close one in, so the oldest one goes.
        const oldest = phoneNow.current && from.tabs.find(t => !from.recent.slice(0, 5).includes(t.id));
        if (!oldest) {
          warn(`${MAX_TABS} tabs are open. Close one to open another.`);
          return;
        }
        from = close(from, [oldest.id]);
      }
      if (write) {
        const page = handles.current.get(tab.id);
        if (page) page.write();
        else setWrites(prev => new Set(prev).add(tab.id));
      }
      show(visit(from, tab));
    },
    toLibrary: () => show(visit(now.current, null)),
    showInstead: (tabId, docId, view) => show(swap(now.current, tabId, tabFor(docId, view)), { replace: true }),
    report: (tabId, info) => setInfos(prev => (
      prev[tabId] && same(prev[tabId], info) ? prev : { ...prev, [tabId]: info }
    )),
    reportNotes: (docId, state) => setNotes(prev => {
      if (prev[docId] === state) return prev;
      // The Library's row has a mark for a document with notes.
      if (prev[docId] !== undefined) void reloadNow.current();
      return { ...prev, [docId]: state };
    }),
    wrote: tabId => setWrites(prev => (
      prev.has(tabId) ? new Set([...prev].filter(id => id !== tabId)) : prev
    )),
    handle: (tabId, handle) => {
      handles.current.set(tabId, handle);
      return () => { if (handles.current.get(tabId) === handle) handles.current.delete(tabId); };
    },
    scrollOf: tabId => scrolls.current[tabId] ?? 0,
    saveScroll: (tabId, at) => {
      scrolls.current[tabId] = at;
      clearTimeout(scrollTimer.current);
      scrollTimer.current = setTimeout(save, SCROLL_SAVE_MS);
    },
  }), [show, save, warn]);

  // ── what the tab row can ask for ────────────────────────────────────────
  const drop = React.useCallback((ids: string[], focus = true) => {
    if (!ids.length) return;
    const from = now.current;
    const next = close(from, ids);
    // A tab opened again starts over: nothing it said still holds.
    setInfos(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
    setWrites(prev => new Set([...prev].filter(id => !ids.includes(id))));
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

  const row = React.useMemo(() => ({
    go: (id: string, focus = true) => show(visit(now.current, tabOf(now.current, id)), { focus }),
    close: closeTabs,
    move: (id: string, to: number) => set(move(now.current, id, to)),
    reopen: () => {
      const { next, tab } = reopen(now.current);
      if (tab) show(visit(next, tab));
    },
    keepOpen: () => setUnsaved([]),
    closeAnyway: (ids: string[]) => { setUnsaved([]); drop(ids); },
  }), [show, set, closeTabs, drop]);

  return {
    w, actions, row, phone, unsaved, notes, takeFocus, documents,
    writes,
    panes: mounted(w, id => !!(infos[id]?.writing || infos[id]?.unsaved)),
    describe: (tab: Tab) => ({ ...infos[tab.id], name: nameOf(tab, byId.get(tab.docId), infos[tab.id]) }),
  };
}

export type WorkspaceState = ReturnType<typeof useWorkspace>;
