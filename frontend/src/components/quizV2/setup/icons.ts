/**
 * The handoff's glyphs, as path data (Phase 3 step 11; §10.2).
 *
 * One stroked 24×24 path per question type, preset and length, lifted from
 * `Quiz Setup.dc.html` / `Quiz Launcher 7.dc.html`. They live here rather
 * than in the components because they are the design's, not the code's: the
 * picker, the Builder's shelves and the rail all draw the same twenty-six,
 * and three copies would drift the first time one was redrawn.
 *
 * Keyed by the CATALOG's keys, so an icon and a type cannot disagree about
 * which is which. A key with no icon renders no glyph rather than a wrong
 * one — a type added to the catalog should appear in the picker the day it
 * ships, with or without art.
 */

export const TYPE_ICONS: Record<string, string> = {
  mc: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  tf: "M3 12.5l3 3 5-6.5M12 4v16M15 9l6 6M21 9l-6 6",
  fill: "M3 12h3M18 12h3M8.5 8.5h7v7h-7zM3 19h18",
  short: "M4 7h16M4 12h10M4 17h6",
  explain: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z",
  connect: "M5 5h3v3H5zM16 16h3v3h-3zM8 8l8 8",
  compare: "M3 4h18v16H3zM12 4v16M3 10h18",
  flaw: "M12 3l10 18H2zM12 10v5M12 18h.01",
  dialogue: "M4 5h12v9H8l-4 3zM20 9v9l-3-2h-6",
  label: "M3 5h12v12H3zM15 9h4M19 9v8M15 17h4",
  sequence: "M4 6h4M4 12h8M4 18h12M18 4v16M15 17l3 3 3-3",
  sketch: "M3 17c3-6 6 2 9-4s6-2 9-6M3 21h18",
  sort: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  highlight: "M4 20h16M7 16l9-9 3 3-9 9H7z",
  position: "M3 12h18M7 8v8M14 6v12",
  calc: "M5 3h14v18H5zM8 7h8M8 12h2M12 12h2M8 16h2M12 16h2",
  manip: "M4 8h16M4 16h16M9 5v6M15 13v6",
  predict: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  build: "M3 14h8v6H3zM13 14h8v6h-8zM8 4h8v6H8z",
  data: "M4 20V10M10 20V4M16 20v-7M2 20h20",
  scenario:
    "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
  why: "M4 7h9M4 12h6M4 17h6M14 15l2.5 2.5L21 13",
  case: "M4 4h10l6 6v10H4zM14 4v6h6M8 14h8M8 18h5",
  passage: "M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2zM22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z",
  design: "M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9",
  steps: "M4 4h4v4H4zM11 6h9M4 10h4v4H4zM11 12h9M4 16h4v4H4zM11 18h6",
};

/** The spark, drawn FILLED — the handoff's one solid glyph, and the mark it
 *  uses wherever something was chosen for this student rather than by them. */
export const SPARK =
  "M12 2l1.8 5.6L19.5 9.5l-5.7 1.9L12 17l-1.8-5.6L4.5 9.5l5.7-1.9z";

export const PRESET_ICONS: Record<string, string> = {
  ai_next_exam: SPARK,
  exam_style: "M9 3h6v3H9zM7 4.5H5V21h14V4.5h-2M9 14l2 2 4-4",
  learn: "M12 21V11M12 11C12 6.5 8.5 4 4 4c0 4.5 3.5 7 8 7zM12 11c0-3.5 3-6 7-6 0 3.5-3 6-7 6z",
  concept: "M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z",
  calc: "M5 3h14v18H5zM8 7h8M8 12h2M12 12h2M8 16h2M12 16h2",
  recall: "M13 2L4.5 13.5H11L10 22l8.5-11.5H12z",
  custom: "M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4",
};

export const LENGTH_ICONS: Record<string, string> = {
  quick: "M13 2L4.5 13.5H11L10 22l8.5-11.5H12z",
  standard: "M3 17a9 9 0 0 1 18 0M12 17V9M12 17h.01",
  deep: "M12 3l9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5",
};

/** `ai_next_exam` is the one preset the app chose for the student, and the
 *  handoff gives it its own colour everywhere it appears. */
export const EXAM_PRESET = "ai_next_exam";
