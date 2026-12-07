import { fetchJSON, readFileAsBase64 } from './client';
import { MAX_AVATAR_BYTES } from './profile';
import type {
  AccountCopyDirection,
  Achievement,
  AchievementCategory,
  AchievementTrigger,
  AdminAccountsMeta,
  AdminAccountSummary,
  AdminAuditEntry,
  AdminCopyAccountResult,
  AdminCopyPreview,
  AdminSeedAccountResult,
  AdminWipeAccountResult,
  AllowlistEmail,
  Cosmetic,
  CosmeticType,
  EmailAudience,
  EmailAudienceKey,
  EmailBroadcast,
  EmailBroadcastPreview,
  EmailStatus,
  PaginatedUsers,
  RarityTier,
  Role,
} from '@/lib/types';

// Admin: users, account tools, feedback, roles, cosmetics, achievements and
// their triggers, the allowlist, email broadcasts, the audit log and the XP
// rules — backend/routes/admin*.py over services/admin/. The analytics
// rollups and the check-item queue live in ./adminAnalytics, flags in ./flags.

// Admin — users
export const adminFetchUsers = (params?: { q?: string; page?: number; page_size?: number }) => {
  const qp = new URLSearchParams();
  if (params?.q) qp.set('q', params.q);
  if (params?.page) qp.set('page', String(params.page));
  if (params?.page_size) qp.set('page_size', String(params.page_size));
  const suffix = qp.toString() ? `?${qp.toString()}` : '';
  return fetchJSON<PaginatedUsers>(`/api/admin/users${suffix}`);
};

// Remove access: the account leaves Admin → Users and its email goes back on
// the waitlist as a signup (Admin → Allowlist). Data is kept. The route keeps
// its historical `/unapprove` path; 409 on your own account.
export const adminRemoveUserAccess = (userId: string) =>
  fetchJSON<{ unapproved: boolean }>(`/api/admin/users/${userId}/unapprove`, { method: 'PATCH' });

// Admin — account tools (backend routes/admin_accounts.py; spec
// docs/superpowers/specs/2026-11-08-admin-account-tools-design.md). Each write
// sends the action word as `confirm` — the backend 400s without it; the UI
// first shows a review (summary / copy-preview: what will be deleted) and
// makes the admin type the account's email before calling these.
export const adminAccountsMeta = () =>
  fetchJSON<AdminAccountsMeta>('/api/admin/accounts/meta');

/** Read-only: what the account holds on this environment (the seed/wipe review). 404 unknown. */
export const adminAccountSummary = (userId: string) =>
  fetchJSON<AdminAccountSummary>(`/api/admin/accounts/${encodeURIComponent(userId)}/summary`);

/** Read-only: both sides of a copy (the copy review). 503 unconfigured, 502 peer down. */
export const adminCopyPreview = (userId: string, direction: AccountCopyDirection) =>
  fetchJSON<AdminCopyPreview>(
    `/api/admin/accounts/${encodeURIComponent(userId)}/copy-preview?direction=${direction}`,
  );

/** Wipe-then-seed the account with `major`'s mock semester (replaces, never stacks). */
export const adminSeedAccount = (userId: string, major: string) =>
  fetchJSON<AdminSeedAccountResult>(`/api/admin/accounts/${encodeURIComponent(userId)}/seed`, {
    method: 'POST',
    body: JSON.stringify({ major, confirm: 'SEED' }),
  });

/** Remove the account's academic/study data; the account itself is kept. */
export const adminWipeAccount = (userId: string) =>
  fetchJSON<AdminWipeAccountResult>(`/api/admin/accounts/${encodeURIComponent(userId)}/wipe`, {
    method: 'POST',
    body: JSON.stringify({ confirm: 'WIPE' }),
  });

