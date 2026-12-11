// @vitest-environment jsdom
/**
 * The phone's bar: nothing over the hero; past it, the wordmark and Sign In
 * slide in on a scroll up and away on a scroll down.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PEEK_DOWN, PEEK_UP, PhoneNavBar, peekFor } from './PhoneNavBar';

let y = 0;
const scrollTo = (to: number) =>
  act(() => {
    y = to;
    fireEvent.scroll(window);
  });

beforeEach(() => {
  y = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  // The frame runs at once; 0 says none is waiting.
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('peekFor', () => {
  it('shows on a scroll up past its step, hides on a small scroll down, else keeps', () => {
    expect(peekFor(1000, 1000 - PEEK_UP - 1)).toBe(true);
    expect(peekFor(1000, 1000 - PEEK_UP + 1)).toBeNull();
    expect(peekFor(1000, 1000 + PEEK_DOWN + 1)).toBe(false);
    expect(peekFor(1000, 1003)).toBeNull();
  });
});

describe('PhoneNavBar', () => {
  const bar = () => screen.getByTestId('landing-phone-nav');

  it('is off the screen and inert over the hero, even on a scroll up', () => {
    render(<PhoneNavBar pastHero={false} onLogoClick={() => {}} onSignIn={() => {}} />);
    scrollTo(400);
    scrollTo(200);
    expect(bar().hasAttribute('inert')).toBe(true);
    expect(bar().className).toContain('-translate-y-full');
  });

  it('past the hero, slides in on a scroll up and away on a scroll down', () => {
    const onSignIn = vi.fn();
    render(<PhoneNavBar pastHero onLogoClick={() => {}} onSignIn={onSignIn} />);
    scrollTo(2000);
    expect(bar().dataset.shown).toBeUndefined();
    scrollTo(1960);
    expect(bar().dataset.shown).toBe('true');
    expect(bar().hasAttribute('inert')).toBe(false);
    expect(bar().textContent).toContain('Sign In');
    fireEvent.click(screen.getByTestId('signin-trigger'));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    scrollTo(1990);
    expect(bar().dataset.shown).toBeUndefined();
    expect(bar().hasAttribute('inert')).toBe(true);
  });

  it('has no Get Started', () => {
    render(<PhoneNavBar pastHero onLogoClick={() => {}} onSignIn={() => {}} />);
    expect(screen.queryByTestId('landing-get-started')).toBeNull();
  });
});
