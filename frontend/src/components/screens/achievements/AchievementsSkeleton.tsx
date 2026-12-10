import React from "react";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import { TopBar } from "../../TopBar";
import tb from "../topBarSkeleton.module.css";
import s from "./AchievementsSkeleton.module.css";

/** The growth hero and the stat row (HeroCard, StatRow): read from /me,
 *  which can land after the badge list, so they have their own skeleton. */
export function AchievementsHeroSkeleton() {
  return (
    <div aria-hidden className={s.root}>
      <div className={`card ${s.hero}`}>
        <B className={s.ring} />
        <div className={s.heroText}>
          <B className={s.heroLabel} />
          <div className={s.heroTitle}>
            <B className={s.stage} />
            <B className={s.blurb} />
          </div>
          <div className={s.xp}>
            <div className={s.xpRow}>
              <B className={s.xpTotal} />
              <B className={s.xpNext} />
            </div>
            <B className={s.xpBar} />
          </div>
        </div>
      </div>
      <div className={s.stats}>
        <StatTile />
        <div className={`card ${s.goalTile}`}>
          <B className={s.goalRing} />
          <div className={s.goalText}>
            <B className={s.statLabel} />
            <B className={s.statValue} />
          </div>
        </div>
        <StatTile />
      </div>
    </div>
  );
}

function StatTile() {
  return (
    <div className={`card ${s.tile}`}>
      <B className={s.statLabel} />
      <B className={s.statValue} />
      <B className={s.statSub} />
    </div>
  );
}

/** One category of BadgeGrid: heading, blurb, a row of badge cards. */
function BadgeSection() {
  return (
    <div className={s.section}>
      <div className={s.sectionHead}>
        <B className={s.sectionTitle} />
        <B className={s.chip} />
      </div>
      <B className={s.sectionBlurb} />
      <div className={s.grid}>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={`card ${s.badge}`}>
            <B className={s.art} />
            <div className={s.badgeText}>
              <div className={s.badgeHead}>
                <B className={s.badgeName} />
                <B className={s.chip} />
              </div>
              <B className={s.line} />
              <B className={s.lineShort} />
              {/* A locked badge's progress: the bar, then "n / m" under it. */}
              <B className={s.progressBar} />
              <B className={s.progressLabel} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The Achievements tab's body while it loads: hero, stat row, showcase, then
 * the badge sections, at the loaded page's sizes. Rendered under the real
 * tabs and pills (Achievements.tsx) and, before the screen's JS has run,
 * under their skeleton (AchievementsLoading).
 */
export function AchievementsSkeleton() {
  return (
    <div
      className={`${s.root} ${s.body}`}
      data-testid="achievements-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading your achievements"
    >
      <AchievementsHeroSkeleton />
      <div aria-hidden>
        <div className={s.showcaseHead}>
          <B className={s.showcaseLabel} />
          <B className={s.showcaseCount} />
        </div>
        <div className={s.slots}>
          {Array.from({ length: 5 }, (_, i) => (
            <B key={i} className={s.slot} />
          ))}
        </div>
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
      <TopBar title="Achievements" subtitle={<B className={tb.subtitle} />} />
      <div className={s.tabs} aria-hidden>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className={s.tab}>
            <B className={s.tabLabel} />
          </div>
        ))}
      </div>
      <div className={s.filters} aria-hidden>
        {Array.from({ length: 5 }, (_, i) => (
          <B key={i} className={s.pill} />
        ))}
      </div>
      <AchievementsSkeleton />
    </div>
  );
}
