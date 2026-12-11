import React from "react";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import { TopBar } from "../../TopBar";
import s from "./AchievementsSkeleton.module.css";

/** The hero (growth stage ring, level, XP): read from /me, which can land
 *  after the badge list, so it has its own skeleton. */
export function AchievementsHeroSkeleton() {
  return (
    <div aria-hidden className={s.hero}>
      <B className={s.ring} />
      <div className={s.heroText}>
        <B className={s.label} />
        <B className={s.level} />
        <B className={s.blurb} />
        <B className={s.xpBar} />
        <B className={s.stats} />
      </div>
    </div>
  );
}

/** One category: a heading and a row of round badges. */
function BadgeSection() {
  return (
    <div className={s.section}>
      <B className={s.catTitle} />
      <div className={s.grid}>
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className={s.tile}>
            <B className={s.disc} />
            <B className={s.tileName} />
            <B className={s.tileSub} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The screen's body while it loads, at the loaded page's sizes. */
export function AchievementsSkeleton() {
  return (
    <div className={s.root} data-testid="achievements-skeleton" role="status" aria-busy="true"
         aria-label="Loading your achievements">
      <AchievementsHeroSkeleton />
      <div aria-hidden>
        <B className={s.title} />
        <div className={s.shelf}>
          {Array.from({ length: 5 }, (_, i) => <B key={i} className={s.slot} />)}
        </div>
        <B className={s.plank} />
        <B className={s.title} />
        <B className={s.search} />
        <BadgeSection />
        <BadgeSection />
      </div>
    </div>
  );
}

/** The whole screen before Achievements.tsx has run. */
export function AchievementsLoading() {
  return (
    <div>
      <TopBar title="Achievements" />
      <AchievementsSkeleton />
    </div>
  );
}
