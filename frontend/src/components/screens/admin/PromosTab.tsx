"use client";
import React from "react";
import Dialog from "@/components/Dialog";
import { AiUsageMeter } from "@/components/AiUsageMeter";
import { RetryAlert } from "@/components/RetryAlert";
import { useToast } from "@/components/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { Switch } from "@/components/ui/Switch";
import {
  adminPromoCards, adminPromoClaims, adminUpdatePromoCard,
  type AdminPromoCard, type AdminPromoClaim,
} from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { plural } from "@/lib/plural";
import { useAnalyticsQuery } from "@/lib/useAdminAnalytics";
import { tierFallbackName } from "@/lib/aiPlanFormat";
import { cn } from "@/lib/cn";
import { AiSpendTableSkeleton } from "./AdminSkeletons";
import { relativeTime } from "./flagLabels";
import { PromoCardDialog, cardUrl, type PromoDialogTarget } from "./PromoCardDialog";
import { TierChip } from "./TierChip";

/**
 * Admin → Promos: the launch promo cards (/card). Each card shows its tier,
 * premium spots used of total, how many accounts claimed it and whether it
 * works right now; the switch turns a card on or off at once, Edit changes
 * the rest, and Claims lists who claimed it. Backend: routes/admin_promos.py
 * over services/promo_cards/. Writes need the admin step-up, like Plans.
 */

const TH = "py-2.5 px-4 font-medium text-text-muted whitespace-nowrap text-left";
const TD = "py-2.5 px-4";
const NUM = "text-right tabular-nums whitespace-nowrap";

