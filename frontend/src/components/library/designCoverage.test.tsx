// @vitest-environment jsdom
/**
 * Total coverage of the design handoff's style declarations.
 *
 * `designParity.test.tsx` checks specific values the rebuild must carry. This
 * file checks the complement: that NO declaration in either prototype was left
 * behind. Every `style="…"` declaration in the handoff must appear either in
 * the rendered DOM or somewhere in the rebuild's source — the latter because a
 * menu, modal, trash view or skeleton is not mounted in a single render.
 *
 * Two classes of declaration are deliberately NOT ported, and are listed in
 * `EXPECTED_DEVIATIONS` with the reason. Anything else failing here means a
 * declaration was dropped, so the port is no longer one-to-one.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

import { declarations, normalizeColor, renderedDeclarations } from "./designParity";
import { LibrarySkeleton } from "./LibrarySkeleton";
import { toClasses } from "../../../scripts/codemods/css-to-tailwind.mjs";

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: {}, ready: true }),
  useFlag: () => "off",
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
import { snap } from "../notes/__fixtures__/tokenSnap";
import { Library } from "./Library";
import { Notes } from "../notes/Notes";
import { ToastProvider } from "../ToastProvider";

const read = (p: string) => fs.readFileSync(path.join(__dirname, p), "utf8");
const LIBRARY_DESIGN = read("__fixtures__/library-v2.design.html");
const NOTES_DESIGN = read("../notes/__fixtures__/notes.design.html");

/**
 * Declarations the rebuild deliberately does not carry.
 *
 * The fonts: `next/font/local` registers a GENERATED family name, so a bare
 * `'Aleo'` / `'SUSE'` / `'IBM Plex Mono'` silently falls back to Times. The
 * rebuild uses `var(--font-serif|sans|mono)`, which resolve to those faces.
 *
 * The artboard: the prototype letterboxes itself into a fixed 1920x1080 canvas
 * (`position: absolute; transform: {{ fitT }}; transform-origin: 0 0`) so it
 * can be previewed at any window size. The real page is responsive inside the
 * repo's own shell, so that wrapper has no counterpart.
 *
 * The scroller: the prototype pins the title, search and scope bar and scrolls
 * the document list alone (`grid-template-rows: auto minmax(0, 1fr)` with
 * `overflow-y: auto` on the list). Owner's call 2026-11-24 — the whole page
 * scrolls instead, so the header travels up with the documents, which means
 * the rows track `auto auto` and the page owns the overflow. The two
 * `min-height: 0`s the prototype needs for that inner scroller (the documents
 * section and the list inside it) go with it; they are its only two.
 *
 * The control height: the handoff draws the search field and Upload at 48px.
 * Owner's call 2026-11-25 — too heavy for the row — so both come down to the
 * shared SearchField's `md` height, 44px (`primitives.ts::CONTROL_H`), and the
 * skeleton's matching bars with them. ONLY the height moves: the paddings,
 * radii and type sizes are still the handoff's, so this one regex is the whole
 * deviation. Exactly the four header elements in the prototype carry
 * `height: 48px`, so allowlisting it hides nothing else. The upload menu's
 * `top: 54px` goes with it: the prototype's 54 is its 48px button plus 6, so
 * the faithful offset at 44px is 50 — the rebuild writes `CONTROL_H + 6` so
 * the menu keeps following the button. It is the only `top: 54px` there.
 *
 * The toolbar's travel: the prototype positions the formatting bar absolutely
 * into the gap between the breadcrumb and the header actions, and animates
 * `top` / `left` / `right` on the 380ms curve as that gap moves. Owner's call
 * 2026-11-27 — the bar had been landing on a second row in a header that had
 * the width for it — makes the bar the row's middle flex cell instead, so it
 * has no `top`/`left`/`right` of its own to travel. The movement is still
 * there and still on this curve: the header's right edge slides when Clov
 * opens and the cell follows it, which `designParity` pins. This single
 * declaration is the whole deviation; the bar's own 380ms padding squeeze and
 * every other transition in the prototype are unchanged.
 *
 * The search field's clear button: the handoff draws it 32x32 on a #F4F1EA
 * fill, immediately beside the 24x24 `/` keyboard hint it replaces. Owner's
 * call 2026-11-26 — typing one character swapped a quiet key-cap for a filled
 * button a third larger, which jumped the row and read as an oversized X — so
 * it takes the hint's own box instead. It is the only 32x32 box, the only
 * #F4F1EA fill and the only #3F3B31 ink in the prototype, so allowlisting
 * them hides nothing else. The radius and glyph are still the handoff's.
 *
 * The Trash button: the handoff draws a Trash chip beside the course
 * switcher — a drop target whose can lid tilts on drag-over and whose count
 * bumps when something lands. Owner's calls 2026-11-25: first the count went
 * (which left the label's `align-items: baseline` with nothing to align; it is
 * the only baseline in the prototype), then the whole chip — the Trash is now
 * the switcher's last option, which is not a drop target. What only that chip
 * declared goes with it: the lid group's `transform-box` / `transform-origin`
 * / tilt `transition`, and the count's `translateY(0.5px)` nudge and its `display: inline-block`
 * (its bump animation needed a box). Each value
 * occurs nowhere else in the prototype. The chip's colours and sizes are not
 * listed: other controls still carry every one of them. The skeleton's
 * 104px-wide bar was the chip's placeholder in the filter row, so it goes
 * too; it is the only 104px in the prototype.
 *
 * The caps labels: the handoff sets its group headings (the upload menu's and
 * the Where-to modal's Course / Folder) in IBM Plex Mono caps tracked 0.12em,
 * with a `text-transform: none` to undo it on "(optional)". #928 retired the
 * mono face and forced caps app-wide, so those labels are sentence case at
 * about +2px, and the three declarations that only that style needed go. Each
 * occurs nowhere else in the prototype.
 *
 * The search field: the prototype draws its own (a `<label>` frame with
 * `cursor: text`, a bare input at `height: 100%`, and a 24px `/` key cap:
 * `min-width: 24px; height: 24px; margin-right: 4px`, a
 * `1px solid rgba(42,39,31,0.18)` border, 12px type). The Library now uses
 * the shared `ui/SearchField` (#934), which was modelled on this field but
 * draws it on tokens: `--r-md` 10px corners, a `--border-strong` border,
 * 14px type at `md`, the `/` cap at 22px. Those declarations live in
 * `ui/SearchField.tsx`, outside this folder, so the Library's source no
 * longer carries the prototype's literals. Each one occurs only on the
 * search field, except `font-size: 12px`, whose other two uses are the caps
 * labels above, which already left it.
 *
 * The Sort/Type menus are the shared ui/Menu now (SearchFieldMenu): the
 * popovers' `top: 46px` offset and the Sort menu's `width: 220px`, the Type
 * menu's per-type counts (`font-weight: 400`, their only use) and the
 * hairline between the two triggers (`background: rgba(42,39,31,0.14)`, now
 * `SearchFieldDivider` on `--border-strong`) left with them. Each occurs only
 * there. Their other literals (the 240px width, #EDE9E0 / #F2F6EE fills, 12px
 * radius, shadow) are still carried by the Library's other menus and rows.
 *
 * The boot timing: the prototype holds the page behind its skeleton for a
 * fixed beat (the skeleton fades at 720ms, the header and list fade in at
 * 900ms). The owner dropped that hold (2026-12-07): the skeleton shows only
 * until the documents arrive, and a revisit paints the cached list at once,
 * so the entrance fade has no delay and the skeleton no timed fade-out.
 *
 * The Notes page's four colour literals that became tokens. The page was the
 * last one off hand-written hex (its own Darkest-Teddy palette, 35 literals
 * in notes-editor.css alone) and onto src/styles/tokens.css, which is what
 * the study guide's blocks and the tutor's artifacts already read. Three of
 * the four snapped to a token within a hair of the handoff's value — #A9C48A
 * to --sap-300 (#a1bc83), #C9D9B4 to --sap-200 (#c5d7b2), #FAF8F3 to --ink-0
 * (the same colour, as `var(--ink-0)` inside the text-shadow). The shift is
 * sub-perceptual and the gain is that a theme change now reaches Notes at
 * all. Every other Notes colour either matched a token exactly (#2F4417 IS
 * --leaf-800) or kept its literal.
 *
 * The save state's `top: calc(100% + 4px)`. The handoff hangs "Saved" below
 * the breadcrumb, out of the row, because the prototype draws one window and
 * its header row is never tight. In the app the toolbar has to share that
 * row, and the strip under the breadcrumb is exactly where the bar lands when
 * it needs a row of its own — the collision the owner hit on 2026-12-13, with
 * the bar sitting on the document title. The save state is inline beside the
 * breadcrumb now, so there is nothing under the row to collide with. Its
 * glow, tick, colours and wording are unchanged; only the box it sits in is.
 *
 * The toolbar's old home, and the Align dropdown with it (owner,
 * 2026-12-20). The handoff floats the bar in the header row, between the
 * breadcrumb and the actions, which is why it declares a flex cell
 * (`flex: 0 1 auto`) and stacking contexts (`z-index: 11`/`12`) for a bar
 * that overlaps the page. In that corridor — about 250px at 1280 with Clov's
 * 440px panel open, against a bar that wants ~500 — tools had to be hidden
 * to make it fit, and the three alignments became one dropdown: hence its
 * trigger's `padding: 0 3px 0 5px`, the `margin-left: -58px` that centred
 * its panel, and the four-property transition that resized it.
 *
 * The bar has its own row across the editor column now. The row is ~520px at
 * the narrowest size the app supports, so every tool is on it — the three
 * alignments are three buttons again, and there is no dropdown to position
 * or resize. In normal flow it overlaps nothing, so it needs no z-index and
 * no flex cell. Everything the design draws ON the bar is unchanged.
 *
 * The style trigger's transition (owner, 2026-12-21). The handoff sizes the
 * control with a fixed `width` and spreads the label and chevron across it
 * with `justify-content: space-between`, which is the empty-gap bug this
 * fixed: a short label like "Normal" or "Quote" left most of that width as
 * dead space before the chevron. The control now sizes to its own label with
 * a `min-width` floor instead, so the property the bar transitions is
 * `min-width`, not `width`.
 *
 * The matrix calculator's grid (owner, 2026-12-28): the block is gone.
 */
