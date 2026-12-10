/**
 * The journal art styles. A style is everything that makes the look of a
 * drawing, and nothing about what it shows: colours, the background and its
 * texture, stroke weight, caps and joins, corner radii, shadows, the card
 * surface, and the labels' face and weight. The motifs draw with the style's
 * `Look` (the `p` prop, plus the same thing in context for the shared
 * pieces), so a swap restyles every drawing at once.
 *
 * Which style a drawing wears: the article's own `art.style` when this build
 * has that style, otherwise DEFAULT_ART_STYLE. Change that constant to
 * restyle the whole site; set `style` on one article's art to restyle that
 * article alone.
 */

import { createContext, useContext } from 'react';

import { ART_COLORS, type ArtColors, type ArtRole } from '@/lib/landing/artPalettes';

import type { Palette } from './motifs/types';

export interface ArtStyle {
  colors: ArtColors;
  background: {
    texture: 'dots' | 'grain' | 'none';
    /** Opacity of the texture over the gradient. */
    textureOpacity: number;
  };
  stroke: {
    /** Multiplies every stroke width. */
    scale: number;
    /** Multiplies every stroke opacity (capped at 1). */
    opacity: number;
    cap: 'round' | 'butt' | 'square';
    join: 'round' | 'miter' | 'bevel';
  };
  /** Multiplies every corner radius (pills stay pills). */
  radius: number;
  /** Multiplies tint fills (opacity under 0.5); solid fills, which carry type, are left alone. */
  tint: number;
  shadow: { on: boolean; opacity: number };
  card: { borderOpacity: number; borderWidth: number };
  label: {
    font: 'sans' | 'serif' | 'hand';
    /** Multiplies every in-drawing label size (a face with a small x-height needs more). */
    scale: number;
    /** Added to every label weight. */
    weight: number;
  };
  /** Hand-drawn wobble, in viewBox units of displacement; 0 = none. */
  sketch: number;
}

export const ART_STYLES = {
  /** The original look: tier colours on paper, a dot grid, soft shadows. */
  paper: {
    colors: ART_COLORS.paper,
    background: { texture: 'dots', textureOpacity: 0.17 },
    stroke: { scale: 1, opacity: 1, cap: 'round', join: 'round' },
    radius: 1,
    tint: 1,
    shadow: { on: true, opacity: 1 },
    card: { borderOpacity: 0.1, borderWidth: 0.6 },
    label: { font: 'sans', scale: 1, weight: 0 },
    sketch: 0,
  },
  /** Pen on cream: forest-green line work, light washes, no shadows, a hand to it. */
  ink: {
    colors: ART_COLORS.ink,
    background: { texture: 'grain', textureOpacity: 0.08 },
    stroke: { scale: 1.45, opacity: 1.9, cap: 'round', join: 'round' },
    radius: 0.8,
    tint: 0.55,
    shadow: { on: false, opacity: 0 },
    card: { borderOpacity: 0.8, borderWidth: 0.75 },
    label: { font: 'hand', scale: 1.2, weight: 0 },
    sketch: 0.45,
  },
  /** Night: light strokes on deep forest, the tiers lit up. */
  night: {
    colors: ART_COLORS.night,
    background: { texture: 'dots', textureOpacity: 0.1 },
    stroke: { scale: 1, opacity: 1.3, cap: 'round', join: 'round' },
    radius: 1,
    tint: 1.4,
    shadow: { on: true, opacity: 2.6 },
    card: { borderOpacity: 0.13, borderWidth: 0.6 },
    label: { font: 'sans', scale: 1, weight: 0 },
    sketch: 0,
  },
} as const satisfies Record<string, ArtStyle>;

export type ArtStyleName = keyof typeof ART_STYLES;

/** The site-wide style: every drawing wears it unless its article names another. */
export const DEFAULT_ART_STYLE: ArtStyleName = 'paper';

/** The named style, or the default for a name this build does not have. */
export function artStyleFor(name: string | undefined): ArtStyle {
  return name !== undefined && Object.hasOwn(ART_STYLES, name) ? ART_STYLES[name as ArtStyleName] : ART_STYLES[DEFAULT_ART_STYLE];
}

const FONT_CLASS = {
  sans: 'font-sans',
  serif: 'font-serif',
  hand: 'font-[family-name:var(--font-caveat)]',
} as const;

/** What a drawing draws with: the palette, and the style's rules as functions of the drawing's own numbers. */
export interface Look extends Palette {
  style: ArtStyle;
  /** A stroke width. */
  sw: (n: number) => number;
  /** A corner radius. */
  r: (n: number) => number;
  /** A fill opacity. */
  fo: (n: number) => number;
  /** A stroke opacity. */
  so: (n: number) => number;
  cap: ArtStyle['stroke']['cap'];
  join: ArtStyle['stroke']['join'];
  /** The label colour for a fill colour: its AA text tone when it has one. */
  text: (fill: string) => string;
  /** The label font class. */
  font: string;
  /** A label's size and weight, as the style draws them. */
  size: (n: number) => number;
  weight: (w: number | undefined) => number | undefined;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

const LOOKS = new WeakMap<ArtStyle, Look>();

/** The style's look, built once per style. */
export function lookFor(style: ArtStyle): Look {
  let look = LOOKS.get(style);
  if (!look) {
    look = buildLook(style);
    LOOKS.set(style, look);
  }
  return look;
}

function buildLook(style: ArtStyle): Look {
  const { palette, text } = style.colors;
  const tones = new Map<string, string>();
  for (const role of Object.keys(text) as ArtRole[]) tones.set(palette[role], text[role] ?? palette[role]);
  return {
    ...palette,
    style,
    sw: (n) => round(n * style.stroke.scale),
    r: (n) => round(n * style.radius),
    fo: (n) => (n >= 0.5 ? n : round(n * style.tint)),
    so: (n) => Math.min(1, round(n * style.stroke.opacity)),
    cap: style.stroke.cap,
    join: style.stroke.join,
    text: (fill) => tones.get(fill) ?? fill,
    font: FONT_CLASS[style.label.font],
    size: (n) => round(n * style.label.scale),
    weight: (w) => (w === undefined ? (style.label.weight ? 400 + style.label.weight : undefined) : w + style.label.weight),
  };
}

const DEFAULT_LOOK = lookFor(ART_STYLES[DEFAULT_ART_STYLE]);

/** The shared pieces (Label, Chip, Bar, Mark, Lock) read the drawing's look from here. */
export const LookContext = createContext<Look>(DEFAULT_LOOK);

export function useLook(): Look {
  return useContext(LookContext);
}
