"use client";
/**
 * Loading, autosaving and regenerating one document's notes.
 *
 * The prototype keeps the body in `localStorage` under
 * `sapling:notes:v2:<docId>`; this is the same shape against the API. Two
 * things matter and are easy to get wrong:
 *
 *  - The editor is UNCONTROLLED. React writes its HTML exactly once, when the
 *    notes first arrive; after that the DOM is the source of truth and a
 *    re-render must never replace it, or the caret jumps on every keystroke.
 *  - The autosave debounces, so the last edit before a navigation would be
 *    lost — it is flushed on unmount and on `pagehide`.
 *  - An editor that is empty because nothing was loaded into it, or gone
 *    because the page is closing, is not an empty document. Only a body the
 *    notes were loaded into is ever sent.
 *  - Regenerate replaces the student's writing. The server keeps what it
 *    replaces, but only what it has been sent: so an unsaved edit is saved
 *    first, and if it cannot be, nothing is replaced.
 *  - In the Library workspace notes can be open in two windows. A save names
 *    the version it started from, so saves go one at a time; one that is
 *    refused holds every later one until the student has picked a version.
 */
import React from "react";

import {
  getDocumentNotes, regenerateDocumentNotes, resolveDocumentNotes, restoreDocumentNotes,
  saveDocumentNotes,
} from "@/lib/notesApi";
import type { DocumentNotes } from "@/lib/types";
import { useFlag } from "@/context/FlagsContext";
import { errorCodeOf, humanizeError } from "@/lib/errorMessage";

/** The design's save debounce. */
const SAVE_MS = 600;

export type SaveState = "Saved" | "Saving…" | "Not saved";

export interface DocumentNotesState {
  /** Null until the notes have loaded. */
  notes: DocumentNotes | null;
  loading: boolean;
  /** The load failed; the page says so rather than showing an empty editor. */
  error: string | null;
  retry: () => void;
  /**
   * The notes loaded, but with no opening draft — the model was unavailable,
   * so the editor opened empty rather than the page failing. The page says so
   * once: an empty editor otherwise reads as notes that went missing.
   */
  draftFailed: boolean;
  /** False when the document has no notes, in the Library workspace only. */
  exists: boolean;
  /** Create Notes stopped part way and can carry on. */
  unfinished: boolean;
  /** Start with an empty page instead of Clov's notes. */
  writeOwn: () => void;
  /** Keep unfinished notes as they are. */
  keep: () => void;
  /** Save any unsaved edit; false when the server still does not have it. */
  saved: () => Promise<boolean>;
  /** A section Clov wrote is on the page. */
  arrived: () => void;
  /** Clov's notes are all on the page, which is the student's from here. */
  completed: (version?: string) => void;
  /** The notes were changed in another window, so saving has stopped. */
  conflict: boolean;
  /** End that. Null when done, or why it could not be. */
  resolve: (keep: "newer" | "mine") => Promise<string | null>;

  title: string;
  setTitle: (t: string) => void;
  /** Read-only until the student presses Edit. */
  final: boolean;
  setFinal: (f: boolean) => void;
  saveState: SaveState;
  /** When the notes were last edited, for the "Edited …" line. */
  editedAt: number | null;

  /** Called by the editor on every change; debounces a save of `read()`. */
  touch: () => void;
  /** Save any unsaved edit now, without waiting for the debounce. */
  flush: () => Promise<void>;
  /** Draft the notes again. Null when done, or why the notes are unchanged. */
  regenerate: () => Promise<string | null>;
  /** Go back to the notes the last Regenerate replaced. Answers the same way. */
  restore: () => Promise<string | null>;
  /** New notes are on their way, so the page takes no edits until they land. */
  replacing: boolean;
  regenerating: boolean;
  hasEarlier: boolean;
  canRegenerate: boolean;
}

export interface DocumentNotesInput {
  documentId: string;
  userId: string;
  ready: boolean;
  /** Reads the editor's current HTML; null when there is no editor on the page. */
  read: () => string | null;
  /** Writes the loaded HTML into the editor, once. */
  write: (html: string) => void;
}

