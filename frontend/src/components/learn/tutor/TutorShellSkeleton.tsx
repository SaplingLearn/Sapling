"use client";

import React from "react";
import { FullHeightScreen } from "../../FullHeightScreen";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import ls from "../LoopLearn.module.css";
import t from "./tutor.module.css";
import k from "./TutorShellSkeleton.module.css";

/**
 * The Tutor while it loads: LoopLearn's own shell (tutor.module.css `.shell`)
 * with the sidebar, the top bar and the New session home column drawn as
 * blocks, so nothing moves when the sessions land.
 *
 * Width comes from the shell, as LoopLearn's does (useTutorLayout: the 252px
 * sidebar opens only while the conversation keeps 560px beside it, so from an
 * 812px shell). This sheet's container query hides the sidebar and shows the
 * top bar's "Show sidebar" button below that, and its phone media query
 * (useIsMobile: below 768px) draws the phone's top bar, so the route's
 * server-rendered loading.tsx is right before any JS.
 */
export function TutorShellSkeleton() {
  return (
    <FullHeightScreen className={ls.screen}>
      <div
        className={`${t.shell} ${k.shell}`}
        role="status"
        aria-busy="true"
        aria-label="Loading the tutor"
        data-testid="learn-skeleton"
      >
        <Sidebar />
        <div className={t.main}>
          <div className={t.topbar} aria-hidden>
            <B className={k.showSide} />
            <div className={t.topTitle}>
              <B className={k.topTitle} />
            </div>
            <div className={t.topActs}>
              <B className={k.phoneAct} />
            </div>
          </div>
          <div className={t.body}>
            <div className={t.center}>
              <div className={t.home}>
                <HomeColumn />
              </div>
            </div>
          </div>
        </div>
      </div>
    </FullHeightScreen>
  );
}

/**
 * The page area alone, for LoopLearn's own wait inside its shell (the session
 * list still loading): the New session column as blocks. `caption`, when a
 * start is already in flight, says so in words under the blocks.
 */
export function TutorPageSkeleton({ caption }: { caption?: string }) {
  return (
    <div
      className={t.home}
      role="status"
      aria-busy="true"
      aria-label={caption ?? "Loading your sessions"}
      data-testid="tutor-page-skeleton"
    >
      <HomeColumn />
      {caption && <p className={t.ctaNote}>{caption}</p>}
    </div>
  );
}

/** The New session home (TutorPages TutorHome): mark, heading, the pull
 *  quote, the suggestion pills and the start button. Children of `.home`, so
 *  its own `> .heroMark` / `> .suggest` spacing applies. */
function HomeColumn() {
  return (
    <>
      <span className={t.heroMark} aria-hidden>
        <B className={k.heroIcon} />
      </span>
      <B className={k.heading} />
      {/* A phone wraps the heading onto a second line. */}
      <B className={k.headingWrap} />
      <div className={k.quote} aria-hidden>
        <B className={k.quoteLine} />
        <B className={k.quoteLine} />
      </div>
      <div className={t.suggest} aria-hidden>
        <B className={k.pill} />
        <B className={k.pill} />
        <B className={k.pill} />
      </div>
      <B className={k.cta} />
    </>
  );
}

/** The sidebar (TutorSidebar): its title, New session, search, then the
 *  Courses and Recents lists. */
function Sidebar() {
  return (
    <div className={`${t.side} ${k.side}`} aria-hidden>
      <div className={t.sideInner}>
        <div className={t.sideHead}>
          <div className={`h-serif ${k.sideTitle}`}>Tutor</div>
          <B className={k.iconBtn} />
        </div>
        <B className={k.sideNew} />
        <div className={t.search}>
          <B className={k.searchIcon} />
          <B className={k.searchText} />
        </div>
        <div className={t.sideSec}>
          <B className={k.secLabel} />
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className={k.row}>
              <B className={k.dot} />
              <B className={k.code} />
              <B className={k.rowText} />
            </div>
          ))}
        </div>
        <div className={t.sideSec}>
          <B className={k.secLabel} />
          <B className={k.when} />
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className={k.row}>
              <B className={k.dot} />
              <B className={k.rowText} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
