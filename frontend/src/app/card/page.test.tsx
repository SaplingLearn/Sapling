// @vitest-environment jsdom
/**
 * /card — the launch QR card's landing (backend routes/promo_card.py).
 *
 * - A bad or dead code says so and never offers sign-in.
 * - A live card, signed out: one Google button that starts the sign-in with
 *   the code (/auth/start?card=) and stashes /card as the post-sign-in path.
 * - Signed in: claims at once and says what the account got.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const replace = vi.fn();
let search = new URLSearchParams();
let user = { isAuthenticated: false, userReady: true };

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => search,
}));
vi.mock('@/context/UserContext', () => ({ useUser: () => user }));

import CardPage from './page';
import { POST_SIGNIN_PATH_KEY } from '@/lib/reauth';

const CODE = 'Lc7mQ2vXk9TzR4bN';
type Answer = { status: number; body?: unknown };

function stubCard(answers: { preview?: Answer; claim?: Answer }) {
  const calls: { path: string; body: unknown }[] = [];
  const respond = (a: Answer | undefined) => {
    if (!a) throw new TypeError('Failed to fetch');
    return {
      ok: a.status >= 200 && a.status < 300,
      status: a.status,
      headers: new Headers(),
      json: async () => a.body,
      text: async () => JSON.stringify(a.body ?? { detail: 'nope' }),
    } as unknown as Response;
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ path: url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith('/api/card/preview')) return respond(answers.preview);
    if (url.endsWith('/api/card/claim')) return respond(answers.claim);
    throw new Error(`unexpected fetch ${url}`);
  }));
  return calls;
}

const live = { status: 200, body: { valid: true, tier: 'pro', tier_name: 'Pro', slots_left: 42 } };

beforeEach(() => {
  sessionStorage.clear();
  search = new URLSearchParams({ c: CODE });
  user = { isAuthenticated: false, userReady: true };
});

afterEach(() => {
  cleanup();
  replace.mockClear();
  vi.unstubAllGlobals();
});

describe('/card', () => {
  it('a malformed code is invalid without a request', async () => {
    search = new URLSearchParams({ c: '<x>' });
    const calls = stubCard({});
    render(<CardPage />);
    expect(await screen.findByTestId('card-invalid')).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('a bare /card (the printed QR) uses the launch card', async () => {
    search = new URLSearchParams();
    const calls = stubCard({ preview: live });
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, reload: vi.fn() });
    render(<CardPage />);
    fireEvent.click(await screen.findByTestId('card-signin-button'));
    expect(calls[0].body).toEqual({ code: 'launch-card' });
    expect(assign).toHaveBeenCalledWith('/auth/start?card=launch-card');
    expect(sessionStorage.getItem(POST_SIGNIN_PATH_KEY)).toBe('/card');
  });

  it('a dead card says so', async () => {
    stubCard({ preview: { status: 200, body: { valid: false } } });
    render(<CardPage />);
    expect(await screen.findByTestId('card-invalid')).toBeTruthy();
    expect(screen.queryByTestId('card-signin-button')).toBeNull();
  });

  it('signed out: shows the spots left and signs in with the card', async () => {
    const calls = stubCard({ preview: live });
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, reload: vi.fn() });
    render(<CardPage />);
    expect((await screen.findByTestId('card-slots-left')).textContent).toBe('42');
    fireEvent.click(screen.getByTestId('card-signin-button'));
    expect(assign).toHaveBeenCalledWith(`/auth/start?card=${CODE}`);
    expect(sessionStorage.getItem(POST_SIGNIN_PATH_KEY)).toBe(`/card?c=${CODE}`);
    expect(calls.map((c) => c.path.replace(/^.*\/api/, '/api'))).toEqual(['/api/card/preview']);
  });

  it('signed in: claims at once and shows the tier', async () => {
    user = { isAuthenticated: true, userReady: true };
    const calls = stubCard({
      preview: live,
      claim: { status: 200, body: { status: 'claimed', premium: true, tier: 'pro', slots_left: 41 } },
    });
    render(<CardPage />);
    expect(await screen.findByTestId('card-premium')).toBeTruthy();
    expect(screen.getByRole('heading').textContent).toBe('Pro is on');
    const claim = calls.find((c) => c.path.endsWith('/api/card/claim'));
    expect(claim?.body).toEqual({ code: CODE });
    fireEvent.click(screen.getByTestId('card-open-app'));
    expect(replace).toHaveBeenCalledWith('/dashboard');
  });

  it('names the tier the claim gave, not the preview card tier', async () => {
    user = { isAuthenticated: true, userReady: true };
    // Premium came from an earlier Plus card; this card is Pro.
    stubCard({
      preview: live,
      claim: { status: 200, body: { status: 'already', premium: true, tier: 'plus', slots_left: 41 } },
    });
    render(<CardPage />);
    await screen.findByTestId('card-premium');
    expect(screen.getByRole('heading').textContent).toBe('Plus is on');
  });

  it('signed in after the premium spots are gone: still in', async () => {
    user = { isAuthenticated: true, userReady: true };
    stubCard({
      preview: { status: 200, body: { valid: true, tier: 'pro', tier_name: 'Pro', slots_left: 0 } },
      claim: { status: 200, body: { status: 'claimed', premium: false, tier: 'pro', slots_left: 0 } },
    });
    render(<CardPage />);
    expect((await screen.findByTestId('card-no-premium')).textContent).toContain('spots have been claimed');
  });

  it('a card turned off between preview and claim reads as invalid', async () => {
    user = { isAuthenticated: true, userReady: true };
    stubCard({ preview: live, claim: { status: 404, body: { detail: "This card isn't active." } } });
    render(<CardPage />);
    expect(await screen.findByTestId('card-invalid')).toBeTruthy();
  });

  it('signed in but waitlisted (403 not_approved): offers the card sign-in, not an error', async () => {
    user = { isAuthenticated: true, userReady: true };
    stubCard({
      preview: live,
      claim: { status: 403, body: { detail: { code: 'not_approved', message: 'Your account is not approved yet.' } } },
    });
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, reload: vi.fn() });
    render(<CardPage />);
    fireEvent.click(await screen.findByTestId('card-signin-button'));
    expect(screen.queryByTestId('card-error')).toBeNull();
    expect(assign).toHaveBeenCalledWith(`/auth/start?card=${CODE}`);
  });

  it('the card store down shows a retry', async () => {
    stubCard({ preview: { status: 503 } });
    render(<CardPage />);
    await waitFor(() => expect(screen.getByTestId('card-error')).toBeTruthy());
  });
});
