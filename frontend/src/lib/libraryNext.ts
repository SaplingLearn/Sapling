/**
 * Library → Tree / Quiz deep links after upload (W8.1 / W8.1b).
 *
 * Status copy from `documents.check_items_status` (A128); hrefs reuse the
 * existing Tree and Quiz routes — no second planner.
 */

import { buildQuizHref } from "@/lib/quiz/source";
import type { CheckItemsStatus, ConceptNote } from "@/lib/types";

export type { CheckItemsStatus };

export const LIBRARY_RETURN = "/library";

/**
 * Graph node ids already stamped on document concept notes (list wire, W8.1c).
 * Order follows the notes; blanks skipped.
 */
export function conceptIdsFromNotes(
  notes: readonly ConceptNote[] | null | undefined,
): string[] {
  if (!notes?.length) return [];
  const out: string[] = [];
  for (const note of notes) {
    const id = note.node_id?.trim();
    if (id) out.push(id);
  }
  return out;
}

/** Course map: the dashboard's graph, zoomed to the course with an id (`?course=`). */
export function libraryTreeHref(courseId?: string | null): string {
  const id = courseId?.trim();
  return id ? `/dashboard?course=${encodeURIComponent(id)}` : "/dashboard";
}

/**
 * Quiz that returns to Library; `start=1` begins on arrival.
 * Prefer a concept node id when the document has one; else course-scoped.
 */
export function libraryQuizHref(
  courseId: string,
  conceptIds?: readonly string[] | null,
): string {
  const concept = conceptIds?.map((id) => id.trim()).find(Boolean);
  return buildQuizHref(
    concept ? { concept } : { course: courseId },
    { kind: "link", returnTo: LIBRARY_RETURN },
    { start: true },
  );
}

export interface LibraryNextInput {
  courseId?: string | null;
  /**
   * Graph node ids for concepts on this document, when known. Prefer the first
   * for a concept-scoped quiz; omit / empty keeps the course-scoped fallback.
   */
  conceptIds?: readonly string[] | null;
  /** Concepts extracted for this document (names or count). */
  conceptCount: number;
  /** From the documents list; null/undefined = never drafted or unknown. */
  checkItemsStatus?: CheckItemsStatus | null;
  /** The map is hidden for this student (always false since #950: the map is the dashboard). */
  treeHidden: boolean;
  /** `hide_quiz` is on for this student. */
  quizHidden: boolean;
  /**
   * Upload just finished and drafting has not been read back yet: treat as
   * checks still drafting (post-roll runs after the SSE
   * `done`).
   */
  justUploaded?: boolean;
}

export interface LibraryNext {
  /** One short status line, or null when there is nothing to say. */
  statusLine: string | null;
  treeHref: string | null;
  /** Present when Quiz is allowed and checks (or concepts) are ready to practice. */
  quizHref: string | null;
}

function statusLineFor(input: LibraryNextInput): string | null {
  const parts: string[] = [];
  if (input.conceptCount > 0) {
    parts.push(
      input.conceptCount === 1 ? "1 concept added" : `${input.conceptCount} concepts added`,
    );
  }
  const status = input.checkItemsStatus;
  if (status === "pending" || (input.justUploaded && status == null)) {
    parts.push("Checks drafting");
  } else if (status === "done") {
    parts.push("Checks ready");
  }
  return parts.length ? parts.join(" · ") : null;
}

/** Whether the Quiz CTA should open for this document. */
export function quizReady(input: Pick<LibraryNextInput, "checkItemsStatus" | "courseId" | "quizHidden">): boolean {
  if (input.quizHidden || !input.courseId) return false;
  return input.checkItemsStatus === "done";
}

/**
 * Status copy + Tree / Quiz hrefs for a Library document (or a just-finished
 * upload row). Callers hide a null href.
 */
export function libraryNext(input: LibraryNextInput): LibraryNext {
  const showSpine = input.conceptCount > 0 || Boolean(input.courseId) || input.justUploaded;
  return {
    statusLine: statusLineFor(input),
    treeHref: showSpine && !input.treeHidden ? libraryTreeHref(input.courseId) : null,
    quizHref: quizReady(input)
      ? libraryQuizHref(input.courseId!, input.conceptIds)
      : null,
  };
}
