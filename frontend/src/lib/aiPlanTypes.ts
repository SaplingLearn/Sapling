// AI plans (backend services/ai_plans/, routes/admin_llm.py, and
// GET /api/profile/{id}/ai-plan): Free / Plus / Pro tiers with a daily AI
// limit in US dollars, a per-student override, and per-student spend.
// `daily_usd_limit` / `limit_usd`: null = unlimited, 0 = no AI work at all.

export type AiTierSlug = "free" | "plus" | "pro";
export type AiLimitMode = "tier" | "custom" | "unlimited";

export interface AiTier {
  slug: AiTierSlug;
  name: string;
  daily_usd_limit: number | null;
  position: number;
  updated_by: string | null;
  updated_at: string | null;
  /** false: no row is stored and this shows the seeded values. */
  stored: boolean;
  /** Students with a stored plan on this tier. Free also holds everyone
   *  with no plan, whom this does not count. */
  students: number;
}

export interface AiTiersView {
  /** The `llm_budget` flag's global variant: "on" = limits cover every AI
   *  feature; otherwise only the learning loop (tutor, session close,
   *  checklists, check-item drafting), which is always capped. */
  flag: string;
  tiers: AiTier[];
}

export interface AiPlan {
  user_id: string;
  tier: AiTierSlug;
  limit_mode: AiLimitMode;
  daily_usd_limit: number | null;
  note: string | null;
  updated_by: string | null;
  updated_at: string | null;
  /** false: the student has no stored plan (Free, tier limit). */
  stored: boolean;
}

export interface AiPlanInput {
  tier: AiTierSlug;
  limit_mode: AiLimitMode;
  daily_usd_limit: number | null;
  note: string | null;
}

/** Today's spend against the limit, as the gate sees it. */
export interface AiSpendStatus {
  tier: AiTierSlug;
  tier_name: string;
  limit_mode: AiLimitMode;
  limit_usd: number | null;
  used_usd: number;
  /** Where the limit came from: "user", "tier:plus", "tier:free:builtin". */
  source: string;
  exceeded: boolean;
  reset_at: string;
}

export interface AiSpendRow {
  key: string;
  usd: number;
  tokens: number;
  calls: number;
}

export interface AiSpendDay {
  date: string;
  usd: number;
  tokens: number;
  calls: number;
}

export interface AiUserSpend {
  user_id: string;
  days: number;
  from: string;
  to: string;
  series: AiSpendDay[];
  by_feature: AiSpendRow[];
  by_model: AiSpendRow[];
  totals: { usd: number; tokens: number; calls: number };
  month_usd: number;
  all_time_usd: number;
  all_time_calls: number;
  first_call_at: string | null;
}

export interface AiUserDetail {
  user: { id: string; name: string | null; email: string | null };
  plan: AiPlan;
  /** null when the status read failed; the rest still loads. */
  status: AiSpendStatus | null;
  /** Whether the `llm_budget` flag extends the limit to every AI feature for
   *  this student (the learning loop is always capped). */
  all_features: boolean;
  spend: AiUserSpend;
}

export interface AiTopSpender {
  user_id: string;
  name: string | null;
  email: string | null;
  tier: AiTierSlug;
  tier_name: string;
  limit_mode: AiLimitMode;
  limit_usd: number | null;
  source: string | null;
  usd: number;
  tokens: number;
  calls: number;
}

export interface AiTopSpenders {
  days: number;
  from: string | null;
  all_features: boolean;
  users: AiTopSpender[];
}

/** The student's own plan: a fraction of today's limit, never dollars. */
export interface StudentAiPlan {
  tier: AiTierSlug;
  tier_name: string;
  unlimited: boolean;
  custom_limit: boolean;
  /** 0..1; null when unlimited; 1 for a $0 limit. */
  used_fraction: number | null;
  reset_at: string;
}
