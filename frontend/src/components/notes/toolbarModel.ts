/**
 * What the floating toolbar holds, and how it shrinks when Ask Clov opens.
 *
 * The design gives the toolbar two sizes rather than a scroll or a wrap: with
 * Clov open every control narrows, the style dropdown switches to short
 * labels, and alignment collapses from three buttons into one dropdown. Those
 * sizes are a table here so the component can stay layout.
 */
import type React from "react";

import { highlightColor } from "@/lib/notes/tokens";

/** The icon paths the toolbar uses, from the design. */
export const PATHS = {
  undo: "M6 4L3 7l3 3M3 7h7.5a4 4 0 0 1 0 8H8",
  redo: "M12 4l3 3-3 3M15 7H7.5a4 4 0 0 0 0 8H10",
  ul: "M7 5h8M7 9h8M7 13h8M3.5 5h.01M3.5 9h.01M3.5 13h.01",
  ol: "M8 5h7M8 9h7M8 13h7M3 4l1-.5V7M3 10.5c.3-.6 1.7-.6 1.8.2.1.6-1.8 1.5-1.8 2.3h2",
  quote: "M4 6h3v3H5.5c0 1.5.5 2.5 1.5 3M11 6h3v3h-1.5c0 1.5.5 2.5 1.5 3",
  mark: "M10.5 3.5l4 4-6.5 6.5H4v-4zM3 16h12",
  code: "M6.5 5L2.5 9l4 4M11.5 5l4 4-4 4",
  link: "M7.5 10.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1"
    + "M10.5 7.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1",
  checklist: "M2.5 5l1.5 1.5L6.5 4M2.5 12l1.5 1.5L6.5 11M9 5.5h6.5M9 12.5h6.5",
  alignLeft: "M3 4.5h12M3 8h8M3 11.5h12M3 15h8",
  alignCenter: "M3 4.5h12M5 8h8M3 11.5h12M5 15h8",
  alignRight: "M3 4.5h12M7 8h8M3 11.5h12M7 15h8",
} as const;

/** The three alignments, in the order the design lists them. */
export const ALIGNMENTS: { tip: string; cmd: string; path: string }[] = [
  { tip: "Align left", cmd: "justifyLeft", path: PATHS.alignLeft },
  { tip: "Align center", cmd: "justifyCenter", path: PATHS.alignCenter },
  { tip: "Align right", cmd: "justifyRight", path: PATHS.alignRight },
];

/** The text styles the "Normal text" dropdown offers. */
export interface TextStyle {
  label: string;
  /** What `formatBlock` is given. */
  block: string;
  /** The tag `queryCommandValue("formatBlock")` reports. */
  tag: string;
  font: string;
  size: string;
  weight: number;
}

export const TEXT_STYLES: TextStyle[] = [
  { label: "Normal text", block: "<p>", tag: "p", font: "inherit", size: "15px", weight: 400 },
  {
    label: "Heading 1", block: "<h1>", tag: "h1",
    font: "var(--font-serif)", size: "22px", weight: 600,
  },
  {
    label: "Heading 2", block: "<h2>", tag: "h2",
    font: "var(--font-serif)", size: "19px", weight: 600,
  },
  { label: "Heading 3", block: "<h3>", tag: "h3", font: "inherit", size: "16px", weight: 700 },
  {
    label: "Quote", block: "<blockquote>", tag: "blockquote",
    font: "var(--font-serif)", size: "15px", weight: 400,
  },
];

/** The short label a style takes while Clov is open. */
const SHORT: Record<string, string> = {
  "Normal text": "Normal",
  "Heading 1": "H1",
  "Heading 2": "H2",
  "Heading 3": "H3",
};

export function styleLabel(style: TextStyle, clovOpen: boolean): string {
  return clovOpen ? SHORT[style.label] ?? style.label : style.label;
}

/**
 * Every size the toolbar and its header change between. `wide` is Clov closed.
 *
 * They are transitioned, not swapped: the design moves each one over
 * `--dur-slow` on
 * the same curve as the panel, so the toolbar appears to be squeezed by it.
 */
export interface ToolbarMetrics {
  button: string;
  padX: string;
  separator: string;
  outerPad: string;
  /**
   * The style control's floor, not its width: the control sizes to its own
   * label (see NotesToolbar), and this is what stops it from being narrower
   * than its longest label at this metric tier ("Normal text" wide, "Normal"
   * narrow — Quote never shortens and is never the longest either way). A
   * shorter label still leaves the control itself free to grow no further
   * than it needs, which is the whole point: nothing sits between the label
   * and the chevron but the fixed gap.
   */
  styleMinWidth: string;
  insertPadLeft: string;
  insertPadRight: string;
  top: string;
  navMax: string;
  /** The header's right edge: the panel's width, so it never slides under it. */
  headerRight: string;
  /** Share and Download lose their labels when there is no room. */
  headerButtonPad: string;
}

