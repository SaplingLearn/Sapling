// @vitest-environment jsdom
/**
 * Library and Notes against the design handoff, read from the handoff itself.
 *
 * `__fixtures__/library-v2.design.html` and
 * `../notes/__fixtures__/notes.design.html` are the prototypes the rebuild was
 * made from, kept here verbatim. Each test pulls a literal out of one of them
 * and asserts the rebuilt page carries the same value — so a later edit that
 * drifts from the design fails rather than passing quietly.
 *
 * What it does NOT claim: that the pages are pixel-identical. jsdom has no
 * layout engine. It checks what can be checked without one — the exact
 * colours, sizes, radii, copy, icon geometry and animations.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  colors, declares, keyframeNames, keyframesUsed, paths, renderedAnimations,
  renderedColors, renderedPaths, renderedValuesFor, valuesFor,
} from "./designParity";

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: {}, ready: true }),
}));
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
  deleteDocument: vi.fn(),
  scanDocumentConcepts: vi.fn(),
  scanCourseConcepts: vi.fn(),
  uploadDocumentStream: vi.fn(),
}));
vi.mock("@/lib/notesApi", () => ({
  getDocumentNotes: vi.fn(),
  saveDocumentNotes: vi.fn(),
  regenerateDocumentNotes: vi.fn(),
  askDocumentNotes: vi.fn(),
}));
vi.mock("@/lib/libraryApi", () => ({
  getFolders: vi.fn(async () => ({ folders: [] })),
  getTrashedDocuments: vi.fn(async () => ({ documents: [] })),
  restoreDocument: vi.fn(),
  purgeDocument: vi.fn(),
  updateDocument: vi.fn(),
  createBlankDocument: vi.fn(),
  createFolder: vi.fn(),
  renameFolder: vi.fn(),
  deleteFolder: vi.fn(),
}));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: vi.fn(async () => ({ guides: [] })) }));

import { getCourses, getDocuments, type EnrolledCourse } from "@/lib/api";
import { getDocumentNotes } from "@/lib/notesApi";
import { Library } from "./Library";
import { Notes } from "../notes/Notes";
import { ToastProvider } from "../ToastProvider";
import { GLYPHS } from "./glyphs";
import { CONTROL_H } from "./primitives";
import { twStyle } from "@/test-utils/twStyle";
import { SearchField } from "@/components/ui/SearchField";

const read = (p: string) => fs.readFileSync(path.join(__dirname, p), "utf8");
const LIBRARY_DESIGN = read("__fixtures__/library-v2.design.html");
const NOTES_DESIGN = read("../notes/__fixtures__/notes.design.html");
const LIBRARY_CSS = fs.readFileSync(
  path.join(__dirname, "../../app/library-notes.css"), "utf8",
);
const NOTES_CSS = fs.readFileSync(
  path.join(__dirname, "../../app/notes-editor.css"), "utf8",
);
/** Both ported stylesheets: globals.css imports the two, so a keyframe or a
 *  hover class either page uses may live in either file. */
const PORTED_CSS = `${LIBRARY_CSS}\n${NOTES_CSS}`;
/** Plus the design system's own. A page is free to animate with a keyframe
 *  the system already has — the shared `Skeleton` shimmers with `shimmer`
 *  from components.css — so "names a keyframe that exists" has to look at
 *  the whole stylesheet. Only "the design declares it" reads PORTED_CSS. */
const APP_CSS = `${PORTED_CSS}
${fs.readFileSync(
  path.join(__dirname, "../../styles/components.css"), "utf8",
)}`;

const COURSE = {
  enrollment_id: "e1", course_id: "c1", course_code: "MATH210",
  course_name: "Linear Algebra", color: "#C06020",
} as EnrolledCourse;

const DOC = {
  id: "d1", user_id: "u1", course_id: "c1", file_name: "Determinants Lecture 7.pdf",
  category: "lecture_notes" as const,
  summary: "Cofactor expansion, row operations, and why a zero determinant means no inverse.",
  concept_notes: [{ name: "Determinants", description: "" }],
  page_count: 18,
  created_at: "2026-11-05T00:00:00Z", processed_at: "2026-11-05T00:00:00Z",
};

const NOTES_ROW = {
  document_id: "d1", user_id: "u1", title: "Determinants",
  content: "<h2>Overview</h2><p>What a determinant measures.</p>",
  final: false,
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z",
};

