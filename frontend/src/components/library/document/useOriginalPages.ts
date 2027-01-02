"use client";
/**
 * The student's own file, downloaded once and opened as pages. An Office file
 * comes as the PDF the server makes of it, or not at all (`office`: its text).
 */
import React from "react";

import { fetchDocumentOriginal, fetchDocumentPages } from "@/lib/api";
import { statusOf } from "@/lib/errorMessage";
import { openPdf, type PdfPages } from "@/lib/pdf/openPdf";
import { openPicture, PICTURE_TYPES } from "@/lib/pdf/openPicture";
import type { Document as Doc } from "@/lib/types";

import { fmtOf, originalStateOf } from "../libraryModel";

/** A file larger than this waits for a yes before it downloads. */
export const ASK_ABOVE_BYTES = 25 * 1000 * 1000;

const PDF_TYPE = "application/pdf";
const OFFICE = new Set(["DOCX", "PPTX", "XLSX"]);

export type Pages =
  | { kind: "missing" | "removed" | "unavailable" | "office" }
  /** `made`: these are pages the server draws from an Office file. */
  | { kind: "loading"; made: boolean }
  | { kind: "ask"; bytes: number }
  | { kind: "ready"; pdf: PdfPages; made: boolean }
  /** `gone`: the store has no file; `download`: it did not arrive; `open`: it is not a PDF we can draw. */
  | { kind: "failed"; why: "gone" | "download" | "open" };

/** What the row alone decides, or null when the file has to be fetched. */
function settledBy(doc: Doc, agreed: boolean): Pages | null {
  const state = originalStateOf(doc);
  if (state !== "stored") return { kind: state };
  if (doc.has_pages) return null;
  if (OFFICE.has(fmtOf(doc))) return { kind: "office" };
  const bytes = doc.original_size ?? 0;
  return bytes > ASK_ABOVE_BYTES && !agreed ? { kind: "ask", bytes } : null;
}

async function open(docId: string, made: boolean, pictures: boolean, signal: AbortSignal): Promise<Pages> {
  let file: Blob;
  try {
    file = await (made ? fetchDocumentPages : fetchDocumentOriginal)(docId, signal);
  } catch (err) {
    if (statusOf(err) !== 404) return { kind: "failed", why: "download" };
    return made ? { kind: "office" } : { kind: "failed", why: "gone" };
  }
  // A renamed file can lose its extension; the server's type is the truth.
  const picture = pictures && PICTURE_TYPES.has(file.type);
  if (!picture && file.type && file.type !== PDF_TYPE && file.type !== "application/octet-stream") return { kind: "office" };
  try {
    return { kind: "ready", made, pdf: await (picture ? openPicture(file) : openPdf(file)) };
  } catch (err) {
    console.error("could not open the document's pages", err);
    return { kind: "failed", why: "open" };
  }
}

export function useOriginalPages(doc: Doc, pictures = false): { pages: Pages; agree: () => void; retry: () => void } {
  const [agreed, setAgreed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const settled = settledBy(doc, agreed);
  const wanted = settled === null;
  const made = !!doc.has_pages;
  const [fetched, setFetched] = React.useState<Pages>({ kind: "loading", made });

  React.useEffect(() => {
    if (!wanted) return;
    const ac = new AbortController();
    let mine: Pages | null = null;
    setFetched({ kind: "loading", made });
    void open(doc.id, made, pictures, ac.signal).then(pages => {
      mine = pages;
      if (!ac.signal.aborted) setFetched(pages);
      else if (pages.kind === "ready") pages.pdf.close();
    });
    return () => {
      ac.abort();
      if (mine?.kind === "ready") mine.pdf.close();
    };
  }, [doc.id, made, wanted, attempt, pictures]);

  return {
    pages: settled ?? fetched,
    agree: React.useCallback(() => setAgreed(true), []),
    retry: React.useCallback(() => setAttempt(n => n + 1), []),
  };
}
