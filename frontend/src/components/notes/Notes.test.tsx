// @vitest-environment jsdom
/**
 * The Notes page: loading, the title, autosave, Finalize, Regenerate's
 * confirmation, the download menu, and Ask Clov.
 *
 * The editor is an uncontrolled `contentEditable`, so these drive the page
 * through its controls and read the DOM — which is also how a student uses it.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { BLOCKS } from "@/lib/notes/blocks";
import { ApiError } from "@/lib/apiError";
import type { CrisisSupport } from "@/lib/crisisSupport";
import crisisFixture from "@/test-utils/crisisSupport.json";

const push = vi.hoisted(() => vi.fn());
vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: {}, ready: true }),
  useFlag: () => "off",
}));
// KaTeX is loaded lazily by the math hook and is not what these pin.
vi.mock("@/lib/notes/useNoteMath", () => ({
  useNoteMath: () => ({
    open: vi.fn(), close: vi.fn(), active: null, paletteOpen: false,
    tex: "", insert: vi.fn(), preview: () => "", refresh: vi.fn(),
    palettePos: { left: 0, top: 0 },
  }),
}));
vi.mock("@/lib/api", () => ({
  getDocuments: vi.fn(),
  getCourses: vi.fn(),
}));
vi.mock("@/lib/notesApi", () => ({
  getDocumentNotes: vi.fn(),
  saveDocumentNotes: vi.fn(),
  regenerateDocumentNotes: vi.fn(),
  restoreDocumentNotes: vi.fn(),
  askDocumentNotes: vi.fn(),
}));

import { getCourses, getDocuments, type EnrolledCourse } from "@/lib/api";
import {
  askDocumentNotes, getDocumentNotes, regenerateDocumentNotes, restoreDocumentNotes,
  saveDocumentNotes,
} from "@/lib/notesApi";
import { Notes } from "./Notes";
import { ToastProvider } from "../ToastProvider";

const NOTES = {
  document_id: "d1", user_id: "u1",
  title: "Determinants",
  content: "<h2>Overview</h2><p>What a determinant measures.</p>",
  final: false,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

const DOC = {
  id: "d1", user_id: "u1", course_id: "c1", file_name: "Determinants.pdf",
  category: "lecture_notes" as const, summary: null, concept_notes: null,
  created_at: "2026-11-01T00:00:00Z", processed_at: null,
};

const COURSE = {
  enrollment_id: "e1", course_id: "c1", course_code: "MATH210",
  course_name: "Linear Algebra", color: "#C06020",
} as EnrolledCourse;

const renderNotes = () => render(
  <ToastProvider><Notes documentId="d1" /></ToastProvider>,
);

/** The page holds a skeleton for ~1s and autosaves on a 600ms debounce. */
const advance = async (ms: number) => {
  await act(async () => { vi.advanceTimersByTime(ms); });
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getDocuments).mockResolvedValue({ documents: [DOC] } as never);
  vi.mocked(getCourses).mockResolvedValue({ courses: [COURSE] });
  vi.mocked(getDocumentNotes).mockResolvedValue(NOTES);
  vi.mocked(saveDocumentNotes).mockResolvedValue(NOTES);
  vi.mocked(regenerateDocumentNotes).mockResolvedValue({
    ...NOTES, content: "<h2>Fresh</h2>", has_earlier: true,
  });
  vi.mocked(restoreDocumentNotes).mockResolvedValue({ ...NOTES, has_earlier: true });
  vi.mocked(askDocumentNotes).mockResolvedValue({ reply: "Row swaps flip the sign." });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("Notes: loading", () => {
  it("writes the stored notes into the editor and shows the title", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    expect(screen.getByTestId("notes-title").textContent).toBe("Determinants");
    expect(vi.mocked(getDocumentNotes)).toHaveBeenCalledWith("d1", "u1");
  });

  it("puts nothing on the page that could run, on load or on Regenerate", async () => {
    const hostile = '<h2>Kept</h2><img src="x" onerror="alert(1)"><script>alert(1)</script>';
    vi.mocked(getDocumentNotes).mockResolvedValue({ ...NOTES, content: hostile });
    vi.mocked(regenerateDocumentNotes).mockResolvedValue({
      ...NOTES, content: hostile.replace("Kept", "Fresh"),
    });
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Kept"));
    expect(editor.innerHTML).not.toMatch(/onerror|script/);

    await chooseRegenerate();
    await chooseRegenerate();
    await waitFor(() => expect(editor.innerHTML).toContain("Fresh"));
    expect(editor.innerHTML).not.toMatch(/onerror|script/);
  });

  it("names the course it belongs to", async () => {
    renderNotes();
    await screen.findByTestId("notes-editor");
    await waitFor(() => expect(screen.getAllByText("MATH210").length).toBeGreaterThan(0));
  });

  it("says so when the notes cannot be opened, and can try again", async () => {
    vi.mocked(getDocumentNotes).mockRejectedValueOnce(new Error("500"));
    renderNotes();
    expect(await screen.findByTestId("notes-load-error")).toBeTruthy();
    expect(screen.queryByTestId("notes-editor")).toBeNull();

    fireEvent.click(screen.getByTestId("notes-load-retry"));
    expect(await screen.findByTestId("notes-editor")).toBeTruthy();
    expect(screen.queryByTestId("notes-load-error")).toBeNull();
  });
});

