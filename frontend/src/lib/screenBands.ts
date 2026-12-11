/**
 * The screen-size bands, as numbers (docs/design/quiz-v2-takeover.md §7).
 *
 * CSS is the source of truth: `styles/tokens.css` sets `--band-x` /
 * `--band-y` from the viewport and derives the six layout tokens from them
 * (`--page-pad-x` … `--stack-gap`). In a component, write the utility
 * (`px-page-x`, `gap-stack`) and nothing here.
 *
 * This mirror exists for the two places that have to PREDICT what the CSS
 * will resolve to: the unit test that pins the stylesheet's band math, and
 * the Playwright sweep that renders a screen at every supported size and
 * checks the space it finds against the band it should be in.
 * `screenBands.test.ts` parses tokens.css and fails when the two drift.
 */

/** Every desktop size the app supports, the design's own (1440×900) included. */
export const SUPPORTED_VIEWPORTS = [
  [1280, 720],
  [1280, 800],
  [1366, 768],
  [1440, 900],
  [1512, 982],
  [1536, 864],
  [1600, 900],
  [1680, 1050],
  [1920, 1080],
  [1920, 1200],
  [2560, 1440],
] as const;

/** The size every design page was drawn at. */
export const DESIGN_VIEWPORT = [1440, 900] as const;

/** The three sizes a slice report always shows. */
export const REPORT_VIEWPORTS = [
  [1366, 768],
  [1536, 864],
  [1920, 1080],
] as const;

export interface Band {
  readonly name: string;
  /** The band starts at this many px (inclusive). */
  readonly from: number;
  readonly scale: number;
}

/** By viewport width. Horizontal space scales by these. */
export const WIDTH_BANDS: readonly Band[] = [
  { name: "compact", from: 0, scale: 0.75 },
  { name: "base", from: 1366, scale: 1 },
  { name: "wide", from: 1600, scale: 1.15 },
  { name: "xwide", from: 1920, scale: 1.3 },
];

/** By viewport height. Vertical space scales by these. */
export const HEIGHT_BANDS: readonly Band[] = [
  { name: "short", from: 0, scale: 0.75 },
  { name: "normal", from: 800, scale: 1 },
  { name: "tall", from: 1000, scale: 1.2 },
];

function bandFor(bands: readonly Band[], px: number): Band {
  let hit = bands[0];
  for (const band of bands) if (px >= band.from) hit = band;
  return hit;
}

export const widthBand = (width: number): Band => bandFor(WIDTH_BANDS, width);
export const heightBand = (height: number): Band => bandFor(HEIGHT_BANDS, height);

/** The six layout tokens, and the axis each one scales on. */
export const BAND_TOKENS = {
  pagePadX: { css: "--page-pad-x", axis: "x" },
  pagePadY: { css: "--page-pad-y", axis: "y" },
  sectionGap: { css: "--section-gap", axis: "y" },
  columnGap: { css: "--column-gap", axis: "x" },
  gridGap: { css: "--grid-gap", axis: "x" },
  stackGap: { css: "--stack-gap", axis: "y" },
} as const;

export type BandToken = keyof typeof BAND_TOKENS;
export type BandSpace = Record<BandToken, number>;

/**
 * What each surface's space measures in the base band, in px.
 * `page` is `:root`; the others are `[data-bands="<name>"]`.
 */
export const BAND_BASES = {
  page: { pagePadX: 32, pagePadY: 28, sectionGap: 26, columnGap: 24, gridGap: 12, stackGap: 12 },
  session: { pagePadX: 40, pagePadY: 28, sectionGap: 36, columnGap: 24, gridGap: 12, stackGap: 18 },
} as const satisfies Record<string, BandSpace>;

export type BandSurface = keyof typeof BAND_BASES;

/** A base value in a band: whole pixels, halves up, as CSS `round()` does. */
export const bandPx = (base: number, scale: number): number => Math.round(base * scale);

/** The six tokens' px values for a surface at a viewport. */
export function bandSpace(surface: BandSurface, width: number, height: number): BandSpace {
  const x = widthBand(width).scale;
  const y = heightBand(height).scale;
  const base: BandSpace = BAND_BASES[surface];
  const out = {} as BandSpace;
  for (const key of Object.keys(BAND_TOKENS) as BandToken[]) {
    out[key] = bandPx(base[key], BAND_TOKENS[key].axis === "x" ? x : y);
  }
  return out;
}
