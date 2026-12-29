"use client";

import React, { useEffect, useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

import { Thumbnail } from "./Thumbnail";

interface Props {
  doc: PDFDocumentProxy;
  page: number;
  onGo: (page: number) => void;
}

/** The left panel of page thumbnails. It takes its own width: no overlay. */
export function PageList({ doc, page, onGo }: Props) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest" });
  }, [page]);

  return (
    <nav
      ref={ref}
      aria-label="Pages"
      data-testid="original-pages"
      className="max-md:hidden w-44 shrink-0 overflow-y-auto border-r border-r-border bg-bg-panel py-3 flex flex-col items-center gap-3"
    >
      {Array.from({ length: doc.numPages }, (_, i) => i + 1).map((n) => (
        <Thumbnail key={n} doc={doc} number={n} current={n === page} onSelect={onGo} />
      ))}
    </nav>
  );
}
