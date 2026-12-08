"use client";

import React from "react";
import { SkeletonBlock as B } from "../SkeletonBlock";
import dg from "./DailyGoalCard.module.css";
import et from "./ExamTabs.module.css";
import fc from "./FocusCard.module.css";
import rb from "./ReadinessBand.module.css";
import rm from "./Roadmap.module.css";
import hub from "./StudyHub.module.css";
import k from "./StudyHubSkeleton.module.css";

/**
 * The Study hub while its courses and concepts load: the hub's own frame
 * (StudyHub.module.css `.shell > .page > .hub` and its grid areas), each panel
 * drawn from that panel's stylesheet, so nothing moves when the data lands and
 * the "Add a course" empty state is never flashed at a student who simply has
 * not finished loading.
 *
 * Width comes from the container, as the hub's does: the hub's own container
 * queries (1060 / 730 / 700px) lay the frame out, and this sheet's queries on
 * its own container, which is exactly as wide, size the blocks. The header
 * follows the viewport (HubHeader switches on `useIsMobile`, 768px) with a
 * media query, so the route's server-rendered loading.tsx is right before JS.
 */
export function StudyHubSkeleton() {
  return (
    <div className={k.root} role="status" aria-busy="true" aria-label="Loading your study hub" data-testid="study-skeleton">
      <div className={`${hub.shell} ${hub.page}`}>
        <div className={`${hub.hub} ${hub.hubType}`}>
          <Header />
          <ExamRow />
          <section className={`${hub.areaReady} ${hub.readyGrid} ${hub.readySection}`}>
            <Readiness />
            <Focus />
          </section>
          <Roadmap />
          <aside className={`${hub.areaRail} ${hub.rail}`}>
            <div className={hub.dailyGoal}>
              <DailyGoal />
            </div>
            <Recent />
          </aside>
        </div>
      </div>
    </div>
  );
}

/** The title, the course picker, and the three tool buttons (HubHeader). */
function Header() {
  return (
    <div className={`${hub.areaHeader} ${k.header}`}>
      <div className={`${hub.headRow} ${k.headRow}`}>
        <div aria-hidden className={`h-serif ${k.title}`}>Study</div>
        <B className={k.picker} />
        <div className={k.tools}>
          <B className={k.tool} />
          <B className={k.tool} />
          <B className={k.tool} />
        </div>
      </div>
    </div>
  );
}

/** The exam tabs ("All concepts" and two exams), "+", and the deadlines
 *  bell (ExamTabs). On a phone, three tabs push "+" and the bell onto a row
 *  of their own, as the loaded row does. */
function ExamRow() {
  return (
    <div className={`${hub.areaTabs} ${et.row}`}>
      <div className={k.tabs}>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className={k.tab}>
            <B className={k.tabTitle} />
            <B className={k.tabDate} />
          </div>
        ))}
      </div>
      <B className={k.addExam} />
      <div className={et.bellWrap}>
        <B className={k.bell} />
      </div>
    </div>
  );
}

/** The readiness figure: the percentage, its label, the concept squares. */
function Readiness() {
  return (
    <div className={rb.band}>
      <div className={rb.figureRow}>
        <B className={k.pct} />
        <div className={k.labels}>
          <B className={k.label} />
          <B className={k.note} />
        </div>
      </div>
      <div className={rb.key}>
        <div className={rb.squares}>
          {Array.from({ length: 12 }, (_, i) => (
            <B key={i} className={k.square} />
          ))}
        </div>
        {/* Proficient, developing, getting started, not started. */}
        <div className={k.legend}>
          {Array.from({ length: 4 }, (_, i) => (
            <B key={i} className={k.legendChip} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The Up Next block: the olive block it always is, its contents faint, with
 *  its three actions (Start quiz, the flashcards one, Learn). */
function Focus() {
  return (
    <div className={`${fc.block} ${k.focus}`}>
      <div className={k.focusBody}>
        <div className={k.focusMain}>
          <B className={`${k.onDark} ${k.micro}`} />
          <div className={k.focusConcept}>
            <B className={`${k.onDark} ${k.ring}`} />
            <div className={k.nameCol}>
              <B className={`${k.onDark} ${k.name}`} />
              <B className={`${k.onDark} ${k.prereqs}`} />
            </div>
          </div>
        </div>
        <div className={k.focusActions}>
          <B className={`${k.onDark} ${k.act}`} />
          <B className={`${k.onDark} ${k.act}`} />
          <B className={`${k.onDark} ${k.act}`} />
        </div>
      </div>
    </div>
  );
}

/** The roadmap: its heading, then columns of concept tiles. */
function Roadmap() {
  return (
    <section className={`${hub.areaRoadmap} ${rm.section}`}>
      <div className={rm.head}>
        <B className={k.roadmapLabel} />
        <B className={k.caption} />
      </div>
      <div className={rm.grid}>
        {Array.from({ length: 4 }, (_, col) => (
          <div key={col} className={rm.column}>
            <div className={rm.colHead}>
              <div className={rm.colTitleRow}>
                <B className={k.colTitle} />
                <B className={k.colFrac} />
              </div>
              <div className={rm.bars}>
                {Array.from({ length: 8 }, (_, i) => (
                  <B key={i} className={k.colBar} />
                ))}
              </div>
            </div>
            {Array.from({ length: 3 }, (_, i) => (
              <B key={i} className={k.tile} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

/** The Daily Goal card (DailyGoalCard), drawn from its own classes. */
function DailyGoal() {
  return (
    <div className={`card ${dg.card}`}>
      <div className={dg.head}>
        <B className={k.cardLabel} />
        <B className={k.goalNote} />
      </div>
      <div className={dg.figure}>
        <B className={k.goalFigure} />
      </div>
      <div className={dg.progress} />
      <div className={dg.section}>
        <div className={dg.subhead}>
          <B className={k.subhead} />
        </div>
        <div className={dg.chart}>
          {Array.from({ length: 7 }, (_, i) => (
            <B key={i} className={k.chartBar} />
          ))}
        </div>
        <div className={dg.days}>
          {Array.from({ length: 7 }, (_, i) => (
            <B key={i} className={k.dayLabel} />
          ))}
        </div>
      </div>
      <div className={dg.section}>
        <div className={dg.subhead}>
          <B className={k.subhead} />
        </div>
        <div className={dg.rows}>
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className={dg.row}>
              <B className={k.rowLabel} />
              <B className={k.rowTrack} />
              <B className={k.rowMin} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Recent Activity: its label and a few rows (RecentActivity). */
function Recent() {
  return (
    <div className={k.recent}>
      <B className={k.recentLabel} />
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className={k.recentRow}>
          <B className={k.recentIcon} />
          <div className={k.recentText}>
            <B className={k.recentTitle} />
            <B className={k.recentMeta} />
          </div>
        </div>
      ))}
    </div>
  );
}
