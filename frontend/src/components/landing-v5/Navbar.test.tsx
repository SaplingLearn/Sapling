// @vitest-environment jsdom
/**
 * The landing's top row: no bar under it at any scroll, and not fixed, so it
 * scrolls away with the hero and never comes back over the page.
 */
import React, { useRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from './Navbar';
import { NAV_LIGHT } from './navTheme';

function Page() {
  const navRef = useRef<HTMLElement | null>(null);
  return (
    <div>
      <Navbar
        navRef={navRef}
        heroMounted
        exploring={false}
        theme={NAV_LIGHT}
        onLogoClick={() => {}}
        onSignIn={() => {}}
        onGetStarted={() => {}}
      />
      <section data-testid="hero" />
      <section data-testid="after" />
    </div>
  );
}

/** Puts the hero's bottom edge `bottom` px from the window's top, then
 *  scrolls, and lets the bar's frame-coalesced read run. */
function heroBottomAt(bottom: number) {
  const hero = screen.getByTestId('hero');
  hero.getBoundingClientRect = () => ({ bottom, top: bottom - 900, left: 0, right: 1440, width: 1440, height: 900, x: 0, y: bottom - 900, toJSON: () => ({}) });
  act(() => {
    fireEvent.scroll(window);
    vi.advanceTimersByTime(50);
  });
}

const bar = () => screen.getByRole('navigation');

describe('Navbar row', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('has no bar under it, over the hero or past it', () => {
    render(<Page />);
    for (const bottom of [900, -1, -400]) {
      heroBottomAt(bottom);
      expect(bar().className).not.toMatch(/bg-\[|backdrop|box-shadow|shadow/);
      expect(bar().dataset.surface).toBeUndefined();
    }
  });

  it('scrolls away with the page instead of following it', () => {
    render(<Page />);
    heroBottomAt(-400);
    expect(bar()).toHaveTwStyle({ position: 'absolute' });
    expect(bar().style.transform).toBe('');
  });
});
