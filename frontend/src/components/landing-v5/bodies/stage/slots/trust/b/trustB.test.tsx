// @vitest-environment jsdom
/**
 * The spec sheet: real semantics (one h2, a heading and a labelled
 * description list per group, a term and a value per row), the mastery cuts
 * pinned to the app's own tiers, copy that keeps to what the code does
 * (no erasure, no review schedule, no counts), and the entrance: armed
 * only with an observer and full motion, never under reduced motion.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tierFor } from '@/lib/graph/nodeStyle';
import { MASTERY_CUTS, MASTERY_SCALE_LABEL, SPEC_GROUPS, SPECS_STATEMENT } from '@/lib/landing/slots/trust-b/specs';
import { Variant } from '../B';

const IO = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function setMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: reduce && q.includes('reduce'),
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  window.matchMedia = globalThis.matchMedia;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the spec sheet', () => {
  it('is one section headed by its statement, with a labelled list per group', () => {
    render(<Variant onBeta={() => {}} />);
    const section = screen.getByRole('region', { name: SPECS_STATEMENT });
    expect(within(section).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(SPEC_GROUPS.map((g) => g.heading));
    for (const g of SPEC_GROUPS) {
      const list = screen.getByTestId(`spec-group-${g.id}`).querySelector('dl');
      expect(list).not.toBeNull();
      expect(list!.getAttribute('aria-labelledby')).toBe(`spec-${g.id}`);
      expect([...list!.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(g.specs.map((s) => s.term));
      expect(list!.querySelectorAll('dd')).toHaveLength(g.specs.length);
    }
    expect(screen.getByRole('img', { name: MASTERY_SCALE_LABEL })).toBeTruthy();
  });

  it('shows the two settings with the app’s own controls, inert, at their defaults', () => {
    render(<Variant onBeta={() => {}} />);
    const intel = screen.getByTestId('spec-shows-class-intel');
    expect(intel.getAttribute('role')).toBe('img');
    expect(intel.hasAttribute('inert')).toBe(true);
    expect(within(intel).getByRole('switch', { hidden: true }).getAttribute('aria-checked')).toBe('true');
    const profile = screen.getByTestId('spec-shows-profile');
    expect(profile.hasAttribute('inert')).toBe(true);
    expect(profile.textContent).toContain('Public');
  });

  it('has two groups of short rows, seven in all', () => {
    expect(SPEC_GROUPS.map((g) => g.specs.length)).toEqual([4, 3]);
    for (const s of SPEC_GROUPS.flatMap((g) => g.specs)) {
      expect(s.term.split(' ').length).toBeLessThanOrEqual(2);
      expect(s.figure.split(' ').length).toBeLessThanOrEqual(5);
      expect((s.note ?? '').split(' ').length).toBeLessThanOrEqual(11);
    }
  });

  it('holds every row to the code it cites', () => {
    const root = resolve(process.cwd(), '..');
    for (const s of SPEC_GROUPS.flatMap((g) => g.specs)) {
      expect(s.sources.length, s.term).toBeGreaterThan(0);
      for (const src of s.sources) {
        expect(readFileSync(resolve(root, src.file), 'utf8'), `${s.term}: ${src.file}`).toContain(src.has);
      }
    }
  });

  it('cuts the mastery scale where the app’s tiers begin', () => {
    MASTERY_CUTS.forEach((cut, i) => {
      expect(tierFor(cut.from / 100)).toBe(cut.tier);
      if (i > 0) expect(tierFor((cut.from - 0.5) / 100)).toBe(MASTERY_CUTS[i - 1].tier);
    });
  });

  it('claims nothing the app does not do', () => {
    const text = SPEC_GROUPS.flatMap((g) => g.specs.flatMap((s) => [s.figure, s.note ?? ''])).join(' ');
    expect(text).not.toMatch(/erase|deleted after|30 days|before you forget|when (it is|they are) due|never stor|users|students use|AES|hints|not answers|stay private/i);
  });

  it('arms each group for its entrance with full motion', () => {
    setMotion(false);
    vi.stubGlobal('IntersectionObserver', IO);
    render(<Variant onBeta={() => {}} />);
    for (const g of SPEC_GROUPS) expect(screen.getByTestId(`spec-group-${g.id}`).dataset.enter).toBe('armed');
  });

  it('is still and complete under reduced motion', () => {
    setMotion(true);
    vi.stubGlobal('IntersectionObserver', IO);
    render(<Variant onBeta={() => {}} />);
    for (const g of SPEC_GROUPS) expect(screen.getByTestId(`spec-group-${g.id}`).dataset.enter).toBeUndefined();
    expect(screen.getAllByTestId('spec-row')).toHaveLength(7);
  });
});