const EXPECTED_DEVIATIONS = [
  /^grid-template-columns: repeat\(\$\{n\}, auto\)$/,
  /^top: calc\(100% \+ 4px\)$/,
  /^flex: 0 1 auto$/,
  /^z-index: 1[12]$/,
  /^margin-left: -58px$/,
  /^padding: 0 3px 0 5px$/,
  /^transition: width 380ms cubic-bezier\(0\.3, 0\.7, 0\.2, 1\), min-width .*background 120ms$/,
  /^transition: width 380ms cubic-bezier\(0\.3, 0\.7, 0\.2, 1\), height 380ms cubic-bezier\(0\.3, 0\.7, 0\.2, 1\), background 120ms$/,
  /^border-left: 3px solid #A9C48A$/,
  /^border: 1px solid #C9D9B4$/,
  /^text-shadow: 0 0 2px #FAF8F3, 0 0 8px #FAF8F3, 0 0 14px #FAF8F3(, 0 0 22px #FAF8F3)?$/,
  /^animation: sapFadeIn 260ms cubic-bezier\(0\.2, 0\.7, 0\.2, 1\) 900ms both$/,
  /^animation: sapSkelOut 260ms ease 720ms both$/,
  /^font-family: '(Aleo|SUSE|IBM Plex Mono)'/,
  /^width: 1920px$/, /^height: 1080px$/, /^transform-origin: 0 0$/,
  /^grid-template-rows: auto minmax\(0, 1fr\)$/,
  /^height: 48px$/, /^top: 54px$/,
  /^align-items: baseline$/,
  /^transition: top 380ms cubic-bezier\(0\.3, 0\.7, 0\.2, 1\), left .*right .*$/,
  /^width: 32px$/, /^height: 32px$/,
  /^background: #F4F1EA$/, /^color: #3F3B31$/,
];

