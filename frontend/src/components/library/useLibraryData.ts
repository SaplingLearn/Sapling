"use client";
/**
 * Everything the Library reads and writes, and the undo that goes with it.
 *
 * The prototype can undo by restoring a snapshot of its own arrays. Against a
 * real backend an undo has to be the INVERSE CALL, so each mutation here
 * returns the toast it should raise along with the closure that reverses it —
 * a delete undoes by restoring, a move undoes by moving back, a rename undoes
 * by renaming back.
 *
 * One mutation has no inverse and says so: Delete Forever raises a toast with
 * no Undo, because the row is gone. The prototype offers one; it is lying
 * about mock data, and this is the one place the two deliberately differ.
 */
import React from "react";

import { deleteDocument, type EnrolledCourse } from "@/lib/api";
import {
  createBlankDocument,
  createFolder as apiCreateFolder,
  deleteFolder as apiDeleteFolder,
  purgeDocument,
  renameFolder as apiRenameFolder,
  restoreDocument,
  updateDocument,
  type DocumentPatch,
} from "@/lib/libraryApi";
import type { DocFolder, Document as Doc } from "@/lib/types";
import { humanizeError } from "@/lib/errorMessage";
import { setCached, useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";

export interface Toast {
  msg: string;
  /** Absent when the action cannot be taken back. */
  undo?: () => Promise<void>;
}

export interface LibraryData {
  documents: Doc[];
  trash: Doc[];
  folders: DocFolder[];
  courses: EnrolledCourse[];
  loading: boolean;
  /** The documents load failed. Guides and folders fail quietly on their own. */
  loadError: boolean;
  reload: () => Promise<void>;
  retry: () => void;

  toast: Toast | null;
  flash: (toast: Toast) => void;
  clearToast: () => void;

  moveDocuments: (ids: string[], patch: DocumentPatch, where: string) => Promise<void>;
  renameDocument: (id: string, name: string) => Promise<void>;
  setCategory: (id: string, category: Doc["category"]) => Promise<void>;
  trashDocuments: (ids: string[]) => Promise<void>;
  restoreDocuments: (ids: string[]) => Promise<void>;
  purgeDocuments: (ids: string[]) => Promise<void>;
  createDocument: (
    name: string, courseId: string | null, folderId: string | null,
  ) => Promise<Doc | null>;
  addFolder: (name: string, courseId: string | null) => Promise<DocFolder | null>;
  renameFolderTo: (id: string, name: string) => Promise<void>;
  removeFolder: (id: string) => Promise<void>;
}

const TOAST_MS = 5000;

/** `“Determinants Lecture 7”`, or `3 documents` — how a toast names a target. */
function nameFor(ids: string[], docs: Doc[]): string {
  if (ids.length !== 1) return `${ids.length} documents`;
  const d = docs.find(x => x.id === ids[0]);
  return d ? `“${d.file_name.replace(/\.[^.]+$/, "")}”` : "that document";
}

export function useLibraryData(userId: string, userReady: boolean): LibraryData {
  const u = userReady && userId ? userId : null;
  // Four reads in parallel, through the read cache (lib/readCache.ts): a
  // revisit shows the last list at once. Folders and the Trash are
  // secondary: the documents never wait on them, and a failed read of either
  // leaves an empty list rather than an error page.
  const docsSpec = u ? reads.documents(u) : null;
  const foldersSpec = u ? reads.folders(u) : null;
  const docsRead = useRead(docsSpec);
  const coursesRead = useRead(u ? reads.courses(u) : null);
  const foldersRead = useRead(foldersSpec);
  const trashRead = useRead(u ? reads.trash(u) : null);
  const documents = React.useMemo(() => docsRead.data?.documents ?? [], [docsRead.data]);
  const courses = React.useMemo(() => coursesRead.data?.courses ?? [], [coursesRead.data]);
  const folders = React.useMemo(() => foldersRead.data?.folders ?? [], [foldersRead.data]);
  const trash = React.useMemo(() => trashRead.data?.documents ?? [], [trashRead.data]);
  const loadError = !!(docsRead.error || coursesRead.error);
  const loading = (docsRead.data === undefined || coursesRead.data === undefined) && !loadError;
  const foldersKey = foldersSpec?.key ?? null;
  const setFolders = React.useCallback((change: (prev: DocFolder[]) => DocFolder[]) => {
    if (foldersKey) setCached<{ folders: DocFolder[] }>(foldersKey, prev => ({ folders: change(prev?.folders ?? []) }));
  }, [foldersKey]);
  const docsKey = docsSpec?.key ?? null;
  // The same write-through `setFolders` does, for the one optimistic insert
  // the documents list has: a blank "New Document" must be on screen before
  // its reload lands, because it opens in rename-in-place.
  const setDocuments = React.useCallback((change: (prev: Doc[]) => Doc[]) => {
    if (docsKey) setCached<{ documents: Doc[] }>(docsKey, prev => ({ documents: change(prev?.documents ?? []) }));
  }, [docsKey]);

  const [toast, setToast] = React.useState<Toast | null>(null);
  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearToast = React.useCallback(() => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  const flash = React.useCallback((t: Toast) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  React.useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const { reload: reloadDocs } = docsRead;
  const { reload: reloadCourses } = coursesRead;
  const { reload: reloadFolders } = foldersRead;
  const { reload: reloadTrash } = trashRead;
  const reload = React.useCallback(async () => {
    await Promise.all([reloadDocs(), reloadCourses(), reloadFolders(), reloadTrash()]);
  }, [reloadDocs, reloadCourses, reloadFolders, reloadTrash]);
  const retry = React.useCallback(() => { void reload(); }, [reload]);

  /** Run a mutation, reload, and raise its toast. Reports a failure as a toast. */
  const run = React.useCallback(async (
    work: () => Promise<void>,
    msg: string,
    undo?: () => Promise<void>,
  ) => {
    try {
      await work();
      await reload();
      flash(undo ? { msg, undo } : { msg });
    } catch (err) {
      console.error("library action failed", err);
      flash({ msg: humanizeError(err, "That didn't work. Try again.") });
    }
  }, [reload, flash]);

  const moveDocuments = React.useCallback(async (
    ids: string[], patch: DocumentPatch, where: string,
  ) => {
    const before = documents.filter(d => ids.includes(d.id))
      .map(d => ({ id: d.id, course_id: d.course_id ?? null, folder_id: d.folder_id ?? null }));
    const label = nameFor(ids, documents);
    await run(
      async () => { await Promise.all(ids.map(id => updateDocument(id, userId, patch))); },
      where ? `Moved ${label} to ${where}` : `Removed ${label} from its folder`,
      async () => {
        await Promise.all(before.map(b =>
          updateDocument(b.id, userId, { course_id: b.course_id, folder_id: b.folder_id })));
        await reload();
        clearToast();
      },
    );
  }, [documents, userId, run, reload, clearToast]);

  const renameDocument = React.useCallback(async (id: string, name: string) => {
    const doc = documents.find(d => d.id === id);
    if (!doc || doc.file_name === name) return;
    const before = doc.file_name;
    await run(
      async () => { await updateDocument(id, userId, { file_name: name }); },
      `Renamed to “${name.replace(/\.[^.]+$/, "")}”`,
      async () => {
        await updateDocument(id, userId, { file_name: before });
        await reload();
        clearToast();
      },
    );
  }, [documents, userId, run, reload, clearToast]);

  const setCategory = React.useCallback(async (id: string, category: Doc["category"]) => {
    const before = documents.find(d => d.id === id)?.category;
    await run(
      async () => { await updateDocument(id, userId, { category }); },
      "Type updated",
      before ? async () => {
        await updateDocument(id, userId, { category: before });
        await reload();
        clearToast();
      } : undefined,
    );
  }, [documents, userId, run, reload, clearToast]);

  const trashDocuments = React.useCallback(async (ids: string[]) => {
    await run(
      async () => { await Promise.all(ids.map(id => deleteDocument(id, userId))); },
      ids.length === 1 ? "Moved to Trash" : `${ids.length} documents moved to Trash`,
      async () => {
        await Promise.all(ids.map(id => restoreDocument(id, userId)));
        await reload();
        clearToast();
      },
    );
  }, [userId, run, reload, clearToast]);

  const restoreDocuments = React.useCallback(async (ids: string[]) => {
    const label = ids.length === 1 ? nameFor(ids, trash) : `${ids.length} documents`;
    await run(
      async () => { await Promise.all(ids.map(id => restoreDocument(id, userId))); },
      ids.length === 1 ? `Restored ${label}` : `Restored ${label}`,
      async () => {
        await Promise.all(ids.map(id => deleteDocument(id, userId)));
        await reload();
        clearToast();
      },
    );
  }, [trash, userId, run, reload, clearToast]);

  const purgeDocuments = React.useCallback(async (ids: string[]) => {
    // No undo closure: the rows are gone. The Trash's own confirm step ("Click
    // Again to Delete Forever") is what stands in for one.
    await run(
      async () => { await Promise.all(ids.map(id => purgeDocument(id, userId))); },
      ids.length === 1 ? "Deleted forever" : `${ids.length} documents deleted forever`,
    );
  }, [userId, run]);

  const createDocument = React.useCallback(async (
    name: string, courseId: string | null, folderId: string | null,
  ) => {
    try {
      const doc = await createBlankDocument(userId, {
        file_name: name, course_id: courseId, folder_id: folderId,
      });
      // Optimistic: the new row is put into rename-in-place straight away, so
      // it has to be on screen before the reload comes back.
      setDocuments(prev => [doc, ...prev]);
      void reload();
      return doc;
    } catch (err) {
      console.error("create document failed", err);
      flash({ msg: humanizeError(err, "Couldn't make that document. Try again.") });
      return null;
    }
  }, [userId, reload, flash, setDocuments]);

  const addFolder = React.useCallback(async (name: string, courseId: string | null) => {
    try {
      const folder = await apiCreateFolder(userId, name, courseId);
      setFolders(prev => [...prev, folder]);
      return folder;
    } catch (err) {
      console.error("create folder failed", err);
      flash({ msg: humanizeError(err, "Couldn't make that folder. Try again.") });
      return null;
    }
  }, [userId, flash, setFolders]);

  const renameFolderTo = React.useCallback(async (id: string, name: string) => {
    const before = folders.find(f => f.id === id);
    if (!before || before.name === name) return;
    setFolders(prev => prev.map(f => (f.id === id ? { ...f, name } : f)));
    try {
      await apiRenameFolder(id, userId, name);
    } catch (err) {
      console.error("rename folder failed", err);
      setFolders(prev => prev.map(f => (f.id === id ? before : f)));
      flash({ msg: humanizeError(err, "Couldn't rename that folder. Try again.") });
    }
  }, [folders, userId, flash, setFolders]);

  const removeFolder = React.useCallback(async (id: string) => {
    const folder = folders.find(f => f.id === id);
    if (!folder) return;
    const inside = documents.filter(d => d.folder_id === id).map(d => d.id);
    await run(
      async () => { await apiDeleteFolder(id, userId); },
      `Deleted folder “${folder.name}”. Its documents are still in the course.`,
      // Undo re-creates the folder and re-files what was in it. The folder's
      // id is new — nothing outside the Library holds one, and the student
      // sees their folder back, which is what Undo promises.
      async () => {
        const fresh = await apiCreateFolder(userId, folder.name, folder.course_id);
        await Promise.all(inside.map(docId =>
          updateDocument(docId, userId, { folder_id: fresh.id })));
        await reload();
        clearToast();
      },
    );
  }, [folders, documents, userId, run, reload, clearToast]);

  return {
    documents, trash, folders, courses, loading, loadError,
    reload, retry,
    toast, flash, clearToast,
    moveDocuments, renameDocument, setCategory,
    trashDocuments, restoreDocuments, purgeDocuments,
    createDocument, addFolder, renameFolderTo, removeFolder,
  };
}
