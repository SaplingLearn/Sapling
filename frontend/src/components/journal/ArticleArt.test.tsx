import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { ArtMotif } from '@/lib/landing/journalArticles';

import { ArticleArt } from './ArticleArt';
import { fixed } from './motifs/shared';
import { ART_STYLES, type ArtStyleName, DEFAULT_ART_STYLE } from './styles';

// Typed as a full Record so a new ArtMotif key fails to compile here until it is listed.
const LISTED: Record<ArtMotif, true> = {
  graph: true,
  spacing: true,
  teachback: true,
  syllabus: true,
  canopy: true,
  loop: true,
  guide: true,
  vault: true,
  approach: true,
  context: true,
  waitlist: true,
};
const MOTIFS = Object.keys(LISTED) as ArtMotif[];

const STYLES = Object.keys(ART_STYLES) as ArtStyleName[];

function render(motif: string, variant: 'card' | 'hero' = 'card', style?: string) {
  return renderToStaticMarkup(<ArticleArt art={{ kind: 'motif', motif: motif as ArtMotif, style }} variant={variant} />);
}

/** The board's gradient stops, which only the style decides. */
function boardStops(html: string) {
  return [...html.matchAll(/<stop[^>]*stop-color="([^"]+)"/g)].map((m) => m[1]);
}

/** The fixed-size plate label: the span outside the SVG. */
function plateLabel(html: string) {
  return /<span[^>]*>([^<]*)<\/span>/.exec(html)?.[1];
}

describe('ArticleArt', () => {
  it.each(MOTIFS)('draws %s on the shared 243x158 frame with its own plate label', (motif) => {
    const html = render(motif);
    expect(html).toContain('viewBox="0 0 243 158"');
    expect(html).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(plateLabel(html)).toBeTruthy();
    expect(plateLabel(html)).not.toBe('Sapling Journal');
  });

  it('shrinks in-drawing labels for the hero, not the plate label', () => {
    const card = render('teachback');
    const hero = render('teachback', 'hero');
    const sizes = (html: string) => [...html.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(sizes(hero)[0]).toBeCloseTo(sizes(card)[0] * 0.52);
    expect(plateLabel(hero)).toBe(plateLabel(card));
  });

  it('drops the plate label with label={false}, and only the label', () => {
    const plain = renderToStaticMarkup(<ArticleArt art={{ kind: 'motif', motif: 'waitlist' }} label={false} />);
    expect(plateLabel(plain)).toBeUndefined();
    expect(plain).toContain('viewBox="0 0 243 158"');
    expect(plateLabel(render('waitlist'))).toBe('Waitlist · Your knowledge tree');
    // the drawing itself is unchanged
    const svg = (html: string) => /<svg[\s\S]*<\/svg>/.exec(html)?.[0].replace(/aa[a-zA-Z0-9_-]+-/g, 'u-');
    expect(svg(plain)).toBe(svg(render('waitlist')));
  });

  it('falls back to a neutral drawing for a motif this build does not have', () => {
    for (const unknown of ['not-a-motif', 'toString', '']) {
      const html = render(unknown);
      expect(html).toContain('viewBox="0 0 243 158"');
      expect(plateLabel(html)).toBe('Sapling Journal');
    }
  });

  it('prefixes the shared defs per instance, so several on one page do not collide', () => {
    const html = renderToStaticMarkup(
      <>
        <ArticleArt art={{ kind: 'motif', motif: 'graph' }} />
        <ArticleArt art={{ kind: 'motif', motif: 'graph' }} />
      </>,
    );
    // shadow, lift and grain per frame (the default style draws no wobble)
    const ids = [...html.matchAll(/<filter id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBe(6);
    expect(new Set(ids).size).toBe(6);
    for (const id of ids) expect(id).toMatch(/^[a-zA-Z0-9_-]+$/);
  });

  describe('art styles', () => {
    const cases = STYLES.flatMap((style) => MOTIFS.map((motif) => [style, motif] as const));

    it.each(cases)('draws in the %s style: %s', (style, motif) => {
      const html = render(motif, 'card', style);
      expect(html).toContain('viewBox="0 0 243 158"');
      expect(plateLabel(html)).not.toBe('Sapling Journal');
      expect(boardStops(html)).toEqual([...ART_STYLES[style].colors.background.stops]);
    });

    it('gives each style a board of its own', () => {
      const boards = STYLES.map((style) => boardStops(render('loop', 'card', style)).join());
      expect(new Set(boards).size).toBe(STYLES.length);
    });

    it('draws the default style when the art names none, or one this build does not have', () => {
      const fallback = boardStops(render('loop'));
      expect(fallback).toEqual([...ART_STYLES[DEFAULT_ART_STYLE].colors.background.stops]);
      for (const unknown of ['not-a-style', 'toString', '']) expect(boardStops(render('loop', 'card', unknown))).toEqual(fallback);
    });

    it('reaches the drawing itself, not just the frame', () => {
      // the card surface and the label face are the style's
      const night = render('loop', 'card', 'night');
      expect(night).toContain(`fill="${ART_STYLES.night.colors.card.fill}"`);
      expect(night).not.toContain(`fill="${ART_STYLES.paper.colors.card.fill}"`);
      expect(render('loop', 'card', 'ink')).toContain('font-[family-name:var(--font-caveat)]');
    });
  });
});

describe('ArticleArt on the server and in the browser', () => {
  // The art is drawn on the server and hydrated in the browser. A cosine's
  // last digit differs between JavaScript engines (sums and products do
  // not), so a point on a circle written at full precision is a hydration
  // mismatch on every load of every page that shows the drawing: the
  // landing's journal did, on the loop's cycle.
  it('rounds a computed coordinate to three decimals', () => {
    expect(fixed(90.23578250765301)).toBe(90.236);
    expect(fixed(90.235782507653)).toBe(90.236);
    expect(fixed(41)).toBe(41);
  });

  it('writes the loop’s cycle (points on a circle) to at most three decimals', () => {
    for (const variant of ['card', 'hero'] as const) {
      const html = render('loop', variant);
      const arcs = [...html.matchAll(/ d="(M[^"]*A35 35[^"]*)"/g)].map((m) => m[1]);
      const heads = [...html.matchAll(/transform="(translate\([^"]*rotate[^"]*)"/g)].map((m) => m[1]);
      expect(arcs).toHaveLength(4);
      expect(heads).toHaveLength(4);
      for (const text of [...arcs, ...heads]) expect(text).not.toMatch(/\.\d{4,}/);
    }
  });
});
