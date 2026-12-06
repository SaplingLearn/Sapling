/**
 * One icon per question type (§4), lifted from the design handoff.
 *
 * The paths are the reference's own — `Quiz Setup.dc.html`'s `QT` map, which
 * is where the 26 tiles on the Setup and preview screens get their glyphs.
 * They were never brought across, so every screen that should show a grid of
 * labelled tiles showed a column of bare numbers instead.
 *
 * Stroke paths on a 24x24 box, drawn the same way `components/Icon` draws
 * the app's own set: no fill, round caps, `currentColor`.
 */

/** Type key -> its 24x24 stroke path. Keys are the catalog's (§4). */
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
  scenario: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
  why: "M4 7h9M4 12h6M4 17h6M14 15l2.5 2.5L21 13",
  case: "M4 4h10l6 6v10H4zM14 4v6h6M8 14h8M8 18h5",
  passage: "M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2zM22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z",
  design: "M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9",
  steps: "M4 4h4v4H4zM11 6h9M4 10h4v4H4zM11 12h9M4 16h4v4H4zM11 18h6",
};

/** The glyph for a type, or the generic one. A type the catalog gains before
 *  this map does gets a document icon rather than a hole in the grid. */
export function typeIconPath(key: string): string {
  return TYPE_ICONS[key] ?? "M6 2h8l4 4v16H6zM14 2v4h4";
}


/**
 * The three glyphs on a preview's meta line — length, question count, time.
 *
 * Also the reference's own (read off the rendered frame), so the stopwatch
 * beside "42 min recommended" is the stopwatch the design draws and not the
 * nearest thing in the app's set.
 */
export const META_ICONS = {
  /** Stacked layers: the quiz's length (Quick / Standard / Deep). */
  length: "M12 3l9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5",
  /** A list: how many questions. The same glyph `mc` uses, deliberately. */
  count: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  /** A stopwatch with its crown: the recommended time. */
  time: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M10 2h4",
} as const;