/**
 * What the Library's own owner's calls take with them (the inner scroller's
 * `min-height: 0`s, and the Trash chip: its count's `inline-block` and
 * `translateY(0.5px)`, the lid's transform-box / origin / tilt transition, the
 * skeleton's 104px placeholder; see above). They are excused for the Library
 * design ONLY: the Notes page has its own scrollers, inline boxes and
 * transitions, and a dropped one there is a real drop.
 */
const LIBRARY_ONLY_DEVIATIONS = [
  /^min-height: 0$/, /^display: inline-block$/,
  /^transform-box: fill-box$/, /^transform-origin: 85% 100%$/,
  /^transition: transform 200ms cubic-bezier\(0\.2, 0\.7, 0\.2, 1\)$/,
  /^transform: translateY\(0\.5px\)$/, /^width: 104px$/,
  /^text-transform: (uppercase|none)$/, /^letter-spacing: 0\.12em$/,
  /^cursor: text$/, /^height: 100%$/, /^min-width: 24px$/, /^height: 24px$/,
  /^margin-right: 4px$/, /^border: 1px solid rgba\(42, ?39, ?31, ?0\.18\)$/, /^font-size: 12px$/,
  /^top: 46px$/, /^width: 220px$/, /^font-weight: 400$/, /^background: rgba\(42, ?39, ?31, ?0\.14\)$/,
];