async function renderLibrary() {
  const view = render(<ToastProvider><Library /></ToastProvider>);
  await screen.findByTestId("library-doc-d1");
  return view.container as HTMLElement;
}

async function renderNotes() {
  const view = render(<ToastProvider><Notes documentId="d1" /></ToastProvider>);
  await screen.findByTestId("notes-editor");
  await waitFor(() => expect(screen.getByTestId("notes-title").textContent).toBe("Determinants"));
  return view.container as HTMLElement;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getDocuments).mockResolvedValue({ documents: [DOC] } as never);
  vi.mocked(getCourses).mockResolvedValue({ courses: [COURSE] });
  vi.mocked(getDocumentNotes).mockResolvedValue(NOTES_ROW);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

// ── the palette ─────────────────────────────────────────────────────────────

describe("colours come from the design, not from somewhere else", () => {
  /**
   * Colours the rebuild is allowed to use that the prototype has no literal
   * for, each with the reason. Anything else in the rendered DOM must appear
   * in the design file.
   */
  const ALLOWED = new Set([
    // The repo's own token values, which the design restates as literals.
    "#FAF8F3", "#FDFCF9",
    // A real course's colour comes from the student's data; the prototype's
    // mock courses have their own.
    "#C06020",
  ]);

  it("the Library uses only the design's colours", async () => {
    const root = await renderLibrary();
    const allowed = new Set([...colors(LIBRARY_DESIGN), ...ALLOWED]);
    const used = [...renderedColors(root)].filter(c => !allowed.has(c));
    expect(used).toEqual([]);
  });

  it("the Notes page uses only the design's colours", async () => {
    const root = await renderNotes();
    const allowed = new Set([
      ...colors(NOTES_DESIGN),
      ...colors(LIBRARY_DESIGN), // the shared primitives (Glyph, menus)
      ...ALLOWED,
    ]);
    const used = [...renderedColors(root)].filter(c => !allowed.has(c));
    expect(used).toEqual([]);
  });
});

// ── sizes the design states exactly ─────────────────────────────────────────

describe("the design's measurements are the rebuild's", () => {
  it("every border radius the Library renders is one the design names", async () => {
    const root = await renderLibrary();
    const allowed = valuesFor(LIBRARY_DESIGN, "border-radius");
    const used = [...renderedValuesFor(root, "border-radius")]
      // React serialises a numeric radius as `12px`, the design writes `12px`.
      .filter(v => !allowed.has(v));
    expect(used).toEqual([]);
  });

  /**
   * Two owner's calls on 2026-11-25 land on this button, so the height and
   * radius asserted here are decisions rather than the drawing: it scaled down
   * with the other header controls (`primitives.ts::CONTROL_H`), and it took
   * the Study Guide button's 6px edge so the pair matches. Both values are
   * still ones the design names elsewhere, and the fill and weight are
   * untouched.
   */
  it("the upload split button keeps the design's fill and weight", async () => {
    await renderLibrary();
    const upload = screen.getByTestId("library-upload");
    expect(twStyle(upload).height).toBe(`${CONTROL_H}px`);
    expect(upload).toHaveTwStyle({ borderRadius: "6px" });
    expect(upload).toHaveTwStyle({ background: "rgb(68, 93, 34)" }); // #445D22
    expect(upload).toHaveTwStyle({ fontWeight: "700" });
  });

  /**
   * The search field is the shared `ui/SearchField` (#934), which was
   * modelled on this one. It keeps the design's placement, the Sort and Type
   * menus inside it (`ui/SearchFieldMenu`) and the `/` cap, but draws on
   * tokens rather than the handoff's literals: `--r-md` 10px corners (not 12),
   * a `--border-strong` border (not rgba(42,39,31,0.16)), and 14px type at
   * `md` (not 16). Its height is SearchField's own `md` frame, which the
   * Library does not override; CONTROL_H is set to that height (44px) so the
   * buttons beside it match.
   */
  it("the search field is the shared SearchField at its own md height", async () => {
    const alone = render(<SearchField label="alone" value="" onChange={() => {}} />);
    const mdHeight = twStyle(alone.getByRole("searchbox").parentElement as HTMLElement).height;
    alone.unmount();
    expect(mdHeight).toBe(`${CONTROL_H}px`);

    await renderLibrary();
    const input = screen.getByRole("searchbox", { name: "Search documents" });
    expect(input).toBe(screen.getByTestId("library-search"));
    const field = input.parentElement as HTMLElement;
    expect(twStyle(field).height).toBe(mdHeight);
    expect(field.className).toContain("rounded-md");
    expect(field.className).toContain("border-border-strong");
    expect(input).toHaveTwStyle({ fontSize: "14px" });
    expect(within(field).getByTestId("library-sort")).toHaveAccessibleName("Sort: Recently Added");
    expect(within(field).getByTestId("library-type")).toHaveAccessibleName("Type: All Types");
  });

  it("a row's file tile is the design's 30×38 at radius 5", async () => {
    await renderLibrary();
    const row = screen.getByTestId("library-doc-d1");
    const tile = row.querySelector("[title]") as HTMLElement;
    expect(tile).toHaveTwStyle({ width: "30px" });
    expect(tile).toHaveTwStyle({ height: "38px" });
    expect(tile).toHaveTwStyle({ borderRadius: "5px" });
  });

  it("the Notes title is Aleo at 40px, as drawn", async () => {
    await renderNotes();
    const title = screen.getByTestId("notes-title");
    // Tailwind classes now, not inline styles — twStyle reads both.
    expect(title.className).toContain("[font-size:var(--note-fs-doc)]");
    expect(NOTES_CSS).toMatch(/--note-fs-doc: 40px/);
    expect(twStyle(title).fontWeight).toBe("600");
    expect(twStyle(title).letterSpacing).toBe("-0.02em");
    expect(twStyle(title).fontFamily).toContain("--font-serif");
  });

  it("the Ask Clov panel is the design's 440px", async () => {
    await renderNotes();
    const panel = screen.getByTestId("notes-clov");
    expect(twStyle(panel).width).toBe("440px");
  });
});