function fmtDate(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function PromosTab() {
  const toast = useToast();
  const list = useAnalyticsQuery(adminPromoCards, toast.error, "Couldn't load the promo cards.");
  const [dialog, setDialog] = React.useState<PromoDialogTarget | null>(null);
  const [claimsFor, setClaimsFor] = React.useState<AdminPromoCard | null>(null);

  if (!list.data && !list.error) return <AiSpendTableSkeleton />;
  const data = list.data;
  const launch = data?.cards.find((c) => c.is_launch);

  return (
    <div className="flex flex-col gap-6" data-testid="admin-promos">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold m-0">Promo cards</h2>
          <p className="text-sm text-text-dim mt-1 mb-0">
            A card&apos;s QR link lets people sign in without the waitlist. The first claimants on the default plan
            get its tier. One claim per account.
          </p>
        </div>
        <Button variant="primary" disabled={!data} onClick={() => setDialog({ kind: "new" })}
          data-testid="admin-promo-new">
          New card
        </Button>
      </div>

      {data && !launch && (
        <InlineBanner
          testid="admin-promo-no-launch"
          actions={
            <Button size="sm" variant="primary" onClick={() => setDialog({ kind: "new", launch: true })}
              data-testid="admin-promo-new-launch">
              Set up /card
            </Button>
          }
        >
          Nothing is set up for the bare /card link yet, so the printed QR codes say the card isn&apos;t active.
        </InlineBanner>
      )}

      {!data ? (
        <RetryAlert message={list.error ?? ""} onRetry={list.reload} testid="admin-promos-retry" />
      ) : data.cards.length === 0 ? (
        <div className="card p-6 text-md text-text-muted" data-testid="admin-promos-empty">No promo cards yet.</div>
      ) : (
        <div className="card p-0 overflow-x-auto" aria-busy={list.loading || undefined}>
          <table className="w-full border-collapse text-md" data-testid="admin-promos-table">
            <thead>
              <tr className="bg-bg-subtle">
                <th scope="col" className={TH}>Card</th>
                <th scope="col" className={TH}>On</th>
                <th scope="col" className={TH}>Tier</th>
                <th scope="col" className={TH}>Premium spots</th>
                <th scope="col" className={cn(TH, NUM)}>Claims</th>
                <th scope="col" className={TH}>Expires</th>
                <th scope="col" className={TH}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.cards.map((card) => (
                <PromoRow key={card.id} card={card} launchCode={data.launch_code}
                  onChanged={(next) => {
                    // Show the saved card at once; the reload refreshes counts
                    // and can fail without leaving the switch showing the old state.
                    list.set({ ...data, cards: data.cards.map((c) => (c.id === next.id ? next : c)) });
                    list.reload();
                  }}
                  onEdit={() => setDialog({ kind: "edit", card })} onClaims={() => setClaimsFor(card)} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PromoCardDialog target={dialog} list={data ?? null} onClose={() => setDialog(null)} onSaved={list.reload} />
      <ClaimsDialog card={claimsFor} onClose={() => setClaimsFor(null)} />
    </div>
  );
}

function PromoRow({ card, launchCode, onChanged, onEdit, onClaims }: {
  card: AdminPromoCard;
  launchCode: string;
  onChanged: (next: AdminPromoCard) => void;
  onEdit: () => void;
  onClaims: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const share = card.premium_slots > 0 ? Math.min(card.premium_claimed / card.premium_slots, 1) : null;

  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      const out = await adminUpdatePromoCard(card.id, { active: on });
      toast.success(on ? `${card.label} is on` : `${card.label} is off`);
      onChanged(out.card);
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't change the card. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr className="border-t border-t-border" data-testid={`admin-promo-row-${card.id}`}>
      <td className={cn(TD, "max-w-72")}>
        <div className="truncate font-medium" title={card.label}>{card.label}</div>
        <div className="truncate text-sm text-text-muted">
          {card.is_launch ? cardUrl(launchCode, launchCode).replace(/^https?:\/\//, "") : "Own link, shown when made"}
        </div>
      </td>
      <td className={cn(TD, "whitespace-nowrap")}>
        <div className="flex items-center gap-2">
          <Switch checked={card.active} onChange={(v) => void toggle(v)} disabled={busy}
            label={`${card.label} is on`} testid={`admin-promo-toggle-${card.id}`} />
          {card.expired && <Chip variant="warn">Expired</Chip>}
        </div>
      </td>
      <td className={TD}><TierChip tier={card.tier} name={card.tier_name} /></td>
      <td className={cn(TD, "min-w-40")}>
        <div className="flex items-center gap-2">
          {share !== null && (
            <AiUsageMeter share={share} size="sm" label={`${card.label}: premium spots claimed`}
              valueText={`${card.premium_claimed} of ${card.premium_slots} premium spots claimed`} />
          )}
          <span className="text-sm tabular-nums whitespace-nowrap" data-testid={`admin-promo-spots-${card.id}`}>
            {card.premium_claimed} / {card.premium_slots}
          </span>
        </div>
      </td>
      <td className={cn(TD, NUM)}>{card.claims}</td>
      <td className={cn(TD, "whitespace-nowrap text-text-dim")}>{fmtDate(card.expires_at)}</td>
      <td className={cn(TD, "text-right whitespace-nowrap")}>
        <Button size="sm" variant="ghost" onClick={onClaims} data-testid={`admin-promo-claims-${card.id}`}>
          Claims
        </Button>
        <Button size="sm" variant="ghost" onClick={onEdit} data-testid={`admin-promo-edit-${card.id}`}>
          Edit
        </Button>
      </td>
    </tr>
  );
}

function ClaimsDialog({ card, onClose }: { card: AdminPromoCard | null; onClose: () => void }) {
  if (!card) return null;
  return <OpenClaimsDialog key={card.id} card={card} onClose={onClose} />;
}

function OpenClaimsDialog({ card, onClose }: { card: AdminPromoCard; onClose: () => void }) {
  const toast = useToast();
  const fetchClaims = React.useCallback(() => adminPromoClaims(card.id), [card.id]);
  const q = useAnalyticsQuery(fetchClaims, toast.error, "Couldn't load the claims.");
  const rows: AdminPromoClaim[] = q.data?.claims ?? [];
  // The fetched card has the counts as of this read; the list's can be older.
  const shown = q.data?.card ?? card;

  return (
    <Dialog open onClose={onClose} size="lg" title={`Claims: ${card.label}`}>
      <div className="flex flex-col gap-3" data-testid="admin-promo-claims">
        <p className="text-sm text-text-dim m-0">
          {plural(shown.claims, "account")} claimed this card; {shown.premium_claimed} got premium.
        </p>
        {!q.data ? (
          q.error
            ? <RetryAlert message={q.error} onRetry={q.reload} testid="admin-promo-claims-retry" />
            : <AiSpendTableSkeleton />
        ) : rows.length === 0 ? (
          <div className="card p-6 text-md text-text-muted" data-testid="admin-promo-claims-empty">No claims yet.</div>
        ) : (
          <div className="card p-0 overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full border-collapse text-md" data-testid="admin-promo-claims-table">
              <thead>
                <tr className="bg-bg-subtle">
                  <th scope="col" className={TH}>Student</th>
                  <th scope="col" className={TH}>Premium</th>
                  <th scope="col" className={TH}>Claimed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.user_id} className="border-t border-t-border">
                    <td className={cn(TD, "max-w-72")}>
                      <div className="truncate font-medium">{c.name || c.email || c.user_id}</div>
                      {c.name && c.email && <div className="truncate text-sm text-text-muted">{c.email}</div>}
                    </td>
                    <td className={TD}>
                      {c.premium
                        ? <Chip variant="accent">{c.tier_name || tierFallbackName(c.tier)}</Chip>
                        : <span className="text-text-muted">—</span>}
                    </td>
                    <td className={cn(TD, "whitespace-nowrap text-text-dim")}>
                      {c.claimed_at ? relativeTime(c.claimed_at) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {q.data?.truncated && <p className="text-sm text-text-muted m-0">Showing the newest {rows.length}.</p>}
      </div>
    </Dialog>
  );
}
