import React from "react";
import { SkeletonBlock as B } from "../SkeletonBlock";
import d from "../screens/Dashboard.module.css";
import t from "./TodayColumn.module.css";
import s from "./DashboardSkeleton.module.css";

/**
 * The Dashboard while it loads: the same frame as the loaded page, block for
 * block, so nothing moves when the data lands. It is drawn from the page's
 * own stylesheets (Dashboard.module.css, TodayColumn.module.css) wherever a
 * class has no JS-chosen variant; the layout itself is in
 * DashboardSkeleton.module.css, which switches to the phone layout with a
 * media query rather than `useIsMobile`, so the route's loading.tsx (rendered
 * on the server, before any JS) already paints the right one.
 *
 * `sidebar` (the default, and the only layout the server can know) is the
 * current dashboard: the greeting and its actions on one row, then the
 * knowledge map beside the streak / courses / today's-plan column. `topnav`
 * is the top-nav layout's three columns (Dashboard.tsx renderLegacyGrid).
 */
export function DashboardSkeleton({ variant = "sidebar" }: { variant?: "sidebar" | "topnav" }) {
  return (
    <div
      className={`${d.root} ${s.root}`}
      data-testid="dashboard-skeleton"
      data-variant={variant}
      role="status"
      aria-busy="true"
      aria-label="Loading your dashboard"
    >
      {variant === "topnav" ? <TopNavLayout /> : <SidebarLayout />}
    </div>
  );
}

function SidebarLayout() {
  return (
    <div className={s.page}>
      <div className={s.header}>
        <Hero />
        <div className={s.actions}>
          <B className={s.calendarBtn} />
          <B className={s.startBtn} />
        </div>
      </div>
      <div className={s.grid}>
        <GraphCard withKey />
        <TodayColumn />
      </div>
    </div>
  );
}

/** The greeting and the quote under it (renderHeroBlock). */
function Hero({ centered = false }: { centered?: boolean }) {
  return (
    <div className={s.hero} data-centered={centered}>
      <B className={s.greeting} />
      <B className={s.quote} />
      {/* A phone wraps the quote onto a second line. */}
      <B className={`${s.quote} ${s.quoteWrap}`} />
    </div>
  );
}

