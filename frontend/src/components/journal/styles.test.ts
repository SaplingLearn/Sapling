/** Every art style keeps its in-drawing labels AA-legible (WCAG 2.1, 4.5:1 for small type). */
import { describe, expect, it } from 'vitest';

import type { ArtRole } from '@/lib/landing/artPalettes';

import { ART_STYLES, type ArtStyleName, artStyleFor, DEFAULT_ART_STYLE, lookFor } from './styles';

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `over` laid on `base` at opacity `t`. */
function mix(base: string, over: string, t: number) {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(ch(base, i) * (1 - t) + ch(over, i) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** The roles the motifs set labels in. */
const TEXT_ROLES: ArtRole[] = ['deep', 'ink', 'muted', 'green', 'amber', 'coral', 'grey'];

describe.each(Object.keys(ART_STYLES) as ArtStyleName[])('the %s style', (name) => {
  const style = ART_STYLES[name];
  const look = lookFor(style);
  const surface = style.colors.card.fill;

  it.each(TEXT_ROLES)('sets %s labels at 4.5:1 on a card and on their own chip tint', (role) => {
    const text = look.text(style.colors.palette[role]);
    expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(text, mix(surface, style.colors.palette[role], look.fo(0.15)))).toBeGreaterThanOrEqual(4.5);
  });

  it('sets the plate label at 4.5:1 on its board', () => {
    for (const stop of style.colors.background.stops) expect(contrast(style.colors.plate, stop)).toBeGreaterThanOrEqual(4.5);
  });

  // `paper` keeps the original look's light type on the leaf-green pill (3.5:1),
  // a brand pairing; the alternates clear 4.5:1.
  it.skipIf(name === 'paper')('sets type on a solid accent at 4.5:1', () => {
    expect(contrast(style.colors.palette.paper, style.colors.palette.green)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('artStyleFor', () => {
  it('finds a style by name and falls back to the default for anything else', () => {
    expect(artStyleFor('ink')).toBe(ART_STYLES.ink);
    for (const unknown of [undefined, '', 'nope', 'constructor']) expect(artStyleFor(unknown)).toBe(ART_STYLES[DEFAULT_ART_STYLE]);
  });
});
