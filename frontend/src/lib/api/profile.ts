import { fetchJSON, readFileAsBase64 } from './client';
import type {
  Achievement,
  Cosmetic,
  CosmeticType,
  UserAchievement,
  UserCosmetic,
  UserProfile,
  UserRole,
  UserSettings,
} from '@/lib/types';

// The student's own profile, settings, cosmetics, achievements and avatar,
// and account deletion/export — backend/routes/profile.py over services/profile/.

export const fetchPublicProfile = (userId: string) =>
  fetchJSON<UserProfile>(`/api/profile/${userId}`);

export const checkUsername = (username: string, userId?: string) =>
  fetchJSON<{ available: boolean; reason?: 'taken' | 'invalid' | 'self' }>(
    `/api/profile/username/check?username=${encodeURIComponent(username)}${userId ? `&user_id=${encodeURIComponent(userId)}` : ''}`,
  );

export const setFeaturedAchievements = (userId: string, achievementIds: string[]) =>
  fetchJSON<{ updated: boolean }>(`/api/profile/${userId}/featured-achievements?user_id=${encodeURIComponent(userId)}`, {
    method: 'POST',
    body: JSON.stringify({ achievement_ids: achievementIds }),
  });

export const setFeaturedRole = (userId: string, roleId: string | null) =>
  fetchJSON<{ updated: boolean }>(`/api/profile/${userId}/featured-role?user_id=${encodeURIComponent(userId)}`, {
    method: 'POST',
    body: JSON.stringify({ role_id: roleId }),
  });

export const exportData = (userId: string) =>
  fetchJSON<Record<string, unknown>>(`/api/profile/${userId}/export?user_id=${encodeURIComponent(userId)}`, {
    method: 'POST',
  });

export const updateProfile = (userId: string, data: Partial<UserProfile>) =>
  fetchJSON<{ updated: boolean }>(`/api/profile/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });

export const fetchSettings = (userId: string) =>
  fetchJSON<UserSettings>(`/api/profile/${userId}/settings?user_id=${encodeURIComponent(userId)}`);

export const updateSettings = (userId: string, data: Partial<UserSettings>) =>
  fetchJSON<UserSettings>(`/api/profile/${userId}/settings?user_id=${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });

export const equipCosmetic = (userId: string, slot: CosmeticType, cosmeticId: string | null) =>
  fetchJSON<{ equipped: boolean }>(`/api/profile/${userId}/equip?user_id=${encodeURIComponent(userId)}`, {
    method: 'POST',
    body: JSON.stringify({ slot, cosmetic_id: cosmeticId }),
  });

export const fetchAchievements = (userId: string) =>
  fetchJSON<{ earned: UserAchievement[]; available: Achievement[] }>(`/api/profile/${userId}/achievements`);

export const fetchCosmetics = (userId: string) =>
  fetchJSON<{ cosmetics: Record<CosmeticType, UserCosmetic[]>; equipped: Record<string, any> }>(
    `/api/profile/${userId}/cosmetics?user_id=${encodeURIComponent(userId)}`
  );

export interface CatalogCosmetic extends Cosmetic {
  unlock_source?: string | null;
  owned: boolean;
}

export const fetchCosmeticsCatalog = (userId: string) =>
  fetchJSON<{ catalog: Record<CosmeticType, CatalogCosmetic[]> }>(
    `/api/profile/${userId}/cosmetics/catalog?user_id=${encodeURIComponent(userId)}`
  );

export const fetchRoles = (userId: string) =>
  fetchJSON<{ roles: UserRole[] }>(`/api/profile/${userId}/roles`);

export const deleteAccount = (userId: string, confirmation: string) =>
  fetchJSON<{ deleted: boolean }>(`/api/profile/${userId}/account?user_id=${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmation }),
  });

// Mirrors backend/config.py::MAX_AVATAR_SIZE. Kept as a const so the
// guard below doesn't depend on Settings.tsx remembering to check
// size first — every caller of uploadAvatar gets the same protection.
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export const uploadAvatar = async (userId: string, file: File): Promise<{ avatar_url: string }> => {
  // Size-check BEFORE the base64 encode. Reading a 50 MB file just to
  // throw it out is wasted CPU + memory. Settings.tsx already
  // pre-checks size for the toast UX, but a future caller (admin
  // bulk tool, recovery script) could easily bypass that and we'd
  // still want the guard.
  if (file.size > MAX_AVATAR_BYTES) {
    throw new Error(
      `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB — max is ${MAX_AVATAR_BYTES / 1024 / 1024} MB.`,
    );
  }
  // POST as JSON+base64 instead of multipart/form-data. The multipart
  // path was silently failing in some browser configurations with
  // `TypeError: Failed to fetch` (no response, request aborted before
  // reaching the server). JSON requests work in every environment
  // that already runs the rest of the profile API successfully, so
  // routing the avatar through the same shape eliminates the failure
  // class entirely.
  const file_b64 = await readFileAsBase64(file);
  return fetchJSON<{ avatar_url: string }>(`/api/profile/${encodeURIComponent(userId)}/avatar`, {
    method: 'POST',
    body: JSON.stringify({ file_b64, content_type: file.type || 'image/png' }),
  });
};
