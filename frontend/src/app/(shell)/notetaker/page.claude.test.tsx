// @vitest-environment jsdom
/**
 * Notes Claude saved (Trov #169), on the notetaker page: the From Claude
 * filter, the "Claude added N notes" banner with Keep all, the chip on a row
 * waiting for review, and the Keep / Remove bar. All of it hidden with
 * `mcp_connect` off.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { EnrolledCourse } from "@/lib/api";
import type { Note as ApiNote } from "@/lib/types";
import { ApiError } from "@/lib/apiError";

const { toastError, flags } = vi.hoisted(() => ({
  toastError: vi.fn(),
  flags: { value: { mcp_connect: "on" } as Record<string, string> },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlag: (key: string) => flags.value[key] ?? "off",
  useFlagMap: () => ({ flags: flags.value, ready: true }),
}));
vi.mock("@/components/ToastProvider", () => ({
  useToast: () => ({ success: vi.fn(), error: toastError, warn: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/components/Icon", () => ({ Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} /> }));
vi.mock("@/lib/api", () => ({
  listNotes: vi.fn(),
  createNote: vi.fn(),
  patchNote: vi.fn(),
  deleteNote: vi.fn(),
  listNoteConcepts: vi.fn(),
  linkNoteConcept: vi.fn(),
  unlinkNoteConcept: vi.fn(),
  summarizeNote: vi.fn(),
  extractNoteConcepts: vi.fn(),
  generateQuizFromNote: vi.fn(),
  sendNoteToTutor: vi.fn(),
  noteChat: vi.fn(),
  getCourses: vi.fn(),
  getGraph: vi.fn(),
}));
vi.mock("@/lib/mcpApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mcpApi")>()),
  keepNote: vi.fn(),
}));

import NotetakerPage from "./page";
import { deleteNote, getCourses, listNoteConcepts, listNotes } from "@/lib/api";
import { keepNote } from "@/lib/mcpApi";

const COURSE: EnrolledCourse = {
  enrollment_id: "e-cs",
  course_id: "c1",
  course_code: "CS-330",
  course_name: "Algorithms",
  school: "BU",
  department: "CS",
  color: null,
  nickname: null,
  node_count: 0,
  enrolled_at: "2026-01-01",
  term: "Fall 2026",
};

const base: ApiNote = {
  id: "",
  user_id: "u1",
  course_id: "c1",
  title: "",
  body: "",
  tags: [],
  last_summary: null,
  last_summary_at: null,
  created_at: "2026-12-12T00:00:00Z",
  updated_at: "2026-12-12T00:00:00Z",
};
const DP: ApiNote = { ...base, id: "dp", title: "Dynamic programming recap", source: "mcp", review_state: "pending" };
const CP: ApiNote = { ...base, id: "cp", title: "Conditional probability examples", source: "mcp", review_state: "pending" };
const KEPT: ApiNote = { ...base, id: "ex", title: "Exam 2 review list", source: "mcp", review_state: "kept" };
const MINE: ApiNote = { ...base, id: "l13", title: "Lecture 13: shortest paths", source: "app", review_state: null };

beforeEach(() => {
  flags.value = { mcp_connect: "on" };
  Element.prototype.scrollTo = (() => {}) as typeof Element.prototype.scrollTo;
  vi.mocked(getCourses).mockResolvedValue({ courses: [COURSE] });
  vi.mocked(listNotes).mockResolvedValue({ notes: [DP, CP, KEPT, MINE] });
  vi.mocked(listNoteConcepts).mockResolvedValue({ concepts: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

async function renderPage() {
  render(<NotetakerPage />);
  await screen.findByPlaceholderText("Untitled note");
}

describe("notes Claude saved", () => {
  it("flag off: no filter, no banner, no chip, no review bar", async () => {
    flags.value = {};
    await renderPage();
    expect(screen.queryByTestId("mcp-notes-filter")).toBeNull();
    expect(screen.queryByTestId("mcp-notes-banner")).toBeNull();
    expect(screen.queryByTestId("mcp-note-chip-dp")).toBeNull();
    expect(screen.queryByTestId("mcp-note-review")).toBeNull();
  });

  it("counts the notes waiting for review and marks their rows", async () => {
    await renderPage();
    expect(screen.getByTestId("mcp-notes-banner")).toHaveTextContent("Claude added 2 notes. Keep what helps, remove the rest.");
    expect(screen.getByTestId("mcp-note-chip-dp")).toHaveTextContent("From Claude");
    expect(screen.getByTestId("mcp-note-chip-cp")).toBeInTheDocument();
    expect(screen.queryByTestId("mcp-note-chip-ex")).toBeNull(); // kept: no chip on the row
    expect(screen.queryByTestId("mcp-note-chip-l13")).toBeNull();
  });

  it("From Claude shows only the notes Claude saved", async () => {
    await renderPage();
    fireEvent.click(screen.getByTestId("mcp-notes-filter-claude"));
    expect(screen.getByTestId("mcp-notes-filter-claude")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("notes-row-l13")).toBeNull();
    for (const id of ["dp", "cp", "ex"]) expect(screen.getByTestId(`notes-row-${id}`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("mcp-notes-filter-all"));
    expect(screen.getByTestId("notes-row-l13")).toBeInTheDocument();
  });

  it("Keep on the open note marks it kept, PATCHes review_state and moves focus to the kept line", async () => {
    vi.mocked(keepNote).mockResolvedValue({ id: "dp", review_state: "kept" });
    await renderPage();
    const bar = screen.getByTestId("mcp-note-review");
    expect(bar).toHaveTextContent("Saved by Claude");
    fireEvent.click(within(bar).getByTestId("mcp-note-keep"));
    expect(await screen.findByTestId("mcp-note-kept")).toHaveTextContent("Kept");
    expect(keepNote).toHaveBeenCalledWith("dp", "u1");
    await waitFor(() => expect(screen.getByTestId("mcp-note-kept")).toHaveFocus());
    expect(screen.getByTestId("mcp-notes-banner")).toHaveTextContent("Claude added 1 note.");
    expect(screen.queryByTestId("mcp-note-chip-dp")).toBeNull();
  });

  it("a failed Keep puts the note back to waiting and says so", async () => {
    vi.mocked(keepNote).mockRejectedValue(new ApiError("down", 503));
    await renderPage();
    fireEvent.click(screen.getByTestId("mcp-note-keep"));
    expect(await screen.findByTestId("mcp-note-review")).toBeInTheDocument();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Couldn't keep 1 note")));
    expect(screen.getByTestId("mcp-notes-banner")).toHaveTextContent("Claude added 2 notes.");
  });

  it("Keep all keeps every waiting note and the banner goes", async () => {
    vi.mocked(keepNote).mockImplementation(async (id: string) => ({ id, review_state: "kept" }));
    await renderPage();
    fireEvent.click(screen.getByTestId("mcp-notes-keep-all"));
    await waitFor(() => expect(screen.queryByTestId("mcp-notes-banner")).toBeNull());
    expect(vi.mocked(keepNote).mock.calls.map((c) => c[0]).sort()).toEqual(["cp", "dp"]);
  });

  it("Remove is the existing delete", async () => {
    vi.mocked(deleteNote).mockResolvedValue({ deleted: true });
    await renderPage();
    fireEvent.click(screen.getByTestId("mcp-note-remove"));
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith("dp", "u1"));
    await waitFor(() => expect(screen.queryByTestId("notes-row-dp")).toBeNull());
  });

  it("a note the app wrote has no bar", async () => {
    await renderPage();
    fireEvent.click(screen.getByTestId("notes-row-l13"));
    await waitFor(() => expect(screen.queryByTestId("mcp-note-review")).toBeNull());
    expect(screen.queryByTestId("mcp-note-kept")).toBeNull();
  });
});
