"use client";
import React from "react";
import { BadgeDisc } from "@/components/achievements/BadgeDisc";
import { discVars } from "@/components/growth/levels";
import { RARITY_LABEL, type Badge } from "@/lib/achievements/catalog";
import { cn } from "@/lib/cn";
import { DRAG_TYPE } from "./Shelf";
import s from "./achievements.module.css";

const fmt = (n: number) => n.toLocaleString("en-US");

function subLine(b: Badge): string {
  if (b.hidden) return "Secret";
  if (b.done) return RARITY_LABEL[b.rarity];
  if (b.limited && b.n === 0) return "Limited time";
  if (b.progress && b.started) return `${fmt(b.progress.current)} / ${fmt(b.progress.target)}`;
  return RARITY_LABEL[b.next?.rarity ?? b.rarity];
}

/** One badge in the grid: its disc, name, tier dots and how far along. */
export function BadgeTile({ badge, open, isNew, onOpen }: {
  badge: Badge;
  open: boolean;
  isNew: boolean;
  onOpen: (key: string) => void;
}) {
  const b = badge;
  const shown = b.top ?? b.tiers[0];
  const earned = b.n > 0;
  return (
    <button
      type="button"
      className={cn(s.tile, open && s.open)}
      aria-expanded={open}
      aria-label={`${b.name}${earned ? "" : b.hidden ? ", not found yet" : ", not earned"}${isNew ? ", new" : ""}`}
      data-testid={`achievements-badge-${b.key}`}
      onClick={() => onOpen(b.key)}
      draggable={earned}
      onDragStart={(e) => {
        if (!b.top) return;
        e.dataTransfer.setData(DRAG_TYPE, b.top.id);
        e.dataTransfer.effectAllowed = "copy";
      }}
    >
      <BadgeDisc art={b.art} rarity={b.rarity} locked={!earned} size={84} halo={isNew}
                 iconUrl={b.hidden ? null : shown.icon_url} emoji={b.hidden ? null : shown.icon} />
      {isNew && <span className={s.newDot} aria-hidden="true" />}
      <span className={s.tileName}>{b.name}</span>
      {b.tiers.length > 1 && (
        <span className={s.pips} aria-hidden="true">
          {b.tiers.map((t, i) => (
            <i key={t.id} className={cn(s.pip, b.earned[i] && s.pipOn)}
               style={b.earned[i] ? (discVars(t.rarity, false) as React.CSSProperties) : undefined} />
          ))}
        </span>
      )}
      {!b.done && b.started && b.progress && (
        <span className={s.tileBar} aria-hidden="true"><i style={{ width: `${b.pct}%` }} /></span>
      )}
      <span className={s.tileSub}>{subLine(b)}</span>
    </button>
  );
}