/**
 * Two sizes, and only two: Clov's panel closed, and Clov's panel open.
 *
 * There used to be four (`wide → narrow → mini → stacked`), chosen by
 * measuring the header against a table of hardcoded bar widths. The sizes
 * below the first two existed to rescue a row that a measurement had decided
 * was too tight, and the last of them gave the bar its own absolutely
 * positioned row — which landed on the document title (owner, 2026-12-13).
 *
 * Nothing measures anything now. The row holds together because the layout
 * says so: the breadcrumb truncates, the bar hands its lower-priority tools
 * cluster of actions. The bar itself is no longer in this row at all — it
 * has the editor column's own row below the header. See NotesToolbar.
 */
/**
 * Below this window width the bar wears its narrow metrics even with Clov
 * closed: at 1024 the column is ~855px and the wide bar measures ~1040.
 *
 * A window width, read through `matchMedia` — not a measurement of the row.
 * The window cannot be changed by what the toolbar decides, so there is no
 * feedback loop, and unlike the tiers this replaced it only ever changes how
 * big the controls are. The bar carries all eighteen either way.
 */
export const NARROW_W = 1500;

export const METRICS: Record<"wide" | "narrow", ToolbarMetrics> = {
  wide: {
    button: "36px", padX: "8px", separator: "6px", outerPad: "6px 8px",
    styleMinWidth: "126px", insertPadLeft: "10px", insertPadRight: "14px",
    top: "12px", navMax: "300px", headerRight: "0px", headerButtonPad: "14px",
  },
  /**
   * Clov open. Every number here is the wide one taken in far enough that
   * the whole bar — all eighteen controls, nothing hidden — still fits the
   * column beside the panel at 1280, the narrowest common laptop: ~680px of
   * column against a bar that measures ~676. The style control keeps its
   * (shortened) name, which is the one value you cannot read off the bar.
   */
  narrow: {
    button: "30px", padX: "5px", separator: "3px", outerPad: "4px 5px",
    styleMinWidth: "100px", insertPadLeft: "7px", insertPadRight: "7px",
    top: "12px", navMax: "260px", headerRight: "440px", headerButtonPad: "0px",
  },
};

/**
 * The tools that step aside into the overflow menu when Clov's panel is open.
 *
 * Priority order, not a size calculation: what stays is what a person reaches
 * for without thinking — undo/redo, the style dropdown, the four inline
 * marks, the equation button and Insert. Highlight, code, link, the three
 * list kinds and alignment are all one click further away, and every one of
 * them keeps its tooltip and its keyboard shortcut.
 */
/**
 * The bar carries every tool, at every width, whether Clov's panel is open
 * or not (owner, 2026-12-20).
 *
 * It used to shed tools into an overflow menu through three tiers keyed off
 * the window width, because it lived in the header row and had to fit the
 * corridor between the breadcrumb and the actions — about 250px at 1280 with
 * Clov open, against a bar that wants ~500. No tier made that comfortable:
 * the bar either lost its tools or scrolled.
 *
 * The corridor was the problem, not the bar. On its own row above the
 * document the bar has the whole editor column: ~520px at the narrowest case
 * the app supports (1024 with Clov's 440px panel open), which the full bar
 * fits inside. Nothing is hidden and nothing is measured.
 */

/** The design's shared transition for everything the panel squeezes. */
export const SQUEEZE = "var(--dur-slow) var(--ease)";

/** Which formatting commands are on right now. */
export interface Formats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeThrough: boolean;
  insertUnorderedList: boolean;
  insertOrderedList: boolean;
  justifyLeft: boolean;
  justifyCenter: boolean;
  justifyRight: boolean;
  /** The block tag the caret is in, lowercased. */
  block: string;
}

export const NO_FORMATS: Formats = {
  bold: false, italic: false, underline: false, strikeThrough: false,
  insertUnorderedList: false, insertOrderedList: false,
  justifyLeft: false, justifyCenter: false, justifyRight: false, block: "",
};

/** Read the current formatting off the selection. */
export function readFormats(): Formats {
  const q = (c: string) => {
    try { return document.queryCommandState(c); } catch { return false; }
  };
  let block = "";
  try { block = String(document.queryCommandValue("formatBlock") || "").toLowerCase(); } catch {
    block = "";
  }
  return {
    bold: q("bold"),
    italic: q("italic"),
    underline: q("underline"),
    strikeThrough: q("strikeThrough"),
    insertUnorderedList: q("insertUnorderedList"),
    insertOrderedList: q("insertOrderedList"),
    justifyLeft: q("justifyLeft"),
    justifyCenter: q("justifyCenter"),
    justifyRight: q("justifyRight"),
    block,
  };
}

