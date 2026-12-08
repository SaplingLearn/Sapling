import { fetchJSON } from './client';
import type {
  AiPlan,
  AiPlanInput,
  AiTierSlug,
  AiTiersView,
  AiTopSpenders,
  AiUserDetail,
  StudentAiPlan,
} from '@/lib/aiPlanTypes';

// AI plans: backend routes/admin_llm.py (admin, /api/admin/llm) over
// services/ai_plans/, and the student's own plan on routes/profile.py.
// The two writes need the admin step-up: an old session gets 401
// `reauth_required`, which fetchJSON turns into the "sign in again" banner.

export const adminAiTiers = () => fetchJSON<AiTiersView>('/api/admin/llm/tiers');

export const adminSetAiTier = (slug: AiTierSlug, body: { name: string; daily_usd_limit: number | null }) =>
  fetchJSON<AiTiersView>(`/api/admin/llm/tiers/${slug}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });

/** Top spenders over the last `days` UTC days (1 = today). */
export const adminAiTopSpenders = (params?: { days?: number; limit?: number }) => {
  const qp = new URLSearchParams();
  if (params?.days) qp.set('days', String(params.days));
  if (params?.limit) qp.set('limit', String(params.limit));
  const suffix = qp.toString() ? `?${qp.toString()}` : '';
  return fetchJSON<AiTopSpenders>(`/api/admin/llm/spend/top${suffix}`);
};

export const adminAiUser = (userId: string, days = 30) =>
  fetchJSON<AiUserDetail>(`/api/admin/llm/users/${encodeURIComponent(userId)}?days=${days}`);

export const adminSetAiPlan = (userId: string, plan: AiPlanInput) =>
  fetchJSON<{ plan: AiPlan }>(`/api/admin/llm/users/${encodeURIComponent(userId)}/plan`, {
    method: 'PUT',
    body: JSON.stringify(plan),
  });

/** The signed-in student's plan (Settings → AI plan). */
export const fetchMyAiPlan = (userId: string) =>
  fetchJSON<StudentAiPlan>(`/api/profile/${encodeURIComponent(userId)}/ai-plan`);
