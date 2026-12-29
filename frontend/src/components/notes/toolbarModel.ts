/**
 * What the Notes page's top bar holds, and its two sizes.
 *
 * The bar is the page's one row: the back arrow, every formatting tool, and
 * what can be done with the document (owner, 2026-12-28). When the column is
 * short of room each control narrows; none is hidden.
 */
import type React from "react";

import { currentChecklistItem } from "@/lib/notes/checklistKeys";
import { highlightColor } from "@/lib/notes/tokens";

/** The icon paths the toolbar uses, from the design. */
export const PATHS = {
  undo: "M6 4L3 7l3 3M3 7h7.5a4 4 0 0 1 0 8H8",
  redo: "M12 4l3 3-3 3M15 7H7.5a4 4 0 0 0 0 8H10",
  ul: "M7 5h8M7 9h8M7 13h8M3.5 5h.01M3.5 9h.01M3.5 13h.01",
  ol: "M8 5h7M8 9h7M8 13h7M3 4l1-.5V7M3 10.5c.3-.6 1.7-.6 1.8.2.1.6-1.8 1.5-1.8 2.3h2",
  quote: "M4 6h3v3H5.5c0 1.5.5 2.5 1.5 3M11 6h3v3h-1.5c0 1.5.5 2.5 1.5 3",
  mark: "M10.5 3.5l4 4-6.5 6.5H4v-4zM3 16h12",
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

/** Every size the bar changes between, over `--dur-slow` on the panel's own curve. */
export interface ToolbarMetrics {
  button: string;
  padX: string;
  separator: string;
  /**
   * The style control's floor, not its width: it sizes to its own label, and
   * this stops the bar shifting as the caret moves between styles.
   */
  styleMinWidth: string;
  insertPad: string;
}

/** The width Ask Clov takes from the column when it is open. */
export const CLOV_WIDTH = 440;

/**
 * Below this much window, less Clov's panel, the bar wears its narrow sizes.
 * The wide row, with the arrow and the actions, needs about 1110px of column,
 * and the app's menu takes 72px of the window.
 *
 * It is read from the window through `matchMedia`, never measured off the
 * row: the bar cannot change the window, so there is no feedback loop.
 */
export const NARROW_W = 1200;

/**
 * `narrow` is sized for 1280, the narrowest common laptop, with Clov open:
 * 768px for the whole row beside the app's menu, on one line. In less than that the tools wrap onto
 * a second line and the row grows, so they never leave the bar or cover the
 * title.
 */
export const METRICS: Record<"wide" | "narrow", ToolbarMetrics> = {
  wide: {
    button: "34px", padX: "7px", separator: "6px", styleMinWidth: "126px", insertPad: "12px",
  },
  narrow: {
    button: "26px", padX: "4px", separator: "2px", styleMinWidth: "78px", insertPad: "6px",
  },
};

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
  checklist: boolean;
  justifyLeft: boolean;
  justifyCenter: boolean;
  justifyRight: boolean;
  /** The block tag the caret is in, lowercased. */
  block: string;
}

export const NO_FORMATS: Formats = {
  bold: false, italic: false, underline: false, strikeThrough: false,
  insertUnorderedList: false, insertOrderedList: false, checklist: false,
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
  // To the browser a checklist is one more bulleted list.
  const checklist = !!currentChecklistItem();
  return {
    bold: q("bold"),
    italic: q("italic"),
    underline: q("underline"),
    strikeThrough: q("strikeThrough"),
    insertUnorderedList: !checklist && q("insertUnorderedList"),
    insertOrderedList: q("insertOrderedList"),
    checklist,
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
  /** Runs a `document.execCommand`, or `checklist`, which is Sapling's own. */
  exec: (cmd: string, value?: string) => void;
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
  const { formats: f, exec, insertLink } = input;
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
      key: "checklist", tip: "Checklist", path: PATHS.checklist, on: f.checklist,
      run: () => exec("checklist"),
    },
    { separator: true },
  ];

  // Three buttons at every width, not a dropdown (owner, 2026-12-20).
  ALIGNMENTS.forEach(a => tools.push({
    key: a.cmd,
    tip: a.tip,
    path: a.path,
    on: f[a.cmd as "justifyLeft" | "justifyCenter" | "justifyRight"],
    run: () => exec(a.cmd),
  }));
  return tools;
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
