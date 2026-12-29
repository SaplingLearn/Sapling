"use client";
import React from "react";

import type { PdfPages, TextMatch } from "@/lib/pdf/openPdf";

/** By concept name: where the file names it, null when it does not, absent while it is looked for. */
export type ConceptPages = ReadonlyMap<string, TextMatch | null>;

const NONE: ConceptPages = new Map();

/** Looks each concept's own name up in the file, one after another, in the order shown. */
export function useConceptPages(pdf: PdfPages | null, names: readonly string[]): ConceptPages {
  const [found, setFound] = React.useState<{ pdf: PdfPages | null; pages: ConceptPages }>({ pdf: null, pages: NONE });
  const key = JSON.stringify(names);

  React.useEffect(() => {
    if (!pdf) return;
    let live = true;
    void (async () => {
      const pages = new Map<string, TextMatch | null>();
      for (const name of JSON.parse(key) as string[]) {
        const match = await pdf.find(name).catch(() => null);
        if (!live) return;
        pages.set(name, match);
        setFound({ pdf, pages: new Map(pages) });
      }
    })();
    return () => { live = false; };
  }, [pdf, key]);

  return pdf && found.pdf === pdf ? found.pages : NONE;
}
