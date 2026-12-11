"use client";
import React from "react";
import { BadgeDisc } from "@/components/achievements/BadgeDisc";
import { discVars } from "@/components/growth/levels";
import { CAT_META, RARITY_LABEL, type Badge } from "@/lib/achievements/catalog";
import { cn } from "@/lib/cn";
import { SHELF_SIZE } from "./Shelf";
import s from "./achievements.module.css";

const fmt = (n: number) => n.toLocaleString("en-US");
const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function metaLine(b: Badge): string {
  return [
    RARITY_LABEL[b.rarity],
    b.tiers.length > 1 ? `Tier ${Math.max(1, b.n)} of ${b.tiers.length}` : null,
    CAT_META[b.category].label,
    b.limited ? "Limited time" : null,
  ].filter(Boolean).join(" · ");
}

/** The badge opened under its row: what it is, how to earn the next tier,
 *  the tiers along a track, and putting it on the shelf. */
export function BadgeDetail({ badge: b, notch, celebrate, shelfIds, onShelf, onClose }: {
  badge: Badge;
  /** Where the notch points, in px from the panel's left. */
  notch: number;
  /** Just earned and opened for the first time: stamp, shine and leaves. */
  celebrate: boolean;
  shelfIds: string[];
  onShelf: (next: string[]) => void;
  onClose: () => void;
}) {
  const shown = b.top ?? b.next ?? b.tiers[0];
  const how = b.hidden ? (b.tiers[0].hint ?? "A secret. Keep exploring.") : (b.next ?? shown).description;
  return (
    <div className={s.detail} role="region" aria-label={b.name} data-testid="achievements-detail"
         style={discVars(b.rarity, b.n === 0) as React.CSSProperties}>
      <span className={s.notch} style={{ left: notch }} aria-hidden="true" />
      <BadgeDisc art={b.art} rarity={b.rarity} locked={b.n === 0} size={148} celebrate={celebrate}
                 iconUrl={b.hidden ? null : shown.icon_url} emoji={b.hidden ? null : shown.icon} />
      <div className={s.detailText}>
        <h3 className={s.detailName}>{b.hidden ? "???" : shown.name}</h3>
        <div className={s.meta}><i className={s.swatch} aria-hidden="true" />{metaLine(b)}</div>
        <p className={s.how}>{b.n > 0 && b.next ? <>Next, <b>{b.next.name}</b>: {how}</> : how}</p>
        {!b.hidden && shown.lore && <p className={s.lore}>{shown.lore}</p>}
        {b.tiers.length > 1 ? <TierTrack b={b} /> : <SingleProgress b={b} />}
        <Actions b={b} shelfIds={shelfIds} onShelf={onShelf} onClose={onClose} />
      </div>
    </div>
  );
}

function SingleProgress({ b }: { b: Badge }) {
  if (b.done || b.hidden || !b.progress) return null;
  return (
    <div className={s.progress}>
      <div className={cn(s.tileBar, s.barWide)}><i style={{ width: `${b.pct}%` }} /></div>
      <div className={s.progressText}><span>{fmt(b.progress.current)} of {fmt(b.progress.target)}</span><span>{b.pct}%</span></div>
    </div>
  );
}

/** Each tier as a stop along one line, filled to where the student is. */
function TierTrack({ b }: { b: Badge }) {
  const fill = Math.min(1, (Math.max(0, b.n - 1) + (b.done ? 0 : b.pct / 100)) / (b.tiers.length - 1));
  return (
    <div aria-label={`${b.n} of ${b.tiers.length} tiers earned`}>
      <div className={s.track}><i style={{ width: `${fill * 100}%` }} /></div>
      <div className={s.stops}>
        {b.tiers.map((t, i) => (
          <span key={t.id} className={cn(s.stop, b.earned[i] && s.got)}>
            <b style={b.earned[i] ? (discVars(t.rarity, false) as React.CSSProperties) : undefined} />
            {t.name}
          </span>
        ))}
      </div>
      {!b.done && b.progress && b.next && (
        <div className={s.progressText}>
          <span>{fmt(b.progress.current)} of {fmt(b.progress.target)} toward {b.next.name}</span><span>{b.pct}%</span>
        </div>
      )}
    </div>
  );
}

function Actions({ b, shelfIds, onShelf, onClose }: {
  b: Badge; shelfIds: string[]; onShelf: (next: string[]) => void; onClose: () => void;
}) {
  const onShelfId = b.tiers.map((t) => t.id).find((id) => shelfIds.includes(id)) ?? null;
  const full = shelfIds.length >= SHELF_SIZE;
  const top = b.top;
  return (
    <div className={s.actions}>
      {top && b.earnedAt && <span className={s.earnedLine}>Earned {date(b.earnedAt)} · +{top.xp_reward} XP</span>}
      {!top && <span className="text-md text-text-muted">+{(b.next ?? b.tiers[0]).xp_reward} XP when you earn it</span>}
      {top && onShelfId && (
        <button type="button" className="btn btn--sm" data-testid="achievements-detail-shelf"
                onClick={() => onShelf(shelfIds.filter((id) => id !== onShelfId))}>Take off your shelf</button>
      )}
      {top && !onShelfId && (
        <button type="button" className="btn btn--sm btn--primary" data-testid="achievements-detail-shelf" disabled={full}
                onClick={() => onShelf([...shelfIds, top.id])}>{full ? "Your shelf is full" : "Put on your shelf"}</button>
      )}
      <button type="button" className="btn btn--sm btn--ghost" onClick={onClose}>Close</button>
    </div>
  );
}
