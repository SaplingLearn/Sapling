/**
 * The document page's calls (lib/api/documents.ts): the re-read stream, adding
 * a missing file, and the original's bytes; and what each makes stale.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  aiLimitOf,
  attachDocumentOriginal,
  documentThumbnailUrl,
  fetchDocumentOriginal,
  rerunDocumentStream,
  type UploadEvent,
} from "@/lib/api";
import { ApiError } from "@/lib/apiError";

import { ruleFor } from "./readCacheRules";

const frame = (type: string, step: string, data?: unknown) =>
  `event: ${type}\r\ndata: ${JSON.stringify({ type, step, message: `${step}!`, data })}\r\n\r\n`;

const stream = (...frames: string[]) => new Response(frames.join(""), { status: 200 });

function answer(res: Response) {
  const fetchMock = vi.fn(async (..._args: [RequestInfo | URL, RequestInit?]) => res);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("rerunDocumentStream", () => {
  it("follows the run to its result and passes every event on", async () => {
    const rerun = { added: ["Closures"], kept: ["Parsing"], not_found: [] };
    const fetchMock = answer(stream(
      frame("status", "start"),
      frame("progress", "extracted", { concepts: ["Parsing", "Closures"] }),
      frame("result", "finalize", { rerun }),
      frame("status", "done", { document_id: "d 1" }),
    ));
    const events: UploadEvent[] = [];
    const out = await rerunDocumentStream("d 1", e => events.push(e));

    expect(fetchMock.mock.calls[0][0]).toBe("/api/documents/doc/d%201/rerun");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", credentials: "include" });
    expect(events.map(e => e.step)).toEqual(["start", "extracted", "finalize", "done"]);
    expect(out).toEqual({ kind: "processed", documentId: "d 1", result: { rerun } });
  });

  it("carries the AI limit's code and reset time off a mid-stream refusal", async () => {
    answer(stream(
      frame("error", "failed", { code: "LLM_BUDGET_EXCEEDED", reset_at: "2026-12-30T00:00:00Z" }),
      frame("status", "done"),
    ));
    const out = await rerunDocumentStream("d1", () => {});
    expect(out.kind).toBe("failed");
    expect(aiLimitOf(out)?.resetAt).toBe("2026-12-30T00:00:00Z");
  });

  it("rejects with the status and Retry-After when the run never opened", async () => {
    answer(new Response('{"detail":"Slow down."}', { status: 429, headers: { "Retry-After": "600" } }));
    const err = await rerunDocumentStream("d1", () => {}).catch(e => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 429, retryAfterSec: 600 });
  });

  it("rejects when the stream closes with no ending", async () => {
    answer(stream(frame("status", "start")));
    await expect(rerunDocumentStream("d1", () => {})).rejects.toThrow(/ended before/);
  });
});

describe("the original file", () => {
  it("adds a file as multipart and returns the new state", async () => {
    const saved = {
      document_id: "d1", has_original: true, original_state: "stored",
      has_preview: true, original_size: 3, page_count: 1,
    };
    const fetchMock = answer(Response.json(saved));
    const file = new File(["pdf"], "a.pdf", { type: "application/pdf" });
    expect(await attachDocumentOriginal("d1", file)).toEqual(saved);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/documents/doc/d1/original");
    expect((init?.body as FormData).get("file")).toBeInstanceOf(File);
    // The browser writes the multipart boundary; a header of ours would drop it.
    expect(init?.headers).toBeUndefined();
  });

  it("a refused file rejects with its status", async () => {
    answer(new Response('{"detail":"Taken down."}', { status: 451 }));
    await expect(attachDocumentOriginal("d1", new File(["x"], "a.pdf"))).rejects.toMatchObject({ status: 451 });
  });

  it("reads the bytes, or rejects with the status", async () => {
    answer(new Response("bytes", { headers: { "content-type": "application/pdf" } }));
    expect((await fetchDocumentOriginal("d1")).type).toBe("application/pdf");
    answer(new Response("", { status: 404 }));
    await expect(fetchDocumentOriginal("d1")).rejects.toMatchObject({ status: 404 });
  });

  it("names the thumbnail's address", () => {
    expect(documentThumbnailUrl("d/1")).toBe("/api/documents/doc/d%2F1/thumbnail");
  });
});

describe("what a write makes stale", () => {
  it("a re-read drops the Library, the tree and what is built on them", () => {
    expect(ruleFor("POST", "/api/documents/doc/d1/rerun")?.drops)
      .toEqual(expect.arrayContaining(["/api/documents/", "/api/graph/"]));
  });
  it("an added file drops the Library only: nothing was read from it", () => {
    expect(ruleFor("POST", "/api/documents/doc/d1/original")?.drops).toEqual(["/api/documents/"]);
  });
});