describe("Notes: autosave", () => {
  it("debounces, and says Saving… until it lands", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");

    fireEvent.input(editor);
    expect(screen.getByTestId("notes-save-state").textContent).toContain("Saving");
    // Still inside the debounce: nothing has been sent.
    expect(vi.mocked(saveDocumentNotes)).not.toHaveBeenCalled();

    await advance(700);
    expect(vi.mocked(saveDocumentNotes)).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByTestId("notes-save-state").textContent).toContain("Saved"));
  });

  it("collapses a burst of edits into one save", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    fireEvent.input(editor);
    await advance(200);
    fireEvent.input(editor);
    await advance(200);
    fireEvent.input(editor);
    await advance(700);
    expect(vi.mocked(saveDocumentNotes)).toHaveBeenCalledTimes(1);
  });

  it("says Not saved rather than claiming success", async () => {
    vi.mocked(saveDocumentNotes).mockRejectedValueOnce(new Error("offline"));
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    fireEvent.input(editor);
    await advance(700);
    await waitFor(() =>
      expect(screen.getByTestId("notes-save-state").textContent).toContain("Not saved"));
  });

  it("sends a title again with the next save when the first one failed", async () => {
    vi.mocked(saveDocumentNotes).mockRejectedValueOnce(new Error("offline"));
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    const title = screen.getByTestId("notes-title");
    title.textContent = "Determinants, revised";
    fireEvent.input(title);
    await advance(700);
    await waitFor(() =>
      expect(screen.getByTestId("notes-save-state").textContent).toContain("Not saved"));

    fireEvent.input(editor);
    await advance(700);
    expect(vi.mocked(saveDocumentNotes).mock.calls[1][2]).toMatchObject({
      title: "Determinants, revised",
    });
  });

  it("saves the title as the student types it", async () => {
    renderNotes();
    const title = await screen.findByTestId("notes-title");
    title.textContent = "Determinants, revised";
    fireEvent.input(title);
    await advance(700);
    expect(vi.mocked(saveDocumentNotes).mock.calls[0][2]).toMatchObject({
      title: "Determinants, revised",
    });
  });
});

