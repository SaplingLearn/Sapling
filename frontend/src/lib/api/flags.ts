import { fetchJSON } from './client';
import type { AdminFlag, FlagRule } from '@/lib/adminFlags';

// Feature flags from the admin side (#620, ADR 0029):
// backend/routes/admin_flags.py over services/feature_flags.py. The read side
// the app itself uses lives in lib/flags.ts.

export type { AdminFlag, AdminFlagTarget, FlagRule } from '@/lib/adminFlags';

export const adminListFlags = () => fetchJSON<{ flags: AdminFlag[] }>('/api/admin/flags');

export const adminUpdateFlag = (
  key: string,
  body: { default_variant?: string; rollout_percent?: number; rollout_variant?: string | null },
) =>
  fetchJSON<{ flag: AdminFlag }>(`/api/admin/flags/${encodeURIComponent(key)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

export const adminUpsertFlagTarget = (
  key: string,
  body: { target_type: 'user' | 'role'; target_id: string; variant: string },
) =>
  fetchJSON<{ flag: AdminFlag }>(`/api/admin/flags/${encodeURIComponent(key)}/targets`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });

export const adminDeleteFlagTarget = (key: string, type: 'user' | 'role', id: string) =>
  fetchJSON<{ flag: AdminFlag }>(
    `/api/admin/flags/${encodeURIComponent(key)}/targets/${type}/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

export const adminExplainFlag = (key: string, userId: string) =>
  fetchJSON<FlagRule>(
    `/api/admin/flags/${encodeURIComponent(key)}/explain?user_id=${encodeURIComponent(userId)}`,
  );
