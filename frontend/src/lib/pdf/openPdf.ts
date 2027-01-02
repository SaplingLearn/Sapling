/**
 * A PDF opened in the browser: its pages drawn, and its words found.
 *
 * pdf.js is loaded on the first call, not with the page, and works in its own
 * worker. Everything it needs comes from our origin (`pdfAssets`): no remote
 * fonts or character maps, so text whose font is not in the file is drawn in
 * a system font. This version of pdf.js never evaluates code from a file.
 *
 * A file that is encrypted, damaged or empty rejects from `openPdf`; nothing
 * here asks for a password.
 */
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

import { pdfDecoderUrl, pdfWorkerUrl } from "./pdfAssets";
import {
  boxesFor, evenWidths, matchEvery, matchLetters, readPage, type MeasureRun, type PageBox, type PageText, type TextRun,
} from "./textMatch";

export type { PageBox } from "./textMatch";

export interface TextMatch {
  page: number;
  /** One box per line the words span. */
  boxes: PageBox[];
}

export interface PdfPages {
  pageCount: number;
  pageSize(page: number): Promise<{ width: number; height: number }>;
  /** Draws a page `cssWidth` wide. The canvas keeps its old picture until the new one is whole. */
  render(page: number, canvas: HTMLCanvasElement, cssWidth: number, signal?: AbortSignal): Promise<void>;
  /** Lays a page's words over its picture, unseen, so they can be selected. */
  layWords(page: number, holder: HTMLElement, signal?: AbortSignal): Promise<void>;
  /** The first place the words stand on a page, or null. Never a near miss. */
  find(text: string): Promise<TextMatch | null>;
  /** Everywhere the text stands on one page, inside words too: its boxes, in reading order. */
  findOn(page: number, text: string): Promise<PageBox[][]>;
  /** A picture's own width in CSS pixels: it is not enlarged past it unless asked to be. */
  ownWidth?: number;
  close(): void;
}

/** Sharper than this costs memory a screen does not show. */
const MAX_PIXEL_RATIO = 2;
/** iOS refuses a canvas larger than this many pixels. */
const MAX_CANVAS_PIXELS = 16_000_000;

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let loading: Promise<PdfJs> | null = null;

function loadPdfJs(): Promise<PdfJs> {
  loading ??= import("pdfjs-dist/legacy/build/pdf.mjs").then(pdfjs => {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl();
    return pdfjs;
  }).catch(err => {
    // A failed download must not be remembered: the next file tries again.
    loading = null;
    throw err;
  });
  return loading;
}

/** Hands pdf.js the image decoders, and nothing else, from our own origin. */
class OwnOriginFiles {
  async fetch({ filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = pdfDecoderUrl(filename);
    if (!url) throw new Error(`Not bundled: ${filename}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not load ${filename}`);
    return new Uint8Array(await res.arrayBuffer());
  }
}

function abortError(): DOMException {
  return new DOMException("The page was not drawn.", "AbortError");
}

/** Measures with a font of the run's own kind, stretched to the run's width. */
function measureWith(families: Record<string, { fontFamily?: string }>): MeasureRun {
  const ctx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!ctx) return evenWidths;
  return (run, str, index) => {
    ctx.font = `40px ${families[run.fontName ?? ""]?.fontFamily || "sans-serif"}`;
    const whole = ctx.measureText(str).width;
    return whole ? ctx.measureText(str.slice(0, index)).width / whole : evenWidths(run, str, index);
  };
}

interface ReadablePage { text: PageText; measure: MeasureRun }

/** How large to draw a page `cssWidth` wide: sharp on this screen, and no larger than a canvas can be. */
export function drawScale(size: { width: number; height: number }, cssWidth: number): number {
  const ratio = Math.min(MAX_PIXEL_RATIO, globalThis.devicePixelRatio || 1);
  return Math.min((cssWidth * ratio) / size.width, Math.sqrt(MAX_CANVAS_PIXELS / (size.width * size.height)));
}