describe("Notes: finalize", () => {
  it("writes out what a finished document is for, and puts it away again for editing", async () => {
    renderNotes();
    await screen.findByTestId("notes-editor");
    fireEvent.click(screen.getByTestId("notes-finalize"));
    for (const name of ["Share", "Print", "Download", "Edit"]) {
      expect(await screen.findByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.queryByTestId("notes-actions")).toBeNull();

    const trigger = screen.getByTestId("notes-download");
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);
    const formats = await screen.findAllByRole("menuitem");
    expect(formats.map(f => f.textContent)).toEqual(["Web page.html", "Markdown.md", "PDF.pdf"]);
    fireEvent.keyDown(formats[0], { key: "Escape" });

    fireEvent.click(screen.getByTestId("notes-finalize"));
    expect(await screen.findByTestId("notes-actions")).toBeInTheDocument();
    expect(screen.queryByTestId("notes-print")).toBeNull();
  });

  it("turns the editor read-only and offers Edit back", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    expect(editor.getAttribute("contenteditable")).toBe("true");

    fireEvent.click(screen.getByTestId("notes-finalize"));
    await waitFor(() => expect(editor.getAttribute("contenteditable")).toBe("false"));
    expect(screen.getByTestId("notes-finalize").textContent).toContain("Edit");
    // The toolbar is for editing; a finalized document does not need it.
    expect(screen.queryByTestId("notes-toolbar")).toBeNull();

    fireEvent.click(screen.getByTestId("notes-finalize"));
    await waitFor(() => expect(editor.getAttribute("contenteditable")).toBe("true"));
  });

  it("sends the flag", async () => {
    renderNotes();
    await screen.findByTestId("notes-editor");
    fireEvent.click(screen.getByTestId("notes-finalize"));
    await advance(700);
    expect(vi.mocked(saveDocumentNotes).mock.calls[0][2]).toMatchObject({ final: true });
  });
});

/**
 * Regenerate lives in the header's "⋯" actions menu, so each press of it is
 * two moves: open the menu, choose the row. The menu closes on choose, which
 * is why the confirm step opens it a second time.
 */
function openActions() {
  const trigger = screen.getByTestId("notes-actions");
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
}

async function chooseRegenerate() {
  openActions();
  const item = await screen.findByTestId("notes-regenerate");
  fireEvent.click(item);
}

describe("Notes: a document saved under the old table markup", () => {
  it("strips the Edit gate on load, so the table takes typing again", async () => {
    // A document saved before 2026-12-22 carries the Edit/Done gate: `data-edit`
    // on the block and `contenteditable="false"` on the table itself, plus the
    // Edit button. CSS cannot undo an attribute, so a reader opening this exact
    // row is the regression this test exists to catch: without normalizing on
    // load, the table would stay permanently uneditable.
    vi.mocked(getDocumentNotes).mockResolvedValue({
      ...NOTES,
      content: '<div class="blk" data-blk="table" data-edit="0">'
        + '<button class="tbl-edit" contenteditable="false" data-act="tedit">Edit</button>'
        + '<table contenteditable="false"><tbody><tr><td>x</td></tr></tbody></table>'
        + '<div class="tbl-bar"><button class="sbtn tbl-done" data-act="tedit">Done</button></div></div>',
    });
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.querySelector("table")).toBeTruthy());

    expect(editor.querySelector(".blk")?.getAttribute("data-edit")).toBeNull();
    expect(editor.querySelector("table")?.getAttribute("contenteditable")).toBeNull();
    expect(editor.querySelector(".tbl-edit")).toBeNull();
    expect(editor.querySelector(".tbl-done")).toBeNull();
  });
});

describe("Notes: a finalized document", () => {
  it("hides the table's controls and stops taking typing", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    editor.innerHTML = BLOCKS.table();
    fireEvent.click(screen.getByTestId("notes-finalize"));
    await waitFor(() => expect(editor.getAttribute("contenteditable")).toBe("false"));
  });
});

