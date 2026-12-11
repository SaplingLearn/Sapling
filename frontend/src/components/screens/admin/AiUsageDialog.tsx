"use client";
import React from "react";
import dynamic from "next/dynamic";
import Dialog from "@/components/Dialog";
import { AiUsageMeter } from "@/components/AiUsageMeter";
import { RetryAlert } from "@/components/RetryAlert";
import { useToast } from "@/components/ToastProvider";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { fieldClass } from "@/components/ui/field";
import { adminAiUser, adminSetAiPlan } from "@/lib/api";
import type { AiLimitMode, AiPlan, AiSpendRow, AiTier, AiTierSlug, AiUserDetail } from "@/lib/aiPlanTypes";
import {
  TIER_ORDER, featureLabel, formatLimit, formatShare, parseUsdInput, tierFallbackName, usedShare,
} from "@/lib/aiPlanFormat";
import { fmtUsd } from "@/lib/money";
import { formatResetAt } from "@/lib/resetTime";
import { humanizeError } from "@/lib/errorMessage";
import { useAnalyticsQuery } from "@/lib/useAdminAnalytics";
import { cn } from "@/lib/cn";
import { Stat } from "./AdminStat";
import { DaySeriesTable } from "./DaySeriesTable";
import { relativeTime } from "./flagLabels";
import t from "./adminTable.module.css";

// The chart loads lazily, as on Admin → Analytics (#122 bundle discipline).
const DayLineChart = dynamic(() => import("@/components/AnalyticsCharts").then((m) => m.DayLineChart), {
  ssr: false,
  loading: () => null,
});

/**
 * One student's AI usage and plan (Admin → Users → "AI usage", and the rows
 * of Admin → Plans). Today's spend against their limit, read fresh as the
 * gate sees it; their plan (tier + limit override), editable; and their
 * spend over the last 30 UTC days by day, feature and model.
 *
 * The open dialog is keyed by the student, so a reply for the previous one
 * lands on a dialog that is gone and never shows under the new name.
 */

export interface AiUsageTarget {
  id: string;
  name?: string | null;
  email?: string | null;
}

const MODE_OPTIONS: { value: AiLimitMode; label: string }[] = [
  { value: "tier", label: "Tier limit" },
  { value: "custom", label: "Custom" },
  { value: "unlimited", label: "No limit" },
];

interface Draft {
  tier: AiTierSlug;
  mode: AiLimitMode;
  amount: string;
  note: string;
}

const draftOf = (d: AiUserDetail): Draft => ({
  tier: d.plan.tier,
  mode: d.plan.limit_mode,
  amount: d.plan.daily_usd_limit === null ? "" : String(d.plan.daily_usd_limit),
  note: d.plan.note ?? "",
});

interface AiUsageDialogProps {
  target: AiUsageTarget | null;
  /** The tier list, for names and limits; the fallback names when absent. */
  tiers?: AiTier[];
  onClose: () => void;
  /** After a plan save, so the opener can refresh its rows. */
  onSaved?: () => void;
}

export function AiUsageDialog({ target, ...rest }: AiUsageDialogProps) {
  if (!target) return null;
  return <OpenAiUsageDialog key={target.id} target={target} {...rest} />;
}

function OpenAiUsageDialog({ target, tiers, onClose, onSaved }: AiUsageDialogProps & { target: AiUsageTarget }) {
  const toast = useToast();
  const [saving, setSaving] = React.useState(false);
  const fetcher = React.useCallback(() => adminAiUser(target.id, 30), [target.id]);
  const detail = useAnalyticsQuery(fetcher, toast.error, "Couldn't load this student's AI usage.");
  const d = detail.data;
  const who = d?.user.name || target.name || d?.user.email || target.email || target.id;

  // The save's reply is the new plan: show it at once, then re-read today's
  // status (a new limit changes it) without blanking the dialog.
  const saved = (plan: AiPlan) => {
    if (d) detail.set({ ...d, plan });
    detail.reload();
    onSaved?.();
  };

  return (
    <Dialog open onClose={onClose} dismissible={!saving} size="lg" title={`AI usage: ${who}`}>
      <div data-testid="admin-ai-usage" className="flex flex-col gap-6">
        {d ? (
          <>
            <TodaySection detail={d} />
            <PlanEditor
              key={`${d.plan.updated_at ?? "default"}|${d.plan.tier}|${d.plan.limit_mode}`}
              detail={d}
              tiers={tiers}
              onSaving={setSaving}
              onSaved={saved}
            />
            <SpendSection detail={d} />
          </>
        ) : detail.error ? (
          <RetryAlert message={detail.error} onRetry={detail.reload} testid="admin-ai-usage-retry" />
        ) : (
          <div className="text-md text-text-muted" role="status">Loading…</div>
        )}
      </div>
    </Dialog>
  );
}

