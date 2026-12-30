// @vitest-environment jsdom
/** A document's page inside a tab: its notes, its name, and Clov. */
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDocuments: vi.fn(), getCourses: vi.fn(), fetchDocumentOriginal: vi.fn(), getTrashedDocuments: vi.fn(), openPdf: vi.fn(),
}));
vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: {}, ready: true }) }));
vi.mock("@/lib/api", async original => ({ ...await original<typeof import("@/lib/api")>(), ...mocks }));
vi.mock("@/lib/libraryApi", async original => ({
  ...await original<typeof import("@/lib/libraryApi")>(), getTrashedDocuments: mocks.getTrashedDocuments,
}));
vi.mock("@/lib/pdf/openPdf", () => ({ openPdf: mocks.openPdf }));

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
