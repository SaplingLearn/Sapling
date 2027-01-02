// @vitest-environment jsdom
/**
 * The Notes page in the Library workspace: a document has no notes until the
 * student asks for them, and Clov writes them while the student watches.
 */
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ApiError } from "@/lib/apiError";

const push = vi.hoisted(() => vi.fn());
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: {}, ready: true }),
  useFlag: (key: string) => (key === "library_workspace" ? "on" : "off"),
}));
vi.mock("@/lib/notes/useNoteMath", () => ({
  useNoteMath: () => ({
    open: vi.fn(), close: vi.fn(), active: null, paletteOpen: false,
    tex: "", insert: vi.fn(), preview: () => "", refresh: vi.fn(),
    palettePos: { left: 0, top: 0 },
  }),
}));
vi.mock("@/lib/api", () => ({
  getDocuments: vi.fn(async () => ({ documents: [] })),
  getCourses: vi.fn(async () => ({ courses: [] })),
}));
vi.mock("@/lib/notesApi", () => ({
  getDocumentNotes: vi.fn(), saveDocumentNotes: vi.fn(), createDocumentNotes: vi.fn(),
  regenerateDocumentNotes: vi.fn(), restoreDocumentNotes: vi.fn(), askDocumentNotes: vi.fn(),
}));

import {
  createDocumentNotes, getDocumentNotes, saveDocumentNotes, type NotesWriting,
} from "@/lib/notesApi";
import { Notes } from "./Notes";
import { ToastProvider } from "../ToastProvider";

const NONE = {
  document_id: "d1", user_id: "u1", title: "Week 3.pdf", content: "", final: false,
  exists: false, unfinished: false, created_at: "", updated_at: "",
};
const PART = { ...NONE, exists: true, unfinished: true, content: "<h2>One</h2>" };

/** The run on its way, for a test to feed. */
let run: NotesWriting & { finish: (covered: boolean) => void; fall: (why: string) => void };