function isDirty(detail: AiUserDetail, draft: Draft, amount: number | null): boolean {
  return draft.tier !== detail.plan.tier
    || draft.mode !== detail.plan.limit_mode
    || (draft.mode === "custom" && amount !== detail.plan.daily_usd_limit)
    || draft.note.trim() !== (detail.plan.note ?? "");
}

function modeHelp(draft: Draft, tierName: string, tierLimit: number | null): string {
  if (draft.mode === "custom") return "This amount replaces the tier's limit. $0 turns AI off for this student.";
  if (draft.mode === "unlimited") return "No daily limit, whatever the tier says.";
  return `${tierName}: ${formatLimit(tierLimit)}.`;
}

function PlanEditor({ detail, tiers, onSaving, onSaved }: {
  detail: AiUserDetail;
  tiers?: AiTier[];
  onSaving: (saving: boolean) => void;
  onSaved: (plan: AiPlan) => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = React.useState<Draft>(() => draftOf(detail));
  const [saving, setSaving] = React.useState(false);
  const amount = parseUsdInput(draft.amount);
  const amountInvalid = draft.mode === "custom" && amount === null;
  const dirty = isDirty(detail, draft, amount);
  const tierName = (slug: AiTierSlug) => tiers?.find((tr) => tr.slug === slug)?.name ?? tierFallbackName(slug);
  const tierLimit = (slug: AiTierSlug) => tiers?.find((tr) => tr.slug === slug)?.daily_usd_limit ?? null;

  const save = async () => {
    if (amountInvalid) return;
    setSaving(true);
    onSaving(true);
    try {
      const { plan } = await adminSetAiPlan(detail.user.id, {
        tier: draft.tier,
        limit_mode: draft.mode,
        daily_usd_limit: draft.mode === "custom" ? amount : null,
        note: draft.note.trim() || null,
      });
      toast.success("Plan saved");
      onSaved(plan);
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't save the plan. Try again."));
    } finally {
      setSaving(false);
      onSaving(false);
    }
  };

  return (
    <section aria-labelledby="ai-usage-plan" className="flex flex-col gap-3">
      <h3 id="ai-usage-plan" className="text-base font-semibold m-0">Plan</h3>
      <Row label="Tier" id="ai-usage-tier">
        <SegmentedControl
          labelledBy="ai-usage-tier"
          testid="admin-ai-usage-tier"
          value={draft.tier}
          onChange={(tier) => setDraft({ ...draft, tier })}
          options={TIER_ORDER.map((slug) => ({ value: slug, label: tierName(slug) }))}
        />
      </Row>
      <Row label="Daily limit" id="ai-usage-mode">
        <SegmentedControl
          labelledBy="ai-usage-mode"
          testid="admin-ai-usage-mode"
          value={draft.mode}
          onChange={(mode) => setDraft({ ...draft, mode })}
          options={MODE_OPTIONS}
        />
      </Row>
      <p className="text-sm text-text-dim m-0" data-testid="admin-ai-usage-mode-help">
        {modeHelp(draft, tierName(draft.tier), tierLimit(draft.tier))}
      </p>
      {draft.mode === "custom" && (
        <label className="flex flex-col gap-1 max-w-50">
          <span className="text-sm text-text-dim">Dollars a day</span>
          <input
            className={cn(fieldClass, amountInvalid && draft.amount !== "" && "border-err")}
            inputMode="decimal"
            data-testid="admin-ai-usage-amount"
            value={draft.amount}
            placeholder="2.00"
            onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
            aria-invalid={amountInvalid || undefined}
          />
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-sm text-text-dim">Note for other admins (optional)</span>
        <input
          className={fieldClass}
          maxLength={500}
          data-testid="admin-ai-usage-note"
          value={draft.note}
          onChange={(e) => setDraft({ ...draft, note: e.target.value })}
        />
      </label>
      <div className="flex gap-2 items-center">
        <Button
          size="sm"
          variant="primary"
          data-testid="admin-ai-usage-save"
          disabled={!dirty || amountInvalid || saving}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : "Save plan"}
        </Button>
        {detail.plan.updated_at && (
          <span className="text-sm text-text-muted" title={new Date(detail.plan.updated_at).toLocaleString()}>
            Last changed {relativeTime(detail.plan.updated_at)}
          </span>
        )}
      </div>
    </section>
  );
}

function Row({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 flex-wrap">
      <span id={id} className="text-md w-24 shrink-0">{label}</span>
      {children}
    </div>
  );
}

function TodaySection({ detail }: { detail: AiUserDetail }) {
  const st = detail.status;
  return (
    <section aria-labelledby="ai-usage-today" className="flex flex-col gap-2">
      <h3 id="ai-usage-today" className="text-base font-semibold m-0">Today</h3>
      {!detail.all_features && (
        <p className="text-sm text-text-dim m-0" data-testid="admin-ai-usage-loop-only">
          This limit applies to the tutor and its learning tools only: the llm_budget flag is off
          for this student.
        </p>
      )}
      {st === null ? (
        <p className="text-sm text-text-muted m-0">Today&apos;s spend couldn&apos;t be read.</p>
      ) : (
        <TodayNumbers used={st.used_usd} limit={st.limit_usd} resetAt={st.reset_at} />
      )}
    </section>
  );
}

function TodayNumbers({ used, limit, resetAt }: { used: number; limit: number | null; resetAt: string }) {
  const share = usedShare(used, limit);
  return (
    <>
      <div className="flex items-baseline gap-2 flex-wrap" data-testid="admin-ai-usage-today">
        <span className="text-3xl font-semibold tabular-nums">{fmtUsd(used)}</span>
        <span className="text-md text-text-dim">
          {limit === null ? "spent, no daily limit" : `of ${fmtUsd(limit)}`}
          {share !== null && ` (${formatShare(share)})`}
        </span>
      </div>
      {share !== null && <AiUsageMeter share={share} label="Today's AI spend against the daily limit" />}
      <span className="text-sm text-text-muted">Resets at {formatResetAt(resetAt)} your time (midnight UTC).</span>
    </>
  );
}

const fmtCount = (v: number) => v.toLocaleString("en-US");

function SpendSection({ detail }: { detail: AiUserDetail }) {
  const sp = detail.spend;
  // The backend zero-fills every day of the window.
  const cost = sp.series.map((day) => ({ date: day.date, value: day.usd }));
  const calls = sp.series.map((day) => ({ date: day.date, value: day.calls }));
  const tokens = sp.series.map((day) => ({ date: day.date, value: day.tokens }));
  return (
    <section aria-labelledby="ai-usage-spend" className="flex flex-col gap-3">
      <h3 id="ai-usage-spend" className="text-base font-semibold m-0">Last {sp.days} days</h3>
      <div className={cn(t.stats, "mb-0")} data-testid="admin-ai-usage-totals">
        <Stat label={`Last ${sp.days} days`} value={fmtUsd(sp.totals.usd)} />
        <Stat label="This month (UTC)" value={fmtUsd(sp.month_usd)} />
        <Stat label="All time" value={fmtUsd(sp.all_time_usd)} />
      </div>
      {sp.series.some((day) => day.usd > 0) && (
        <div data-testid="admin-ai-usage-bars">
          <DayLineChart
            points={cost}
            color="var(--brand-forest)"
            fillColor="var(--sap-100)"
            ariaLabel="AI cost per day"
            format={fmtUsd}
            height={120}
          />
          <DaySeriesTable
            label="AI cost per day"
            columns={[
              { label: "Calls", points: calls, format: fmtCount },
              { label: "Tokens", points: tokens, format: fmtCount },
              { label: "Cost", points: cost, format: fmtUsd },
            ]}
          />
        </div>
      )}
      <SpendTable title="By feature" rows={sp.by_feature} label={featureLabel} testid="admin-ai-usage-features" />
      <SpendTable title="By model" rows={sp.by_model} label={(k) => k || "Unknown"} testid="admin-ai-usage-models" />
    </section>
  );
}

const TH = "py-1.5 px-3 font-medium text-text-muted";
const TD = "py-1.5 px-3";
// A number column: right-aligned in tabular figures (adminTable.module.css `.num`).
const NUM = "text-right tabular-nums";

function SpendTable({ title, rows, label, testid }: {
  title: string;
  rows: AiSpendRow[];
  label: (key: string) => string;
  testid: string;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-text-muted m-0" data-testid={testid}>{title}: no AI use in this window.</p>;
  }
  return (
    <div className="overflow-x-auto" data-testid={testid}>
      <table className="w-full border-collapse text-md">
        <caption className="text-left text-sm font-medium text-text-dim pb-1">{title}</caption>
        <thead>
          <tr className="bg-bg-subtle">
            <th scope="col" className={cn(TH, "text-left")}>Name</th>
            <th scope="col" className={cn(TH, NUM)}>Cost</th>
            <th scope="col" className={cn(TH, NUM)}>Calls</th>
            <th scope="col" className={cn(TH, NUM)}>Tokens</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-t-border">
              <td className={TD}>{label(r.key)}</td>
              <td className={cn(TD, NUM)}>{fmtUsd(r.usd)}</td>
              <td className={cn(TD, NUM)}>{fmtCount(r.calls)}</td>
              <td className={cn(TD, NUM)}>{fmtCount(r.tokens)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