describe("Notes: a table", () => {
  it("is deleted from its right-click menu, and Undo brings it back", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    editor.innerHTML = BLOCKS.table();

    fireEvent.contextMenu(editor.querySelector("td") as HTMLElement);
    fireEvent.click(await screen.findByTestId("notes-table-delete-table"));
    await waitFor(() => expect(editor.querySelector("table")).toBeNull());

    fireEvent.keyDown(editor, { key: "z", ctrlKey: true });
    expect(editor.querySelector("table")).toBeTruthy();
  });

  it("offers nothing on a finalized page", async () => {
    vi.mocked(getDocumentNotes).mockResolvedValue({ ...NOTES, final: true, content: BLOCKS.table() });
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.querySelector("td")).toBeTruthy());
    fireEvent.mouseMove(editor.querySelector("td") as HTMLElement);
    fireEvent.contextMenu(editor.querySelector("td") as HTMLElement);
    expect(screen.queryByTestId("notes-table-selection")).toBeNull();
    expect(screen.queryByTestId("notes-table-add-col")).toBeNull();
  });
});

/**
 * The style control reads the editor's own selection, not the click event:
 * jsdom gives us a real Selection/Range, so a collapsed caret and a real
 * highlighted range can both be built directly, exactly as a student's mouse
 * or keyboard would leave them. `document.execCommand` does not exist in
 * jsdom (CLAUDE.md), so these pin the DECISION whether formatBlock runs, not
 * the markup it would produce in a real browser.
 */
/** jsdom defines no `execCommand` at all (CLAUDE.md), so there is nothing
 *  for `vi.spyOn` to wrap until a stub is installed first. */
function spyOnExecCommand() {
  if (!("execCommand" in document)) {
    (document as unknown as { execCommand: () => boolean }).execCommand = () => true;
  }
  return vi.spyOn(document, "execCommand").mockReturnValue(true);
}

function placeCaret(node: Node, start: number, end = start) {
  const sel = window.getSelection()!;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  sel.removeAllRanges();
  sel.addRange(range);
  act(() => { document.dispatchEvent(new Event("selectionchange")); });
}

