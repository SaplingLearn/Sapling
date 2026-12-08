"use client";
import React from "react";
import { AiUsageMeter } from "@/components/AiUsageMeter";
import { RetryAlert } from "@/components/RetryAlert";
import { useToast } from "@/components/ToastProvider";
import { Button } from "@/components/ui/Button";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import { fieldClass } from "@/components/ui/field";
import { adminAiTiers, adminAiTopSpenders, adminSetAiTier } from "@/lib/api";
import type { AiTier, AiTiersView, AiTopSpender, AiTopSpenders } from "@/lib/aiPlanTypes";
import { formatLimit, formatShare, limitModeLabel, parseUsdInput, usedShare } from "@/lib/aiPlanFormat";
import { fmtUsd } from "@/lib/money";
import { plural } from "@/lib/plural";
import { humanizeError } from "@/lib/errorMessage";
import { useAnalyticsQuery, type AnalyticsQuery } from "@/lib/useAdminAnalytics";
import { cn } from "@/lib/cn";
import { AiPlansTabSkeleton, AiSpendTableSkeleton } from "./AdminSkeletons";
import { AiUsageDialog, type AiUsageTarget } from "./AiUsageDialog";
import { TierChip } from "./TierChip";

/**
 * Admin → Plans: the three AI tiers (Free / Plus / Pro) and the daily dollar
 * limit each gives, editable; and who spent the most on AI today (or over the
 * last 7 or 30 days), each row opening that student's usage and plan.
 * Backend: routes/admin_llm.py over services/ai_plans/. A limit always caps
 * the learning loop (services/ai_budget.py); the `llm_budget` flag extends it
 * to every AI feature, and the banner says so while the flag is off.
 *
 * Both reads go through `useAnalyticsQuery`: the newest request wins (a slow
 * "Today" reply never lands over the "30 days" table), a first-load failure
 * is a "Try again" box, and a failed reload after that keeps what is on
 * screen and says so in a toast (#463).
 */

const WINDOWS = [
  { value: 1, label: "Today" },
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
];

export function AiPlansTab() {
  const toast = useToast();
  const [days, setDays] = React.useState(1);
  const [open, setOpen] = React.useState<AiUsageTarget | null>(null);
  const tiers = useAnalyticsQuery(adminAiTiers, toast.error, "Couldn't load the AI tiers.");
  const fetchSpend = React.useCallback(() => adminAiTopSpenders({ days, limit: 50 }), [days]);
  const spend = useAnalyticsQuery(fetchSpend, toast.error, "Couldn't load AI spend.");

  // The first tier read draws the whole tab; the spend table has its own.
  if (!tiers.data && !tiers.error) return <AiPlansTabSkeleton />;
  const view = tiers.data;

  return (
    <div className="flex flex-col gap-8" data-testid="admin-ai-plans">
      {view && view.flag !== "on" && (
        <InlineBanner tone="neutral" testid="admin-ai-plans-loop-only">
          Limits apply to the tutor and its learning tools only. Turn on the llm_budget flag under
          Flags to apply them to every AI feature, including quizzes, notes and uploads.
        </InlineBanner>
      )}

      <section aria-labelledby="admin-ai-tiers-title" className="flex flex-col gap-3">
        <div>
          <h2 id="admin-ai-tiers-title" className="text-lg font-semibold m-0">Tiers</h2>
          <p className="text-sm text-text-dim mt-1 mb-0">
            Each tier sets a daily AI limit in dollars, reset at midnight UTC. Everyone starts on Free;
            change a student&apos;s tier from their AI usage.
          </p>
        </div>
        {view ? (
          <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
            {view.tiers.map((tier) => (
              <TierCard key={tier.slug} tier={tier} onSaved={tiers.set} />
            ))}
          </div>
        ) : (
          <RetryAlert message={tiers.error ?? ""} onRetry={tiers.reload} testid="admin-ai-tiers-retry" />
        )}
      </section>

      <section aria-labelledby="admin-ai-spend-title" className="flex flex-col gap-3">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h2 id="admin-ai-spend-title" className="text-lg font-semibold m-0">Top spenders</h2>
            <p className="text-sm text-text-dim mt-1 mb-0">Students by AI cost at list price.</p>
          </div>
          <SegmentedControl
            ariaLabel="Spend window"
            testid="admin-ai-spend-window"
            value={days}
            onChange={setDays}
            options={WINDOWS}
          />
        </div>
        <SpendersTable spend={spend} onOpen={setOpen} />
      </section>

      <AiUsageDialog
        target={open}
        tiers={view?.tiers}
        onClose={() => setOpen(null)}
        onSaved={() => { tiers.reload(); spend.reload(); }}
      />
    </div>
  );
}

