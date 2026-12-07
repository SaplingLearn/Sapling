import React from "react";
import { SkeletonBlock as B } from "../SkeletonBlock";
import { TopBar } from "../TopBar";
import styles from "./Calendar.module.css";
import tb from "./topBarSkeleton.module.css";
import s from "./CalendarSkeleton.module.css";

/** Calendar.tsx's month grid: six weeks of seven days. */
const MONTH_CELLS = 42;

/**
 * The Calendar's body while assignments load: the month view (the view every
 * visit opens on), drawn from its own classes so the grid does not move when
 * the dates land. Rendered under the real TopBar (Calendar.tsx) and, before
 * the screen's JS has run, under a TopBar of blocks (CalendarLoading).
 */
export function CalendarSkeleton() {
  return (
    <div
      className={styles.body}
      data-testid="calendar-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading your calendar"
    >
      <div className={styles.monthHead}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className={`label-micro ${styles.weekday}`}>{d}</div>
        ))}
      </div>
      <div className={styles.monthGrid} aria-hidden>
        {Array.from({ length: MONTH_CELLS }, (_, i) => (
          <div key={i} className={`card ${styles.monthCell}`}>
            <B className={s.date} />
            {i % 3 === 0 && <B className={s.item} />}
            {i % 5 === 0 && <B className={s.itemShort} />}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The whole screen before Calendar.tsx has run: its TopBar, then the grid. */
export function CalendarLoading() {
  return (
    <div className={styles.screen}>
      <TopBar
        title="Calendar"
        subtitle={<B className={tb.subtitle} />}
        actions={
          <>
            <B className={tb.toggle} />
            <B className={tb.btnNarrow} />
            <B className={tb.btnNarrow} />
            <B className={tb.btnNarrow} />
            <B className={tb.btnWide} />
            <B className={tb.btnWide} />
          </>
        }
      />
      <CalendarSkeleton />
    </div>
  );
}