/**
 * The Notes page's one bar (owner, 2026-12-28). The handoff has a 76px header
 * laid over the page, with a breadcrumb, and the tools floating in a box under
 * it. The tools are in the header now, which is the column's own first row, so
 * its size and insets, the skeleton's breadcrumb, where the menus and the Ask
 * Clov button hang and the page's own clearance are no longer the handoff's.
 * What hangs under the bar is in the notes' column (2026-12-29), so it moves
 * with it and has no slide of its own.
 *
 * A finished graph has the padding it has while it is edited, so that Done does
 * not change its height (owner, 2026-12-29).
 */
const NOTES_ONLY_DEVIATIONS = [
  /^height: 76px$/, /^padding: 0 28px 0 32px$/, /^margin: 0 -10px 0 -8px$/, /^min-width: 36px$/,
  /^top: (46|86)px$/, /^margin-bottom: 26px$/, /^width: (96|160)px$/,
  /^transition: padding(-top)? 380ms cubic-bezier\(0\.3, 0\.7, 0\.2, 1\)(, background 120ms)?$/,
  /^transition: right 380ms cubic-bezier\(0\.3, 0\.7, 0\.2, 1\)$/, /^padding: 7px 0$/,
];

/**
 * The handoff's Ask Clov panel, and its shape in the skeleton. Clov is one for
 * the whole screen now, floating over it with no panel (owner, 2026-12-29), and
 * lives in components/clov. Everything here was declared by that panel alone.
 */
