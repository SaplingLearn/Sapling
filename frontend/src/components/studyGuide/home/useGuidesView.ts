"use client";
/**
 * The Study guides page's own state: the toolbar's search, sort and Saved,
 * and which New study guide dialog is open.
 *
 * Entry params it reads, once, on arrival (a render reads the router's
 * params, never the live URL: on a client-side navigation that is still the
 * page being left):
 *   ?saved=1                       Saved on (the reader's "Saved to Library"
 *                                  leads here); the URL follows the toggle.
 *   ?course=&assignment=[&semester=]  the dialog opens at once on that class
 *                                  and assignment (the calendar's, the
 *                                  Tutor's and the hub's "new guide" links),
 *                                  over that term's classes. Closing it drops
 *                                  `assignment` and `semester` from the URL;
 *                                  `course` stays, as it is the page's course
 *                                  (`useListShell`).
 * `?concept=` is carried by the links that build this URL but asks nothing
 * of the page, as before.
 */
import React from "react";
import { useSearchParams } from "next/navigation";

import { SAVED_GUIDES_PARAM, editUrlInPlace } from "@/lib/toolHrefs";

import type { SortKey } from "./guidesModel";

/** What a New study guide dialog opens on (useNewGuide's `initialTarget`). */
export interface GuideTarget {
  courseId: string;
  /** An exam or assignment id; null for the whole course; left out for the
   *  class's first scope. */
  assignmentId?: string | null;
  /** The term whose classes the dialog offers; left out for the active one. */
  semester?: string | null;
}

/** An open dialog: its target (none: the dialog's own defaults), and
 *  whether it was opened by the URL. */
export interface OpenDialog {
  target: GuideTarget | null;
  fromUrl: boolean;
}

export interface GuidesView {
  query: string;
  setQuery: (query: string) => void;
  sort: SortKey;
  setSort: (sort: SortKey) => void;
  savedOnly: boolean;
  setSavedOnly: (on: boolean) => void;
  dialog: OpenDialog | null;
  openDialog: (target: GuideTarget | null) => void;
  closeDialog: () => void;
}

function urlTarget(params: URLSearchParams): GuideTarget | null {
  const courseId = params.get("course");
  const assignmentId = params.get("assignment");
  return courseId && assignmentId ? { courseId, assignmentId, semester: params.get("semester") } : null;
}

/** Sets or drops URL params in place, with no navigation. */
function editParams(edit: (params: URLSearchParams) => void) {
  const url = new URL(window.location.href);
  edit(url.searchParams);
  editUrlInPlace(url);
}

export function useGuidesView(): GuidesView {
  const params = useSearchParams();
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<SortKey>("recent");
  const [savedOnly, setSavedOnlyState] = React.useState(() => params.get(SAVED_GUIDES_PARAM) === "1");
  const [dialog, setDialog] = React.useState<OpenDialog | null>(() => {
    const target = urlTarget(params);
    return target ? { target, fromUrl: true } : null;
  });

  const setSavedOnly = React.useCallback((on: boolean) => {
    setSavedOnlyState(on);
    editParams(p => (on ? p.set(SAVED_GUIDES_PARAM, "1") : p.delete(SAVED_GUIDES_PARAM)));
  }, []);
  const openDialog = React.useCallback((target: GuideTarget | null) => setDialog({ target, fromUrl: false }), []);
  const fromUrl = dialog?.fromUrl ?? false;
  const closeDialog = React.useCallback(() => {
    setDialog(null);
    if (fromUrl) editParams(p => { p.delete("assignment"); p.delete("semester"); });
  }, [fromUrl]);

  return { query, setQuery, sort, setSort, savedOnly, setSavedOnly, dialog, openDialog, closeDialog };
}