// ── copy ────────────────────────────────────────────────────────────────────

/** A window as wide as the handoff's own 1920, for the media queries the
 *  toolbar reads (`ROOMY_W`). jsdom is 1024 and matches nothing. */
function wideWindow() {
  window.matchMedia = ((query: string) => ({
    matches: /min-width/.test(query) || query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {},
    dispatchEvent() { return false; },
  })) as unknown as typeof window.matchMedia;
}

describe("the copy is the design's, verbatim", () => {
  /** Text the page shows straight away. */
  const ALWAYS_VISIBLE = [
    "Library", "Upload", "All Documents", "List", "Panel",
    "Name", "Course", "Pages", "Added",
  ];

  it.each(ALWAYS_VISIBLE)("the design says %j, and so does the Library", async text => {
    expect(declares(LIBRARY_DESIGN, text)).toBe(true);
    const root = await renderLibrary();
    expect(root.textContent).toContain(text);
  });

  /** Text behind the Upload split button's menu. */
  const IN_NEW_MENU = ["Upload Documents", "New Document", "New Folder"];

  it.each(IN_NEW_MENU)("the New menu says %j, as the design does", async text => {
    expect(declares(LIBRARY_DESIGN, text)).toBe(true);
    await renderLibrary();
    fireEvent.click(screen.getByTestId("library-upload"));
    expect(await screen.findByRole("menuitem", { name: text })).toBeTruthy();
  });

  // The design puts "Trash" on a chip beside the course switcher. It spent a
  // day inside the switcher as its last option (owner's call 2026-11-25) and
  // came back out on 2026-11-26, because a menu item cannot be the drop
  // target the handoff draws. This is the prototype's own arrangement again.
  it("the design says \"Trash\", and it is a chip beside the switcher", async () => {
    expect(declares(LIBRARY_DESIGN, "Trash")).toBe(true);
    await renderLibrary();
    const chip = screen.getByTestId("library-trash");
    expect(chip.textContent).toContain("Trash");
    // Out on the page at rest, not behind a click.
    expect(chip.closest('[role="listbox"]')).toBeNull();
    // And the switcher no longer offers it.
    fireEvent.click(screen.getByTestId("library-course-switcher"));
    for (const o of screen.getAllByRole("option")) {
      expect(o.textContent).not.toContain("Trash");
    }
  });

  it("the Type menu's options read as the design writes them", async () => {
    await renderLibrary();
    await userEvent.setup().click(screen.getByTestId("library-type"));
    for (const label of ["All Types", "Lecture Notes", "Slides", "Study Guide"]) {
      expect(declares(LIBRARY_DESIGN, label), `design copy: ${label}`).toBe(true);
      // Each option is its label, then how many documents in view have it.
      expect(screen.getByRole("menuitemradio", { name: new RegExp(`^${label}\\s*\\d+$`) })).toBeTruthy();
    }
    // The fixture has one set of lecture notes and no slides.
    expect(screen.getByRole("menuitemradio", { name: /^Lecture Notes/ })).toHaveTextContent(/Lecture Notes\s*1$/);
    expect(screen.getByRole("menuitemradio", { name: /^Slides/ })).toHaveTextContent(/Slides\s*0$/);
  });

  it("the Sort menu's options read as the design writes them", async () => {
    await renderLibrary();
    await userEvent.setup().click(screen.getByTestId("library-sort"));
    for (const label of [
      "Recently Added", "Oldest First", "Name A–Z", "Course", "Type", "Most Pages",
    ]) {
      expect(declares(LIBRARY_DESIGN, label), `design copy: ${label}`).toBe(true);
      expect(screen.getByRole("menuitemradio", { name: label })).toBeTruthy();
    }
  });

  it("the search placeholder is the design's sentence", async () => {
    const placeholder = "Search titles, summaries, and concepts";
    expect(LIBRARY_DESIGN).toContain(`placeholder="${placeholder}"`);
    await renderLibrary();
    expect(screen.getByTestId("library-search").getAttribute("placeholder"))
      .toBe(placeholder);
  });

  it("the Notes header reads as the design writes it", async () => {
    // The handoff draws one window, and it is 1920 wide. jsdom's is 1024, at
    // which the bar is correctly in its narrow tier and the labels the design
    // writes out are icons — so the window has to be the design's before the
    // copy can be compared with it.
    wideWindow();
    localStorage.setItem("sapling:clovClosed", "1");
    const root = await renderNotes();

    // On the row itself: the page's own panel, the one action you came here
    // to take, and the editor's Insert.
    for (const text of ["Ask Clov", "Finalize", "Insert"]) {
      expect(declares(NOTES_DESIGN, text), `design copy: ${text}`).toBe(true);
      expect(root.textContent).toContain(text);
    }

    // Share and Download are the design's words still, but they are rows in
    // the header's "..." actions menu rather than buttons on the row, so the
    // test has to open it to read them. A fixed-width action cluster is what
    // stops the header re-measuring itself (see toolbarModel's METRICS).
    const trigger = screen.getByTestId("notes-actions");
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu", { name: "Document actions" });
    for (const text of ["Share", "Download"]) {
      expect(declares(NOTES_DESIGN, text), `design copy: ${text}`).toBe(true);
      expect(menu.textContent).toContain(text);
    }
  });

  it("the Insert menu lists the design's blocks, with its descriptions", async () => {
    localStorage.setItem("sapling:clovClosed", "1");
    await renderNotes();
    fireEvent.mouseDown(screen.getByTestId("notes-insert"));
    // A labelled GROUP of buttons, not a `role="menu"`: every item inserts
    // into the editor's live selection, so focus must stay in the
    // contenteditable and an ARIA menu (which takes focus on open) is out.
    const palette = await screen.findByRole("group", { name: "Insert" });
    for (const label of [
      // Checklist is not here: it moved to the toolbar's own button, beside
      // bullets and numbers (owner, 2026-12-22).
      "Math Equation", "Matrix Calculator", "Table",
      "Practice Question", "Flashcard", "Code Block", "Divider",
    ]) {
      expect(within(palette).getByRole("button", { name: new RegExp(label) })).toBeTruthy();
    }
    // The design's "Toggle Section" is gone (owner, 2026-12-28).
    expect(within(palette).queryByRole("button", { name: /Toggle/ })).toBeNull();
    // The five graph kinds sit above them, as the design draws it.
    for (const label of ["Function", "Bar", "Line", "Scatter", "Pie"]) {
      expect(within(palette).getByRole("button", { name: label })).toBeTruthy();
    }
  });

  it("the headings are Title Case, as the handoff requires", async () => {
    const root = await renderLibrary();
    expect(root.textContent).toContain("All Documents");
    expect(screen.getByTestId("library-view-panel").textContent).toBe("Panel");
  });
});

