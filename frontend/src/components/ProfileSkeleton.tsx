import React from "react";
import { SkeletonBlock as B } from "./SkeletonBlock";
import { TopBar } from "./TopBar";
import tb from "./screens/topBarSkeleton.module.css";
import s from "./ProfileSkeleton.module.css";

/** The TopBar title while the profile's name is unknown: a block, named. */
export function ProfileTitleSkeleton() {
  return <span className={`skeleton ${tb.title}`} role="img" aria-label="Loading profile" />;
}

/**
 * A public profile while it loads: ProfileView's hero, stats line, fields of
 * study and featured achievements, at their loaded sizes.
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
          <div className={s.roles}>
            <B className={s.chip} />
            <B className={s.chipWide} />
          </div>
          <B className={s.bio} />
          <B className={s.bioShort} />
          <div className={s.meta}>
            {Array.from({ length: 3 }, (_, i) => (
              <B key={i} className={s.metaItem} />
            ))}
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
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className={s.field}>
              <B className={s.fieldLabel} />
              <B className={s.chipWide} />
              <B className={s.chip} />
            </div>
          ))}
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
      <TopBar title={<ProfileTitleSkeleton />} subtitle={<B className={tb.subtitle} />} />
      <div className={s.page}>
        <ProfileSkeleton />
      </div>
    </div>
  );
}

/** The page's inset under the TopBar, shared with the loaded page. */
export const profilePageClass = s.page;