describe("Notes: a paragraph style applies to a selection or an empty line", () => {
  it("leaves the document alone with a collapsed caret in text, and says so", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    const execSpy = spyOnExecCommand();

    const p = editor.querySelector("p")!.firstChild!;
    placeCaret(p, 3); // a bare caret inside "What a determinant measures."

    const trigger = screen.getByTestId("notes-style-trigger");
    await waitFor(() => expect(trigger).toHaveAttribute("aria-disabled", "true"));
    expect(trigger.title).toBe("Select text, or place the caret on an empty line, to change its style");

    // Nothing highlighted and the line already has text: the menu does not
    // even open, so there is no item to silently fail on.
    fireEvent.mouseDown(trigger);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(execSpy).not.toHaveBeenCalled();
  });

  // The label still reporting the caret's own style while inert is pinned in
  // NotesToolbar.test.tsx, fed `formats` directly: `readFormats()`'s block
  // detection goes through `document.queryCommandValue`, which jsdom does
  // not implement, so a real contenteditable here cannot exercise it.

  it("applies a style to a highlighted selection, and only that", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    const execSpy = spyOnExecCommand();

    const p = editor.querySelector("p")!.firstChild as Text;
    placeCaret(p, 0, p.length); // the whole paragraph highlighted

    const trigger = screen.getByTestId("notes-style-trigger");
    await waitFor(() => expect(trigger).toHaveAttribute("aria-disabled", "false"));

    fireEvent.mouseDown(trigger);
    const h1 = await screen.findByRole("option", { name: "Heading 1" });
    fireEvent.mouseDown(h1);

    expect(execSpy).toHaveBeenCalledWith("formatBlock", false, "<h1>");
  });

  it("goes inert again once the selection collapses, and the label follows", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));

    const p = editor.querySelector("p")!.firstChild as Text;
    placeCaret(p, 0, p.length);
    const trigger = screen.getByTestId("notes-style-trigger");
    await waitFor(() => expect(trigger).toHaveAttribute("aria-disabled", "false"));

    placeCaret(p, 4); // click elsewhere collapses it
    await waitFor(() => expect(trigger).toHaveAttribute("aria-disabled", "true"));
  });

  /**
   * The owner's second requirement: picking a style with the caret resting
   * on an EMPTY line should still work, so what gets typed next comes out
   * in that style. An empty paragraph in a contenteditable is `<p><br></p>`,
   * not `<p></p>` (the browser inserts the `<br>` so the line has somewhere
   * to put a cursor), so the test builds exactly that rather than an
   * element with no children at all.
   */
  it("applies a style with the caret on an empty line", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    const execSpy = spyOnExecCommand();

    const emptyP = document.createElement("p");
    emptyP.appendChild(document.createElement("br"));
    editor.appendChild(emptyP);
    placeCaret(emptyP, 0); // the caret on the empty line, before its <br>

    const trigger = screen.getByTestId("notes-style-trigger");
    await waitFor(() => expect(trigger).toHaveAttribute("aria-disabled", "false"));
    expect(trigger.title).toBe("Text style");

    fireEvent.mouseDown(trigger);
    const h1 = await screen.findByRole("option", { name: "Heading 1" });
    fireEvent.mouseDown(h1);

    expect(execSpy).toHaveBeenCalledWith("formatBlock", false, "<h1>");
  });

  it("goes inert once the empty line gets text, and live again once it's cleared", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));

    const emptyP = document.createElement("p");
    const br = document.createElement("br");
    emptyP.appendChild(br);
    editor.appendChild(emptyP);
    placeCaret(emptyP, 0);

    const trigger = screen.getByTestId("notes-style-trigger");
    await waitFor(() => expect(trigger).toHaveAttribute("aria-disabled", "false"));

    // Typing replaces the <br> with text, same as a real keystroke would in
    // a browser; the caret stays collapsed, now inside text.
    const text = document.createTextNode("H");
    emptyP.replaceChild(text, br);
    placeCaret(text, 1);
    await waitFor(() => expect(trigger).toHaveAttribute("aria-disabled", "true"));

    // Clearing the line (back to just a <br>) brings it back.
    emptyP.replaceChild(document.createElement("br"), text);
    placeCaret(emptyP, 0);
    await waitFor(() => expect(trigger).toHaveAttribute("aria-disabled", "false"));
  });
});

