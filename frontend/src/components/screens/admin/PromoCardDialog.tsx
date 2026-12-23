"use client";
import React from "react";
import Dialog from "@/components/Dialog";
import { useToast } from "@/components/ToastProvider";
import { Button } from "@/components/ui/Button";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import { fieldClass } from "@/components/ui/field";
import {
  adminCreatePromoCard, adminUpdatePromoCard,
  type AdminPromoCard, type AdminPromoList, type PromoTier,
} from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { cn } from "@/lib/cn";

/**
 * Admin → Promos: make a card, or change one (name, tier, premium spots,
 * expiry, on/off). A new card's code is shown ONCE, here, right after it is
 * made: only its hash is stored. The launch card is the bare /card link the
 * printed cards point at, so its link can always be shown.
 */

export type PromoDialogTarget = { kind: "new"; launch?: boolean } | { kind: "edit"; card: AdminPromoCard };

interface Draft {
  label: string;
  tier: PromoTier;
  slots: string;
  /** yyyy-mm-dd, local; "" = never. */
  expires: string;
  active: boolean;
  launch: boolean;
}

const MAX_SLOTS = 100_000;

/** The expiry date as the end of that local day, in ISO. */
export function expiryIso(date: string): string | null {
  if (!date) return null;
  const end = new Date(`${date}T23:59:59`);
  return Number.isNaN(end.getTime()) ? null : end.toISOString();
}

/** An ISO expiry as the local yyyy-mm-dd a date input shows. */
export function expiryDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The link a card's QR code holds. */
export function cardUrl(code: string, launchCode: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return code === launchCode ? `${origin}/card` : `${origin}/card?c=${encodeURIComponent(code)}`;
}

const draftOf = (target: PromoDialogTarget, hasLaunch: boolean): Draft =>
  target.kind === "edit"
    ? {
      label: target.card.label, tier: target.card.tier, slots: String(target.card.premium_slots),
      expires: expiryDate(target.card.expires_at), active: target.card.active, launch: target.card.is_launch,
    }
    : {
      label: target.launch ? "Printed launch cards" : "", tier: "pro", slots: "100", expires: "",
      active: true, launch: !!target.launch && !hasLaunch,
    };

