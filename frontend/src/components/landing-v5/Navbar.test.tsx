// @vitest-environment jsdom
/**
 * The landing's top row: no bar under it at any scroll, and not fixed, so it
 * scrolls away with the hero and never comes back over the page. Sign In is
 * held in the window's corner; past a stacked hero it is the solid button
 * and Get Started has slid away.
 */
import React, { useRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from './Navbar';
import { NAV_LIGHT } from './navTheme';

function Page({ condensed = false }: { condensed?: boolean }) {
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
        condensed={condensed}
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

  it('holds Sign In in the window, not in the row', () => {
    render(<Page />);
    expect(screen.getByTestId('signin-trigger').parentElement).toHaveTwStyle({ position: 'fixed' });
  });

  it('over the hero, Sign In is words beside the Get Started button', () => {
    render(<Page />);
    const signIn = screen.getByTestId('signin-trigger');
    expect(signIn.style.background).toBe('transparent');
    expect(screen.getByTestId('landing-get-started').parentElement).not.toHaveAttribute('inert');
    expect(screen.getByTestId('landing-get-started')).toHaveTwStyle({ opacity: '1' });
  });

  it('past a stacked hero, Sign In is the solid button and Get Started is gone', () => {
    render(<Page condensed />);
    const signIn = screen.getByTestId('signin-trigger');
    // The Get Started button's own fill and ink (jsdom gives them as rgb()).
    const cta = screen.getByTestId('landing-get-started');
    expect(signIn.style.background).toBe(cta.style.background);
    expect(signIn.style.color).toBe(cta.style.color);
    expect(cta.parentElement).toHaveAttribute('inert');
    expect(cta.parentElement).toHaveTwStyle({ maxWidth: '0px' });
    expect(cta).toHaveTwStyle({ opacity: '0', visibility: 'hidden' });
  });
});