const CLOV_PANEL = new Set([
  "-webkit-line-clamp: 3",
  "align-self: flex-end",
  "animation: sapFadeIn 420ms cubic-bezier(0.2, 0.7, 0.2, 1) 920ms both",
  "background: #F7FAF3",
  "border-left: 1px solid rgba(42,39,31,0.10)",
  "border-radius: 14px 14px 4px 14px",
  "field-sizing: content",
  "gap: 18px",
  "height: 72px",
  "height: 96px",
  "margin: auto 0",
  "max-height: 140px",
  "max-width: 86%",
  "padding: 0 20px 0 12px",
  "padding: 20px 24px",
  "padding: 4px 24px 16px",
  "padding: 6px 6px 6px 14px",
  "resize: none",
  "right: 20px",
  "transition: width 380ms cubic-bezier(0.3, 0.7, 0.2, 1), border-color 380ms",
  "width: 120px",
  "width: 60%",
  "width: 80%",
  "width: 85%",
]);

/** The rebuild's own source: components, hooks, and the ported stylesheet. */
function sourceText(): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "__fixtures__") walk(full); continue; }
      if (/\.(tsx?|css)$/.test(e.name) && !e.name.includes(".test.")) files.push(full);
    }
  };
  walk(path.join(__dirname, "..", "library"));
  walk(path.join(__dirname, "..", "notes"));
  walk(path.join(__dirname, "../../lib/notes"));
  files.push(path.join(__dirname, "../../app/library-notes.css"));
  files.push(path.join(__dirname, "../../app/notes-editor.css"));
  return files.map(f => fs.readFileSync(f, "utf8")).join("\n");
}

// `SQUEEZE` is the design's 380ms easing on its token, named once so the toolbar's eleven
// transitions cannot drift apart; expand it back out before comparing.
const SOURCE = sourceText()
  .replace(/\s+/g, " ")
  .replace(/\$\{SQUEEZE\}/g, "var(--dur-slow) var(--ease)")
  .replace(/` \+ `/g, "");