// ── icons ───────────────────────────────────────────────────────────────────

describe("the icons are the design's own path data", () => {
  it("every brand glyph is the design's, path for path", () => {
    // `const I = {…}` / `const TUTOR = {…}` are JSON inside the design's
    // script block, so the path data is matched against the file text rather
    // than against an element. Clov's mark comes from the Notes design.
    for (const [name, glyph] of Object.entries(GLYPHS)) {
      const source = name === "clov" ? NOTES_DESIGN : LIBRARY_DESIGN;
      for (const d of glyph.d) {
        expect(source.includes(d), `${name}: path not in the design`).toBe(true);
      }
      expect(source.includes(`"vb":"${glyph.vb}"`), `${name}: viewBox`).toBe(true);
    }
  });

  it("the single-path strokes the Library renders are the design's", async () => {
    const root = await renderLibrary();
    const designPaths = new Set([
      ...paths(LIBRARY_DESIGN),
      ...Object.values(GLYPHS).flatMap(g => g.d.map(d => d.replace(/\s+/g, " ").trim())),
    ]);
    const unknown = [...renderedPaths(root)].filter(d => !designPaths.has(d));
    expect(unknown).toEqual([]);
  });

  /**
   * The one icon the prototype has no drawing for.
   *
   * Its script carries a `regenerate()` but renders no button for it, while
   * the handoff (README §4) requires a "Regenerate Notes" button that asks
   * before replacing the student's edits. The button is therefore new, and so
   * is its circular-arrow glyph — drawn on the same 16×16 grid and 1.6 stroke
   * as the Share and Download icons beside it.
   */
  const REGENERATE_ICON = [
    "M13.5 8a5.5 5.5 0 1 1-1.6-3.9",
    "M13.5 2.5V5H11",
  ];

  it("the single-path strokes the Notes page renders are the design's", async () => {
    localStorage.setItem("sapling:clovClosed", "1");
    const root = await renderNotes();
    // The toolbar's icons live in the design's `const P = {…}` table rather
    // than in its markup, so the whole file is the reference.
    const unknown = [...renderedPaths(root)].filter(d =>
      !NOTES_DESIGN.includes(d)
      && !LIBRARY_DESIGN.includes(d)
      && !REGENERATE_ICON.includes(d));
    expect(unknown).toEqual([]);
  });

  it("the toolbar's own icons come from the design's path table", () => {
    for (const d of [
      "M6 4L3 7l3 3M3 7h7.5a4 4 0 0 1 0 8H8",           // undo
      "M12 4l3 3-3 3M15 7H7.5a4 4 0 0 0 0 8H10",        // redo
      "M7 5h8M7 9h8M7 13h8M3.5 5h.01M3.5 9h.01M3.5 13h.01",  // bulleted list
      "M10.5 3.5l4 4-6.5 6.5H4v-4zM3 16h12",            // highlight
      "M6.5 5L2.5 9l4 4M11.5 5l4 4-4 4",                // inline code
      "M3 4.5h12M3 8h8M3 11.5h12M3 15h8",               // align left
    ]) {
      expect(NOTES_DESIGN.includes(d), d.slice(0, 24)).toBe(true);
    }
  });

  it("the folder is the design's #B8873F wherever it is drawn", async () => {
    expect(colors(LIBRARY_DESIGN).has("#B8873F")).toBe(true);
    await renderLibrary();
    fireEvent.click(screen.getByTestId("library-upload"));
    const item = await screen.findByRole("menuitem", { name: "New Folder" });
    const svg = item.querySelector("svg")!;
    expect(svg.getAttribute("fill")).toBe("#B8873F");
    expect(svg.getAttribute("stroke")).toBe("#B8873F");
  });
});

