"use client";
import React from "react";
import { AiUsageMeter } from "@/components/AiUsageMeter";
import { RetryAlert } from "@/components/RetryAlert";
import { fetchMyAiPlan } from "@/lib/api";
import type { StudentAiPlan } from "@/lib/aiPlanTypes";
import { formatShare } from "@/lib/aiPlanFormat";
import { aiLimitReachedMessage, formatResetAt } from "@/lib/resetTime";
import { useAnalyticsQuery } from "@/lib/useAdminAnalytics";
import { SectionHeader } from "./SectionHeader";

/**
 * Settings → AI plan: the student's tier and how much of today's AI limit
 * they have used, as a share (never dollars, owner decision 2026-12-07).
 * Plans are set by Sapling's admins; there is nothing to change here, so the
 * section only reports. Backend: GET /api/profile/{id}/ai-plan.
 */
export function AiPlanSection({ userId }: { userId: string }) {
  const fetcher = React.useCallback(() => fetchMyAiPlan(userId), [userId]);
  const plan = useAnalyticsQuery(fetcher, undefined, "Your plan couldn't be loaded.");

  return (
    <div className="max-w-150" data-testid="settings-ai-plan">
      <SectionHeader
        title="AI plan"
        lead="Your plan sets how much AI help you can use each day."
      />
      {plan.data ? (
        <PlanBody plan={plan.data} />
      ) : plan.error ? (
        <RetryAlert message={plan.error} onRetry={plan.reload} testid="settings-ai-plan-retry" />
      ) : (
        <div className="text-md text-text-muted" role="status">Loading…</div>
      )}
    </div>
  );
}

function PlanBody({ plan }: { plan: StudentAiPlan }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm text-text-dim">Current plan</span>
        <span className="h-serif text-4xl" data-testid="settings-ai-plan-tier">{plan.tier_name}</span>
      </div>
      <UsageLine plan={plan} />
      <p className="text-sm text-text-muted m-0">Plans are set by the Sapling team.</p>
    </div>
  );
}

function UsageLine({ plan }: { plan: StudentAiPlan }) {
  if (plan.unlimited || plan.used_fraction === null) {
    return (
      <p className="text-md m-0" data-testid="settings-ai-plan-no-limit">
        Your plan has no daily limit.
      </p>
    );
  }
  if (plan.used_fraction >= 1) {
    return (
      <div className="flex flex-col gap-2" data-testid="settings-ai-plan-usage">
        <AiUsageMeter share={1} label="Today's AI use" />
        {/* The tutor's pause says it in the same words (BudgetPausedBanner). */}
        <p className="text-md m-0">{aiLimitReachedMessage(plan.reset_at)}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2" data-testid="settings-ai-plan-usage">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-md">{formatShare(plan.used_fraction)} of today&apos;s AI used</span>
        <span className="text-sm text-text-muted">Resets at {formatResetAt(plan.reset_at)}</span>
      </div>
      <AiUsageMeter share={plan.used_fraction} label="Today's AI use" />
    </div>
  );
}
