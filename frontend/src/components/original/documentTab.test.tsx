// @vitest-environment jsdom
/** A document's page inside a tab: its notes, its name, and Clov. */
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDocuments: vi.fn(), getCourses: vi.fn(), fetchDocumentOriginal: vi.fn(), getTrashedDocuments: vi.fn(), openPdf: vi.fn(), getDocumentText: vi.fn(),
}));
vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: {}, ready: true }) }));
vi.mock("@/lib/api", async original => ({ ...await original<typeof import("@/lib/api")>(), ...mocks }));
vi.mock("@/lib/libraryApi", async original => ({
  ...await original<typeof import("@/lib/libraryApi")>(), getTrashedDocuments: mocks.getTrashedDocuments,
}));
vi.mock("@/lib/pdf/openPdf", () => ({ openPdf: mocks.openPdf }));

import type { PdfPages } from "@/lib/pdf/openPdf";
import type { Document as Doc } from "@/lib/types";

import { ClovDesk, useClovDesk } from "../clov/clovDesk";
import { DocumentScreen } from "../library/document/DocumentScreen";
import { COURSE, DOC, ON_PAGE_TWO, pagesOf } from "../library/document/documentTestKit";
import { ToastProvider } from "../ToastProvider";
import { ActionsContext, PaneContext, type TabHandle, type WorkspaceActions } from "../workspace/WorkspaceContext";

const tabs = {
  open: vi.fn(), toLibrary: vi.fn(), showInstead: vi.fn(), report: vi.fn(), started: vi.fn(),
  handle: vi.fn((_: string, _handle: TabHandle) => () => {}), scrollOf: () => 0, saveScroll: vi.fn(),
};
const desk: { show: ((docId: string, quote: string) => void) | null } = { show: null };
function Desk() {
  const { show } = useClovDesk();
  React.useEffect(() => { desk.show = show; }, [show]);
  return null;
}

async function open(change: Partial<Doc> = {}, again = false) {
  mocks.getDocuments.mockResolvedValue({ documents: [{ ...DOC, ...change }] });
  render(
    <ToastProvider>
      <ActionsContext.Provider value={tabs as unknown as WorkspaceActions}>
        <PaneContext.Provider value={{ id: "original:d1", active: true, half: false }}>
          <ClovDesk><DocumentScreen docId="d1" again={again} /><Desk /></ClovDesk>
        </PaneContext.Provider>
      </ActionsContext.Provider>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCourses.mockResolvedValue({ courses: [COURSE] });
  mocks.getTrashedDocuments.mockResolvedValue({ documents: [] });
  mocks.fetchDocumentOriginal.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  mocks.openPdf.mockResolvedValue(pagesOf({ "row swaps flip the sign": ON_PAGE_TWO }));
});

describe("a document's page in a tab", () => {
  it("names its tab, and opens the notes in another", async () => {
    await open();
    const notes = await screen.findByTestId("library-document-notes");
    expect(notes).toHaveTextContent("Create Notes");
    expect(tabs.report).toHaveBeenCalledWith("original:d1", { name: "Determinants Lecture 7" });
    fireEvent.click(notes);
    expect(tabs.open).toHaveBeenCalledWith("d1", "notes", { write: true });
  });

  it("says that there are notes already", async () => {
    await open({ has_notes: true });
    fireEvent.click(await screen.findByText("Open Notes"));
    expect(tabs.open).toHaveBeenCalledWith("d1", "notes", { write: false });
  });

  it("marks the words that Clov's answer rests on, asked for before the pages were there", async () => {
    await open();
    await screen.findByTestId("library-document-facts");
    act(() => desk.show!("d1", "row swaps flip the sign"));
    expect(await screen.findByText("The passage is marked on page 2")).toBeInTheDocument();
    act(() => desk.show!("d1", "never said"));
    expect(await screen.findByText("Those words could not be found on the pages.")).toBeInTheDocument();
  });

  it("asks to read the file again when it was opened for that, and when it is told to", async () => {
    await open({}, true);
    expect(await screen.findByTestId("library-document-confirm")).toBeInTheDocument();
    expect(tabs.started).toHaveBeenCalledWith("original:d1");
    expect(window.location.search).toBe("");
  });

  it("gives way to the notes of a page written in Sapling", async () => {
    await open({ has_original: false, original_state: "unavailable", summary: null, concept_notes: null, has_notes: true });
    await waitFor(() => expect(tabs.showInstead).toHaveBeenCalledWith("original:d1", "d1", "notes"));
  });
});