// ── motion ──────────────────────────────────────────────────────────────────

describe("the animations are the design's", () => {
  /** Every keyframe the two design files declare. */
  const DESIGN_KEYFRAMES = new Set([
    ...keyframeNames(LIBRARY_DESIGN),
    ...keyframeNames(NOTES_DESIGN),
  ]);

  /**
   * The Trash chip's can: the landing bump and the lid tilt. The chip is gone
   * (owner's call 2026-11-25; the Trash is the switcher's last option, not a
   * drop target), and these four animated nothing else. Pinned both ways, so
   * the exception cannot quietly grow or go stale.
   */
  const REMOVED_WITH_TRASH_CHIP = ["sapBumpA", "sapBumpB", "sapLidA", "sapLidB"];


  it("the stylesheet carries every keyframe the design declares", () => {
    const ported = keyframeNames(PORTED_CSS);
    for (const name of DESIGN_KEYFRAMES) {
      if (REMOVED_WITH_TRASH_CHIP.includes(name)) continue;
      expect(ported.has(name), `${name} is missing from the ported stylesheets`).toBe(true);
    }
  });

  it("only the Trash chip's keyframes are left out, and they really are out", () => {
    const ported = keyframeNames(LIBRARY_CSS);
    for (const name of REMOVED_WITH_TRASH_CHIP) {
      expect(DESIGN_KEYFRAMES.has(name), `${name} is the design's`).toBe(true);
      expect(ported.has(name), `${name} should be gone`).toBe(false);
    }
  });


  it("the named ones the handoff calls out are all there", () => {
    for (const name of [
      "sapFadeIn", "sapSlideUp", "sapMenuIn", "sapMenuOut",
      "sapShimmer", "sapSkelOut", "sapRowOut",
      "sapScrimIn", "sapScrimOut", "sapModalIn", "sapModalOut",
      "sapDot", "sapCaret",
    ]) {
      expect(keyframeNames(PORTED_CSS).has(name), name).toBe(true);
    }
  });

  it("every animation the Library plays names a keyframe that exists", async () => {
    const root = await renderLibrary();
    const used = keyframesUsed(renderedAnimations(root));
    expect(used.size).toBeGreaterThan(0);
    for (const name of used) {
      expect(keyframeNames(APP_CSS).has(name), name).toBe(true);
    }
  });

  it("every animation the Notes page plays names a keyframe that exists", async () => {
    const root = await renderNotes();
    const used = keyframesUsed(renderedAnimations(root));
    expect(used.size).toBeGreaterThan(0);
    for (const name of used) {
      expect(keyframeNames(APP_CSS).has(name), name).toBe(true);
    }
  });

  it("rows stagger 30ms apart, as the handoff specifies", async () => {
    await renderLibrary();
    const row = screen.getByTestId("library-doc-d1");
    // The first row: 0 × 30 + 40.
    expect(row).toHaveTwStyle({ animationDelay: "40ms" });
    expect(twStyle(row).animation).toContain("sapSlideUp 420ms");
  });

  it("the toolbar and the Clov panel share one curve", async () => {
    await renderNotes();
    // Written as a Tailwind arbitrary value, so the spaces are underscores
    // in the class and spaces again once twStyle resolves it.
    const curve = "var(--dur-slow) var(--ease)"; // the design's 380ms easing
    expect(twStyle(screen.getByTestId("notes-clov")).transition).toContain(curve);
    // The curve used to sit on the toolbar's wrapper, which was absolutely
    // positioned into the gap between the breadcrumb and the actions and so
    // animated its own `top`/`left`/`right`. The bar has its own row across
    // the editor column now (2026-12-20) and is not in the header at all, so
    // it is found from the header's own control rather than from the bar.
    // The header's right edge still slides on this curve when Clov opens,
    // and the bar's own squeeze is on its padding.
    const header = screen.getByTestId("notes-back").closest("header")!;
    expect(twStyle(header).transition).toContain(curve);
    expect(twStyle(screen.getByTestId("notes-toolbar")).transition).toContain(curve);
  });

  it("the skeleton shows only until the documents arrive: no timed hold", async () => {
    render(<ToastProvider><Library /></ToastProvider>);
    expect(screen.getByTestId("library-skeleton")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("library-skeleton")).toBeNull());
  });

  it("reduced motion is honoured, scoped to these pages", () => {
    expect(LIBRARY_CSS).toContain("prefers-reduced-motion: reduce");
    expect(LIBRARY_CSS).toContain("[data-sap-surface]");
  });
});

