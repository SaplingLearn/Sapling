"use client";
/** The student's own file, downloaded once and opened as pages. */
import React from "react";

import { fetchDocumentOriginal } from "@/lib/api";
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
  | { kind: "missing" | "removed" | "unavailable" | "office" | "loading" }
  | { kind: "ask"; bytes: number }
  | { kind: "ready"; pdf: PdfPages }
  /** `gone`: the store has no file; `download`: it did not arrive; `open`: it is not a PDF we can draw. */
  | { kind: "failed"; why: "gone" | "download" | "open" };

/** What the row alone decides, or null when the file has to be fetched. */
function settledBy(doc: Doc, agreed: boolean): Pages | null {
  const state = originalStateOf(doc);
  if (state !== "stored") return { kind: state };
  if (OFFICE.has(fmtOf(doc))) return { kind: "office" };
  const bytes = doc.original_size ?? 0;
  return bytes > ASK_ABOVE_BYTES && !agreed ? { kind: "ask", bytes } : null;
}

async function open(docId: string, pictures: boolean, signal: AbortSignal): Promise<Pages> {
  let file: Blob;
  try {
    file = await fetchDocumentOriginal(docId, signal);
  } catch (err) {
    return { kind: "failed", why: statusOf(err) === 404 ? "gone" : "download" };
  }
  // A renamed file can lose its extension; the server's type is the truth.
  const picture = pictures && PICTURE_TYPES.has(file.type);
  if (!picture && file.type && file.type !== PDF_TYPE && file.type !== "application/octet-stream") return { kind: "office" };
  try {
    return { kind: "ready", pdf: await (picture ? openPicture(file) : openPdf(file)) };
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
  const [fetched, setFetched] = React.useState<Pages>({ kind: "loading" });

  React.useEffect(() => {
    if (!wanted) return;
    const ac = new AbortController();
    let mine: Pages | null = null;
    setFetched({ kind: "loading" });
    void open(doc.id, pictures, ac.signal).then(pages => {
      mine = pages;
      if (!ac.signal.aborted) setFetched(pages);
      else if (pages.kind === "ready") pages.pdf.close();
    });
    return () => {
      ac.abort();
      if (mine?.kind === "ready") mine.pdf.close();
    };
  }, [doc.id, wanted, attempt, pictures]);

  return {
    pages: settled ?? fetched,
    agree: React.useCallback(() => setAgreed(true), []),
    retry: React.useCallback(() => setAttempt(n => n + 1), []),
  };
}