describe("find in the file", () => {
  const box = (y: number) => [{ x: 0.1, y, w: 0.2, h: 0.02 }];
  const words: Record<number, number> = { 1: 1, 3: 2 };
  beforeEach(() => {
    mocks.openPdf.mockResolvedValue({
      ...pagesOf({}),
      findOn: async (page, text) => (text === "minor" ? Array.from({ length: words[page] ?? 0 }, (_, i) => box(i / 10)) : []),
    } satisfies PdfPages);
  });
  const count = () => screen.getByTestId("original-find-count").textContent;

  it("counts the places, goes round them, and says when there are none", async () => {
    await open();
    await screen.findByTestId("library-document-pages");
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const input = screen.getByTestId("original-find-input");
    fireEvent.change(input, { target: { value: "minor" } });
    await waitFor(() => expect(count()).toBe("1 of 3"));
    expect(screen.getAllByTestId("original-find-mark").some(m => m.dataset.now)).toBe(true);
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(count()).toBe("3 of 3");
    fireEvent.click(screen.getByTestId("original-find-next"));
    expect(count()).toBe("1 of 3");
    fireEvent.change(input, { target: { value: "zebra" } });
    await waitFor(() => expect(count()).toBe("No matches"));
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("original-find-input")).toBeNull();
    expect(screen.queryByTestId("original-find-mark")).toBeNull();
    expect(screen.getByTestId("original-find")).toHaveFocus();
  });

  it("leaves Ctrl+F to the browser while something is being written", async () => {
    await open();
    await screen.findByTestId("library-document-pages");
    const elsewhere = document.body.appendChild(document.createElement("textarea"));
    elsewhere.focus();
    expect(fireEvent.keyDown(window, { key: "f", ctrlKey: true })).toBe(true);
    expect(screen.queryByTestId("original-find-input")).toBeNull();
    elsewhere.remove();
  });
});

describe("zoom", () => {
  it("draws the pages at the size that was asked for", async () => {
    await open();
    await screen.findByTestId("library-document-pages");
    expect(screen.getByTestId("original-zoom")).toHaveTextContent("115%"); // the test page has no width of its own: 920px
    expect(screen.getByTestId("original-zoom-out")).toHaveTextContent(/^\u2212$/);
    fireEvent.click(screen.getByTestId("original-zoom-in"));
    expect(screen.getByTestId("original-zoom")).toHaveTextContent("125%");
    expect(document.querySelector<HTMLElement>("[data-testid=library-document-pages] [data-page-slot='1']")!.style.width).toBe("1000px");
    fireEvent.click(screen.getByTestId("original-zoom-out"));
    expect(screen.getByTestId("original-zoom")).toHaveTextContent("100%");
  });
});

describe("a picture", () => {
  it("is shown as a page, never larger than it is", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 400, height: 300, close: vi.fn() }));
    mocks.fetchDocumentOriginal.mockResolvedValue(new Blob(["x"], { type: "image/png" }));
    await open({ file_name: "board.png" });
    expect(await screen.findByTestId("library-document-pages")).toBeInTheDocument();
    expect(screen.getByTestId("original-zoom")).toHaveTextContent("90%"); // 400px, less the margins
    expect(mocks.openPdf).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("a file whose pages cannot be shown", () => {
  /** The markdown code comes in when it is needed. */
  const LOADS = { timeout: 25_000 };
  const NONE = { has_original: false, has_preview: false, original_size: null };

  it("shows its text, with the way to add the file", async () => {
    mocks.getDocumentText.mockResolvedValue({ text: "Expand along the first row." });
    await open({ ...NONE, original_state: "missing" });
    expect(await screen.findByTestId("library-document-text")).toHaveTextContent("The file is not saved here");
    expect(await screen.findByText("Expand along the first row.", {}, LOADS)).toBeInTheDocument();
    expect(screen.queryByTestId("library-document-add")).toBeNull();
    fireEvent.click(screen.getByTestId("library-document-text-add"));
    expect(screen.getByTestId("library-document-add")).toBeInTheDocument();
  });

  it("shows the text of an Office file with its download", async () => {
    mocks.getDocumentText.mockResolvedValue({ text: "Slide one.\nIts first point." });
    await open({ file_name: "Week 3.pptx" });
    const words = await screen.findByText(/Slide one\./, {}, LOADS);
    // Each line of the slide stays on its own line.
    expect(words.textContent).toBe("Slide one.\nIts first point.");
    expect(words.closest("[data-original-text]")).toHaveClass("[&_p]:whitespace-pre-line");
    expect(screen.getByRole("link", { name: /Download the file/ })).toHaveAttribute("href", expect.stringContaining("/doc/d1/original"));
  });

  it("says why, as before, when nothing was read from it or the text did not load", async () => {
    mocks.getDocumentText.mockResolvedValue({ text: " " });
    await open({ ...NONE, original_state: "missing" });
    expect(await screen.findByTestId("library-document-add")).toBeInTheDocument();
    expect(screen.queryByTestId("library-document-text")).toBeNull();
  });
});
