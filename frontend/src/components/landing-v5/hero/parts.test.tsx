// @vitest-environment jsdom
/**
 * The landing hero's heading. The wordmark is a drawing, so the page's one
 * `h1` used to carry no words a search engine could read, and "Sapling" alone
 * (its old accessible name) is other products' name too.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HERO_HEADING, Wordmark } from './parts';

describe('hero Wordmark', () => {
  it('is the h1, named by what Sapling is', () => {
    render(<Wordmark on />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe(HERO_HEADING);
    expect(HERO_HEADING).toMatch(/^Sapling\b/);
    expect(HERO_HEADING).toMatch(/study/i);
  });

  it('keeps the words off screen and the drawn mark out of the accessible name', () => {
    render(<Wordmark on />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.querySelector('.sr-only')?.textContent).toBe(HERO_HEADING);
    expect(heading.getAttribute('aria-label')).toBeNull();
  });
});