function TierCard({ tier, onSaved }: { tier: AiTier; onSaved: (v: AiTiersView) => void }) {
  const toast = useToast();
  const [editing, setEditing] = React.useState(false);
  const [name, setName] = React.useState(tier.name);
  const [amount, setAmount] = React.useState("");
  const [unlimited, setUnlimited] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const start = () => {
    setName(tier.name);
    setAmount(tier.daily_usd_limit === null ? "" : String(tier.daily_usd_limit));
    setUnlimited(tier.daily_usd_limit === null);
    setEditing(true);
  };
  const parsed = parseUsdInput(amount);
  const invalid = !name.trim() || (!unlimited && parsed === null);

  const save = async () => {
    if (invalid) return;
    setSaving(true);
    try {
      onSaved(await adminSetAiTier(tier.slug, { name: name.trim(), daily_usd_limit: unlimited ? null : parsed }));
      toast.success(`${name.trim()} saved`);
      setEditing(false);
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't save the tier. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const who = tier.slug === "free"
    ? `${tier.students} with a stored plan, plus everyone else`
    : plural(tier.students, "student");

  return (
    <div className="card p-4 flex flex-col gap-2" data-testid={`admin-ai-tier-${tier.slug}`}>
      {editing ? (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-text-dim">Name</span>
            <input className={fieldClass} value={name} maxLength={40} onChange={(e) => setName(e.target.value)}
              data-testid={`admin-ai-tier-${tier.slug}-name`} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-text-dim">Dollars a day</span>
            <input className={cn(fieldClass, !unlimited && amount !== "" && parsed === null && "border-err")}
              inputMode="decimal" value={unlimited ? "" : amount} disabled={unlimited} placeholder="2.00"
              onChange={(e) => setAmount(e.target.value)} data-testid={`admin-ai-tier-${tier.slug}-amount`} />
          </label>
          <div className="flex items-center gap-2 text-md">
            <Switch checked={unlimited} onChange={setUnlimited} label="No limit"
              testid={`admin-ai-tier-${tier.slug}-unlimited`} />
            <span aria-hidden>No limit</span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={invalid || saving}
              onClick={() => void save()} data-testid={`admin-ai-tier-${tier.slug}-save`}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => setEditing(false)}
              data-testid={`admin-ai-tier-${tier.slug}-cancel`}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-2">
            <span className="h-serif text-2xl">{tier.name}</span>
            <Button size="sm" variant="ghost" onClick={start} data-testid={`admin-ai-tier-${tier.slug}-edit`}>
              Edit
            </Button>
          </div>
          <span className="text-lg font-semibold tabular-nums" data-testid={`admin-ai-tier-${tier.slug}-limit`}>
            {formatLimit(tier.daily_usd_limit)}
          </span>
          <span className="text-sm text-text-dim">{who}</span>
        </>
      )}
    </div>
  );
}

const TH = "py-2.5 px-4 font-medium text-text-muted whitespace-nowrap";
const TD = "py-2.5 px-4";
// A number column: right-aligned in tabular figures (adminTable.module.css `.num`).
const NUM = "text-right tabular-nums whitespace-nowrap";

function SpendersTable({ spend, onOpen }: {
  spend: AnalyticsQuery<AiTopSpenders>;
  onOpen: (t: AiUsageTarget) => void;
}) {
  const data = spend.data;
  if (!data) {
    return spend.error
      ? <RetryAlert message={spend.error} onRetry={spend.reload} testid="admin-ai-spend-retry" />
      : <AiSpendTableSkeleton />;
  }
  if (data.users.length === 0) {
    return (
      <div className="card p-6 text-md text-text-muted" data-testid="admin-ai-spend-empty">
        No AI use {data.days === 1 ? "today" : `in the last ${data.days} days`}.
      </div>
    );
  }
  const today = data.days === 1;
  const cols = [
    { label: "Student" },
    { label: "Plan" },
    { label: today ? "Spent today" : "Spent", num: true },
    { label: "Daily limit", num: true },
    ...(today ? [{ label: "Used" }] : []),
    { label: "" },
  ];
  return (
    <div className="card p-0 overflow-x-auto" aria-busy={spend.loading || undefined}>
      <table className="w-full border-collapse text-md" data-testid="admin-ai-spend-table">
        <thead>
          <tr className="bg-bg-subtle">
            {cols.map((c, i) => (
              <th key={i} scope="col" className={cn(TH, c.num ? NUM : "text-left")}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.users.map((u) => <SpenderRow key={u.user_id} u={u} today={today} onOpen={onOpen} />)}
        </tbody>
      </table>
    </div>
  );
}

function SpenderRow({ u, today, onOpen }: { u: AiTopSpender; today: boolean; onOpen: (t: AiUsageTarget) => void }) {
  const share = usedShare(u.usd, u.limit_usd);
  return (
    <tr className="border-t border-t-border" data-testid={`admin-ai-spend-row-${u.user_id}`}>
      <td className={cn(TD, "max-w-60")}>
        <div className="truncate font-medium" title={u.name ?? undefined}>{u.name || u.email || u.user_id}</div>
        {u.name && u.email && <div className="truncate text-sm text-text-muted" title={u.email}>{u.email}</div>}
      </td>
      <td className={cn(TD, "whitespace-nowrap")}>
        <TierChip tier={u.tier} name={u.tier_name} />
        {u.limit_mode !== "tier" && <span className="text-sm text-text-muted ml-2">{limitModeLabel(u.limit_mode)}</span>}
      </td>
      <td className={cn(TD, NUM)}>{fmtUsd(u.usd)}</td>
      <td className={cn(TD, NUM, "text-text-dim")}>{formatLimit(u.limit_usd)}</td>
      {today && (
        <td className={cn(TD, "min-w-30")}>
          {share === null ? (
            <span className="text-sm text-text-muted">—</span>
          ) : (
            <div className="flex items-center gap-2">
              <AiUsageMeter share={share} size="sm" label={`${u.name || u.user_id}: today's AI spend against the limit`} />
              <span className="text-sm tabular-nums w-10 text-right">{formatShare(share)}</span>
            </div>
          )}
        </td>
      )}
      <td className={cn(TD, "text-right")}>
        <Button size="sm" variant="ghost" data-testid={`admin-ai-spend-open-${u.user_id}`}
          onClick={() => onOpen({ id: u.user_id, name: u.name, email: u.email })}>
          Details
        </Button>
      </td>
    </tr>
  );
}