/** push = overwrite the peer env's copy with ours; pull = overwrite ours with the peer's. */
export const adminCopyAccount = (userId: string, direction: AccountCopyDirection) =>
  fetchJSON<AdminCopyAccountResult>(`/api/admin/accounts/${encodeURIComponent(userId)}/copy`, {
    method: 'POST',
    body: JSON.stringify({ direction, confirm: 'COPY' }),
  });

// Admin — feedback (#520; decrypted server-side, admin-only)
export type AdminFeedbackEntry = {
  id: string; user_id: string; user_name: string; type: string; rating: number;
  selected_options: string[]; comment: string | null; session_id: string | null;
  topic: string | null; created_at: string;
};
export type AdminIssueReport = {
  id: string; user_id: string; user_name: string; topic: string;
  description: string; screenshot_urls: string[]; created_at: string;
};
export const adminListFeedback = () =>
  fetchJSON<{ feedback: AdminFeedbackEntry[] }>('/api/admin/feedback');
export const adminListIssueReports = () =>
  fetchJSON<{ reports: AdminIssueReport[] }>('/api/admin/issue-reports');

// Admin — roles
export const adminAssignRole = (userId: string, roleId: string) =>
  fetchJSON<{ assigned: boolean }>('/api/admin/roles/assign', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, role_id: roleId }),
  });

export const adminRevokeRole = (userId: string, roleId: string) =>
  fetchJSON<{ revoked: boolean }>('/api/admin/roles/revoke', {
    method: 'DELETE',
    body: JSON.stringify({ user_id: userId, role_id: roleId }),
  });

export const adminListRoles = () =>
  fetchJSON<{ roles: Role[] }>('/api/admin/roles');

export const adminCreateRole = (payload: {
  name: string; slug: string; color: string; icon?: string | null;
  description?: string | null; is_staff_assigned?: boolean;
  is_earnable?: boolean; display_priority?: number;
}) =>
  fetchJSON<{ role: Role }>('/api/admin/roles', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const adminDeleteRole = (roleId: string) =>
  fetchJSON<{ deleted: boolean }>(`/api/admin/roles/${encodeURIComponent(roleId)}`, { method: 'DELETE' });

export const adminListRoleCosmetics = (roleId: string) =>
  fetchJSON<{ links: { role_id: string; cosmetic_id: string }[] }>(
    `/api/admin/roles/${encodeURIComponent(roleId)}/cosmetics`,
  );

export const adminLinkRoleCosmetic = (roleId: string, cosmeticId: string) =>
  fetchJSON<{ linked: boolean }>('/api/admin/roles/cosmetics', {
    method: 'POST',
    body: JSON.stringify({ role_id: roleId, cosmetic_id: cosmeticId }),
  });

export const adminUnlinkRoleCosmetic = (roleId: string, cosmeticId: string) =>
  fetchJSON<{ unlinked: boolean }>('/api/admin/roles/cosmetics', {
    method: 'DELETE',
    body: JSON.stringify({ role_id: roleId, cosmetic_id: cosmeticId }),
  });

// Admin — achievements
export const adminListAchievements = () =>
  fetchJSON<{ achievements: Achievement[] }>('/api/admin/achievements');

export const adminCreateAchievement = (payload: {
  name: string; slug: string; description?: string | null; icon?: string | null;
  category: AchievementCategory; rarity: RarityTier; is_secret?: boolean;
}) =>
  fetchJSON<{ achievement: Achievement }>('/api/admin/achievements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const adminDeleteAchievement = (achievementId: string) =>
  fetchJSON<{ deleted: boolean }>(`/api/admin/achievements/${encodeURIComponent(achievementId)}`, { method: 'DELETE' });

export const adminGrantAchievement = (userId: string, achievementId: string) =>
  fetchJSON<{ granted: boolean }>('/api/admin/achievements/grant', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, achievement_id: achievementId }),
  });

export const adminListTriggers = (achievementId: string) =>
  fetchJSON<{ triggers: AchievementTrigger[] }>(
    `/api/admin/achievements/${encodeURIComponent(achievementId)}/triggers`,
  );

