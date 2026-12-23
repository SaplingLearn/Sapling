"use client";
import React from "react";
import type { GamificationMe } from "@/lib/types";
import { stageAssetPath } from "@/components/growth/levels";
import type { Badge } from "@/lib/achievements/catalog";
import { BadgeDisc } from "@/components/achievements/BadgeDisc";
import s from "./achievements.module.css";

const R = 74;
const C = 2 * Math.PI * R;
const fmt = (n: number) => n.toLocaleString("en-US");

/** The growth stage in its XP ring, the squirrel beside it, and the level. */
export function AchievementsHero({ me, cheer, closest, onOpen }: {
  me: GamificationMe;
  /** Something new is waiting below: the squirrel cheers. */
  cheer: boolean;
  closest: Badge[];
  onOpen: (key: string) => void;
}) {
  const toNext = Math.max(0, me.xp_for_level - me.xp_into_level);
  return (
    <section className={s.hero} data-testid="gamification-hero">
      <div className={s.stage}>
        <div className={s.ring}>
          <svg viewBox="0 0 164 164" width={164} height={164} aria-hidden="true">
            <circle cx={82} cy={82} r={R} fill="none" stroke="var(--bg-soft)" strokeWidth={8} />
            <circle cx={82} cy={82} r={R} fill="none" stroke="var(--accent)" strokeWidth={8} strokeLinecap="round"
                    strokeDasharray={C} strokeDashoffset={C * (1 - me.level_pct / 100)} />
          </svg>
          <img src={stageAssetPath(me.stage.slug)} alt={me.stage.name} width={120} height={120} />
        </div>
        <span className={s.ground} aria-hidden="true" />
        <span className={s.squirrel} aria-hidden="true">
          <img key={cheer ? "cheer" : "wave"} className={s.pop}
               src={cheer ? "/achievements/squirrel-cheer.svg" : "/achievements/squirrel-wave.svg"} alt="" />
        </span>
      </div>

      <div className={s.heroText}>
        <div className="label-micro">{me.stage.name}</div>
        <div className={s.level} data-testid="gamification-level">Level {me.level}</div>
        <div className="text-base text-text-dim">{me.stage.blurb}</div>
        <div className={s.xpBar} aria-hidden="true"><i style={{ width: `${me.level_pct}%` }} /></div>
        <div className={s.stats}>
          <span><b data-testid="gamification-total-xp">{me.total_xp}</b> XP</span>
          <span>{me.xp_for_level > 0 ? `${fmt(toNext)} XP to Level ${me.next_level}` : "Highest stage reached"}</span>
          <span><b>{me.streak}</b> day streak</span>
          <span><b>{me.today_xp}</b> / {me.daily_goal_xp} XP today</span>
        </div>
      </div>

      {closest.length > 0 && (
        <div className={s.closest}>
          <div className="label-micro">Closest to earning</div>
          {closest.map((b) => <CloseItem key={b.key} badge={b} onOpen={onOpen} />)}
        </div>
      )}
    </section>
  );
}

function CloseItem({ badge, onOpen }: { badge: Badge; onOpen: (key: string) => void }) {
  const r = 24;
  const c = 2 * Math.PI * r;
  const next = badge.next!;
  return (
    <button type="button" className={s.closeItem} onClick={() => onOpen(badge.key)}
            data-testid={`achievements-closest-${badge.key}`}>
      <span className={s.miniRing}>
        <svg className={s.track} viewBox="0 0 52 52" width={52} height={52} aria-hidden="true">
          <circle cx={26} cy={26} r={r} fill="none" stroke="var(--bg-soft)" strokeWidth={3} />
          <circle cx={26} cy={26} r={r} fill="none" stroke="var(--accent)" strokeWidth={3} strokeLinecap="round"
                  strokeDasharray={c} strokeDashoffset={c * (1 - badge.pct / 100)} />
        </svg>
        <BadgeDisc art={badge.art} rarity={next.rarity} locked size={40} iconUrl={next.icon_url} emoji={next.icon} />
      </span>
      <span className="min-w-0">
        <span className="block text-md font-semibold">{next.name}</span>
        <span className="block text-sm text-text-muted">
          {badge.progress ? `${fmt(badge.progress.current)} of ${fmt(badge.progress.target)}` : `${badge.pct}%`}
        </span>
      </span>
    </button>
  );
}