const isColor = (v: string) => /^(#[0-9A-Fa-f]{3,8}|rgba?\([^)]*\))$/.test(v.trim());
const norm = (p: string, v: string) => `${p}: ${isColor(v) ? normalizeColor(v) : v}`;

/** A transition/animation list means the same thing in any order. */
const asSet = (v: string) => v.split(",").map(s => s.trim()).sort().join(" | ");

// Since the Tailwind migration most declarations are classes: a design
// declaration is carried when the source holds the exact classes the
// codemod makes of it (scripts/codemods/css-to-tailwind.mjs).
const SOURCE_TOKENS = new Set(SOURCE.split(/[\s"'`{}(),]+/).filter(Boolean));
function carriedAsClasses(p: string, v: string): boolean {
  const camel = p.startsWith("-webkit-") ? "Webkit" + p.slice(8).replace(/-([a-z])/g, (_, c) => c.toUpperCase()).replace(/^./, (c) => c.toUpperCase()) : p.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const ok = (classes: string[]) => classes.length > 0 && classes.every((c) => SOURCE_TOKENS.has(c) || SOURCE.includes(c));
  return ok(toClasses(camel, v)) || ok(toClasses(camel, v, { strict: true }));
}

/**
 * A declaration is carried as the handoff wrote it, or on its design token:
 * tokenSnap.ts is the table between the two, and nothing else counts.
 */
function carried(have: Set<string>, haveSets: Set<string>, p: string, v: string): boolean {
  const token = snap(p, v);
  return carriedAs(have, haveSets, p, v) || (token !== v && carriedAs(have, haveSets, p, token));
}

function carriedAs(have: Set<string>, haveSets: Set<string>, p: string, v: string): boolean {
  if (have.has(norm(p, v))) return true;
  if (carriedAsClasses(p, v)) return true;
  if (/^(transition|animation)$/.test(p) && haveSets.has(asSet(v))) return true;
  const camel = p.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const bare = v.replace(/px$/, "");
  for (const needle of [
    `${p}: ${v}`, `${p}:${v}`,
    `${camel}: "${v}"`, `${camel}: '${v}'`, `${camel}: \`${v}\``,
    `${camel}: ${bare},`, `${camel}: ${bare} `, `${camel}: ${bare}}`,
    `${p}="${v}"`, `${camel}="${v}"`,
    `${p}={${bare}}`, `${camel}={${bare}}`, `${p}={"${v}"}`, `${camel}={"${v}"}`,
    // A primitive's default (`MenuScrim({ zIndex = 30 })`), and a square one
    // sized by one prop (`<CheckBox size={22} />` sets width and height).
    `${camel} = ${bare},`, `${camel} = ${bare} `, `${camel} = ${bare}}`,
    ...(/^(width|height)$/.test(p) ? [`size={${bare}}`] : []),
  ]) if (SOURCE.includes(needle)) return true;
  // A value chosen by a ternary (`border: final ? "…" : "1px solid #445D22"`)
  // is never preceded by its property name. Multi-token values are specific
  // enough to look for on their own; single tokens like `0` are not.
  if (/\s/.test(v) && (SOURCE.includes(`"${v}"`) || SOURCE.includes(`'${v}'`))) return true;
  return false;
}

function dropped(design: string, root: HTMLElement, also: RegExp[] = []): string[] {
  const have = new Set<string>();
  const haveSets = new Set<string>();
  for (const [p, v] of renderedDeclarations(root)) {
    have.add(norm(p, v));
    if (/^(transition|animation)$/.test(p)) haveSets.add(asSet(v));
  }
  for (const m of SOURCE.matchAll(/(transition|animation): [`"']([^`"']*)[`"']/g)) {
    haveSets.add(asSet(m[2]));
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const [p, v] of declarations(design)) {
    if (v.includes("{{")) continue;
    const key = norm(p, v);
    if (seen.has(key)) continue;
    seen.add(key);
    if ([...EXPECTED_DEVIATIONS, ...also].some(re => re.test(key))) continue;
    if (!carried(have, haveSets, p, v)) out.push(key);
  }
  return out.sort();
}

const COURSE = {
  enrollment_id: "e1", course_id: "c1", course_code: "MATH210",
  course_name: "Linear Algebra", color: "#C06020",
} as EnrolledCourse;
const DOC = {
  id: "d1", user_id: "u1", course_id: "c1", file_name: "Determinants Lecture 7.pdf",
  category: "lecture_notes" as const, summary: "Cofactor expansion.",
  concept_notes: [{ name: "Determinants", description: "" }], page_count: 18,
  created_at: "2026-11-05T00:00:00Z", processed_at: "2026-11-05T00:00:00Z",
};
const NOTES_ROW = {
  document_id: "d1", user_id: "u1", title: "Determinants",
  content: "<h2>Overview</h2><p>What a determinant measures.</p>", final: false,
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z",
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getDocuments).mockResolvedValue({ documents: [DOC] } as never);
  vi.mocked(getCourses).mockResolvedValue({ courses: [COURSE] });
  vi.mocked(getDocumentNotes).mockResolvedValue(NOTES_ROW);
});

describe("every design declaration was ported", () => {
  it("the Library drops nothing", async () => {
    const view = render(
      <>
        <ToastProvider><Library /></ToastProvider>
        <LibrarySkeleton view="list" />
      </>,
    );
    await screen.findByTestId("library-doc-d1");
    expect(dropped(LIBRARY_DESIGN, view.container as HTMLElement, LIBRARY_ONLY_DEVIATIONS))
      .toEqual([]);
  });

  it("the Notes page drops nothing", async () => {
    const view = render(<ToastProvider><Notes documentId="d1" /></ToastProvider>);
    await screen.findByTestId("notes-editor");
    await waitFor(() =>
      expect(screen.getByTestId("notes-title").textContent).toBe("Determinants"));
    expect(dropped(NOTES_DESIGN, view.container as HTMLElement, NOTES_ONLY_DEVIATIONS)
      .filter(declared => !CLOV_PANEL.has(declared)))
      .toEqual([]);
  });
});
