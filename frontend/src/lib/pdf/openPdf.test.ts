import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";

// Under Node there is no bundler to give the worker an address.
vi.mock("./pdfAssets", () => ({
  pdfWorkerUrl: () => pathToFileURL(path.resolve("node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs")).href,
  pdfDecoderUrl: () => null,
}));

import { makePdf, notesPdf } from "./__fixtures__/makePdf";
import { openPdf } from "./openPdf";

describe("openPdf", () => {
  it("opens a real file: its pages, their size and its words", async () => {
    const pdf = await openPdf(notesPdf());
    expect(pdf.pageCount).toBe(6);
    expect(await pdf.pageSize(1)).toEqual({ width: 612, height: 792 });
    const hit = await pdf.find("Shortest paths");
    expect(hit?.page).toBe(4);
    expect(hit?.boxes).toHaveLength(1);
    expect(await pdf.find("Red-black trees")).toBeNull();
    pdf.close();
  });

  it("answers with the first page that has the words", async () => {
    const line = (text: string) => ({ lines: [{ text, x: 72, y: 700 }] });
    const pdf = await openPdf(new Blob([makePdf([line("Contents"), line("Heaps, part one"), line("Heaps, part two")])]));
    expect((await pdf.find("heaps"))?.page).toBe(2);
    pdf.close();
  });

  it("finds what is typed on one page at a time", async () => {
    const line = (text: string) => ({ lines: [{ text, x: 72, y: 700 }] });
    const pdf = await openPdf(new Blob([makePdf([line("A heap of heaps"), line("Trees")])]));
    expect(await pdf.findOn(1, "heap")).toHaveLength(2);
    expect(await pdf.findOn(2, "heap")).toEqual([]);
    pdf.close();
  });

  it("leaves the caller's buffer alone", async () => {
    const data = notesPdf();
    const pdf = await openPdf(data);
    expect(data.byteLength).toBeGreaterThan(0);
    pdf.close();
  });

  it("rejects a damaged file and one that needs a password", async () => {
    await expect(openPdf(new TextEncoder().encode("not a pdf at all").buffer)).rejects.toThrow();
    await expect(openPdf(makePdf([{ lines: [] }], { locked: true }))).rejects.toThrow(/password/i);
  });

  it("finds nothing and draws nothing once closed", async () => {
    const pdf = await openPdf(notesPdf());
    pdf.close();
    pdf.close();
    expect(await pdf.find("Graphs")).toBeNull();
    await expect(pdf.pageSize(1)).rejects.toThrow();
  });
});
