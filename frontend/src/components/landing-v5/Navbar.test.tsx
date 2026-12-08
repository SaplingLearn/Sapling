// @vitest-environment jsdom
/**
 * The bar's ground: clear while the hero is under it, frosted (the page's
 * colour over a blur) once the hero has scrolled out from under it, and
 * clear again on the way back up. It never hides on a scroll down.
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

describe('Navbar ground', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('is clear over the hero, frosted past it, and clear again on the way back', () => {
    render(<Page />);
    heroBottomAt(900);
    expect(bar().dataset.surface).toBe('clear');
    expect(bar().className).toContain('bg-transparent');

    // jsdom lays nothing out, so the bar is 0 px tall: past the hero is a
    // hero bottom at or above the window's top.
    heroBottomAt(-1);
    expect(bar().dataset.surface).toBe('frosted');
    expect(bar().className).toContain('backdrop-blur-[16px]');
    // Sign In darkens on the frosted ground, where what scrolls beneath can dim it.
    expect(screen.getByTestId('signin-trigger').style.color).toBe('var(--color-moss-700)');

    heroBottomAt(120);
    expect(bar().dataset.surface).toBe('clear');
  });

  it('stays on the screen while the page scrolls down', () => {
    render(<Page />);
    heroBottomAt(-400);
    expect(bar().style.transform).toBe('');
    expect(bar().className).not.toContain('translateY(-100%)');
  });
});
