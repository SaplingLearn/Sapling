import React from "react";
import { SkeletonBlock as B } from "../SkeletonBlock";
import { TopBar } from "../TopBar";
import { FullHeightScreen } from "../FullHeightScreen";
import styles from "./Settings.module.css";
import tb from "./topBarSkeleton.module.css";
import s from "./SettingsSkeleton.module.css";

/** Settings.tsx's tabs, in rail order. */
const TABS = ["profile", "cosmetics", "preferences", "notifications", "data"];

/**
 * The Profile tab while settings load: title, avatar card, the username and
 * four field rows, then the sign-out row, in the loaded column (no padding of
 * its own: `.main` already insets it).
 */
export function SettingsSkeleton() {
  return (
    <div
      className={styles.section}
      data-testid="settings-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading your settings"
    >
      <div aria-hidden>
        <B className={s.title} />
        <div className={`card ${styles.avatarCard}`}>
          <B className={s.avatar} />
          <div className={s.nameStack}>
            <B className={s.name} />
            <B className={s.hint} />
          </div>
          <B className={s.btn} />
        </div>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="settings-field-row">
            <B className={s.label} />
            <B className={s.input} />
          </div>
        ))}
        <div className={`${styles.row} ${styles.signOutRow}`}>
          <div className={s.rowText}>
            <B className={s.rowLabel} />
            <B className={s.rowHint} />
          </div>
          <B className={s.btnSmall} />
        </div>
      </div>
    </div>
  );
}

/** The whole screen before Settings.tsx has run: TopBar, form, tab rail. */
export function SettingsLoading() {
  return (
    <FullHeightScreen>
      <TopBar
        title="Settings"
        subtitle="Profile, preferences, and account"
        actions={<B className={tb.btnWide} />}
      />
      <div className={styles.screen}>
        <div className={styles.main}>
          <SettingsSkeleton />
        </div>
        <div className={styles.rail} aria-hidden>
          {TABS.map((t, i) => (
            <div key={t} className={styles.railTab} aria-current={i === 0 ? "true" : undefined}>
              {t}
            </div>
          ))}
          <div className={styles.railLink}>Connected accounts ↗</div>
        </div>
      </div>
    </FullHeightScreen>
  );
}
