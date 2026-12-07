import React from "react";
import { SkeletonBlock as B } from "../SkeletonBlock";
import { TopBar } from "../TopBar";
import v from "../calendar/v2/CalendarV2.module.css";
import s from "./CalendarSkeleton.module.css";

/** The Agenda's groups as a typical week shows them: this week, next, later. */
const GROUPS = [3, 3, 2];
/** Title widths, cycled so the rows don't read as one repeated bar. */
const TITLES = [s.titleA, s.titleB, s.titleC];
/** The compact month: six weeks of seven days. */
const MINI_DAYS = 42;

/**
 * The Calendar's body while its dates load: the Agenda (the view every visit
 * opens on), drawn in CalendarV2's own frame (`CalendarV2.module.css`), so
 * nothing moves when the dates land: the groups of date rows on the left, the
 * compact month, the busiest week and the Google line on the right, and on a
 * phone the week strip on top with the side column under the rows.
 */
export function CalendarSkeleton() {
  return (
    <div
      className={v.page}
      data-testid="calendar-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading your calendar"
    >
      {/* A phone's week strip (hidden on wider screens, as the page's). */}
      <div className={v.weekStrip} aria-hidden>
        {Array.from({ length: 7 }, (_, i) => <B key={i} className={s.stripDay} />)}
      </div>
      <div className={v.agendaLayout} aria-hidden>
        <div className={v.agenda}>
          {GROUPS.map((rows, g) => (
            <div key={g} className={v.list}>
              <div className={`${v.groupHead} items-center`}>
                <B className={s.groupName} />
                <B className={s.groupRange} />
              </div>
              <div className={v.list}>
                {Array.from({ length: rows }, (_, r) => <AgendaRow key={r} title={TITLES[(g + r) % TITLES.length]} />)}
              </div>
            </div>
          ))}
        </div>
        <div className={v.rail}>
          <div className={`flex flex-col gap-2 ${v.miniCard}`}>
            <B className={s.miniTitle} />
            <div className={v.mini}>
              {Array.from({ length: 7 }, (_, i) => (
                <div key={`d${i}`} className={v.miniDow}><B className={s.miniDowMark} /></div>
              ))}
              {Array.from({ length: MINI_DAYS }, (_, i) => (
                <div key={i} className={s.miniDay}><B className={s.miniDayMark} /></div>
              ))}
            </div>
          </div>
          <div className="flex flex-col px-1">
            <B className={s.line} />
            <B className={`${s.line} ${s.lineShort}`} />
            <B className={`${s.line} ${s.lineLink}`} />
          </div>
          <B className={s.google} />
        </div>
      </div>
    </div>
  );
}

/** One Agenda row (CalendarViews AgendaRow): the date, the course swatch,
 *  title and kind, the countdown. */
function AgendaRow({ title }: { title: string }) {
  return (
    <div className={`${v.row} ${v.rowStack}`}>
      <div className={v.rowLine}>
        <div className={v.dateBlock}>
          <B className={s.dow} />
          <B className={s.dayNum} />
        </div>
        <div className={v.rowMain}>
          <div className={v.titleLine}>
            <B className={s.swatch} />
            <B className={`${s.title} ${title}`} />
            <B className={s.chip} />
          </div>
        </div>
        <div className={v.rowEnd}>
          <div className={`${v.when} flex justify-end`}><B className={s.when} /></div>
        </div>
      </div>
    </div>
  );
}

/**
 * The whole screen before the Calendar has loaded: CalendarV2's TopBar with
 * its controls as blocks (the view switch, All courses, Import syllabus,
 * More), then the Agenda. Calendar.tsx shows it while it reads the dates, and
 * the route's loading.tsx / Suspense fallback before its JS has run.
 */
export function CalendarLoading() {
  return (
    <div>
      <TopBar
        title="Calendar"
        actions={
          <>
            <B className={s.viewToggle} />
            <B className={s.coursesBtn} />
            <B className={s.importBtn} />
            <B className={s.moreBtn} />
          </>
        }
      />
      <CalendarSkeleton />
    </div>
  );
}
