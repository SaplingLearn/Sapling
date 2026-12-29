"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { EventBus, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";

import { loadPdfjs } from "@/lib/original/pdfjs";
import type { ZoomMode } from "@/lib/original/zoom";

import { openPdf, type PdfFailure } from "./openPdf";

export interface PdfState {
  status: "loading" | "ready" | PdfFailure;
  doc: PDFDocumentProxy | null;
  page: number;
  percent: number;
  mode: ZoomMode;
  /** null until looked for; false for a scan. */
  hasText: boolean | null;
}

const START: PdfState = { status: "loading", doc: null, page: 1, percent: 100, mode: "width", hasText: null };

// pdf.js's names for the fits. "auto", how a PDF opens, is the width up to 125%.
const PRESETS: Record<string, string> = { width: "page-width", page: "page-fit" };

async function findText(doc: PDFDocumentProxy, live: () => boolean): Promise<boolean> {
  for (let n = 1; n <= doc.numPages && live(); n += 1) {
    const content = await (await doc.getPage(n)).getTextContent();
    if (content.items.some((item) => "str" in item && item.str.trim())) return true;
  }
  return false;
}

export function usePdfViewer(
  url: string,
  containerRef: RefObject<HTMLDivElement | null>,
  pagesRef: RefObject<HTMLDivElement | null>,
) {
  const [stored, setState] = useState<PdfState & { url: string }>({ ...START, url });
  // A new url starts over, without an effect that sets state.
  const state = stored.url === url ? stored : START;
  const viewerRef = useRef<PDFViewer | null>(null);
  const busRef = useRef<EventBus | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const pages = pagesRef.current;
    if (!container || !pages) return;
    let live = true;
    const patch = (next: Partial<PdfState>) => {
      if (live) setState((s) => ({ ...(s.url === url ? s : START), ...next, url }));
    };

    const session = openPdf({
      url,
      container,
      pages,
      load: loadPdfjs,
      onReady: ({ doc, viewer, bus }) => {
        viewerRef.current = viewer;
        busRef.current = bus;
        bus.on("pagechanging", (e: { pageNumber: number }) => patch({ page: e.pageNumber }));
        bus.on("scalechanging", (e: { scale: number }) => patch({ percent: e.scale * 100 }));
        bus.on("pagesinit", () => {
          viewer.currentScaleValue = "auto";
          patch({ status: "ready", doc });
          findText(doc, () => live).then(
            (hasText) => patch({ hasText }),
            () => patch({ hasText: true }),
          );
        });
      },
      onFail: (status) => patch({ status }),
    });

    // A fit follows the room there is (the page list opening, the window).
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      const viewer = viewerRef.current;
      const value = viewer?.currentScaleValue;
      if (viewer && value && Number.isNaN(Number(value))) viewer.currentScaleValue = value;
    });
    observer?.observe(container);

    return () => {
      live = false;
      observer?.disconnect();
      viewerRef.current = null;
      busRef.current = null;
      session.destroy();
    };
  }, [url, containerRef, pagesRef]);

  const goTo = useCallback((page: number) => {
    if (viewerRef.current) viewerRef.current.currentPageNumber = page;
  }, []);

  const setZoom = useCallback((mode: ZoomMode) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    setState((s) => ({ ...s, mode }));
    viewer.currentScaleValue = typeof mode === "number" ? String(mode / 100) : PRESETS[mode];
  }, []);

  return { ...state, busRef, goTo, setZoom };
}
