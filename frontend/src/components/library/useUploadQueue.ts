"use client";
/**
 * The Library's upload engine: one streaming upload per file, with the
 * progress, cancel and retry semantics the old modal established (#759).
 *
 * It deliberately mirrors `DocumentUploadModal`'s engine rather than importing
 * it: that component owns its own picker UI and lifecycle, and the redesign
 * needs the same machinery under a different surface. The two rules worth
 * repeating are the ones that are easy to get wrong:
 *
 *  - A RETRY reuses the attempt's `X-Request-ID` while the course is
 *    unchanged, so a document the server saved after the client gave up is
 *    replayed instead of processed twice.
 *  - A terminal outcome is read off the resolved `UploadOutcome`, never off
 *    the event stream, so a failure that arrives after a `result` event is
 *    still a failure (nothing was saved).
 */
import React from "react";

import { uploadDocumentStream, type UploadEvent } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { cappedNoteOf, conceptNamesOf, isUploadStep, namedConceptsOf } from "@/lib/upload/stages";

/**
 * How many files stream at once. A folder can add up to 20; each upload holds
 * a connection open and runs the document agents, so the rest wait their turn.
 */
export const UPLOAD_CONCURRENCY = 3;

/** Processing is given four minutes before the client stops waiting. */
const UPLOAD_TIMEOUT_MS = 4 * 60 * 1000;
const TIMEOUT_MESSAGE = "Processing took longer than 4 minutes — try a smaller file.";
const CANCELLED_MESSAGE = "Upload cancelled.";

type AbortReason = "timeout" | "cancelled";
const abortReasons = new WeakMap<AbortController, AbortReason>();

function abortWith(ac: AbortController, reason: AbortReason) {
  if (!abortReasons.has(ac)) abortReasons.set(ac, reason);
  ac.abort();
}

