// pdf.js, loaded only when a PDF opens. The "legacy" build is the one with
// polyfills: the default build calls APIs that only this year's browsers have.

export type PdfLib = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
export type PdfViewerLib = typeof import("pdfjs-dist/legacy/web/pdf_viewer.mjs");

let loading: Promise<{ pdfjs: PdfLib; viewer: PdfViewerLib }> | null = null;

async function load() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  // After the core: the viewer reads it from globalThis.pdfjsLib.
  const viewer = await import("pdfjs-dist/legacy/web/pdf_viewer.mjs");
  return { pdfjs, viewer };
}

export function loadPdfjs() {
  loading ??= load().catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Where scripts/copy-pdf-assets.mjs puts what pdf.js fetches at run time. */
export function pdfAssetUrls(origin: string) {
  const at = (folder: string) => new URL(`/pdfjs/${folder}/`, origin).toString();
  return {
    cMapUrl: at("cmaps"),
    standardFontDataUrl: at("standard_fonts"),
    wasmUrl: at("wasm"),
    iccUrl: at("iccs"),
    imageResourcesPath: at("images"),
  };
}