// ── fonts ───────────────────────────────────────────────────────────────────

describe("the three faces are used where the design uses them", () => {
  it("never falls back to a system font", async () => {
    const root = await renderLibrary();
    for (const family of renderedValuesFor(root, "font-family")) {
      expect(
        /--font-(serif|sans|mono)/.test(family) || family === "inherit",
        `unexpected font stack: ${family}`,
      ).toBe(true);
    }
  });

  it("the stylesheets resolve every face through the repo's variables", () => {
    // next/font registers each face under a generated name, so a bare 'Aleo'
    // would silently render Times. The Library sets its faces inline (the test
    // above); the editor's stylesheet is where the three var()s live.
    expect(PORTED_CSS).not.toMatch(/font-family:[^;]*'Aleo'/);
    expect(PORTED_CSS).not.toMatch(/font-family:[^;]*'SUSE'/);
    expect(PORTED_CSS).not.toMatch(/font-family:[^;]*'IBM Plex Mono'/);
    expect(NOTES_CSS).toContain("var(--font-serif)");
    expect(NOTES_CSS).toContain("var(--font-sans)");
    expect(NOTES_CSS).toContain("var(--font-mono)");
  });

  it("the Library title is Aleo at the design's 34px", async () => {
    await renderLibrary();
    const h1 = screen.getByRole("heading", { name: "Library", level: 1 });
    expect(h1).toHaveTwStyle({ fontSize: "34px" });
    expect(h1).toHaveTwStyle({ fontWeight: "600" });
    expect(twStyle(h1).fontFamily).toContain("--font-serif");
  });
});

