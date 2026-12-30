"use client";
/**
 * How a page inside a tab speaks to the tabs around it. Outside the workspace
 * (flag `library_workspace` off) `usePane().workspace` is null, and a page
 * finds its own way by address, as it always did.
 */
import React from "react";

import type { NotesState } from "@/lib/original/notesAction";

import type { View } from "./workspaceModel";

/** What a page says about itself for its tab to show. */
export interface TabInfo {
  name?: string;
  /** Clov is writing here. */
  writing?: boolean;
  /** The student's last edit is not on the server yet. */
  unsaved?: boolean;
  /** A save failed, or was refused. */
  failed?: boolean;
}

/** What a page can be asked to do. */
export interface TabHandle {
  /** Save any unsaved edit; false when the server still does not have it. */
  saved: () => Promise<boolean>;
  /** What the tab was opened to do: write the notes, or ask to read the file
   *  again. */
  start: () => void;
}

export interface WorkspaceActions {
  /** Bring a view of a document to the front. If it is not open, it takes the
   *  Library's tab when asked for there, and a new one beside this otherwise.
   *  `write`: have Clov write the notes, if there are none. `again`: ask, on
   *  the original, whether to read the file again. */
  open: (docId: string, view: View, options?: { write?: boolean; again?: boolean }) => void;
  toLibrary: () => void;
  /** This tab shows the wrong view: show the other in its place. */
  showInstead: (tabId: string, docId: string, view: View) => void;
  report: (tabId: string, info: TabInfo) => void;
  reportNotes: (docId: string, notes: NotesState) => void;
  /** The page has started what it was opened to do, so must not be asked again. */
  started: (tabId: string) => void;
  handle: (tabId: string, handle: TabHandle) => () => void;
  scrollOf: (tabId: string) => number;
  saveScroll: (tabId: string, at: number) => void;
}

/** Stable for the life of the workspace, so using it never draws a page again. */
export const ActionsContext = React.createContext<WorkspaceActions | null>(null);

/** How far each document's notes are, where a tab has said so. */
export const NotesStateContext = React.createContext<Record<string, NotesState>>({});

export interface PaneState {
  id: string | null;
  /** It is in front: with several windows, in the one being worked in. */
  active: boolean;
  /** Its window has half of the width. */
  half: boolean;
}

export const PaneContext = React.createContext<PaneState>({ id: null, active: true, half: false });

/** The tab this is drawn in. `active` is true outside the workspace. */
export function usePane() {
  const workspace = React.useContext(ActionsContext);
  const { id, active, half } = React.useContext(PaneContext);
  return { workspace, tabId: id, active, half };
}

export const useNotesState = (docId: string): NotesState | undefined =>
  React.useContext(NotesStateContext)[docId];

/** How long a page may still grow (charts, equations) after it is ready. */
const SETTLE_MS = 2500;

/** Sent to a scrolled page that has been taken to a place on purpose. */
export const PLACED = "sap:placed";

/**
 * Remember how far down `ref` is scrolled, and go back there once `ready`.
 * As a share of the whole, so that it holds when the page's width has changed.
 */
export function useTabScroll(ref: React.RefObject<HTMLElement | null>, ready: boolean): void {
  const { workspace, tabId } = usePane();
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !ready || !workspace || !tabId) return;
    const at = workspace.scrollOf(tabId);
    // The page may still grow, so hold the place until the student moves it.
    let settling = at > 0;
    const place = () => { if (settling) el.scrollTop = at * el.scrollHeight; };
    const settle = () => { settling = false; };
    const onScroll = () => {
      if (!settling && el.scrollHeight) workspace.saveScroll(tabId, el.scrollTop / el.scrollHeight);
    };
    place();
    const timer = setTimeout(settle, SETTLE_MS);
    const grown = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (settling && el.firstElementChild) grown?.observe(el.firstElementChild);
    const moves = ["wheel", "pointerdown", "keydown", PLACED] as const;
    for (const type of moves) el.addEventListener(type, settle, { passive: true });
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      grown?.disconnect();
      for (const type of moves) el.removeEventListener(type, settle);
      el.removeEventListener("scroll", onScroll);
    };
  }, [ref, ready, workspace, tabId]);
}
