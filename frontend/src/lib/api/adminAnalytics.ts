import { fetchJSON } from './client';
import type {
  AdminAuditSample,
  AdminCheckItemQueue,
  AdminItemStatsReport,
  CheckItemAuditVerdict,
  CheckItemKeyStatus,
} from '@/lib/adminCheckItemTypes';
import type {
  AnalyticsBucket,
  AnalyticsOverview,
  ErrorsPageData,
  LearningLoopKpisData,
  LlmCostData,
  LlmCostGroupBy,
  UsageByUserData,
  UsageSummaryData,
} from '@/lib/types';

// Admin analytics rollups (#121) and the learning-loop check-item review
// queue, key audit and item statistics — backend/routes/admin_analytics.py and
// routes/admin_check_items.py.

// Admin — analytics
export const adminAnalyticsOverview = () =>
  fetchJSON<AnalyticsOverview>('/api/admin/analytics/overview');

// Admin — analytics rollups (#121, over the #120 API). Params the caller
// leaves unset are omitted so the backend defaults stay server-owned
// (last 30 days, group_by=feature, no series).
const analyticsQuery = (params?: Record<string, string | number | undefined>) => {
  const qp = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== '') qp.set(k, String(v));
  }
  const s = qp.toString();
  return s ? `?${s}` : '';
};

export const adminUsageSummary = (params?: { from?: string; to?: string; bucket?: AnalyticsBucket }) =>
  fetchJSON<UsageSummaryData>(`/api/admin/analytics/usage/summary${analyticsQuery(params)}`);

export const adminUsageByUser = (params?: { from?: string; to?: string; limit?: number; offset?: number }) =>
  fetchJSON<UsageByUserData>(`/api/admin/analytics/usage/by-user${analyticsQuery(params)}`);

export const adminLlmCost = (params?: {
  from?: string; to?: string; group_by?: LlmCostGroupBy; bucket?: AnalyticsBucket;
}) =>
  fetchJSON<LlmCostData>(`/api/admin/analytics/llm/cost${analyticsQuery(params)}`);

export const adminErrors = (params?: {
  from?: string; to?: string; limit?: number; offset?: number; bucket?: AnalyticsBucket;
}) =>
  fetchJSON<ErrorsPageData>(`/api/admin/analytics/errors${analyticsQuery(params)}`);

// spec §10 / A110: the learning loop's KPIs, gates and BKT calibration
export const adminLearningLoopKpis = (params?: { from?: string; to?: string }) =>
  fetchJSON<LearningLoopKpisData>(`/api/admin/analytics/learning-loop${analyticsQuery(params)}`);

// Admin — learning-loop check-item review queue (spec §13 A113), the human
// audit of its keys (A124) and the empirical item statistics (A131); the wire
// types and what each field means live in adminCheckItemTypes.ts.
export type * from '@/lib/adminCheckItemTypes';
export const adminCheckItemQueue = () =>
  fetchJSON<AdminCheckItemQueue>('/api/admin/check-items/queue');
/** `restored`: the item was held (a quarantine, A123, or a key hold, A124)
 *  and the approval serves it to students again. */
export const adminApproveCheckItem = (itemId: string) =>
  fetchJSON<{ id: string; status: 'approved'; restored: boolean }>(
    `/api/admin/check-items/${encodeURIComponent(itemId)}/approve`,
    { method: 'POST' },
  );
/** Spec §13 A123: a retire voids every student's results on the question
 *  (`voided` rows, `students` recomputed), then deletes it (`items` rows). */
export const adminRetireCheckItem = (itemId: string) =>
  fetchJSON<{ id: string; status: 'retired'; items: number; students: number; voided: number }>(
    `/api/admin/check-items/${encodeURIComponent(itemId)}/retire`,
    { method: 'POST' },
  );

export const adminCheckItemAuditSample = (courseId: string, n?: number) =>
  fetchJSON<AdminAuditSample>(
    `/api/admin/check-items/audit/sample?course_id=${encodeURIComponent(courseId)}` +
      (n ? `&n=${n}` : ''),
  );
export const adminAuditCheckItem = (itemId: string, verdict: CheckItemAuditVerdict) =>
  fetchJSON<{ id: string; verdict: CheckItemAuditVerdict; key_status: CheckItemKeyStatus; held: boolean }>(
    `/api/admin/check-items/${encodeURIComponent(itemId)}/audit`,
    { method: 'POST', body: JSON.stringify({ verdict }) },
  );

export const adminCheckItemStats = (courseId: string) =>
  fetchJSON<AdminItemStatsReport>(`/api/admin/check-items/stats?course_id=${encodeURIComponent(courseId)}`);
