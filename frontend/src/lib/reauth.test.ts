// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, fetchJSON, onSessionExpired } from './api';
import {
  POST_SIGNIN_PATH_KEY,
  describeWindow,
  isReauthRequired,
  notifyReauthResolved,
  onReauthResolved,
  stepUpCodeOf,
  onReauthRequired,
  reauthWindowOf,
  startReauth,
  takePostSignInPath,
} from './reauth';

/** Admin step-up: a 401 `reauth_required` is not a dead session. */
describe('fetchJSON — admin step-up 401', () => {
  const realFetch = globalThis.fetch;
  const expired = vi.fn();
  const reauth = vi.fn();
  let offExpired: () => void = () => {};
  let offReauth: () => void = () => {};

  const answer = (status: number, body: unknown) => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify(body), { status }),
    ) as unknown as typeof fetch;
  };

  beforeEach(() => {
    expired.mockReset();
    reauth.mockReset();
    offExpired = onSessionExpired(expired);
    offReauth = onReauthRequired(reauth);
  });

  afterEach(() => {
    offExpired();
    offReauth();
    globalThis.fetch = realFetch;
  });

  it('notifies the reauth listeners, not the session-expired ones', async () => {
    answer(401, {
      detail: { code: 'reauth_required', message: 'For your security, sign in again to continue.' },
      request_id: 'r1',
    });
    const err = await fetchJSON('/api/admin/accounts/u/wipe', { method: 'POST' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect((err as ApiError).code).toBe('reauth_required');
    expect(reauth).toHaveBeenCalledTimes(1);
    expect(expired).not.toHaveBeenCalled();
  });

  it.each(['passkey_required', 'passkey_setup_required'])(
    'a %s 401 is a step-up too: the code, the window and the method reach the listener',
    async (code) => {
      answer(401, { detail: { code, message: 'x', max_session_age_seconds: 1800 } });
      const err = await fetchJSON('/api/admin/roles/assign', { method: 'POST' }).catch((e: unknown) => e);
      expect((err as ApiError).code).toBe(code);
      expect(reauth).toHaveBeenCalledWith({ code, maxAgeSeconds: 1800, method: 'POST' });
      expect(expired).not.toHaveBeenCalled();
    },
  );

  it('a failed read reports GET', async () => {
    answer(401, { detail: { code: 'passkey_required', max_session_age_seconds: 604800 } });
    await fetchJSON('/api/admin/users').catch(() => {});
    expect(reauth).toHaveBeenCalledWith({ code: 'passkey_required', maxAgeSeconds: 604800, method: 'GET' });
  });

  it('a plain 401 is still a dead session', async () => {
    answer(401, { detail: 'Session revoked' });
    await fetchJSON('/api/admin/users').catch(() => {});
    expect(expired).toHaveBeenCalledTimes(1);
    expect(reauth).not.toHaveBeenCalled();
  });
});

describe('isReauthRequired', () => {
  it.each([
    [{ detail: { code: 'reauth_required' } }, true],
    [{ error: { code: 'reauth_required' } }, true],
    [{ detail: 'reauth_required' }, false],
    [{ detail: { code: 'passkey_required' } }, true],
    [{ detail: { code: 'passkey_setup_required' } }, true],
    [{ detail: { code: 'not_approved' } }, false],
    [null, false],
    ['reauth_required', false],
  ])('%j → %s', (body, expected) => {
    expect(isReauthRequired(body)).toBe(expected);
  });
});

describe('startReauth / takePostSignInPath', () => {
  const realLocation = window.location;
  const assign = vi.fn();

  beforeEach(() => {
    window.sessionStorage.clear();
    assign.mockReset();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        origin: 'https://app.saplinglearn.com',
        pathname: '/admin',
        search: '?tab=flags',
        assign,
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  });

  it('stashes the admin page and goes through Google sign-in on this origin', () => {
    startReauth();
    expect(window.sessionStorage.getItem(POST_SIGNIN_PATH_KEY)).toBe('/admin?tab=flags');
    // sec2 M2: through /auth/start, which sets the sign-in nonce cookie.
    expect(assign).toHaveBeenCalledWith('https://app.saplinglearn.com/auth/start');
  });

  it('returns the stashed admin path once', () => {
    window.sessionStorage.setItem(POST_SIGNIN_PATH_KEY, '/admin/analytics');
    expect(takePostSignInPath()).toBe('/admin/analytics');
    expect(takePostSignInPath()).toBeNull();
  });

  it.each(['/card', '/card?c=Lc7mQ2vXk9TzR4bN'])('returns a promo card path %j once', (path) => {
    window.sessionStorage.setItem(POST_SIGNIN_PATH_KEY, path);
    expect(takePostSignInPath()).toBe(path);
    expect(takePostSignInPath()).toBeNull();
  });

  it('returns the Claude consent page with its request once (Trov #168)', () => {
    const path = `/connect/claude?request=${'A1_-'.repeat(10)}abc`;
    window.sessionStorage.setItem(POST_SIGNIN_PATH_KEY, path);
    expect(takePostSignInPath()).toBe(path);
    expect(takePostSignInPath()).toBeNull();
  });

  it.each([
    '//evil.example.org/admin', 'https://evil.example.org', '/dashboard', '/administrator', '',
    '/cards', '/card?c=bad', '/card?c=Lc7mQ2vXk9TzR4bN&next=//evil.example.org', '/card/../dashboard',
    '/connect/claude', '/connect/claude?request=short', `/connect/claude?request=${'a'.repeat(43)}&next=//evil.example.org`,
    `/connect/other?request=${'a'.repeat(43)}`,
  ])(
    'refuses %j (only an in-app /admin or /card path)',
    (path) => {
      window.sessionStorage.setItem(POST_SIGNIN_PATH_KEY, path);
      expect(takePostSignInPath()).toBeNull();
    },
  );
});

describe('the step-up window', () => {
  it('reads max_session_age_seconds off the 401 body', () => {
    expect(reauthWindowOf({ detail: { code: 'reauth_required', max_session_age_seconds: 1800 } })).toBe(1800);
    expect(reauthWindowOf({ detail: 'nope' })).toBeUndefined();
    expect(reauthWindowOf(null)).toBeUndefined();
  });

  it('says it in words', () => {
    expect(describeWindow(259200)).toBe('3 days');
    expect(describeWindow(86400)).toBe('1 day');
    expect(describeWindow(43200)).toBe('12 hours');
    expect(describeWindow(1800)).toBe('30 minutes');
  });
});

describe('stepUpCodeOf', () => {
  it('names the step-up, or null', () => {
    expect(stepUpCodeOf({ detail: { code: 'passkey_setup_required' } })).toBe('passkey_setup_required');
    expect(stepUpCodeOf({ error: { code: 'reauth_required' } })).toBe('reauth_required');
    expect(stepUpCodeOf({ detail: { code: 'gradescope_reauth_required' } })).toBeNull();
    expect(stepUpCodeOf(undefined)).toBeNull();
  });
});

describe('onReauthResolved', () => {
  it('tells every listener whether to reload, until unsubscribed', () => {
    const seen = vi.fn();
    const off = onReauthResolved(seen);
    notifyReauthResolved(true);
    off();
    notifyReauthResolved(false);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith(true);
  });
});
