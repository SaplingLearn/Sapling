// One pdf.js viewer over one file, and everything needed to take it down
// again: pdf.js's shipped PDFViewer does the page virtualisation, the text
// layer and find. No scripting manager is given and forms are not enabled, so
// nothing in a PDF runs.

import type { PDFDocumentProxy } from "pdfjs-dist";
import type { EventBus, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";

import { pdfAssetUrls, type loadPdfjs } from "@/lib/original/pdfjs";

export type PdfFailure = "password" | "corrupt" | "error";

export function pdfFailure(error: unknown): PdfFailure {
  const name = (error as { name?: string } | null)?.name;
  if (name === "PasswordException") return "password";
  if (name === "InvalidPDFException" || name === "FormatError") return "corrupt";
  return "error";
}

interface Options {
  url: string;
  container: HTMLDivElement;
  pages: HTMLDivElement;
  load: typeof loadPdfjs;
  /** Called before the pages are set, so listeners miss nothing. */
  onReady: (ready: { doc: PDFDocumentProxy; viewer: PDFViewer; bus: EventBus }) => void;
  onFail: (failure: PdfFailure) => void;
}

export function openPdf({ url, container, pages, load, onReady, onFail }: Options) {
  const abort = new AbortController();
  let release: (() => void) | null = null;

  const run = async () => {
    const { pdfjs, viewer: lib } = await load();
    if (abort.signal.aborted) return;
    const { imageResourcesPath, ...assets } = pdfAssetUrls(window.location.origin);
    const task = pdfjs.getDocument({
      url,
      withCredentials: true,
      // The route sends the whole file and takes no Range.
      disableRange: true,
      enableXfa: false,
      cMapPacked: true,
      ...assets,
    });
    release = () => { void task.destroy(); };
    const doc = await task.promise;
    if (abort.signal.aborted) return;

    const bus = new lib.EventBus();
    const linkService = new lib.PDFLinkService({
      eventBus: bus,
      externalLinkTarget: lib.LinkTarget.BLANK,
      externalLinkRel: "noopener noreferrer nofollow",
    });
    const findController = new lib.PDFFindController({ eventBus: bus, linkService });
    const options = {
      container,
      viewer: pages,
      eventBus: bus,
      linkService,
      findController,
      imageResourcesPath,
      removePageBorders: true,
      annotationMode: pdfjs.AnnotationMode.ENABLE,
      annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
      // Draws the selection through a backdrop filter; the plain one will do.
      enableSelectionRendering: false,
      abortSignal: abort.signal,
    };
    const viewer = new lib.PDFViewer(options);
    linkService.setViewer(viewer);
    release = () => {
      viewer.setDocument(null as unknown as PDFDocumentProxy);
      linkService.setDocument(null as unknown as PDFDocumentProxy);
      pages.textContent = "";
      void task.destroy();
    };
    onReady({ doc, viewer, bus });
    viewer.setDocument(doc);
    linkService.setDocument(doc, null);
  };

  run().catch((error: unknown) => {
    if (!abort.signal.aborted) onFail(pdfFailure(error));
  });

  return {
    destroy() {
      abort.abort();
      release?.();
      release = null;
    },
  };
}
