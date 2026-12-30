"use client";
/**
 * One document of the student's, off the Library's own cached list, so a
 * document opened from there is on screen at once and every write the Library
 * already refreshes for refreshes it here too.
 */
import React from "react";

import type { EnrolledCourse } from "@/lib/api";
import { setCached, useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { Document as Doc } from "@/lib/types";

export type DocumentRead =
  | { status: "loading" | "failed" | "trashed" | "unknown" }
  | { status: "ready"; doc: Doc; course: EnrolledCourse | null };

export interface DocumentHandle {
  read: DocumentRead;
  reload: () => void;
  /** Shows a change the server just confirmed, before the list comes back. */
  patch: (change: Partial<Doc>) => void;
}

function readOf(
  docId: string,
  docs: { data?: { documents: Doc[] }; error: unknown; refreshing: boolean },
  trash: { data?: { documents: Doc[] }; error: unknown },
  courses: EnrolledCourse[] | undefined,
): DocumentRead {
  const doc = docs.data?.documents.find(d => d.id === docId);
  if (doc) return { status: "ready", doc, course: courses?.find(c => c.course_id === doc.course_id) ?? null };
  if (docs.error) return { status: "failed" };
  // A list from before this upload does not decide it: the refresh does.
  if (!docs.data || docs.refreshing) return { status: "loading" };
  if (trash.data?.documents.some(d => d.id === docId)) return { status: "trashed" };
  return { status: trash.data || trash.error ? "unknown" : "loading" };
}

export function useDocument(userId: string, docId: string): DocumentHandle {
  const u = userId || null;
  const docsSpec = u ? reads.documents(u) : null;
  const docs = useRead(docsSpec);
  const trash = useRead(u ? reads.trash(u) : null);
  const courses = useRead(u ? reads.courses(u) : null);
  const key = docsSpec?.key ?? null;
  const { reload: reloadDocs } = docs;

  const reload = React.useCallback(() => { void reloadDocs(); }, [reloadDocs]);
  const patch = React.useCallback((change: Partial<Doc>) => {
    if (!key) return;
    setCached<{ documents: Doc[] }>(key, prev => prev && {
      ...prev, documents: prev.documents.map(d => (d.id === docId ? { ...d, ...change } : d)),
    });
  }, [key, docId]);

  return { read: readOf(docId, docs, trash, courses.data?.courses), reload, patch };
}