export function PromoCardDialog({ target, list, onClose, onSaved }: {
  target: PromoDialogTarget | null;
  list: AdminPromoList | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  if (!target || !list) return null;
  const key = target.kind === "edit" ? target.card.id : "new";
  return <OpenPromoCardDialog key={key} target={target} list={list} onClose={onClose} onSaved={onSaved} />;
}

function OpenPromoCardDialog({ target, list, onClose, onSaved }: {
  target: PromoDialogTarget;
  list: AdminPromoList;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const hasLaunch = list.cards.some((c) => c.is_launch);
  const [draft, setDraft] = React.useState<Draft>(() => draftOf(target, hasLaunch));
  const [saving, setSaving] = React.useState(false);
  const [made, setMade] = React.useState<{ code: string } | null>(null);
  const labelRef = React.useRef<HTMLInputElement>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const editing = target.kind === "edit" ? target.card : null;
  const slots = Number(draft.slots);
  const floor = editing?.premium_claimed ?? 0;
  const slotsOk = /^\d+$/.test(draft.slots) && slots >= floor && slots <= MAX_SLOTS;
  const invalid = !draft.label.trim() || !slotsOk;

  const save = async () => {
    if (invalid) return;
    setSaving(true);
    try {
      if (editing) {
        const changes: Record<string, unknown> = {};
        if (draft.label.trim() !== editing.label) changes.label = draft.label.trim();
        if (draft.tier !== editing.tier) changes.tier = draft.tier;
        if (slots !== editing.premium_slots) changes.premium_slots = slots;
        if (draft.active !== editing.active) changes.active = draft.active;
        if (draft.expires !== expiryDate(editing.expires_at)) changes.expires_at = expiryIso(draft.expires);
        if (Object.keys(changes).length) await adminUpdatePromoCard(editing.id, changes);
        toast.success(`${draft.label.trim()} saved`);
        onSaved();
        onClose();
      } else {
        const out = await adminCreatePromoCard({
          label: draft.label.trim(), tier: draft.tier, premium_slots: slots,
          expires_at: expiryIso(draft.expires), ...(draft.launch ? { code: list.launch_code } : {}),
        });
        onSaved();
        setMade({ code: out.code });
      }
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't save the card. Try again."));
    } finally {
      setSaving(false);
    }
  };

  if (made) {
    const url = cardUrl(made.code, list.launch_code);
    return (
      <Dialog open onClose={onClose} size="md" title="Card created">
        <div className="flex flex-col gap-4" data-testid="admin-promo-created">
          {made.code === list.launch_code ? (
            <p className="text-md m-0">This is the launch card: the printed QR codes that point at this link now work.</p>
          ) : (
            <InlineBanner tone="accent" testid="admin-promo-code-once">
              Save this link now. Only a hash of the code is stored, so it can&apos;t be shown again.
            </InlineBanner>
          )}
          <div className="flex items-center gap-2">
            <input readOnly className={cn(fieldClass, "font-code")} value={url}
              aria-label="Card link" data-testid="admin-promo-created-url" onFocus={(e) => e.currentTarget.select()} />
            <Button size="sm" onClick={() => void navigator.clipboard?.writeText(url).then(
              () => toast.success("Link copied"), () => toast.error("Couldn't copy. Select the link and copy it."))}
            data-testid="admin-promo-copy">
              Copy
            </Button>
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onClick={onClose} data-testid="admin-promo-done">Done</Button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} dismissible={!saving} size="md" initialFocusRef={labelRef}
      title={editing ? `Edit ${editing.label}` : "New promo card"}>
      <form className="flex flex-col gap-4" data-testid="admin-promo-form"
        onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="flex flex-col gap-1">
          <span className="text-sm text-text-dim">Name</span>
          <input ref={labelRef} className={fieldClass} value={draft.label} maxLength={80}
            placeholder="Printed launch cards" onChange={(e) => set("label", e.target.value)}
            data-testid="admin-promo-label" />
        </label>

        <div className="flex flex-col gap-1">
          <span className="text-sm text-text-dim" id="admin-promo-tier-label">Tier the premium spots give</span>
          <SegmentedControl labelledBy="admin-promo-tier-label" testid="admin-promo-tier" value={draft.tier}
            onChange={(v) => set("tier", v)} options={list.tiers.map((t) => ({ value: t.slug, label: t.name }))} />
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-sm text-text-dim">Premium spots</span>
          <input className={cn(fieldClass, draft.slots !== "" && !slotsOk && "border-err")} inputMode="numeric"
            value={draft.slots} onChange={(e) => set("slots", e.target.value.trim())} data-testid="admin-promo-slots" />
          <span className="text-sm text-text-muted">
            {editing && floor > 0
              ? `${floor} already claimed, so at least ${floor}.`
              : "The first people to claim the card on the default plan get the tier."}
          </span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm text-text-dim">Stops working after (optional)</span>
          <input type="date" className={fieldClass} value={draft.expires}
            onChange={(e) => set("expires", e.target.value)} data-testid="admin-promo-expires" />
        </label>

        {editing ? (
          <div className="flex items-center gap-2 text-md">
            <Switch checked={draft.active} onChange={(v) => set("active", v)} label="Card is on"
              testid="admin-promo-active" />
            <span aria-hidden>{draft.active ? "On: scanning lets people in" : "Off: the card doesn't work"}</span>
          </div>
        ) : (
          <div className="flex items-start gap-2 text-md">
            <Switch checked={draft.launch} onChange={(v) => set("launch", v)} disabled={hasLaunch}
              label="Use the bare /card link" testid="admin-promo-launch" />
            <span aria-hidden>
              {hasLaunch
                ? "The bare /card link already has a card. This one gets its own link."
                : "Use the bare /card link (what the printed QR codes point at)"}
            </span>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={saving} onClick={onClose} data-testid="admin-promo-cancel">Cancel</Button>
          <Button type="submit" variant="primary" disabled={invalid || saving} data-testid="admin-promo-save">
            {saving ? "Saving…" : editing ? "Save" : "Create card"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
