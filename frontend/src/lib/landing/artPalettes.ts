/**
 * The colours of each journal art style (components/journal/styles.ts holds
 * the rest of each style: strokes, radii, shadows, type). They live here, in
 * the public pages' own token scope, so the drawings never write a colour.
 *
 * `text` is the label colour for a palette role where the role's own colour
 * is not AA (4.5:1) on the card surface and on a 15% tint of itself: amber,
 * coral and the leaf green are fine as fills and marks but too light as small
 * type on paper. A role with no entry is drawn as itself. `paper` doubles as
 * the colour of type on a solid accent (a filled pill, the used hint rung).
 */

export type ArtRole = 'green' | 'deep' | 'mid' | 'amber' | 'coral' | 'ink' | 'muted' | 'paper' | 'night' | 'grey';

export interface ArtColors {
  palette: Record<ArtRole, string>;
  text: Partial<Record<ArtRole, string>>;
  /** Background gradient, centre to edge, and the texture drawn over it. */
  background: { stops: readonly [string, string, string]; texture: string };
  /** The plate label in the top-left corner. */
  plate: string;
  card: { fill: string; border: string };
  shadow: string;
}

/** Today's look: tier colours on warm paper, a dot grid, soft shadows. */
const paper: ArtColors = {
  palette: {
    green: '#68951F',
    deep: '#445D22',
    mid: '#7B9E51',
    amber: '#C89B5E',
    coral: '#E27A63',
    ink: '#535B4A',
    muted: '#697062',
    paper: '#FDFCF9',
    night: '#0F1508',
    grey: '#9A9A9A',
  },
  text: { green: '#44690F', amber: '#7A5520', coral: '#9C402B', muted: '#5F675A', grey: '#63675F' },
  background: { stops: ['#EDF0E9', '#E6EBE1', '#DEE4D8'], texture: '#445D22' },
  plate: '#445D22',
  card: { fill: '#FDFCF9', border: '#0F1508' },
  shadow: '#445D22',
};

/** Forest-green ink on cream: near-monochrome, one rust for what went wrong. */
const ink: ArtColors = {
  palette: {
    green: '#2F5A1A',
    deep: '#1F3A12',
    mid: '#5C7A3A',
    amber: '#8A7333',
    coral: '#9A4A2E',
    ink: '#2C3A22',
    muted: '#55604A',
    paper: '#FBF7EC',
    night: '#1F3A12',
    grey: '#8A8B80',
  },
  text: { amber: '#6E5A1E', coral: '#8E3B22', grey: '#5E6258' },
  background: { stops: ['#F8F3E5', '#F3EDDB', '#EBE4CF'], texture: '#5C4A22' },
  plate: '#1F3A12',
  card: { fill: '#FBF7EC', border: '#1F3A12' },
  shadow: '#1F3A12',
};

/** The forest at night: light line work on deep green, the tiers lit up. */
const night: ArtColors = {
  palette: {
    green: '#A6D46B',
    deep: '#E3ECD4',
    mid: '#7FA857',
    amber: '#E8BE7E',
    coral: '#F39A84',
    ink: '#CBD5BE',
    muted: '#A7B29A',
    paper: '#1C2615',
    night: '#EEF3E4',
    grey: '#8D9384',
  },
  text: { grey: '#A3A89C' },
  background: { stops: ['#1B2512', '#141C0E', '#0D1309'], texture: '#E3ECD4' },
  plate: '#CBD8B6',
  card: { fill: '#1C2615', border: '#EEF3E4' },
  shadow: '#030502',
};

export const ART_COLORS = { paper, ink, night } as const;
