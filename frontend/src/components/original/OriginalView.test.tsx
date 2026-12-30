// @vitest-environment jsdom
import React, { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ApiError } from "@/lib/apiError";
import type { DocumentView } from "@/lib/api/documentView";

import { fakePdfjs, type FakeOptions } from "./__fixtures__/fakePdfjs";
import { OriginalView } from "./OriginalView";

const state = vi.hoisted(() => ({
  replace: vi.fn(),
  ready: true,
  flag: "on",
  getView: vi.fn(),
  load: vi.fn(),
  ask: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: state.replace }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ ready: state.ready, flags: state.ready ? { library_workspace: state.flag } : {} }),
}));
vi.mock("@/lib/api/documentView", () => ({ getDocumentView: (id: string) => state.getView(id) }));
vi.mock("@/lib/api", () => ({ documentOriginalUrl: (id: string) => `/api/documents/doc/${id}/original` }));
vi.mock("@/lib/notesApi", () => ({ askDocumentNotes: (...sent: unknown[]) => state.ask(...sent) }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
vi.mock("@/lib/original/pdfjs", async (original) => ({
  ...(await original<typeof import("@/lib/original/pdfjs")>()),
  loadPdfjs: () => state.load(),
}));
vi.mock("next/dynamic", () => ({
  default: () => ({ children }: { children: string }) => <div>{children}</div>,
}));

const view = (over: Partial<DocumentView> = {}): DocumentView => ({
  document_id: "d1",
  file_name: "Lecture 4.pdf",
  kind: "file",
  media_type: "application/pdf",
  has_file: true,
  text: null,
  notes: "none",
  ...over,
});

function open(over: Partial<DocumentView> = {}, pdf: FakeOptions = {}) {
  const fake = fakePdfjs(pdf);
  state.getView.mockResolvedValue(view(over));
  state.load.mockResolvedValue(fake.lib);
  const result = render(<StrictMode><OriginalView documentId="d1" /></StrictMode>);
  return { ...fake, ...result };
}

beforeEach(() => {
  state.ready = true;
  state.flag = "on";
  state.replace.mockReset();
  state.getView.mockReset();
  state.load.mockReset();
});
afterEach(cleanup);

describe("OriginalView: Ask Clov", () => {
  beforeEach(() => localStorage.clear());

  it.each([
    ["a PDF", {}],
    ["an image", { media_type: "image/png" }],
    ["a text", { kind: "text" as const, media_type: null, text: "Some words" }],
  ])("starts as a button beside %s, and answers from the document", async (_, over) => {
    state.ask.mockResolvedValue({ reply: "It is about graphs." });
    open(over);
    const button = await screen.findByTestId("notes-clov-open");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(screen.getByText("Summarize the main points"));
    expect(await screen.findByText("It is about graphs.")).toBeTruthy();
    expect(state.ask).toHaveBeenLastCalledWith("d1", "u1", expect.objectContaining({
      message: "Summarize the main points", about: "original", notes: "",
    }));
    expect(screen.getByText("Copy")).toBeTruthy();
    expect(screen.queryByText("Add to Notes")).toBeNull();
  });

  it("is remembered apart from the one beside notes", async () => {
    localStorage.setItem("sapling:clovClosedNotes", "0");
    open();
    const button = await screen.findByTestId("notes-clov-open");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    cleanup();
    open();
    expect((await screen.findByTestId("notes-clov-open")).getAttribute("aria-expanded")).toBe("true");
  });
});

describe("OriginalView: where it sends you", () => {
  it("waits for the flags before deciding", () => {
    state.ready = false;
    open();
    expect(state.replace).not.toHaveBeenCalled();
    expect(state.getView).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("goes to the notes when the flag is off", () => {
    state.flag = "off";
    open();
    expect(state.replace).toHaveBeenCalledWith("/library/d1/notes");
    expect(state.getView).not.toHaveBeenCalled();
  });

  it("goes to the notes for a page written in Sapling", async () => {
    open({ kind: "notes", has_file: false, media_type: null });
    await waitFor(() => expect(state.replace).toHaveBeenCalledWith("/library/d1/notes"));
  });
});

describe("OriginalView: a PDF", () => {
  it("shows the pages, the tools and the notes button, and lets go on leaving", async () => {
    const { log, unmount } = open();
    await waitFor(() => expect(screen.getByTestId("original-page-count").textContent).toBe("/ 3"));
    expect(screen.getByTestId("original-name").getAttribute("title")).toBe("Lecture 4.pdf");
    expect(screen.getByTestId("original-notes").textContent).toBe("Create Notes");
    expect(screen.getByTestId("original-notes").getAttribute("href")).toBe("/library/d1/notes?create=1");
    expect(screen.getByTestId("original-download").hasAttribute("download")).toBe(true);
    expect(log.params.at(-1)).toMatchObject({ withCredentials: true, enableXfa: false, disableRange: true });
    unmount();
    await waitFor(() => expect(log.destroyed).toBe(log.params.length));
  });

  it("goes to a typed page, and lists the pages only when asked", async () => {
    open();
    await waitFor(() => expect(screen.getByTestId("original-page-count").textContent).toBe("/ 3"));
    const input = screen.getByTestId("original-page-input") as HTMLInputElement;
    expect(screen.queryByTestId("original-pages")).toBeNull();
    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("3");
    fireEvent.click(screen.getByTestId("original-pages-toggle"));
    expect(screen.getByRole("button", { name: "Page 3" }).getAttribute("aria-current")).toBe("page");
  });

  it("finds with Ctrl+F, counts, moves and closes back to the button", async () => {
    const { log } = open();
    await waitFor(() => expect(screen.getByTestId("original-find").getAttribute("aria-disabled")).toBe("false"));
    fireEvent.keyDown(document.body, { key: "f", ctrlKey: true });
    const input = screen.getByTestId("original-find-input");
    fireEvent.change(input, { target: { value: "cell" } });
    expect(screen.getByTestId("original-find-count").textContent).toBe("3 of 12");
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(log.finds.at(-1)).toMatchObject({ type: "again", findPrevious: true, query: "cell" });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("original-find-input")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("original-find"));
  });

  it("turns find off for a scan and says why", async () => {
    open({}, { text: "" });
    await waitFor(() => expect(screen.getByTestId("original-find").title).toBe("This scan has no text to search"));
    expect(screen.getByTestId("original-find").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByTestId("original-find"));
    expect(screen.queryByTestId("original-find-input")).toBeNull();
  });

  it.each([
    ["PasswordException", "This PDF is locked with a password. Download it to open it."],
    ["InvalidPDFException", "This PDF could not be read. Download it to open it."],
  ])("explains %s and offers the download", async (failWith, message) => {
    open({}, { failWith });
    await screen.findByText(message);
    expect(screen.getByTestId("original-error-download")).toBeTruthy();
    expect(screen.queryByTestId("original-find")).toBeNull();
    expect(screen.getByTestId("original-notes")).toBeTruthy();
  });
});

describe("OriginalView: images and text", () => {
  it("keeps only the zoom tools for an image", async () => {
    open({ media_type: "image/png", file_name: "Board.png", notes: "ready" });
    await screen.findByTestId("original-image");
    expect(screen.getByTestId("original-zoom")).toBeTruthy();
    expect(screen.queryByTestId("original-find")).toBeNull();
    expect(screen.queryByTestId("original-pages-toggle")).toBeNull();
    expect(screen.getByTestId("original-notes").textContent).toBe("Open Notes");
    expect(state.load).not.toHaveBeenCalled();
  });

  it.each([
    [true, "Body of the file.", "Showing the text of this file. Download it to see the original layout."],
    [false, "Body of the file.", "The original file was not kept, so this is the text Sapling read from it."],
    [false, "", "Sapling could not read any text from this file."],
  ])("shows text (has_file %s, %j)", async (has_file, text, note) => {
    open({ kind: "text", has_file, text, media_type: null, notes: "unfinished" });
    await screen.findByText(note);
    expect(screen.queryByTestId("original-download") !== null).toBe(has_file);
    expect(screen.queryByTestId("original-zoom")).toBeNull();
    expect(screen.getByTestId("original-notes").textContent).toBe("Continue Notes");
  });
});

describe("OriginalView: errors", () => {
  it("says a missing document is not in the Library", async () => {
    state.getView.mockRejectedValue(new ApiError("gone", 404));
    render(<OriginalView documentId="d1" />);
    await screen.findByText("This document is not in your Library.");
    expect(screen.getByTestId("original-error-back").getAttribute("href")).toBe("/library");
    expect(screen.queryByTestId("original-retry")).toBeNull();
  });

  it("tries again", async () => {
    state.getView.mockRejectedValueOnce(new ApiError("boom", 500)).mockResolvedValue(view({ kind: "text", text: "x" }));
    render(<OriginalView documentId="d1" />);
    fireEvent.click(await screen.findByTestId("original-retry"));
    await screen.findByTestId("original-text");
  });
});
