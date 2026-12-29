"use client";
/**
 * Which of a batch's files the reading graphic shows, and its pages.
 *
 * One file at a time: it stays until it is saved and its concepts have all
 * landed, then the next one still being read takes its place. The others'
 * concepts go straight onto the tree as they finish. The PDF is opened from
 * the student's own copy, so its pages are there before the upload is.
 */
import React from "react";

import { openPdf, type PdfPages } from "@/lib/pdf/openPdf";

/**
 * Past this, the tree alone. Opening a PDF holds all of it in memory beside
 * the upload; an upload may be 100 MB, which a phone cannot spare twice.
 */
export const LOCAL_PDF_MAX_BYTES = 40 * 1024 * 1024;

/** The parts of an upload row used here. */
export interface ReadingRow {
  id: string;
  file: File;
  status: "pending" | "uploading" | "done" | "error";
  /** Named by the server mid-upload. */
  found?: string[];
  /** Linked, once the file is saved: the last word on `found`. */
  concepts?: string[];
  finishedSeq?: number;
}

export interface ReadingFile {
  pdf: PdfPages | null;
  /** On the tree from the batch's other files. */
  planted: string[];
  found: string[] | null;
  onSettled: () => void;
}

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

function foundIn(row: ReadingRow | undefined): string[] | null {
  if (row?.status === "done") return row.concepts ?? [];
  return row?.status === "uploading" ? row.found ?? null : null;
}

/** The file whose turn it is: the current one until it is through, then the next being read. */
function nextUp(rows: ReadingRow[], currentId: string | null, settled: boolean): string | null {
  const current = rows.find(r => r.id === currentId);
  if (current?.status === "uploading" || (current?.status === "done" && !settled)) return currentId;
  return (rows.find(r => r.status === "uploading") ?? current ?? rows[0])?.id ?? null;
}

/** The turn's PDF, once opened. Until then the last file stays in view. */
function useOpened(id: string | null, file: File | undefined) {
  const [opened, setOpened] = React.useState<{ id: string | null; pdf: PdfPages | null }>({ id, pdf: null });
  React.useEffect(() => {
    let gone = false;
    const readable = !!file && isPdf(file) && file.size <= LOCAL_PDF_MAX_BYTES;
    // One that will not open (encrypted, damaged) has no pages to show; the
    // server decides whether it can be read.
    void (readable ? openPdf(file).catch(() => null) : Promise.resolve(null)).then(pdf => {
      if (gone) pdf?.close();
      else setOpened({ id, pdf });
    });
    return () => { gone = true; };
  }, [id, file]);

  const { pdf } = opened;
  React.useEffect(() => () => pdf?.close(), [pdf]);
  return opened;
}

export function useReadingFile(rows: ReadingRow[]): ReadingFile {
  const [turn, setTurn] = React.useState<string | null>(() => nextUp(rows, null, false));
  const [settled, setSettled] = React.useState<string | null>(null);

  const next = nextUp(rows, turn, settled === turn);
  if (next !== turn) setTurn(next);

  const { id, pdf } = useOpened(turn, rows.find(r => r.id === turn)?.file);
  const shown = rows.find(r => r.id === id) ?? rows.find(r => r.id === turn);
  const found = foundIn(shown);
  // A file tried again has everything to show again.
  if (settled !== null && settled === shown?.id && !found) setSettled(null);

  const planted = rows
    .filter(r => r.status === "done" && (r.id !== shown?.id || settled === r.id))
    .sort((a, b) => (a.finishedSeq ?? 0) - (b.finishedSeq ?? 0))
    .flatMap(r => r.concepts ?? []);

  const shownId = shown?.id ?? null;
  const onSettled = React.useCallback(() => setSettled(shownId), [shownId]);
  return { pdf, planted, found, onSettled };
}