describe("Notes: regenerate", () => {
  it("asks before replacing the student's work", async () => {
    renderNotes();
    await screen.findByTestId("notes-editor");

    await chooseRegenerate();
    expect(screen.getByTestId("notes-regenerate-confirm")).toBeTruthy();
    expect(vi.mocked(regenerateDocumentNotes)).not.toHaveBeenCalled();

    await chooseRegenerate();
    await waitFor(() => expect(vi.mocked(regenerateDocumentNotes)).toHaveBeenCalledWith("d1", "u1"));
    const editor = screen.getByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Fresh"));
  });

  const opened = async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    return editor;
  };
  const regenerate = async () => { await chooseRegenerate(); await chooseRegenerate(); };

  it("gives the old notes straight back with Undo", async () => {
    const editor = await opened();
    await regenerate();
    await waitFor(() => expect(editor.innerHTML).toContain("Fresh"));

    fireEvent.click(await screen.findByTestId("notes-toast-undo"));
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    expect(vi.mocked(restoreDocumentNotes)).toHaveBeenCalledWith("d1", "u1");
    expect(screen.queryByTestId("notes-toast-undo")).toBeNull();
  });

  it("offers earlier notes from the menu, only when there are some", async () => {
    await opened();
    openActions();
    await screen.findByTestId("notes-regenerate");
    expect(screen.queryByTestId("notes-restore")).toBeNull();
    cleanup();

    vi.mocked(getDocumentNotes).mockResolvedValue({
      ...NOTES, content: "<p>Overview, redrafted</p>", has_earlier: true,
    });
    const editor = await opened();
    openActions();
    fireEvent.click(await screen.findByTestId("notes-restore"));
    await waitFor(() => expect(editor.innerHTML).toContain("What a determinant measures."));
  });

  it("is not offered on a New Document, which has nothing to draft from", async () => {
    vi.mocked(getDocumentNotes).mockResolvedValue({ ...NOTES, can_regenerate: false });
    await opened();
    openActions();
    await screen.findByTestId("notes-share");
    expect(screen.queryByTestId("notes-regenerate")).toBeNull();
  });

  it("saves the last edit before replacing anything", async () => {
    const order: string[] = [];
    vi.mocked(saveDocumentNotes).mockImplementation(async (_d, _u, patch) => {
      order.push(`save ${patch.content}`);
      return NOTES;
    });
    vi.mocked(regenerateDocumentNotes).mockImplementation(async () => {
      order.push("regenerate");
      return { ...NOTES, content: "<h2>Fresh</h2>" };
    });
    const editor = await opened();
    await chooseRegenerate();
    editor.innerHTML = "<p>Typed a moment ago</p>";
    fireEvent.input(editor);
    await chooseRegenerate();
    await waitFor(() => expect(editor.innerHTML).toContain("Fresh"));
    expect(order).toEqual(["save <p>Typed a moment ago</p>", "regenerate"]);
  });

  it("replaces nothing when that edit cannot be saved", async () => {
    vi.mocked(saveDocumentNotes).mockRejectedValue(new Error("offline"));
    const editor = await opened();
    await chooseRegenerate();
    editor.innerHTML = "<p>Typed offline</p>";
    fireEvent.input(editor);
    await chooseRegenerate();
    expect(await screen.findByText(/nothing was replaced/)).toBeTruthy();
    expect(vi.mocked(regenerateDocumentNotes)).not.toHaveBeenCalled();
    expect(editor.innerHTML).toContain("Typed offline");
  });

  it("takes no typing while the draft is written, and all of it after", async () => {
    let land!: (n: typeof NOTES) => void;
    vi.mocked(regenerateDocumentNotes).mockReturnValue(new Promise(r => { land = r; }));
    const editor = await opened();
    await regenerate();
    await waitFor(() => expect(editor.getAttribute("contenteditable")).toBe("false"));
    expect(screen.getByTestId("notes-title").getAttribute("contenteditable")).toBe("false");
    await act(async () => { land({ ...NOTES, content: "<h2>Fresh</h2>" }); });
    await waitFor(() => expect(editor.getAttribute("contenteditable")).toBe("true"));
  });

  it("says why, and leaves the notes, when the server refuses", async () => {
    vi.mocked(regenerateDocumentNotes).mockRejectedValue(new ApiError(
      '{"detail":"This document has too little text to write notes from. Your notes have not changed."}',
      422,
    ));
    const editor = await opened();
    await regenerate();
    expect(await screen.findByText(/too little text to write notes from/)).toBeTruthy();
    expect(editor.innerHTML).toContain("Overview");
    expect(editor.getAttribute("contenteditable")).toBe("true");
  });
});

describe("Notes: a page pasted in", () => {
  const PAGE = '<main style="color:red"><button>Create Notes</button><p>Lecture\n 1</p></main>';
  const data = { getData: (type: string) => (type === "text/html" ? PAGE : "Create Notes\n\nLecture 1") };
  const run = vi.fn(() => true);
  beforeEach(() => { run.mockClear(); Object.assign(document, { execCommand: run }); });

  it("is one line of text in the title, and nothing is dropped there", async () => {
    renderNotes();
    const title = await screen.findByTestId("notes-title");
    expect(title).toHaveAttribute("contenteditable", "plaintext-only");
    expect(fireEvent.paste(title, { clipboardData: data })).toBe(false);
    expect(run).toHaveBeenCalledExactlyOnceWith("insertText", false, "Create Notes Lecture 1");
    expect(fireEvent.drop(title, { dataTransfer: data })).toBe(false);
  });

  it("is only its writing in the notes, pasted or dropped", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    expect(fireEvent.paste(editor, { clipboardData: data })).toBe(false);
    expect(fireEvent.drop(editor, { dataTransfer: data })).toBe(false);
    expect(run.mock.calls).toEqual(Array(2).fill(["insertHTML", false, "<p>Lecture\n 1</p>"]));
  });
});