function mintRequestId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `up-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export type UploadStatus = "pending" | "uploading" | "done" | "error";

export interface UploadRow {
  id: string;
  file: File;
  /** "PDF" / "PPTX" / "DOCX" — the tag colour keys on it. */
  fmt: string;
  /** The name without its extension, as the Library shows it. */
  name: string;
  /** "1.2 MB" / "640 KB". */
  size: string;
  status: UploadStatus;
  /** The live message from the stream while uploading. */
  progress?: string;
  /**
   * The server's latest step the progress bar can place (`lib/upload/stages`);
   * `starting` before the first event. Kept on a failed row, so its bar stays
   * where the upload stopped.
   */
  step?: string;
  /**
   * The concepts the server named while the file was still being saved, so the
   * tree can start on them. `concepts` is what was linked in the end.
   */
  found?: string[];
  /** The concepts the document was linked to, once it is saved. */
  concepts?: string[];
  /** The cap note when the upload left new concepts out (`cappedNoteOf`). */
  cappedNote?: string;
  /** The order this row finished in, so the tree grows in that order. */
  finishedSeq?: number;
  error?: string;
  documentId?: string;
  /** The saved category, so the caller can re-poll after a syllabus. */
  category?: string;
  requestId?: string;
  requestCourseId?: string | null;
  abort?: AbortController;
}

export function describeSize(bytes: number): string {
  return bytes > 1e6
    ? `${(bytes / 1e6).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export function rowsFor(files: File[]): UploadRow[] {
  return files.map((file, i) => {
    const ext = (file.name.split(".").pop() || "").toUpperCase();
    return {
      id: `${Date.now()}-${i}-${file.name}`,
      file,
      fmt: ["PDF", "PPTX", "DOCX"].includes(ext) ? ext : "PDF",
      name: file.name.replace(/\.[^.]+$/, ""),
      size: describeSize(file.size),
      status: "pending" as const,
    };
  });
}

export interface UploadQueue {
  rows: UploadRow[];
  setRows: React.Dispatch<React.SetStateAction<UploadRow[]>>;
  /** True while any row is still in flight. */
  busy: boolean;
  /** Every row has reached a terminal state, and there is at least one. */
  finished: boolean;
  start: (courseId: string | null) => void;
  retry: (id: string, courseId: string | null) => void;
  cancel: (id: string) => void;
  cancelAll: () => void;
  reset: () => void;
}

export function useUploadQueue(userId: string): UploadQueue {
  const [rows, setRows] = React.useState<UploadRow[]>([]);
  const controllers = React.useRef(new Set<AbortController>());
  const finishSeq = React.useRef(0);
  // The rows as last rendered, for `start` to read without a state updater.
  const rowsRef = React.useRef(rows);
  React.useEffect(() => { rowsRef.current = rows; }, [rows]);
  // Rows a `start` has taken, so a second call never runs one twice.
  const claimed = React.useRef(new Set<string>());
  // Rows waiting for a slot, and how many slots are taken.
  const waiting = React.useRef<{ id: string; courseId: string | null; reuseRequestId: boolean }[]>([]);
  const active = React.useRef(0);

  const cancelAll = React.useCallback(() => {
    // A waiting row never starts once the run is cancelled.
    waiting.current = [];
    controllers.current.forEach(ac => abortWith(ac, "cancelled"));
    controllers.current.clear();
  }, []);

  React.useEffect(() => cancelAll, [cancelAll]);

  const run = React.useCallback(async (
    row: UploadRow, courseId: string | null, reuseRequestId: boolean,
  ) => {
    if (!courseId) {
      setRows(prev => prev.map(r => (r.id === row.id
        ? { ...r, status: "error", error: "Pick a course first." } : r)));
      return;
    }
    const ac = new AbortController();
    controllers.current.add(ac);
    const timer = setTimeout(() => abortWith(ac, "timeout"), UPLOAD_TIMEOUT_MS);
    const requestId = reuseRequestId && row.requestId && row.requestCourseId === courseId
      ? row.requestId
      : mintRequestId();

    // Every attempt starts from a clean row (#759): a retry must not keep the
    // previous attempt's error or document id on screen.
    setRows(prev => prev.map(r => (r.id === row.id ? {
      ...r,
      status: "uploading" as const,
      abort: ac,
      progress: "Starting upload…",
      step: "starting",
      requestId,
      requestCourseId: courseId,
      error: undefined,
      documentId: undefined,
      found: undefined,
      concepts: undefined,
      cappedNote: undefined,
      finishedSeq: undefined,
    } : r)));

    const settle = (patch: Partial<UploadRow>) =>
      setRows(prev => prev.map(r => (r.id === row.id
        ? { ...r, progress: undefined, abort: undefined, ...patch } : r)));

    try {
      const fd = new FormData();
      fd.append("file", row.file);
      fd.append("course_id", courseId);
      fd.append("user_id", userId);
      const outcome = await uploadDocumentStream(fd, (ev: UploadEvent) => {
        if (ev.type === "status" && ev.step === "done") return;
        const found = namedConceptsOf(ev);
        const evRid = (ev.data as { request_id?: unknown } | undefined)?.request_id;
        setRows(prev => prev.map(r => (r.id === row.id ? {
          ...r,
          progress: ev.message,
          ...(isUploadStep(ev.step) ? { step: ev.step } : {}),
          ...(found ? { found } : {}),
          ...(typeof evRid === "string" && evRid ? { requestId: evRid } : {}),
        } : r)));
      }, ac.signal, requestId);

      if (outcome.kind === "processed") {
        settle({
          status: "done",
          documentId: outcome.documentId,
          category: outcome.result.classification?.category || "other",
          concepts: conceptNamesOf(outcome.result),
          cappedNote: cappedNoteOf(outcome.result) ?? undefined,
          finishedSeq: finishSeq.current++,
        });
      } else {
        settle({
          status: "error",
          error: outcome.message,
          ...(outcome.requestId ? { requestId: outcome.requestId } : {}),
        });
      }
    } catch (err) {
      const reason = abortReasons.get(ac);
      settle({
        status: "error",
        error: reason
          ? (reason === "timeout" ? TIMEOUT_MESSAGE : CANCELLED_MESSAGE)
          : humanizeError(err, "Upload failed. Try again."),
      });
    } finally {
      clearTimeout(timer);
      controllers.current.delete(ac);
    }
  }, [userId]);

  /**
   * The one scheduler: first runs and retries wait here and take a slot as
   * one frees up, so no more than `UPLOAD_CONCURRENCY` ever stream at once.
   * A job names its row by id and reads the row when its slot comes, so a
   * row that was cleared or replaced meanwhile is passed over, never run.
   */
  const pump = React.useCallback(function pumpQueue() {
    while (active.current < UPLOAD_CONCURRENCY && waiting.current.length) {
      const job = waiting.current.shift()!;
      const row = rowsRef.current.find(r => r.id === job.id);
      if (!row) continue;
      active.current++;
      void run(row, job.courseId, job.reuseRequestId).finally(() => {
        active.current--;
        pumpQueue();
      });
    }
  }, [run]);

  /** Run every pending row, `UPLOAD_CONCURRENCY` at a time. */
  const start = React.useCallback((courseId: string | null) => {
    const pending = rowsRef.current.filter(r => r.status === "pending" && !claimed.current.has(r.id));
    for (const r of pending) {
      claimed.current.add(r.id);
      waiting.current.push({ id: r.id, courseId, reuseRequestId: false });
    }
    pump();
  }, [pump]);

  /** Run a failed row again when a slot is free; it waits like any other. */
  const retry = React.useCallback((id: string, courseId: string | null) => {
    const row = rowsRef.current.find(r => r.id === id);
    if (row?.status !== "error") return;
    waiting.current.push({ id, courseId, reuseRequestId: true });
    // Shown as waiting until its slot comes; `run` reads the request id it
    // may reuse off the row, which this leaves in place.
    const waitingRow: UploadRow = { ...row, status: "pending", error: undefined };
    rowsRef.current = rowsRef.current.map(r => (r.id === id ? waitingRow : r));
    setRows(prev => prev.map(r => (r.id === id ? { ...r, status: "pending", error: undefined } : r)));
    pump();
  }, [pump]);

  const cancel = React.useCallback((id: string) => {
    setRows(prev => {
      const row = prev.find(r => r.id === id);
      if (row?.abort) abortWith(row.abort, "cancelled");
      return prev;
    });
  }, []);

  const reset = React.useCallback(() => {
    cancelAll();
    claimed.current.clear();
    setRows([]);
  }, [cancelAll]);

  const busy = rows.some(r => r.status === "uploading");
  const finished = rows.length > 0 && rows.every(r => r.status === "done" || r.status === "error");

  return { rows, setRows, busy, finished, start, retry, cancel, cancelAll, reset };
}
