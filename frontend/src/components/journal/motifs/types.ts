/**
 * What every journal motif drawing receives. The colours themselves live in
 * ArticleArt.tsx and arrive here as `p`, so the hex values stay in one file.
 */

/** The mastery-tier palette, shared with the landing acts. */
export interface Palette {
  green: string;
  deep: string;
  mid: string;
  amber: string;
  coral: string;
  ink: string;
  muted: string;
  paper: string;
  /** Near-black, for hairlines (at low opacity) and text on green. */
  night: string;
  /** Unexplored: a concept nobody has touched yet. */
  grey: string;
}

export interface MotifProps {
  /** Label scale in viewBox units: 1 at card size, 0.52 for the hero. */
  ls: number;
  p: Palette;
  /** Prefix for the frame's shared <defs>: `${u}-shadow`, `${u}-lift`, `${u}-gloss`. */
  u: string;
}

export interface MotifEntry {
  /** The plate label, drawn as a fixed-size span outside the SVG. */
  label: string;
  Draw: (props: MotifProps) => React.JSX.Element;
}