export function useDocumentNotes(input: DocumentNotesInput): DocumentNotesState {
  const { documentId, userId, ready, read, write } = input;

  const [notes, setNotes] = React.useState<DocumentNotes | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [draftFailed, setDraftFailed] = React.useState(false);
  const [exists, setExists] = React.useState(true);
  const [unfinished, setUnfinished] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [title, setTitleState] = React.useState("");
  const [final, setFinalState] = React.useState(false);
  const [saveState, setSaveState] = React.useState<SaveState>("Saved");
  const [editedAt, setEditedAt] = React.useState<number | null>(null);
  const [replacing, setReplacing] = React.useState<"draft" | "earlier" | "choice" | null>(null);
  const [conflict, setConflict] = React.useState(false);

  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const readRef = React.useRef(read);
  readRef.current = read;
  const writeRef = React.useRef(write);
  writeRef.current = write;
  /** What the next save should carry beyond the body. */
  const pending = React.useRef<{ title?: string; final?: boolean; unfinished?: false }>({});
  /** An edit the server does not have yet: not sent, or sent and refused. */
  const dirty = React.useRef(false);
  /** The save on its way, if there is one. */
  const sending = React.useRef<Promise<void> | null>(null);
  /** The editor holds this document's notes, so what it reads is theirs. */
  const loaded = React.useRef(false);

  const versioned = useFlag("library_workspace") === "on";
  /** The version on the page: null when the document had no notes. */
  const version = React.useRef<string | null>(null);
  const refused = React.useRef(false);
  /** Nothing is waiting to be saved, and this is the version to build on. */
  const settle = React.useCallback((at: string | null) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    pending.current = {};
    dirty.current = false;
    refused.current = false;
    version.current = at;
    setConflict(false);
    setSaveState("Saved");
  }, []);

  /** Send what has changed; nothing at all when nothing has. `leaving`: the
   *  window is closing, so there is no waiting for a save on its way. */
  const save = React.useCallback(async (leaving = false) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!userId || !documentId || !dirty.current || refused.current) return;
    const extra = pending.current;
    const content = loaded.current ? readRef.current() : null;
    if (content === null && !Object.keys(extra).length) return;
    pending.current = {};
    dirty.current = false;
    const body = { ...(content === null ? {} : { content }), ...extra };
    const before = versioned ? sending.current : null;
    // Leaving with a save on its way, the version it will make is not known.
    // That save was let through a moment ago, so this one goes without.
    const send = () => saveDocumentNotes(documentId, userId, {
      ...body, ...(versioned && !(leaving && before) ? { base_version: version.current } : {}),
    }).then(n => { version.current = n.updated_at; });
    const sent = before && !leaving ? before.then(send) : send();
    const done = sent.then(() => undefined, () => undefined);
    sending.current = done;
    void done.then(() => { if (sending.current === done) sending.current = null; });
    try {
      await sent;
      // Not if another edit came in meanwhile: that one is still to be saved.
      if (!dirty.current) setSaveState("Saved");
    } catch (err) {
      console.error("notes save failed", err);
      // The body is read afresh by the next save; the title and the flag are
      // not, so they go back under anything newer rather than being dropped.
      pending.current = { ...extra, ...pending.current };
      dirty.current = true;
      // Say so rather than claiming "Saved": the student decides whether to
      // copy their work out.
      setSaveState("Not saved");
      if (errorCodeOf(err) === "notes_changed") {
        refused.current = true;
        setConflict(true);
      }
    }
  }, [documentId, userId, versioned]);

  const flush = React.useCallback(() => save(), [save]);

  const touch = React.useCallback(() => {
    dirty.current = true;
    setSaveState(refused.current ? "Not saved" : "Saving…");
    setEditedAt(Date.now());
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void save(); }, SAVE_MS);
  }, [save]);

  // Load once per document. The editor's HTML is written here and never again.
  React.useEffect(() => {
    if (!ready || !userId || !documentId) return;
    let live = true;
    loaded.current = false;
    setLoading(true);
    setError(null);
    getDocumentNotes(documentId, userId)
      .then(n => {
        if (!live) return;
        setNotes(n);
        setTitleState(n.title || "");
        setFinalState(!!n.final);
        setEditedAt(Date.parse(n.updated_at) || null);
        writeRef.current(n.content || "");
        loaded.current = n.exists !== false;
        settle(n.exists === false ? null : n.updated_at);
        setExists(n.exists !== false);
        setUnfinished(!!n.unfinished);
        setDraftFailed(!!n.draft_failed);
        setLoading(false);
      })
      .catch(err => {
        if (!live) return;
        console.error("notes load failed", err);
        setError(humanizeError(err, "Couldn't load these notes."));
        setLoading(false);
      });
    return () => { live = false; };
  }, [documentId, userId, ready, attempt, settle]);

  // An unsaved edit must not be lost to a navigation. A LAYOUT effect, because
  // its cleanup runs while the editor is still attached: by the time a passive
  // effect cleans up, React has cleared the editor's ref and there is nothing
  // left to read.
  React.useLayoutEffect(() => {
    const onHide = () => { void save(true); };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void save();
    };
  }, [save]);

  const setTitle = React.useCallback((t: string) => {
    setTitleState(t);
    pending.current.title = t;
    touch();
  }, [touch]);

  const setFinal = React.useCallback((f: boolean) => {
    setFinalState(f);
    pending.current.final = f;
    touch();
  }, [touch]);

  const saved = React.useCallback(async () => {
    while (sending.current) await sending.current;
    await save();
    return !dirty.current;
  }, [save]);

  const keep = React.useCallback(() => {
    setUnfinished(false);
    pending.current.unfinished = false;
    touch();
  }, [touch]);

  const writeOwn = React.useCallback(() => {
    writeRef.current("<p><br></p>");
    loaded.current = true;
    setExists(true);
    pending.current.title = title;
    keep();
  }, [title, keep]);

  const arrived = React.useCallback(() => setExists(true), []);

  const completed = React.useCallback((at?: string) => {
    loaded.current = true;
    if (at) version.current = at;
    setUnfinished(false);
    setEditedAt(Date.now());
  }, []);

  /** Put `n` on the page in place of what is there. */
  const put = React.useCallback((n: DocumentNotes) => {
    setNotes(n);
    setTitleState(n.title || "");
    setFinalState(!!n.final);
    setEditedAt(Date.parse(n.updated_at) || Date.now());
    writeRef.current(n.content || "");
    loaded.current = true;
  }, []);

  const replace = React.useCallback(async (kind: "draft" | "earlier") => {
    const failed = kind === "draft"
      ? "Couldn't regenerate these notes. They have not changed."
      : "Couldn't go back to your earlier notes.";
    if (!userId || !documentId) return failed;
    setReplacing(kind);
    try {
      // The server can only keep what it has, so the last edit goes first.
      if (!await saved()) {
        return "Your latest changes couldn't be saved, so nothing was replaced.";
      }
      const call = kind === "draft" ? regenerateDocumentNotes : restoreDocumentNotes;
      const n = await call(documentId, userId);
      settle(n.updated_at);
      put(n);
      setUnfinished(false);
      return null;
    } catch (err) {
      console.error(`notes ${kind} failed`, err);
      return humanizeError(err, failed);
    } finally {
      setReplacing(null);
    }
  }, [documentId, userId, saved, settle, put]);
  const regenerate = React.useCallback(() => replace("draft"), [replace]);
  const restore = React.useCallback(() => replace("earlier"), [replace]);

  const resolve = React.useCallback(async (keep: "newer" | "mine") => {
    const content = readRef.current();
    if (content === null) return null;
    setReplacing("choice");
    try {
      const n = await resolveDocumentNotes(documentId, userId, { keep, title, content });
      settle(n.updated_at);
      if (keep === "newer") put(n);
      else { setNotes(n); setFinalState(n.final); }
      return null;
    } catch (err) {
      console.error("notes choice failed", err);
      return humanizeError(err, "That didn't work. Your page has not changed. Try again.");
    } finally {
      setReplacing(null);
    }
  }, [documentId, userId, title, settle, put]);

  const retry = React.useCallback(() => setAttempt(n => n + 1), []);

  return {
    notes, loading, error, retry, draftFailed,
    exists, unfinished, writeOwn, keep, saved, arrived, completed,
    title, setTitle, final, setFinal, saveState, editedAt,
    touch, flush, regenerate, restore, conflict, resolve,
    replacing: replacing !== null, regenerating: replacing === "draft",
    hasEarlier: !!notes?.has_earlier, canRegenerate: notes?.can_regenerate !== false,
  };
}

/** "Edited just now" / "Edited 5 min ago" / "Edited today at 3:04 PM". */
export function editedLabel(editedAt: number | null, fallback: string): string {
  if (!editedAt) return `Last edited ${fallback}`;
  const secs = (Date.now() - editedAt) / 1000;
  if (secs < 60) return "Edited just now";
  if (secs < 3600) return `Edited ${Math.floor(secs / 60)} min ago`;
  const when = new Date(editedAt);
  const time = when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (when.toDateString() === new Date().toDateString()) return `Edited today at ${time}`;
  return `Edited ${when.toLocaleDateString([], { month: "short", day: "numeric" })} at ${time}`;
}