async function drawPage(page: PDFPageProxy, canvas: HTMLCanvasElement, cssWidth: number, signal?: AbortSignal) {
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: drawScale(size, cssWidth) });

  // Drawn aside and copied over, so a resize never flashes an empty page and
  // two draws never meet on one canvas (pdf.js refuses that).
  const aside = document.createElement("canvas");
  aside.width = Math.max(1, Math.round(viewport.width));
  aside.height = Math.max(1, Math.round(viewport.height));
  const task = page.render({ canvas: aside, viewport });
  const cancel = () => task.cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
  } catch (err) {
    throw signal?.aborted ? abortError() : err;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  if (signal?.aborted) throw abortError();
  canvas.width = aside.width;
  canvas.height = aside.height;
  canvas.getContext("2d")?.drawImage(aside, 0, 0);
  // Gives the memory back now, not at the next collection.
  aside.width = 0;
  aside.height = 0;
}

class OpenPdf implements PdfPages {
  readonly pageCount: number;
  private closed = false;
  private readonly texts = new Map<number, Promise<ReadablePage>>();

  constructor(private readonly doc: PDFDocumentProxy) {
    this.pageCount = doc.numPages;
  }

  private page(n: number): Promise<PDFPageProxy> {
    if (this.closed) return Promise.reject(new Error("This file has been closed."));
    return this.doc.getPage(n);
  }

  private text(n: number): Promise<ReadablePage> {
    let text = this.texts.get(n);
    if (!text) {
      text = this.page(n).then(p => p.getTextContent()).then(content => ({
        text: readPage(content.items as TextRun[]),
        measure: measureWith(content.styles),
      }));
      this.texts.set(n, text);
    }
    return text;
  }

  async pageSize(n: number) {
    const { width, height } = (await this.page(n)).getViewport({ scale: 1 });
    return { width, height };
  }

  async render(n: number, canvas: HTMLCanvasElement, cssWidth: number, signal?: AbortSignal) {
    if (signal?.aborted) throw abortError();
    const page = await this.page(n);
    if (signal?.aborted) throw abortError();
    await drawPage(page, canvas, cssWidth, signal);
  }

  async layWords(n: number, holder: HTMLElement, signal?: AbortSignal) {
    const page = await this.page(n);
    const { TextLayer } = await loadPdfJs();
    if (signal?.aborted) return;
    const layer = new TextLayer({
      textContentSource: page.streamTextContent(), container: holder, viewport: page.getViewport({ scale: 1 }),
    });
    signal?.addEventListener("abort", () => layer.cancel(), { once: true });
    await layer.render();
  }

  async find(text: string): Promise<TextMatch | null> {
    for (let n = 1; n <= this.pageCount && !this.closed; n++) {
      // A page whose text cannot be read is a page without the words.
      const read = await this.text(n).catch(() => null);
      const hit = read && matchLetters(read.text, text);
      if (!read || !hit || this.closed) continue;
      const frame = (await this.page(n)).getViewport({ scale: 1 });
      return { page: n, boxes: boxesFor(read.text, hit, frame, read.measure) };
    }
    return null;
  }

  async findOn(n: number, text: string): Promise<PageBox[][]> {
    // A page whose text cannot be read is a page without the words.
    const read = await this.text(n).catch(() => null);
    const hits = read && !this.closed ? matchEvery(read.text, text) : [];
    if (!read || !hits.length) return [];
    const frame = (await this.page(n)).getViewport({ scale: 1 });
    return hits.map(hit => boxesFor(read.text, hit, frame, read.measure));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.texts.clear();
    void this.doc.loadingTask.destroy().catch(() => {});
  }
}

export async function openPdf(source: Blob | ArrayBuffer): Promise<PdfPages> {
  // The buffer is handed over to the worker, so a caller's own is copied.
  const data = source instanceof ArrayBuffer ? source.slice(0) : await source.arrayBuffer();
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({
    data,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    BinaryDataFactory: OwnOriginFiles,
    useWorkerFetch: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages < 1) throw new Error("This PDF has no pages.");
    return new OpenPdf(doc);
  } catch (err) {
    await task.destroy().catch(() => {});
    throw err;
  }
}
