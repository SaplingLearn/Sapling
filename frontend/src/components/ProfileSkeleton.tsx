import React from "react";
import { SkeletonBlock as B } from "./SkeletonBlock";
import { TopBar } from "./TopBar";
import tb from "./screens/topBarSkeleton.module.css";
import s from "./ProfileSkeleton.module.css";

/** The TopBar title while the profile's name is unknown: a block, named. */
export function ProfileTitleSkeleton() {
  return <span className={`skeleton ${tb.title}`} role="img" aria-label="Loading profile" />;
}

/** The TopBar's "@handle" line while the profile loads. */
export function ProfileSubtitleSkeleton() {
  return <B className={tb.subtitle} />;
}

/**
 * A public profile while it loads: ProfileView's hero (the framed avatar, the
 * name, the handle, the meta line; role badges and a bio are rare enough to
 * leave out), the stats line, fields of study (a major) and featured
 * achievements, at their loaded sizes.
 */
export function ProfileSkeleton() {
  return (
    <div
      className={s.column}
      data-testid="profile-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading this profile"
    >
      <div className={s.hero} aria-hidden>
        <B className={s.friend} />
        <B className={s.avatar} />
        <div className={s.text}>
          <B className={s.name} />
          <B className={s.handle} />
          <div className={s.meta}>
            {/* The school and the year. */}
            <B className={s.metaItem} />
            <B className={`${s.metaItem} ${s.metaShort}`} />
          </div>
        </div>
      </div>

      <div className={s.strip} aria-hidden>
        {Array.from({ length: 4 }, (_, i) => (
          <B key={i} className={s.stat} />
        ))}
      </div>

      <div className={`card ${s.card}`} aria-hidden>
        <B className={s.label} />
        <div className={s.fields}>
          <div className={s.field}>
            <B className={s.fieldLabel} />
            <B className={s.chip} />
          </div>
        </div>
      </div>

      <div className={`card ${s.card}`} aria-hidden>
        <B className={s.label} />
        <div className={s.featured}>
          {Array.from({ length: 4 }, (_, i) => (
            <B key={i} className={s.tile} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The whole page before it has run: TopBar, inset, skeleton. */
export function ProfileLoading() {
  return (
    <div>
      <TopBar title={<ProfileTitleSkeleton />} subtitle={<ProfileSubtitleSkeleton />} />
      <div className={s.page}>
        <ProfileSkeleton />
      </div>
    </div>
  );
}

/** The page's inset under the TopBar, shared with the loaded page. */
export const profilePageClass = s.page;
