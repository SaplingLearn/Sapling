import { fetchJSON } from './client';

// Admin passkeys — backend routes/auth_passkeys.py (the admin's own passkeys
// and the passkey check itself) and routes/admin_passkeys.py (every admin's,
// for rollout and recovery), over services/admin_passkeys/. The browser half
// of a ceremony is lib/passkeys.ts.

export interface PasskeyRow {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
  backed_up: boolean;
}

export interface MyPasskeys {
  passkeys: PasskeyRow[];
  /** Whether admin routes need a passkey check (the `admin_passkeys` flag). */
  enforced: boolean;
}

export interface AdminPasskeyStatus {
  user_id: string;
  email: string | null;
  passkeys: number;
  last_used_at: string | null;
}

export interface CeremonyStart {
  challenge_id: string;
  options: Record<string, unknown>;
}

const POST = { method: 'POST' } as const;

export function listMyPasskeys(): Promise<MyPasskeys> {
  return fetchJSON('/api/auth/passkeys');
}

export function passkeyRegistrationOptions(): Promise<CeremonyStart> {
  return fetchJSON('/api/auth/passkeys/register/options', POST);
}

export function registerPasskeyCredential(
  challengeId: string, credential: Record<string, unknown>, name: string,
): Promise<{ passkey: PasskeyRow }> {
  return fetchJSON('/api/auth/passkeys/register', {
    ...POST,
    body: JSON.stringify({ challenge_id: challengeId, credential, name }),
  });
}

export function passkeyVerificationOptions(): Promise<CeremonyStart> {
  return fetchJSON('/api/auth/passkeys/verify/options', POST);
}

export function verifyPasskeyCredential(
  challengeId: string, credential: Record<string, unknown>,
): Promise<{ ok: true }> {
  return fetchJSON('/api/auth/passkeys/verify', {
    ...POST,
    body: JSON.stringify({ challenge_id: challengeId, credential }),
  });
}

export function removeMyPasskey(passkeyId: string): Promise<{ ok: true }> {
  return fetchJSON(`/api/auth/passkeys/${encodeURIComponent(passkeyId)}`, { method: 'DELETE' });
}

export function adminPasskeyOverview(): Promise<{ admins: AdminPasskeyStatus[]; enforced: boolean }> {
  return fetchJSON('/api/admin/passkeys/admins');
}

export function resetAdminPasskeys(userId: string): Promise<{ removed: number }> {
  return fetchJSON(`/api/admin/passkeys/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}
