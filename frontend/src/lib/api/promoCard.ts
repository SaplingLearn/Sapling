import { fetchJSON } from './client';

// Launch promo cards (/card): backend routes/promo_card.py over
// services/promo_cards. The preview is public; the claim needs a session.

export interface CardPreview {
  valid: boolean;
  tier?: string;
  tier_name?: string;
  /** Premium spots still open on this card. */
  slots_left?: number;
}

export interface CardClaim {
  status: 'claimed' | 'already';
  /** Whether the account's claim gave it a tier (this one, or its earlier one). */
  premium: boolean;
  /** The tier the claim gave (null without premium): the account's, which
   *  can differ from the card's on a second card or after an admin edit. */
  tier: string | null;
  slots_left: number;
}

export const previewCard = (code: string) =>
  fetchJSON<CardPreview>('/api/card/preview', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });

/** 404 when the card is no longer active. Idempotent. */
export const claimCard = (code: string) =>
  fetchJSON<CardClaim>('/api/card/claim', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });

// ── Admin → Promos (backend routes/admin_promos.py) ─────────────────────────

export type PromoTier = 'free' | 'plus' | 'pro';

export interface AdminPromoCard {
  id: string;
  label: string;
  tier: PromoTier;
  tier_name: string;
  premium_slots: number;
  premium_claimed: number;
  premium_left: number;
  /** Accounts that claimed the card (with or without premium). */
  claims: number;
  /** The admin's on/off. */
  active: boolean;
  expired: boolean;
  /** On and not expired: scanning it works right now. */
  live: boolean;
  expires_at: string | null;
  created_at: string | null;
  /** The bare /card link (the printed launch cards). Any other card's code
   *  was shown once, when it was made. */
  is_launch: boolean;
}

export interface AdminPromoList {
  cards: AdminPromoCard[];
  tiers: { slug: PromoTier; name: string }[];
  /** The code a bare /card link stands for. */
  launch_code: string;
}

export interface AdminPromoClaim {
  user_id: string;
  name: string | null;
  email: string | null;
  premium: boolean;
  /** The tier this claim gave when it was made; null without premium. */
  tier: PromoTier | null;
  tier_name: string | null;
  claimed_at: string | null;
}

export interface AdminPromoCreate {
  label: string;
  tier: PromoTier;
  premium_slots: number;
  expires_at: string | null;
  /** Omit for a random code; the launch code for the bare /card link. */
  code?: string;
}

export type AdminPromoUpdate = Partial<Pick<AdminPromoCard, 'label' | 'tier' | 'premium_slots' | 'active'>> & {
  /** null clears the expiry; leave it out to keep it. */
  expires_at?: string | null;
};

export const adminPromoCards = () => fetchJSON<AdminPromoList>('/api/admin/promos');

/** The answer carries the card's code: the only time it is shown. */
export const adminCreatePromoCard = (body: AdminPromoCreate) =>
  fetchJSON<{ card: AdminPromoCard; code: string }>('/api/admin/promos', {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const adminUpdatePromoCard = (id: string, body: AdminPromoUpdate) =>
  fetchJSON<{ card: AdminPromoCard }>(`/api/admin/promos/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

export const adminPromoClaims = (id: string) =>
  fetchJSON<{ card: AdminPromoCard; claims: AdminPromoClaim[]; truncated: boolean }>(
    `/api/admin/promos/${encodeURIComponent(id)}/claims`,
  );
