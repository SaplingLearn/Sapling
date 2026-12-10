import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { ArtMotif } from '@/lib/landing/journalArticles';

import { ArticleArt } from './ArticleArt';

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
};
const MOTIFS = Object.keys(LISTED) as ArtMotif[];

function render(motif: string, variant: 'card' | 'hero' = 'card') {
  return renderToStaticMarkup(<ArticleArt art={{ kind: 'motif', motif: motif as ArtMotif }} variant={variant} />);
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
    const ids = [...html.matchAll(/<filter id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBe(4);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(id).toMatch(/^[a-zA-Z0-9_-]+$/);
  });
});
