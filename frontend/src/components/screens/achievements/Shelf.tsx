"use client";
import React from "react";
import { Icon } from "@/components/Icon";
import { BadgeDisc } from "@/components/achievements/BadgeDisc";
import type { Badge } from "@/lib/achievements/catalog";
import type { UserAchievement } from "@/lib/types";
import { cn } from "@/lib/cn";
import s from "./achievements.module.css";

export const SHELF_SIZE = 5;
/** The drag payload type: an achievement id, from a shelf slot or a tile. */
export const DRAG_TYPE = "application/x-sapling-achievement";

/**
 * The five badges the student shows on their profile, on a wooden shelf.
 * Drag a badge to another spot to reorder, or drag any earned tile from the
 * grid onto a spot. Arrow keys move a focused badge, Delete takes it off.
 */
export function Shelf({ ids, byId, badgeOf, onChange, onOpen }: {
  ids: string[];
  byId: Map<string, UserAchievement>;
  badgeOf: (achievementId: string) => Badge | undefined;
  onChange: (next: string[]) => void;
  onOpen: (key: string) => void;
}) {
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [over, setOver] = React.useState(-1);
  const slots = Array.from({ length: SHELF_SIZE }, (_, k) => ids[k] ?? null);

  const drop = (k: number, id: string) => {
    const next = ids.filter((x) => x !== id);
    if (next.length >= SHELF_SIZE && !ids.includes(id)) next.splice(k, 1);
    next.splice(Math.min(k, next.length), 0, id);
    onChange(next.slice(0, SHELF_SIZE));
  };
  const move = (id: string, delta: number) => {
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    [next[from], next[to]] = [next[to], next[from]];
    onChange(next);
  };

  return (
    <div>
      <div className={s.shelf} onDragLeave={() => setOver(-1)}>
        {slots.map((id, k) => {
          const ua = id ? byId.get(id) : undefined;
          const badge = id ? badgeOf(id) : undefined;
          return (
            <div
              key={id ?? `empty-${k}`}
              className={cn(s.slot, dragging && dragging === id && s.dragging, over === k && s.over)}
              draggable={!!ua}
              tabIndex={ua ? 0 : -1}
              aria-label={ua ? `${ua.achievement.name}, shelf spot ${k + 1} of ${SHELF_SIZE}. Arrow keys move it, Delete takes it off.` : undefined}
              data-testid={ua ? `achievements-shelf-${id}` : undefined}
              onDragStart={(e) => {
                if (!id) return;
                e.dataTransfer.setData(DRAG_TYPE, id);
                e.dataTransfer.effectAllowed = "move";
                setDragging(id);
              }}
              onDragEnd={() => { setDragging(null); setOver(-1); }}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                e.preventDefault();
                if (over !== k) setOver(k);
              }}
              onDrop={(e) => {
                const dropped = e.dataTransfer.getData(DRAG_TYPE);
                e.preventDefault();
                setOver(-1);
                setDragging(null);
                if (dropped) drop(k, dropped);
              }}
              onKeyDown={(e) => {
                if (!id) return;
                if (e.key === "ArrowLeft") { e.preventDefault(); move(id, -1); }
                else if (e.key === "ArrowRight") { e.preventDefault(); move(id, 1); }
                else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onChange(ids.filter((x) => x !== id)); }
                else if (e.key === "Enter" && badge) onOpen(badge.key);
              }}
              onDoubleClick={() => badge && onOpen(badge.key)}
            >
              {ua ? (
                <>
                  <BadgeDisc art={badge?.art ?? ua.achievement.track ?? null} rarity={ua.achievement.rarity} locked={false}
                             size={84} iconUrl={ua.achievement.icon_url} emoji={ua.achievement.icon} />
                  <button type="button" className={s.remove} aria-label={`Take ${ua.achievement.name} off your shelf`}
                          data-testid={`achievements-showcase-remove-${id}`}
                          onClick={() => onChange(ids.filter((x) => x !== id))}>
                    <Icon name="x" size={10} />
                  </button>
                </>
              ) : (
                <span className={s.empty} aria-hidden="true">+</span>
              )}
            </div>
          );
        })}
      </div>
      <div className={s.plank} aria-hidden="true"><i /><i /></div>
      <div className={s.slotNames} aria-hidden="true">
        {slots.map((id, k) => <span key={k}>{id ? byId.get(id)?.achievement.name : ""}</span>)}
      </div>
    </div>
  );
}