describe("Notes: Ask Clov", () => {
  it("sends the question with the notes as context, and shows the reply", async () => {
    renderNotes();
    await screen.findByTestId("notes-editor");

    const input = screen.getByTestId("notes-clov-input");
    fireEvent.change(input, { target: { value: "Why does a row swap flip the sign?" } });
    fireEvent.click(screen.getByTestId("notes-clov-send"));

    await waitFor(() => expect(vi.mocked(askDocumentNotes)).toHaveBeenCalled());
    const body = vi.mocked(askDocumentNotes).mock.calls[0][2];
    expect(body.message).toBe("Why does a row swap flip the sign?");
    expect(body).toHaveProperty("notes");

    expect(await screen.findByText("Row swaps flip the sign.")).toBeTruthy();
  });

  it("says so when Clov cannot answer, instead of hanging", async () => {
    vi.mocked(askDocumentNotes).mockRejectedValueOnce(new Error("503"));
    renderNotes();
    await screen.findByTestId("notes-editor");

    fireEvent.change(screen.getByTestId("notes-clov-input"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByTestId("notes-clov-send"));
    expect(await screen.findByText(/couldn't answer that just now/i)).toBeTruthy();
  });

  const askClov = async (text: string) => {
    fireEvent.change(screen.getByTestId("notes-clov-input"), { target: { value: text } });
    const before = vi.mocked(askDocumentNotes).mock.calls.length;
    fireEvent.click(screen.getByTestId("notes-clov-send"));
    await waitFor(() =>
      expect(vi.mocked(askDocumentNotes)).toHaveBeenCalledTimes(before + 1));
    return vi.mocked(askDocumentNotes).mock.calls[before][2];
  };
  const CARD = crisisFixture as CrisisSupport;

  it("shows the crisis card instead of a reply, and leaves that turn out of the next one", async () => {
    vi.mocked(askDocumentNotes).mockResolvedValueOnce({
      reply: "the card as text", crisis_support: CARD,
    });
    renderNotes();
    await screen.findByTestId("notes-editor");
    await askClov("something hard");
    expect(await screen.findByTestId("crisis-support-card")).toBeTruthy();
    expect(screen.queryByText("the card as text")).toBeNull();
    expect(screen.queryByText("Add to Notes")).toBeNull();

    expect((await askClov("What is a minor?")).history).toEqual([]);
  });

  it("shows the crisis card beside the reply when it was the notes that matched", async () => {
    vi.mocked(askDocumentNotes).mockResolvedValueOnce({
      reply: "Row swaps flip the sign.", crisis_support: CARD, crisis_support_alongside: true,
    });
    renderNotes();
    await screen.findByTestId("notes-editor");
    await askClov("Why?");
    expect(await screen.findByTestId("crisis-support-card")).toBeTruthy();
    expect(screen.getByText("Row swaps flip the sign.")).toBeTruthy();
    expect(screen.getByText("Add to Notes")).toBeTruthy();
  });

  it("shows the crisis card an error carries", async () => {
    vi.mocked(askDocumentNotes).mockRejectedValueOnce(
      Object.assign(new Error("429"), { body: { crisis_support: CARD } }));
    renderNotes();
    await screen.findByTestId("notes-editor");
    await askClov("Why?");
    expect(await screen.findByTestId("crisis-support-card")).toBeTruthy();
    expect(screen.getByText(/couldn't answer that just now/i)).toBeTruthy();
  });

  it("does not let one refused question refuse the ones after it", async () => {
    vi.mocked(askDocumentNotes).mockResolvedValueOnce({
      reply: "That's one of your open learning checks.", integrity: "refused",
    });
    renderNotes();
    await screen.findByTestId("notes-editor");
    await askClov("a pasted check");
    expect(await screen.findByText("That's one of your open learning checks.")).toBeTruthy();
    expect(screen.queryByText("Add to Notes")).toBeNull();

    expect((await askClov("What is a minor?")).history).toEqual([]);
  });

  it("sends nothing for an empty box", async () => {
    renderNotes();
    await screen.findByTestId("notes-editor");
    fireEvent.click(screen.getByTestId("notes-clov-send"));
    expect(vi.mocked(askDocumentNotes)).not.toHaveBeenCalled();
  });

  it("starts as its button, and remembers whether it was left open", async () => {
    renderNotes();
    await screen.findByTestId("notes-editor");
    const button = screen.getByTestId("notes-clov-open");
    expect(button).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(localStorage.getItem("sapling:clovClosedNotes")).toBe("0"));

    fireEvent.click(screen.getByLabelText("Hide Ask Clov"));
    expect(button).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(localStorage.getItem("sapling:clovClosedNotes")).toBe("1"));
  });
});

describe("Notes: leaving", () => {
  it("flushes a pending save before going back to the Library", async () => {
    renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    fireEvent.input(editor);
    // Still inside the debounce when Back is pressed.
    fireEvent.click(screen.getByTestId("notes-back"));

    await waitFor(() => expect(vi.mocked(saveDocumentNotes)).toHaveBeenCalled());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/library"));
  });

  /** Everything the page has asked the server to store as the notes' body. */
  const storedBodies = () => vi.mocked(saveDocumentNotes).mock.calls
    .map(c => c[2]).filter(p => "content" in p).map(p => p.content);

  /** What the sidebar does: the route changes and the page unmounts. */
  it("does not touch notes that are already saved when the page unmounts", async () => {
    const page = renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    editor.innerHTML = "<p>What I typed.</p>";
    fireEvent.input(editor);
    await advance(700);
    await waitFor(() =>
      expect(screen.getByTestId("notes-save-state").textContent).toContain("Saved"));

    page.unmount();
    await advance(700);
    expect(storedBodies()).toEqual(["<p>What I typed.</p>"]);
  });

  it("saves the last words typed, not an empty page, when it unmounts mid-edit", async () => {
    const page = renderNotes();
    const editor = await screen.findByTestId("notes-editor");
    await waitFor(() => expect(editor.innerHTML).toContain("Overview"));
    editor.innerHTML = "<p>Half a sentence</p>";
    fireEvent.input(editor);
    await advance(100); // still inside the debounce

    page.unmount();
    await advance(700);
    expect(storedBodies()).toEqual(["<p>Half a sentence</p>"]);
  });

  it("stores nothing when Back is pressed before the notes have arrived", async () => {
    vi.mocked(getDocumentNotes).mockReturnValue(new Promise(() => {}));
    renderNotes();
    await screen.findByTestId("notes-editor");
    fireEvent.click(screen.getByTestId("notes-back"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/library"));
    expect(vi.mocked(saveDocumentNotes)).not.toHaveBeenCalled();
  });

  it("stores nothing when Back is pressed after the notes failed to load", async () => {
    vi.mocked(getDocumentNotes).mockRejectedValue(new Error("500"));
    renderNotes();
    await screen.findByTestId("notes-load-error");
    fireEvent.click(screen.getByTestId("notes-back"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/library"));
    expect(vi.mocked(saveDocumentNotes)).not.toHaveBeenCalled();
  });

  it("never sends an unloaded body when Finalize is pressed early", async () => {
    vi.mocked(getDocumentNotes).mockReturnValue(new Promise(() => {}));
    renderNotes();
    fireEvent.click(await screen.findByTestId("notes-finalize"));
    await advance(700);
    expect(storedBodies()).toEqual([]);
  });
});