/** One toolbar control. */
export interface Tool {
  key: string;
  tip: string;
  /** A glyph-only button has no path; a path-only button has no label. */
  label?: string;
  path?: string;
  on?: boolean;
  font?: string;
  weight?: number;
  style?: React.CSSProperties["fontStyle"];
  decoration?: string;
  run: () => void;
}

export type ToolOrSeparator = Tool | { separator: true };

export const isSeparator = (t: ToolOrSeparator): t is { separator: true } =>
  "separator" in t;

export interface ToolsInput {
  formats: Formats;
  /** Runs a `document.execCommand`, restoring the selection first. */
  exec: (cmd: string, value?: string) => void;
  insertHTML: (html: string) => void;
  insertCode: () => void;
  insertLink: () => void;
}

/** Undo and redo, which sit before the style dropdown. */
export function leadingTools({ exec }: Pick<ToolsInput, "exec">): Tool[] {
  return [
    { key: "undo", tip: "Undo (Ctrl+Z)", path: PATHS.undo, run: () => exec("undo") },
    { key: "redo", tip: "Redo (Ctrl+Y)", path: PATHS.redo, run: () => exec("redo") },
  ];
}

/** Everything after the style dropdown, up to the equation button. */
export function mainTools(input: ToolsInput): ToolOrSeparator[] {
  const { formats: f, exec, insertHTML, insertCode, insertLink } = input;
  const tools: ToolOrSeparator[] = [
    {
      key: "bold", tip: "Bold (Ctrl+B)", label: "B", on: f.bold, weight: 700,
      run: () => exec("bold"),
    },
    {
      key: "italic", tip: "Italic (Ctrl+I)", label: "I", on: f.italic,
      style: "italic", font: "var(--font-serif)", weight: 400,
      run: () => exec("italic"),
    },
    {
      key: "underline", tip: "Underline (Ctrl+U)", label: "U", on: f.underline,
      decoration: "underline", weight: 400, run: () => exec("underline"),
    },
    {
      key: "strike", tip: "Strikethrough", label: "S", on: f.strikeThrough,
      decoration: "line-through", weight: 400, run: () => exec("strikeThrough"),
    },
    {
      key: "highlight", tip: "Highlight", path: PATHS.mark,
      run: () => exec("hiliteColor", highlightColor()),
    },
    { key: "code", tip: "Inline code", path: PATHS.code, run: insertCode },
    { key: "link", tip: "Link (Ctrl+K)", path: PATHS.link, run: insertLink },
    { separator: true },
    {
      key: "ul", tip: "Bulleted list", path: PATHS.ul, on: f.insertUnorderedList,
      run: () => exec("insertUnorderedList"),
    },
    {
      key: "ol", tip: "Numbered list", path: PATHS.ol, on: f.insertOrderedList,
      run: () => exec("insertOrderedList"),
    },
    {
      key: "checklist", tip: "Checklist", path: PATHS.checklist,
      run: () => insertHTML("@checklist"),
    },
    { separator: true },
  ];

  // The three alignments are buttons on the bar at every width — the row has
  // the room for them now that it is the editor column's own, so there is no
  // longer a dropdown standing in for them when Clov is open.
  ALIGNMENTS.forEach(a => tools.push({
    key: a.cmd,
    tip: a.tip,
    path: a.path,
    on: f[a.cmd as "justifyLeft" | "justifyCenter" | "justifyRight"],
    run: () => exec(a.cmd),
  }));
  return tools;
}

/**
 * The extra right inset that keeps the bar's two ends reading as balanced.
 *
 * The leading control (undo) is a transparent icon button: its first ink
 * sits one `padX` grid step in from the bar's edge, PLUS half of the empty
 * button box its 18x18 icon (fixed in the JSX) doesn't fill, i.e.
 * `(button - 18) / 2`. The trailing control (Insert) is a FILLED pill: its
 * own background paints flush to its own box edge, so with no correction it
 * sits roughly half as far from the bar's right edge as undo does from the
 * left, even though `outerPad` is perfectly symmetric.
 *
 * This is optical alignment against that icon gutter, not a measurement bug.
 * Don't "fix" it back to a plain symmetric `outerPad` later (owner
 * screenshot of the bar's two ends, 2026-12-22).
 */
export function opticalRightInset(m: ToolbarMetrics): number {
  return (parseFloat(m.button) - 18) / 2;
}

/** Which alignment is currently on. */
export function currentAlignment(f: Formats) {
  return ALIGNMENTS.find(a => f[a.cmd as "justifyLeft" | "justifyCenter" | "justifyRight"])
    ?? ALIGNMENTS[0];
}

/** Which text style the caret is in. */
export function currentStyle(f: Formats): TextStyle {
  return TEXT_STYLES.find(s => s.tag === f.block) ?? TEXT_STYLES[0];
}
