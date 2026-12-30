"use client";
/** Take the reader to some words of the document, for Clov's "show me where". */
import React from "react";

import { useToast } from "@/components/ToastProvider";
import { PLACED } from "@/components/workspace/WorkspaceContext";
import type { Pages } from "@/components/library/document/useOriginalPages";
import { useLatest } from "@/lib/notes/useLatest";
import type { PdfPages, TextMatch } from "@/lib/pdf/openPdf";

import { showInText } from "./showInText";

/**
 * What to look for, one after the other. The words were read from the file by
 * another program than the one that draws it, so a hyphen or a formula in the
 * middle can differ: then one end of them is enough to find the place.
 */
export function triesFor(quote: string): string[] {
  const words = quote.split(/\s+/);
  return words.length < 8 ? [quote] : [quote, words.slice(0, 5).join(" "), words.slice(-5).join(" ")];
}

async function lookFor(pdf: PdfPages, quote: string): Promise<TextMatch | null> {
  for (const words of triesFor(quote)) {
    const match = await pdf.find(words).catch(() => null);
    if (match) return match;
  }
  return null;
}

/** `page`: the document's page, which can hold its text in place of pages. */
export function useShowWords(
  pages: Pages, onFound: (match: TextMatch) => void, page: React.RefObject<HTMLElement | null>,
): (quote: string) => void {
  const toast = useToast();
  const latest = useLatest({ toast, onFound });
  const [quote, setQuote] = React.useState<{ text: string } | null>(null);
  const pdf = pages.kind === "ready" ? pages.pdf : null;
  /** The pages will not come, or not until the student says so. */
  const never = !pdf && pages.kind !== "loading";

  React.useEffect(() => {
    if (!quote || (!pdf && !never)) return;
    let live = true;
    void (async () => {
      const match = pdf && await lookFor(pdf, quote.text);
      if (!live) return;
      setQuote(null);
      const text = pdf ? null : page.current?.querySelector<HTMLElement>('[data-testid="library-document-text"]');
      if (text) {
        text.dispatchEvent(new Event(PLACED));
        showInText(text, quote.text, () => latest.current.toast.info("Those words could not be found in the text."));
        return;
      }
      if (match) latest.current.onFound(match);
      else latest.current.toast.info(pdf ? "Those words could not be found on the pages." : "The pages of this file are not shown, so the words cannot be marked.");
    })();
    return () => { live = false; };
  }, [quote, pdf, never, latest, page]);

  return React.useCallback((text: string) => setQuote({ text }), []);
}
