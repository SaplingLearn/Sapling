import { describe, expect, it } from 'vitest';
import { ApiError } from './apiError';
import { adminErrorMessage } from './adminErrors';
import { REAUTH_REQUIRED } from './reauth';

describe('adminErrorMessage', () => {
  it('says the admin sign-in expired, not the raw 401 body', () => {
    const raw = JSON.stringify({
      detail: { code: REAUTH_REQUIRED, message: 'For your security, sign in again to continue.', max_session_age_seconds: 259200 },
    });
    const err = new ApiError(raw, 401, { code: REAUTH_REQUIRED, body: JSON.parse(raw) });
    const text = adminErrorMessage('Load failed', err);
    expect(text).toBe('Load failed: your admin sign-in has expired. Use "Sign in again" at the top of the page.');
    expect(text).not.toContain('{');
  });

  it.each([
    ['passkey_required', 'Verify with passkey'],
    ['passkey_setup_required', 'Set up passkey'],
  ])('a %s 401 points at the banner button "%s"', (code, buttonText) => {
    const raw = JSON.stringify({ detail: { code, message: 'x' } });
    const err = new ApiError(raw, 401, { code, body: JSON.parse(raw) });
    const text = adminErrorMessage('Save failed', err);
    expect(text.startsWith('Save failed: ')).toBe(true);
    expect(text).toContain(`"${buttonText}"`);
    expect(text).not.toContain('{');
  });

  it("shows a server's detail sentence instead of its JSON", () => {
    const err = new ApiError('{"detail":"Role not found."}', 404);
    expect(adminErrorMessage('Delete failed', err)).toBe('Delete failed: Role not found.');
  });

  it('falls back to plain words when the body has nothing readable', () => {
    const err = new ApiError('<html>Bad Gateway</html>', 502);
    expect(adminErrorMessage('Load failed', err)).not.toMatch(/[<{]/);
  });
});