// ── the editor's own stylesheet ─────────────────────────────────────────────

describe("the notes editor's styles were ported, not reinvented", () => {
  it("carries every block selector the design styles", () => {
    // Each block's own class, wherever the design scopes it from.
    for (const cls of [
      // `mslot-on` and `mgrp` are deliberately absent: they were the
      // structured box editor's own decoration — the highlighted OPEN box
      // and its per-group hover — and there is no open box any more, only
      // one caret over the whole equation (owner, 2026-12-21). `mslot`
      // (an empty `{}`) and `mcaret` (that caret) both stay.
      //
      // `blk-h` and `blk-x` are deliberately absent too, for the same
      // reason: `blk-h` was the header strip (icon tile + category label)
      // and `blk-x` the remove button that sat in its card's corner, and
      // neither is drawn any more (owner, 2026-12-22, notes-block-spec.md —
      // no product studied draws either on a block at rest). `.blk-h` still
      // exists in notes-editor.css, but only as `display: none` so a
      // document saved before this change does not render its old header
      // strip unstyled; that is not "the design styles it", so it stays out
      // of this list. The remove control survives, restyled and moved to
      // the left margin as `.blk-handle`, a class this design fixture never
      // had, so it is not asserted here either; `blk` itself stays, now
      // carrying only position and spacing, no frame.
      //
      // `tbl-edit` is absent for the same reason again, a third time: it was
      // the table's Edit button, and the owner dropped the whole Edit/Done
      // gate it belonged to (2026-12-22, reversing the 2026-12-20 report
      // that asked for it) — a table is editable the instant you click a
      // cell, like every product studied (notes-block-spec.md §5). There is
      // no `.tbl-edit` left anywhere, styled or not: `BLOCKS.table()` never
      // emits it, and a document saved under the old markup has it stripped
      // on load (`Notes.tsx`'s `normalizeLegacyTables`), so unlike `.blk-h`
      // there is nothing left over to keep hidden either.
      //
      // `qa-q` and `qa-a` are absent because a practice question is a toggle
      // now (owner, 2026-12-27) and wears that block's classes.
      "blk", "math", "imath", "mslot", "mcaret",
      "mq-pop", "mq-syms", "mx-grid", "mx-out", "tbl-bar",
      "check", "tg-body", "tg-arrow", "fc-face", "fc-back",
      "code-ed", "pl-svg", "ch-svg", "pl-row", "ch-row", "pl-sl", "g-kinds",
      "g-btn", "pl-zoom", "pl-legend", "ch-tip", "ch-add", "ch-grip", "pie-h",
    ]) {
      expect(NOTES_CSS.includes(`.${cls}`), `.${cls} missing from notes-editor.css`)
        .toBe(true);
      // And the design styles it too, so nothing here was invented.
      expect(NOTES_DESIGN.includes(`.${cls}`), `.${cls} is not in the design`).toBe(true);
    }
  });

  it("keeps the editor's type scale exactly", () => {
    // The design's own values for the document's own text.
    expect(NOTES_CSS).toContain("[data-notes] h1 {");
    expect(NOTES_CSS).toMatch(/--note-fs-title: 36px/);
    expect(NOTES_CSS).toMatch(/\[data-notes\] h1 \{[^}]*font-size: var\(--note-fs-title\)/);
    expect(NOTES_CSS).toMatch(/\[data-notes\] h2 \{[^}]*font-size: var\(--fs-3xl\)/); // 26px
    expect(NOTES_CSS).toMatch(/--note-fs-body: 17px/);
    expect(NOTES_CSS).toMatch(/\[data-notes\] p \{[^}]*font-size: var\(--note-fs-body\)/);
  });
});