const open = (create = false) => render(
  <ToastProvider><Notes documentId="d1" create={create} /></ToastProvider>,
);
const editor = () => screen.getByTestId("notes-editor");
const locked = () => editor().getAttribute("contenteditable") === "false";
const send = (html: string) => act(async () => run.onSection(html));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getDocumentNotes).mockResolvedValue(NONE);
  vi.mocked(saveDocumentNotes).mockResolvedValue(NONE);
  vi.mocked(createDocumentNotes).mockImplementation((_d, _u, w) => new Promise((ok, no) => {
    run = { ...w, finish: covered => ok({ covered }), fall: why => ok({ stopped: why }) };
    w.signal.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")));
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("offers to write notes, and writes none until asked", async () => {
  open();
  expect(await screen.findByTestId("notes-offer")).toBeTruthy();
  expect(createDocumentNotes).not.toHaveBeenCalled();
  expect(locked()).toBe(true);
  expect(screen.queryByTestId("notes-finalize")).toBeNull();
  expect(screen.queryByText(/Last edited/)).toBeNull();
});

it("shows each section as it lands, and hands the page over at the end", async () => {
  open();
  fireEvent.click(await screen.findByTestId("notes-create"));
  await waitFor(() => expect(createDocumentNotes).toHaveBeenCalled());
  await send("<h2>One</h2><img src=x onerror=alert(1)>");
  expect(editor().innerHTML).toContain("One");
  expect(editor().innerHTML).not.toContain("onerror");
  expect(locked()).toBe(true);
  await act(async () => run.onPart(2, 3));
  expect(screen.getByTestId("notes-writing").textContent).toContain("part 2 of 3");
  await send("<h2>Two</h2>");
  await act(async () => run.finish(true));
  expect(locked()).toBe(false);
  expect([...editor().querySelectorAll("h2")].map(h => h.textContent)).toEqual(["One", "Two"]);
  // What Clov wrote is stored already: there is nothing to save back.
  expect(saveDocumentNotes).not.toHaveBeenCalled();
});

it("starts at once when it was opened by Create Notes, one time only", async () => {
  window.history.replaceState(null, "", "/library/d1/notes?create=1");
  open(true);
  await waitFor(() => expect(createDocumentNotes).toHaveBeenCalledTimes(1));
  expect(window.location.search).toBe("");
  await act(async () => run.fall("The writing model is unavailable right now."));
  expect((await screen.findByTestId("notes-offer")).textContent).toContain("model is unavailable");
  expect(createDocumentNotes).toHaveBeenCalledTimes(1);
});

it("never writes over notes that are there", async () => {
  vi.mocked(getDocumentNotes).mockResolvedValue({ ...PART, unfinished: false });
  open(true);
  await waitFor(() => expect(editor().innerHTML).toContain("One"));
  expect(createDocumentNotes).not.toHaveBeenCalled();
});

it("keeps what is there when stopped, and carries on from it", async () => {
  open();
  fireEvent.click(await screen.findByTestId("notes-create"));
  await waitFor(() => expect(run).toBeTruthy());
  await send("<h2>One</h2>");
  vi.mocked(getDocumentNotes).mockResolvedValue(PART);
  fireEvent.click(screen.getByTestId("notes-stop"));
  expect(run.signal.aborted).toBe(true);

  fireEvent.click(await screen.findByTestId("notes-continue"));
  await waitFor(() => expect(createDocumentNotes).toHaveBeenCalledTimes(2));
  expect(run.resume).toBe(true);
  await send("<h2>Two</h2>");
  await act(async () => run.finish(true));
  expect([...editor().querySelectorAll("h2")].map(h => h.textContent)).toEqual(["One", "Two"]);
  expect(screen.queryByTestId("notes-unfinished")).toBeNull();
});

it("saves the student's edit before Clov carries on, or does not carry on", async () => {
  vi.mocked(getDocumentNotes).mockResolvedValue(PART);
  vi.mocked(saveDocumentNotes).mockRejectedValue(new Error("offline"));
  open();
  await screen.findByTestId("notes-unfinished");
  editor().innerHTML = "<h2>One, mine</h2>";
  fireEvent.input(editor());
  fireEvent.click(screen.getByTestId("notes-continue"));
  await waitFor(() => expect(saveDocumentNotes).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("did not carry on"));
  expect(createDocumentNotes).not.toHaveBeenCalled();
  expect(editor().innerHTML, "the unsaved edit is still on the page").toContain("One, mine");
});

it("lets the student keep unfinished notes as they are", async () => {
  vi.mocked(getDocumentNotes).mockResolvedValue(PART);
  open();
  fireEvent.click(await screen.findByTestId("notes-keep"));
  expect(screen.queryByTestId("notes-unfinished")).toBeNull();
  await waitFor(() => expect(saveDocumentNotes).toHaveBeenCalled());
  expect(vi.mocked(saveDocumentNotes).mock.calls[0][2]).toMatchObject({ unfinished: false });
});

it("opens an empty page of the student's own", async () => {
  open();
  fireEvent.click(await screen.findByTestId("notes-write-own"));
  expect(locked()).toBe(false);
  await waitFor(() => expect(saveDocumentNotes).toHaveBeenCalled());
  expect(vi.mocked(saveDocumentNotes).mock.calls[0][2]).toEqual({
    content: "<p><br></p>", title: "Week 3.pdf", unfinished: false, base_version: null,
  });
});

it("says why there is nothing to write from, and does not offer to try again", async () => {
  const detail = "There is not enough readable text in this file to write notes from.";
  vi.mocked(createDocumentNotes).mockRejectedValue(
    new ApiError(JSON.stringify({ detail }), 422));
  open();
  fireEvent.click(await screen.findByTestId("notes-create"));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(detail));
  expect(screen.queryByTestId("notes-create")).toBeNull();
  expect(screen.getByTestId("notes-write-own")).toBeTruthy();
});

it("goes to the original", async () => {
  open();
  fireEvent.click(await screen.findByTestId("notes-original"));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/library/d1"));
});