export const adminCreateTrigger = (payload: {
  achievement_id: string; trigger_type: string; trigger_threshold: number;
}) =>
  fetchJSON<{ trigger: AchievementTrigger }>('/api/admin/achievements/triggers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const adminUpdateTrigger = (triggerId: string, patch: Partial<{ trigger_type: string; trigger_threshold: number }>) =>
  fetchJSON<{ updated: boolean }>(`/api/admin/achievements/triggers/${encodeURIComponent(triggerId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });

export const adminDeleteTrigger = (triggerId: string) =>
  fetchJSON<{ deleted: boolean }>(`/api/admin/achievements/triggers/${encodeURIComponent(triggerId)}`, { method: 'DELETE' });

export const adminListAchievementCosmetics = (achievementId: string) =>
  fetchJSON<{ links: { achievement_id: string; cosmetic_id: string }[] }>(
    `/api/admin/achievements/${encodeURIComponent(achievementId)}/cosmetics`,
  );

export const adminLinkAchievementCosmetic = (achievementId: string, cosmeticId: string) =>
  fetchJSON<{ linked: boolean }>('/api/admin/achievements/cosmetics', {
    method: 'POST',
    body: JSON.stringify({ achievement_id: achievementId, cosmetic_id: cosmeticId }),
  });

export const adminUnlinkAchievementCosmetic = (achievementId: string, cosmeticId: string) =>
  fetchJSON<{ unlinked: boolean }>('/api/admin/achievements/cosmetics', {
    method: 'DELETE',
    body: JSON.stringify({ achievement_id: achievementId, cosmetic_id: cosmeticId }),
  });

// Admin — cosmetics
export const adminListCosmetics = () =>
  fetchJSON<{ cosmetics: Cosmetic[] }>('/api/admin/cosmetics');

export const adminCreateCosmetic = (payload: {
  type: CosmeticType; name: string; slug: string;
  asset_url?: string | null; css_value?: string | null;
  rarity: RarityTier; unlock_source?: string | null;
}) =>
  fetchJSON<{ cosmetic: Cosmetic }>('/api/admin/cosmetics', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const adminDeleteCosmetic = (cosmeticId: string) =>
  fetchJSON<{ deleted: boolean }>(`/api/admin/cosmetics/${encodeURIComponent(cosmeticId)}`, { method: 'DELETE' });

// Admin — allowlist
export const adminListAllowlist = () =>
  fetchJSON<{ emails: AllowlistEmail[] }>('/api/admin/allowlist');

export const adminApproveAllowlist = (email: string) =>
  fetchJSON<{ email: AllowlistEmail }>('/api/admin/allowlist/approve', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });

export const adminRevokeAllowlist = (email: string) =>
  fetchJSON<{ email: AllowlistEmail }>('/api/admin/allowlist/revoke', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });

/** Approve 1..500 addresses at once; each gets the "you're in" email server-side. */
export const adminApproveAllowlistBulk = (emails: string[]) =>
  fetchJSON<{ approved: number; emails: AllowlistEmail[] }>('/api/admin/allowlist/approve-bulk', {
    method: 'POST',
    body: JSON.stringify({ emails }),
  });

// Admin — email (Resend)
export const adminEmailStatus = () =>
  fetchJSON<EmailStatus>('/api/admin/email/status');

export const adminEmailAudiences = () =>
  fetchJSON<{ audiences: EmailAudience[] }>('/api/admin/email/audiences');

/** Renders the draft exactly as it would go out; sends and records nothing. */
export const adminPreviewBroadcast = (payload: { subject: string; body: string }) =>
  fetchJSON<EmailBroadcastPreview>('/api/admin/email/broadcasts/preview', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

/** Sends the draft to the signed-in admin only. */
export const adminSendTestBroadcast = (payload: { subject: string; body: string }) =>
  fetchJSON<{ status: string; to: string }>('/api/admin/email/broadcasts/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

/** 202: the broadcast row comes back as `sending`; delivery continues in the background. */
export const adminSendBroadcast = (payload: { subject: string; body: string; audience: EmailAudienceKey }) =>
  fetchJSON<{ broadcast: EmailBroadcast }>('/api/admin/email/broadcasts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

/** Newest first. */
export const adminListBroadcasts = () =>
  fetchJSON<{ broadcasts: EmailBroadcast[] }>('/api/admin/email/broadcasts');

/** Re-run a stalled/failed/partial broadcast through the per-recipient dedupe (202). */
export const adminResumeBroadcast = (id: string) =>
  fetchJSON<{ broadcast: EmailBroadcast }>(`/api/admin/email/broadcasts/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
  });