/** "Your knowledge map": its header, then the map with a few course groups. */
function GraphCard({ withKey = false }: { withKey?: boolean }) {
  return (
    <div className={`card ${d.graphCard}`}>
      <div className={d.graphCardHead}>
        <div className={s.stack}>
          <B className={s.mapLabel} />
          <B className={s.mapTitle} />
        </div>
        <B className={s.iconBtn} />
      </div>
      <div className={`${d.graphArea} ${s.map}`}>
        {Array.from({ length: 11 }, (_, i) => (
          <B key={i} className={s.node} />
        ))}
        {/* KnowledgeGraph's own controls: the colour toggle, the zoom stack
            and the tier key (graph.module.css .toggle / .zoom / .legend). */}
        <B className={s.colorToggle} />
        <B className={s.zoom} />
        <B className={s.tierKey} />
        {/* The courses key, bottom-right (CoursesKey's default placement). */}
        {withKey && (
          <div className={s.key}>
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className={s.keyRow}>
                <B className={s.dot} />
                <B className={s.keyCode} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The right column: streak, courses + mastery, today's plan (TodayColumn). */
function TodayColumn() {
  return (
    <div className={t.column}>
      <div className={`card ${t.streakCard}`}>
        <div className={t.streakTop}>
          <div className={s.streakCount}>
            <B className={s.flame} />
            <B className={s.streakNumber} />
            <B className={s.streakUnit} />
          </div>
          <div className={s.streakMessage}>
            <B className={s.line1} />
            <B className={s.line2} />
          </div>
        </div>
        <div className={t.week}>
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className={t.weekCol}>
              <B className={s.weekLabel} />
              <B className={s.day} />
            </div>
          ))}
        </div>
      </div>

      <div className={`card ${t.masteryCard}`}>
        <div className={t.cardHeader}>
          <B className={s.cardLabel} />
          <B className={s.linkBtn} />
        </div>
        <div className={s.courseRows}>
          {Array.from({ length: 3 }, (_, i) => (
            <CourseRow key={i} />
          ))}
        </div>
        <div className={t.summary}>
          <div className={s.summaryFigure}>
            <B className={s.summaryNumber} />
            <B className={s.summaryText} />
          </div>
          <B className={s.linkBtn} />
        </div>
        <B className={s.legendBar} />
        <div className={s.legend}>
          {Array.from({ length: 3 }, (_, i) => (
            <B key={i} className={s.legendItem} />
          ))}
        </div>
      </div>

      <div className={`card ${t.planCard}`}>
        <div className={t.planHeader}>
          <B className={s.planProgress} />
          <B className={s.planDate} />
        </div>
        <div className={t.progress} />
        <div className={t.planList}>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className={s.planRow}>
              <B className={s.check} />
              <div className={s.planText}>
                <B className={s.planTitle} />
                <B className={s.planMeta} />
              </div>
              <B className={s.chip} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One "My courses" row: dot, code and percentage over the mastery bar. */
function CourseRow() {
  return (
    <div className={s.courseRow}>
      <div className={s.courseHead}>
        <span className={s.courseName}>
          <B className={s.dot} />
          <B className={s.courseCode} />
        </span>
        <B className={s.coursePct} />
      </div>
      <B className={s.bar} />
    </div>
  );
}

/** A card header: a label on the left, a small ghost button on the right. */
function CardHead({ wide = false }: { wide?: boolean }) {
  return (
    <div className={d.legacyCardHead}>
      <B className={s.cardLabel} />
      <B className={wide ? s.wideBtn : s.linkBtn} />
    </div>
  );
}

/** The top-nav layout: My courses + Upcoming | hero + map | week, stats, Learn next. */
function TopNavLayout() {
  return (
    <>
      <div className={s.legacyTabs}>
        <B className={s.legacyTab} />
        <B className={s.legacyTab} />
      </div>
      <div className={s.legacyGrid}>
        <div className={d.panelColumn}>
          <div className={`card ${d.legacyCard}`}>
            <CardHead wide />
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className={s.legacyCourse}>
                <CourseRow />
              </div>
            ))}
          </div>
          <div className={`card ${d.legacyCard}`}>
            <CardHead />
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className={d.assignment}>
                <div className={`${d.assignmentBody} ${s.stack}`}>
                  <B className={s.planTitle} />
                  <B className={s.planMeta} />
                </div>
                <B className={s.chip} />
              </div>
            ))}
          </div>
        </div>

        <div className={d.mainColumn}>
          <Hero centered />
          <GraphCard />
        </div>

        <div className={`${d.panelColumn} ${s.legacyRight}`}>
          <div className={d.legacyActions}>
            <B className={s.legacyStart} />
          </div>
          <div className={`card ${d.legacyCard}`}>
            <B className={s.cardLabel} />
            <B className={s.weekLine} />
            <div className={d.weekGrid}>
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className={d.weekDay}>
                  <B className={s.weekLabel} />
                  <B className={s.weekMark} />
                </div>
              ))}
            </div>
          </div>
          <div className={`card ${d.statsCard}`}>
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className={s.miniStat}>
                <B className={s.cardLabel} />
                <B className={s.statValue} />
                <B className={s.statSub} />
              </div>
            ))}
          </div>
          <div className={`card ${d.legacyCard}`}>
            <CardHead />
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className={s.learnItem}>
                <B className={s.planTitle} />
                <B className={s.planMeta} />
                <B className={s.learnReason} />
              </div>
            ))}
            <B className={s.studyRoom} />
          </div>
        </div>
      </div>
    </>
  );
}
