// @vitest-environment jsdom
/**
 * The body comparison harness: `?body=<key>` picks the body below the hero
 * (default the shipped stacked page), and picking records it in the address.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';

vi.mock('../stack/StackSections', () => ({
  StackSections: ({ ctaLabel }: { ctaLabel?: string }) => <p data-testid="now-body">{ctaLabel}</p>,
}));

import { LandingBody } from './LandingBody';
import { BODIES, isBodyKey } from './registry';
import { useBody } from './useBody';

describe('the body registry', () => {
  it('lists the baseline first, then the four designs, each with its axis', () => {
    expect(BODIES.map((b) => b.key)).toEqual(['now', 'thread', 'stage', 'week', 'play']);
    for (const b of BODIES) expect(b.axis.length).toBeGreaterThan(10);
    expect(isBodyKey('thread')).toBe(true);
    expect(isBodyKey('nope')).toBe(false);
  });
});

describe('useBody', () => {
  beforeEach(() => window.history.replaceState({}, '', '/'));
  afterEach(cleanup);

  it('defaults to the shipped page, and a pick is recorded in the address', () => {
    const { result } = renderHook(() => useBody());
    expect(result.current.body).toBe('now');
    expect(result.current.asked).toBe(false);
    act(() => result.current.pick('stage'));
    expect(result.current.body).toBe('stage');
    expect(result.current.asked).toBe(true);
    expect(new URLSearchParams(window.location.search).get('body')).toBe('stage');
  });

  it('reads a shared link, and ignores a key it does not know', () => {
    window.history.replaceState({}, '', '/?hero=a&body=week');
    expect(renderHook(() => useBody()).result.current.body).toBe('week');
    window.history.replaceState({}, '', '/?body=nope');
    expect(renderHook(() => useBody()).result.current.body).toBe('now');
  });

  it('renders the shipped page by default, with the page’s own label', () => {
    render(<LandingBody onBeta={() => {}} ctaLabel="Sign up for Beta Testing" openAccess={false} />);
    expect(screen.getByTestId('now-body').textContent).toBe('Sign up for Beta Testing');
  });
});
