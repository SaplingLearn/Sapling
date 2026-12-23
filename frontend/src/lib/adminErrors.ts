import { errorCodeOf, readableError } from '@/lib/errorMessage';
import { PASSKEY_REQUIRED, PASSKEY_SETUP_REQUIRED, REAUTH_REQUIRED } from '@/lib/reauth';

/** What a step-up 401 says in a toast; the banner (`AdminReauthBanner`)
 *  holds the button that resolves it. */
const STEP_UP_COPY: Record<string, string> = {
  [REAUTH_REQUIRED]: 'your admin sign-in has expired. Use "Sign in again" at the top of the page.',
  [PASSKEY_REQUIRED]: 'confirm it\'s you with your passkey. Use "Verify with passkey" at the top of the page.',
  [PASSKEY_SETUP_REQUIRED]: 'admin now needs a passkey. Use "Set up passkey" at the top of the page.',
};

/**
 * The toast text for a failed admin call: `"<action>: <what went wrong>"`,
 * never the raw response body. An admin step-up 401 says which step-up is due
 * and points at the banner.
 */
export function adminErrorMessage(action: string, err: unknown): string {
  const stepUp = STEP_UP_COPY[errorCodeOf(err) ?? ''];
  if (stepUp) return `${action}: ${stepUp}`;
  return `${action}: ${readableError(err, 'something went wrong. Try again.')}`;
}
