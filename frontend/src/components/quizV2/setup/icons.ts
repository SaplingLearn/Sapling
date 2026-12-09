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
 *
 * The 26 question-type paths themselves are `../typeIcons.ts`'s
 * `TYPE_ICONS` — they were a verbatim second copy of the same map, and are
 * re-exported here so every existing import of `./icons` keeps working.
 */

export { TYPE_ICONS } from "../typeIcons";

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
