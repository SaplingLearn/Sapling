// @vitest-environment jsdom
/** Reading a document again: the run, how it can end, and what stays on screen. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  getDocuments: vi.fn(), getCourses: vi.fn(), fetchDocumentOriginal: vi.fn(), rerunDocumentStream: vi.fn(), openPdf: vi.fn(),
}));
vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: {}, ready: true }) }));
vi.mock("@/lib/api", async original => ({ ...await original<typeof import("@/lib/api")>(), ...mocks }));
vi.mock("@/lib/libraryApi", async original => ({
  ...await original<typeof import("@/lib/libraryApi")>(), getTrashedDocuments: async () => ({ documents: [] }),
}));
vi.mock("@/lib/pdf/openPdf", () => ({ openPdf: mocks.openPdf }));
// The graphic's own timing is its suite's; here the test says when it lands.
vi.mock("@/components/upload/ReadingScene", () => ({
  ReadingScene: ({ planted, found, onSettled }: { planted: string[]; found: string[] | null; onSettled: () => void }) => (
    <button onClick={onSettled} data-planted={planted.join()} data-found={found?.join() ?? ""}>land</button>
  ),
}));

import { ApiError } from "@/lib/apiError";
import type { UploadOutcome } from "@/lib/api";

import { COURSE, DOC, ON_PAGE_TWO, drivenRun, openDocument, pagesOf } from "./documentTestKit";

const PROCESSED: UploadOutcome = {
  kind: "processed", documentId: "d1",
  result: {
    concepts: { concepts: [{ name: "Determinants" }, { name: "Cofactors" }] },
    rerun: { added: ["Cofactors"], kept: ["Determinants"], not_found: ["Inverses"] },
  },
};

let run: ReturnType<typeof drivenRun>;

beforeEach(() => {
  mocks.getDocuments.mockResolvedValue({ documents: [DOC] });
  mocks.getCourses.mockResolvedValue({ courses: [COURSE] });
  mocks.fetchDocumentOriginal.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  mocks.openPdf.mockResolvedValue(pagesOf({ Determinants: ON_PAGE_TWO }));
  run = drivenRun();
  mocks.rerunDocumentStream.mockReset().mockImplementation(run.stream);
});

async function begin() {
  await openDocument();
  await screen.findByTestId("library-document-pages");
  await userEvent.click(screen.getByTestId("library-document-read-again"));
  await userEvent.click(await screen.findByTestId("library-document-confirm-go"));
}

const end = (outcome: UploadOutcome) => act(async () => { run.end.resolve(outcome); });
const refuse = (err: unknown) => act(async () => { run.end.reject(err); });

describe("a reading that works", () => {
  it("shows its stage as it goes, then what changed on each concept", async () => {
    await begin();
    expect(screen.getByRole("heading", { name: "Reading the file again" })).toHaveFocus();
    expect(screen.getByTestId("library-document-run-stage")).toHaveTextContent("Reading the file…");
    expect(screen.getByRole("button", { name: "land" })).toHaveAttribute("data-planted", "Determinants,Inverses");
    // A second run cannot be asked for, and the old words stay put.
    expect(screen.getByTestId("library-document-read-again")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(DOC.summary!)).toBeInTheDocument();

    act(() => run.send("extracted", { concepts: ["Determinants", "Cofactors"] }));
    expect(screen.getByRole("button", { name: "land" })).toHaveAttribute("data-found", "Determinants,Cofactors");
    expect(screen.getByTestId("library-document-run-stage")).toHaveTextContent("Summarizing and finding concepts…");

    await end(PROCESSED);
    expect(screen.queryByTestId("library-document-changed")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "land" }));

    const changed = await screen.findByTestId("library-document-changed");
    expect(changed).toHaveTextContent("Concepts: 1 new, 1 still there, 1 not found this time. Those not found stay in your tree.");
    expect(changed.closest("[tabindex='-1']")).toHaveFocus();
    const [first, second] = screen.getAllByTestId("library-document-concept");
    expect(within(first).getByText("Still there")).toBeInTheDocument();
    expect(within(second).getByText("Not found this time")).toBeInTheDocument();

    await userEvent.click(within(changed).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Still there")).toBeNull();
    expect(screen.getByTestId("library-document-read-again")).toHaveFocus();
  });

  it("can skip the rest of the graphic once the server is done", async () => {
    await begin();
    await end(PROCESSED);
    await userEvent.click(screen.getByRole("button", { name: "See what changed" }));
    expect(await screen.findByTestId("library-document-changed")).toBeInTheDocument();
  });

  it("does not wait on a graphic with nothing to land", async () => {
    await begin();
    await end({ kind: "processed", documentId: "d1", result: { concepts: { concepts: [] } } });
    expect(await screen.findByTestId("library-document-changed")).toHaveTextContent("No concepts were found");
  });
});

it("Cancel stops waiting and brings the pages back", async () => {
  await begin();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(run.aborted).toBe(true);
  expect(await screen.findByTestId("library-document-stopped")).toHaveTextContent("You stopped the reading.");
  await refuse(new DOMException("stopped", "AbortError"));
  expect(screen.queryByTestId("library-document-run-failed")).toBeNull();
  expect(screen.getByTestId("library-document-pages")).toBeInTheDocument();
});

describe("a reading that does not happen", () => {
  const coded = (status: number, detail: unknown, retryAfterSec?: number) =>
    new ApiError(JSON.stringify({ detail }), status, { body: { detail }, retryAfterSec });

  it.each([
    ["the document is gone", coded(404, "Original not found."), "no longer in your Library"],
    ["no file is saved", coded(409, "This document has no saved file to read again."), "no saved file to read again"],
    ["it is being read already", coded(409, "This document is already being read. Wait for that to finish."), "already being read"],
    ["the hour's readings are used", coded(429, "Too many", 1500), "Try again in 25 minutes."],
    ["the day's AI is used", new ApiError("", 429, { code: "LLM_BUDGET_EXCEEDED", body: { detail: { code: "LLM_BUDGET_EXCEEDED", reset_at: null } } }), "today's limit for AI features"],
    ["the store is down", coded(503, "Couldn't open it."), "could not read the file just now"],
    ["the connection drops", new TypeError("network"), "The connection dropped"],
  ])("%s: says why, and keeps what was there", async (_name, err, words) => {
    await begin();
    await refuse(err);
    const failed = await screen.findByTestId("library-document-run-failed");
    expect(failed).toHaveTextContent(words);
    expect(screen.getByText(DOC.summary!)).toBeInTheDocument();
    expect(screen.getAllByTestId("library-document-concept")).toHaveLength(2);
    await userEvent.click(within(failed).getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("library-document-confirm")).toBeInTheDocument();
  });

  it("a failure part of the way through says what the server said", async () => {
    await begin();
    act(() => run.send("classify"));
    await end({ kind: "failed", message: "Reading this document again failed. Nothing was changed. Please try again.", afterResult: false });
    expect(await screen.findByTestId("library-document-run-failed")).toHaveTextContent("Nothing was changed.");
    await waitFor(() => expect(screen.getByTestId("library-document-pages")).toBeInTheDocument());
  });

  it("the day's AI can run out part of the way through", async () => {
    await begin();
    await end({ kind: "failed", message: "x", afterResult: false, code: "LLM_BUDGET_EXCEEDED" });
    expect(await screen.findByTestId("library-document-run-failed")).toHaveTextContent("today's limit for AI features");
  });
});
