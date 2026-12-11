/**
 * Where every Google sign-in starts (sec2 M2): the same-origin `/auth/start`
 * route, which sets this browser's sign-in nonce cookie and then sends it on
 * to the backend's `/api/auth/google` (see lib/signinNonce.ts). Client-safe:
 * no server imports. The route itself supplies `return_to` (its own origin).
 */
export const SIGNIN_START_PATH = '/auth/start';

/** What a launch promo card code (/card?c=) may look like; the backend
 * (services/promo_cards/cards.py CODE_RE) checks the same shape. */
export const CARD_CODE_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** The code a bare `/card` link stands for: the launch cards' QR codes
 * point at saplinglearn.com/card with no `?c=`. Public by design (anyone with
 * the link has it); the card row's premium_slots, expiry and `off` bound it.
 * Its card is made from Admin → Promos ("Set up /card"), or with
 * `scripts/create_promo_card.py create --label "Printed launch cards" --code launch-card`. */
export const LAUNCH_CARD_CODE = 'launch-card';

/** The sign-in start path, with `popup_id` for the popup flow and `card`
 * for a sign-in from a promo card (/card), which the backend claims. */
export function signInStartPath(opts?: { popupId?: string; card?: string }): string {
  const params = new URLSearchParams();
  if (opts?.popupId) params.set('popup_id', opts.popupId);
  if (opts?.card && CARD_CODE_RE.test(opts.card)) params.set('card', opts.card);
  const query = params.toString();
  return query ? `${SIGNIN_START_PATH}?${query}` : SIGNIN_START_PATH;
}
