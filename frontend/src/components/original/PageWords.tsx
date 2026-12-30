"use client";
/** The words of a page of a PDF, unseen over its picture, to select them. */
import React from "react";

import type { PdfPages } from "@/lib/pdf/openPdf";

import styles from "./PageWords.module.css";

export function PageWords({ pdf, page, width }: { pdf: PdfPages; page: number; width: number }) {
  const ref = React.useRef<HTMLDivElement>(null);
  /** The page's own width: the words are laid at that size, and scaled. */
  const [own, setOwn] = React.useState<number | null>(null);

  React.useEffect(() => {
    const holder = ref.current;
    if (!holder) return;
    const ac = new AbortController();
    void (async () => {
      const size = await pdf.pageSize(page);
      if (ac.signal.aborted) return;
      setOwn(size.width);
      await pdf.layWords(page, holder, ac.signal);
    })().catch(() => {
      // A page whose words cannot be read is only a picture.
    });
    return () => { ac.abort(); holder.replaceChildren(); };
  }, [pdf, page]);
  React.useLayoutEffect(() => {
    ref.current?.style.setProperty("--total-scale-factor", String(own ? width / own : 1));
  }, [own, width]);

  // The page's picture already has a name; a scan has no words at all.
  return <div ref={ref} className={styles.words} data-testid="original-words" />;
}
