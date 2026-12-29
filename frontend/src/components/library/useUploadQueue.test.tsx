// @vitest-environment jsdom
/** What the queue records for the progress bar and the tree. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", () => ({ uploadDocumentStream: vi.fn() }));

import { uploadDocumentStream, type UploadEvent, type UploadOutcome } from "@/lib/api";

import { UPLOAD_CONCURRENCY, rowsFor, useUploadQueue } from "./useUploadQueue";

const mockedUpload = vi.mocked(uploadDocumentStream);

type Emit = (event: UploadEvent) => void;

/** One held-open upload per call: the test sends its events and ends it. */
function holdUploads() {
  const held: { emit: Emit; end: (outcome: UploadOutcome) => void }[] = [];
  mockedUpload.mockImplementation((_fd, onEvent) => new Promise<UploadOutcome>(resolve => {
    held.push({ emit: onEvent, end: resolve });
  }));
  return held;
}

const processed = (id: string, names: string[]): UploadOutcome => ({
  kind: "processed",
  documentId: id,
  result: { classification: { category: "slides" }, concepts: { concepts: names.map(name => ({ name })) } },
});

function start(files: string[]) {
  const hook = renderHook(() => useUploadQueue("u1"));
  act(() => { hook.result.current.setRows(rowsFor(files.map(n => new File(["x"], n)))); });
  act(() => { hook.result.current.start("c1"); });
  return hook;
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("useUploadQueue", () => {
  it("starts a row on the client's own first step, then follows the server's", async () => {
    const held = holdUploads();
    const { result } = start(["a.pdf"]);
    await waitFor(() => expect(held).toHaveLength(1));
    expect(result.current.rows[0].step).toBe("starting");

    act(() => { held[0].emit({ type: "progress", step: "classify", message: "Classifying document..." }); });
    expect(result.current.rows[0]).toMatchObject({ step: "classify", progress: "Classifying document..." });
  });

  it("keeps the last step it can place when an unknown one arrives", async () => {
    const held = holdUploads();
    const { result } = start(["a.pdf"]);
    await waitFor(() => expect(held).toHaveLength(1));
    act(() => { held[0].emit({ type: "progress", step: "extract", message: "Extracting…" }); });
    act(() => { held[0].emit({ type: "status", step: "queued", message: "Waiting for a worker." }); });
    expect(result.current.rows[0]).toMatchObject({ step: "extract", progress: "Waiting for a worker." });
  });

  it("records a saved file's concepts and the order the files finished in", async () => {
    const held = holdUploads();
    const { result } = start(["a.pdf", "b.pdf"]);
    await waitFor(() => expect(held).toHaveLength(2));

    await act(async () => { held[1].end(processed("d2", ["Trees"])); });
    await act(async () => { held[0].end(processed("d1", ["Graphs", "Heaps"])); });

    expect(result.current.rows[1]).toMatchObject({ status: "done", concepts: ["Trees"], finishedSeq: 0 });
    expect(result.current.rows[0]).toMatchObject({ status: "done", concepts: ["Graphs", "Heaps"], finishedSeq: 1 });
  });

  it("takes the concepts the server names before the file is saved, and none from a server that does not", async () => {
    const held = holdUploads();
    const { result } = start(["a.pdf", "b.pdf"]);
    await waitFor(() => expect(held).toHaveLength(2));
    act(() => {
      held[0].emit({ type: "progress", step: "extracted", message: "Extracted 2.", data: { concepts: ["Graphs", " ", 7, "Trees"] } });
      held[1].emit({ type: "progress", step: "extracted", message: "Extracted 2." });
    });
    expect(result.current.rows[0]).toMatchObject({ step: "extracted", found: ["Graphs", "Trees"] });
    expect(result.current.rows[0].concepts).toBeUndefined();
    expect(result.current.rows[1].found).toBeUndefined();

    // The saved result is the last word on what was linked; a retry forgets both.
    await act(async () => { held[0].end({ kind: "failed", message: "Nope.", afterResult: false }); });
    act(() => { result.current.retry(result.current.rows[0].id, "c1"); });
    await waitFor(() => expect(held).toHaveLength(3));
    expect(result.current.rows[0].found).toBeUndefined();
  });

  it("leaves a failed row on the step it failed at, and clears it on retry", async () => {
    const held = holdUploads();
    const { result } = start(["a.pdf"]);
    await waitFor(() => expect(held).toHaveLength(1));
    act(() => { held[0].emit({ type: "progress", step: "extract", message: "Extracting…" }); });
    await act(async () => { held[0].end({ kind: "failed", message: "Nope.", afterResult: false }); });
    expect(result.current.rows[0]).toMatchObject({ status: "error", step: "extract", error: "Nope." });

    act(() => { result.current.retry(result.current.rows[0].id, "c1"); });
    await waitFor(() => expect(held).toHaveLength(2));
    expect(result.current.rows[0]).toMatchObject({ status: "uploading", step: "starting" });
    expect(result.current.rows[0].concepts).toBeUndefined();
  });

  it("runs a folder's files a few at a time, starting the next as one finishes", async () => {
    const held = holdUploads();
    const names = Array.from({ length: UPLOAD_CONCURRENCY + 2 }, (_, i) => `f${i}.pdf`);
    const { result } = start(names);
    await waitFor(() => expect(held).toHaveLength(UPLOAD_CONCURRENCY));
    expect(result.current.rows.filter(r => r.status === "pending")).toHaveLength(2);

    await act(async () => { held[0].end(processed("d0", [])); });
    await waitFor(() => expect(held).toHaveLength(UPLOAD_CONCURRENCY + 1));
    expect(result.current.finished).toBe(false);
  });

  it("never runs a row twice when start is called again", async () => {
    const held = holdUploads();
    const { result } = start(["a.pdf", "b.pdf"]);
    await waitFor(() => expect(held).toHaveLength(2));
    act(() => { result.current.start("c1"); });
    await new Promise(r => setTimeout(r, 0));
    expect(held).toHaveLength(2);
  });

  it("a reset stops rows still waiting their turn", async () => {
    const held = holdUploads();
    const { result } = start(Array.from({ length: UPLOAD_CONCURRENCY + 1 }, (_, i) => `f${i}.pdf`));
    await waitFor(() => expect(held).toHaveLength(UPLOAD_CONCURRENCY));
    act(() => { result.current.reset(); });
    await act(async () => { held.forEach(h => h.end(processed("d", []))); });
    await new Promise(r => setTimeout(r, 0));
    expect(held).toHaveLength(UPLOAD_CONCURRENCY);
  });

  it("a retry waits for a free slot like any other row", async () => {
    const held = holdUploads();
    const { result } = start(Array.from({ length: UPLOAD_CONCURRENCY + 1 }, (_, i) => `f${i}.pdf`));
    await waitFor(() => expect(held).toHaveLength(UPLOAD_CONCURRENCY));
    // The first fails; its slot goes to the last file, so every slot is busy.
    await act(async () => { held[0].end({ kind: "failed", message: "Nope.", afterResult: false }); });
    await waitFor(() => expect(held).toHaveLength(UPLOAD_CONCURRENCY + 1));

    const failed = result.current.rows[0].id;
    act(() => { result.current.retry(failed, "c1"); });
    act(() => { result.current.retry(failed, "c1"); });
    expect(result.current.rows[0].status).toBe("pending");
    await new Promise(r => setTimeout(r, 0));
    expect(held).toHaveLength(UPLOAD_CONCURRENCY + 1);

    await act(async () => { held[1].end(processed("d1", [])); });
    await waitFor(() => expect(held).toHaveLength(UPLOAD_CONCURRENCY + 2));
    expect(result.current.rows[0].status).toBe("uploading");
    await new Promise(r => setTimeout(r, 0));
    expect(held).toHaveLength(UPLOAD_CONCURRENCY + 2);
  });

  it("never starts a waiting row whose batch was replaced", async () => {
    const held = holdUploads();
    const { result } = start(Array.from({ length: UPLOAD_CONCURRENCY + 1 }, (_, i) => `f${i}.pdf`));
    await waitFor(() => expect(held).toHaveLength(UPLOAD_CONCURRENCY));
    act(() => { result.current.setRows(rowsFor([new File(["x"], "new.pdf")])); });
    await act(async () => { held[0].end(processed("d0", [])); });
    await new Promise(r => setTimeout(r, 0));
    expect(held).toHaveLength(UPLOAD_CONCURRENCY);
  });
});
