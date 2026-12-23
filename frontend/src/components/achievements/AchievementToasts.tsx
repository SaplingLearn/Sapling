"use client";
import React from "react";
import { useRouter } from "next/navigation";
import { BadgeArt } from "@/components/growth/BadgeArt";
import { discVars, RARITY_DISC } from "@/components/growth/levels";
import { Icon } from "@/components/Icon";
import type { Badge } from "@/lib/achievements/catalog";
import { cn } from "@/lib/cn";
import { Burst } from "./BadgeDisc";
import fx from "./badgeFx.module.css";

/** How long a toast stays, unless hovered. */
export const TOAST_MS = 7000;

interface Item {
  k: number;
  badge: Badge;
  achievementId: string;
  leaving: boolean;
}

let items: Item[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Announce a badge tier the student just earned. */
export function pushUnlockToast(badge: Badge, achievementId: string) {
  items = [...items, { k: ++seq, badge, achievementId, leaving: false }];
  emit();
}

function dismiss(k: number) {
  if (!items.some((t) => t.k === k && !t.leaving)) return;
  items = items.map((t) => (t.k === k ? { ...t, leaving: true } : t));
  emit();
  window.setTimeout(() => {
    items = items.filter((t) => t.k !== k);
    emit();
  }, 240);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};
const snapshot = () => items;
const NONE: Item[] = [];

/** What one toast says, from the badge and the tier that was earned. */
export function toastCopy(badge: Badge, achievementId: string) {
  const i = Math.max(0, badge.tiers.findIndex((t) => t.id === achievementId));
  const tier = badge.tiers[i];
  const multi = badge.tiers.length > 1;
  return {
    tier,
    secret: !!tier.is_secret,
    kicker: tier.is_secret ? "Secret found" : multi && i > 0 ? `Tier up · ${i + 1} of ${badge.tiers.length}` : "Badge earned",
    pips: multi ? badge.tiers.map((t, j) => (j <= i ? t.rarity : null)) : null,
  };
}

/** The stack of unlock toasts, top right. Rendered once, in the app shell. */
export function AchievementToastStack() {
  const list = React.useSyncExternalStore(subscribe, snapshot, () => NONE);
  return (
    <div className={fx.stack} aria-live="polite">
      {list.map((t) => <UnlockToast key={t.k} item={t} />)}
    </div>
  );
}

function UnlockToast({ item }: { item: Item }) {
  const router = useRouter();
  const { badge, achievementId, k } = item;
  const { tier, secret, kicker, pips } = toastCopy(badge, achievementId);
  const timer = React.useRef<number | undefined>(undefined);
  const arm = React.useCallback((ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => dismiss(k), ms);
  }, [k]);
  React.useEffect(() => {
    arm(TOAST_MS);
    return () => window.clearTimeout(timer.current);
  }, [arm]);

  const open = () => {
    dismiss(k);
    router.push(`/achievements?badge=${encodeURIComponent(badge.key)}`);
  };
  const legendary = tier.rarity === "legendary";
  return (
    <div
      role="status"
      data-testid={`achievement-toast-${badge.key}`}
      className={cn(fx.toast, legendary && fx.legendary, secret && fx.secret, item.leaving && fx.toastOut)}
      style={{ ...discVars(tier.rarity, false), "--toast-ms": `${TOAST_MS}ms` } as React.CSSProperties}
      onMouseEnter={() => window.clearTimeout(timer.current)}
      onMouseLeave={() => arm(2500)}
    >
      <button type="button" className={fx.toastBody} onClick={open}
              aria-label={`${secret ? "Secret found" : "Badge earned"}: ${tier.name}, plus ${tier.xp_reward} XP. View it.`}>
        <span className={fx.toastBadge}>
          <span className={fx.disc}>
            <BadgeArt art={badge.key} rarity={tier.rarity} locked={false} iconUrl={tier.icon_url} emoji={tier.icon} size={44} />
            <i className={fx.shine} aria-hidden="true" />
          </span>
          {secret && (
            <span className={cn(fx.disc, fx.hidden)}>
              <BadgeArt art="secret" rarity={tier.rarity} locked size={44} />
            </span>
          )}
          <Burst />
        </span>
        <span className={fx.toastText}>
          <span className={fx.kicker}>{kicker}</span>
          <span className={fx.name}>
            {secret && <span className={fx.before}>???</span>}
            <span className={secret ? fx.after : undefined}>{tier.name}</span>
          </span>
          <span className={fx.line}>
            {secret && tier.hint && <span className={fx.before}>{tier.hint}</span>}
            <span className={secret ? fx.after : undefined}>{tier.description}</span>
          </span>
          {pips && (
            <span className={fx.pips} aria-hidden="true">
              {pips.map((r, j) => (
                <i key={j} className={cn(fx.pip, r && fx.pipOn)}
                   style={r ? ({ "--pip": RARITY_DISC[r].br } as React.CSSProperties) : undefined} />
              ))}
            </span>
          )}
        </span>
        <span className={fx.xp}><b>+{tier.xp_reward}</b><small>XP</small></span>
      </button>
      <button type="button" className={fx.close} aria-label="Dismiss" onClick={() => dismiss(k)}>
        <Icon name="x" size={11} />
      </button>
      <span className={fx.drain} aria-hidden="true" />
    </div>
  );
}
