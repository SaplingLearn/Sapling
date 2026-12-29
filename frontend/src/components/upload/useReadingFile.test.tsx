// @vitest-environment jsdom
/** Whose turn it is in the reading graphic, and the PDF it holds open. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

vi.mock("@/lib/pdf/openPdf", () => ({ openPdf: vi.fn() }));

import { openPdf, type PdfPages } from "@/lib/pdf/openPdf";

import { LOCAL_PDF_MAX_BYTES, useReadingFile, type ReadingRow } from "./useReadingFile";

const mockedOpen = vi.mocked(openPdf);
const pages = () => ({ pageCount: 1, close: vi.fn() }) as unknown as PdfPages;

const row = (id: string, patch: Partial<ReadingRow> = {}): ReadingRow => ({
  id, file: new File(["x"], `${id}.pdf`), status: "uploading", ...patch,
});

async function reading(rows: ReadingRow[]) {
  const hook = renderHook(({ r }) => useReadingFile(r), { initialProps: { r: rows } });
  await act(async () => {});
  return {
    now: () => hook.result.current,
    set: (r: ReadingRow[]) => act(async () => { hook.rerender({ r }); }),
    unmount: hook.unmount,
  };
}

beforeEach(() => { mockedOpen.mockReset(); mockedOpen.mockImplementation(async () => pages()); });

describe("useReadingFile", () => {
  it("opens the first PDF before the upload starts", async () => {
    const h = await reading([row("a", { status: "pending" }), row("b", { status: "pending" })]);
    expect(mockedOpen).toHaveBeenCalledTimes(1);
    expect(h.now().pdf).not.toBeNull();
    expect(h.now().found).toBeNull();
  });

  it("opens no Office file and no PDF past the size cap", async () => {
    const huge = new File(["x"], "huge.pdf");
    Object.defineProperty(huge, "size", { value: LOCAL_PDF_MAX_BYTES + 1 });
    expect((await reading([row("a", { file: huge })])).now().pdf).toBeNull();
    expect((await reading([row("b", { file: new File(["x"], "b.docx") })])).now().pdf).toBeNull();
    expect(mockedOpen).not.toHaveBeenCalled();
  });

  it("shows no pages for a PDF that will not open", async () => {
    mockedOpen.mockRejectedValue(new Error("password"));
    const h = await reading([row("a", { found: ["Graphs"] })]);
    expect(h.now().pdf).toBeNull();
    expect(h.now().found).toEqual(["Graphs"]);
  });

  it("starts on the early names, then takes the saved ones as the last word", async () => {
    const a = row("a", { found: ["Graphs", "Trees"] });
    const h = await reading([a]);
    expect(h.now().found).toEqual(["Graphs", "Trees"]);
    await h.set([{ ...a, status: "done", concepts: ["Graphs"], finishedSeq: 0 }]);
    expect(h.now().found).toEqual(["Graphs"]);
    // Still being shown one by one, so not on the tree already.
    expect(h.now().planted).toEqual([]);
  });

  it("stays with a file until it is saved and its concepts have landed", async () => {
    const a = row("a", { found: ["Graphs"] });
    const b = row("b");
    const h = await reading([a, b]);
    const first = h.now().pdf;
    act(() => h.now().onSettled());
    expect(h.now().pdf).toBe(first);
    await h.set([{ ...a, status: "done", concepts: ["Graphs"], finishedSeq: 0 }, b]);
    expect(h.now().pdf).not.toBe(first);
    expect(h.now().found).toBeNull();
    expect(h.now().planted).toEqual(["Graphs"]);
    expect(first!.close).toHaveBeenCalledTimes(1);
  });

  it("plants what the other files bring, in the order they finish", async () => {
    const h = await reading([
      row("a"),
      row("b", { status: "done", concepts: ["Heaps"], finishedSeq: 1 }),
      row("c", { status: "done", concepts: ["Sorting"], finishedSeq: 0 }),
    ]);
    expect(h.now().planted).toEqual(["Sorting", "Heaps"]);
  });

  it("moves on from a file that failed, and shows nothing it named", async () => {
    const a = row("a", { found: ["Graphs"] });
    const h = await reading([a, row("b")]);
    await h.set([{ ...a, status: "error" }, row("b", { found: ["Trees"] })]);
    expect(h.now().found).toEqual(["Trees"]);
    expect(h.now().planted).toEqual([]);
  });

  it("plays a lone file again when it is retried", async () => {
    const a = row("a", { found: ["Graphs"] });
    const h = await reading([a]);
    act(() => h.now().onSettled());
    await h.set([{ ...a, status: "error" }]);
    expect(h.now().found).toBeNull();
    await h.set([{ ...a, status: "done", concepts: ["Graphs"], finishedSeq: 0 }]);
    expect(h.now().found).toEqual(["Graphs"]);
    expect(h.now().planted).toEqual([]);
    expect(mockedOpen).toHaveBeenCalledTimes(1);
  });

  it("closes the PDF when the dialog goes, also one still opening", async () => {
    const h = await reading([row("a")]);
    const { pdf } = h.now();
    h.unmount();
    expect(pdf!.close).toHaveBeenCalledTimes(1);

    let open: (p: PdfPages) => void = () => {};
    mockedOpen.mockImplementation(() => new Promise(resolve => { open = resolve; }));
    const late = await reading([row("b")]);
    late.unmount();
    const file = pages();
    await act(async () => { open(file); });
    expect(file.close).toHaveBeenCalledTimes(1);
  });
});