// Admin — audit
export const adminAuditLog = (params?: {
  page?: number; page_size?: number; action?: string; target_type?: string; actor_id?: string;
}) => {
  const qp = new URLSearchParams();
  if (params?.page) qp.set('page', String(params.page));
  if (params?.page_size) qp.set('page_size', String(params.page_size));
  if (params?.action) qp.set('action', params.action);
  if (params?.target_type) qp.set('target_type', params.target_type);
  if (params?.actor_id) qp.set('actor_id', params.actor_id);
  const suffix = qp.toString() ? `?${qp.toString()}` : '';
  return fetchJSON<{ entries: AdminAuditEntry[]; total: number; page: number; page_size: number }>(
    `/api/admin/audit${suffix}`,
  );
};

// ── Admin — XP rules and icons ───────────────────────────────────────────────
export const adminListXpRules = () =>
  fetchJSON<{ rules: { key: string; label: string; amount: number; enabled: boolean }[] }>(
    '/api/admin/xp-rules');

export const adminUpdateXpRule = (key: string, patch: { amount?: number; enabled?: boolean }) =>
  fetchJSON<{ updated: boolean }>(`/api/admin/xp-rules/${encodeURIComponent(key)}`, {
    method: 'PATCH', body: JSON.stringify(patch),
  });

export const adminUpdateAchievement = (
  achievementId: string,
  patch: Partial<Pick<Achievement, 'name' | 'description' | 'category' | 'rarity' | 'is_secret'>>
    & { xp_reward?: number; sort_order?: number; status?: 'draft' | 'live' },
) =>
  fetchJSON<{ updated: boolean }>(`/api/admin/achievements/${encodeURIComponent(achievementId)}`, {
    method: 'PATCH', body: JSON.stringify(patch),
  });

export const adminUploadAchievementIcon = (
  achievementId: string, fileBase64: string, contentType: string,
) =>
  fetchJSON<{ icon_url: string }>(
    `/api/admin/achievements/${encodeURIComponent(achievementId)}/icon`, {
      method: 'POST',
      body: JSON.stringify({ file_base64: fileBase64, content_type: contentType }),
    });

// Mirrors backend/services/storage_service.py::ALLOWED_CONTENT_TYPES.
export const COSMETIC_ASSET_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/**
 * Upload an avatar-frame/banner image through the backend
 * (`POST /api/admin/cosmetics/assets`, admin-only, service-role storage).
 * The admin screen used to write to a storage bucket from the browser with
 * the public anon key; nothing in the browser writes to storage now.
 */
export const adminUploadCosmeticAsset = async (file: File): Promise<{ asset_url: string }> => {
  if (file.size > MAX_AVATAR_BYTES) {
    throw new Error(
      `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB — max is ${MAX_AVATAR_BYTES / 1024 / 1024} MB.`,
    );
  }
  if (!COSMETIC_ASSET_TYPES.includes(file.type)) {
    throw new Error('Unsupported image type. Use JPEG, PNG, WebP or GIF.');
  }
  const file_base64 = await readFileAsBase64(file);
  return fetchJSON<{ asset_url: string }>('/api/admin/cosmetics/assets', {
    method: 'POST',
    body: JSON.stringify({ file_base64, content_type: file.type }),
  });
};
