"use client";
// The redesigned calendar (behind `calendar_v2`; design: the Claude Design
// boards in calendar/v2/__fixtures__). screens/Calendar.tsx keeps the data,
// the Google connection and the syllabus upload, and hands them in; this is
// the page: Agenda (the default), Month, Week and Semester views, a course
// filter, an opened item, and an empty state for a calendar with nothing on it.
import React from "react";
import { useFlag } from "@/context/FlagsContext";
import { LEARNING_LOOP_FLAG } from "@/lib/learningLoopFlag";
import { plural } from "@/lib/learningCopy";
import { useUser } from "@/context/UserContext";
import type { Assignment, EnrolledCourse } from "@/lib/api";
import { studyGuideHref } from "@/lib/toolHrefs";
import { TopBar } from "../../TopBar";
import { Button, Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Toggle } from "@/components/ui";
import {
  addDays, agendaOf, busiestWeek, coursesOf, daysBetween, monthCells, monthTitle, rangeText,
  semesterLanes, semesterStart, shortDate, startOfWeek, toItems, undatedOf, weekCells, weekLoads, weekdayShort, WEEKDAYS,
  type CalItem,
} from "./calendarModel";
import { AgendaView, KindKey, MonthView, SemesterView, Swatch, WeekView } from "./CalendarViews";
import { ItemPanel } from "./ItemPanel";
import { useExamReadiness } from "./useExamReadiness";
import styles from "./CalendarV2.module.css";

export const CALENDAR_COPY = {
  title: "Calendar",
  views: { agenda: "Agenda", month: "Month", week: "Week", semester: "Semester" },
  viewLabel: "View",
  importSyllabus: "Import syllabus",
  more: "More",
  addDate: "Add a date",
  exportCsv: "Export as CSV",
  connectGoogle: "Connect Google Calendar",
  syncGoogle: "Sync to Google Calendar",
  viewGoogle: "View Google events",
  disconnectGoogle: "Disconnect Google Calendar",
  confirmDisconnect: "Click again to disconnect",
  allCourses: "All courses",
  coursesShown: "Courses shown",
  someCourses: (shown: number, total: number) => `${shown} of ${total} courses`,
  prev: { month: "Previous month", week: "Previous week", semester: "Earlier weeks" },
  next: { month: "Next month", week: "Next week", semester: "Later weeks" },
  today: "Today",
  busiest: (range: string) => `Busiest week: ${range}`,
  busiestText: (count: number, exams: number) =>
    `${count} due${exams ? `, ${exams === 1 ? "1 of them an exam" : `${exams} of them exams`}` : ""}.`,
  prepareFor: (title: string) => `Prepare for ${title}`,
  google: "Google Calendar",
  googleOff: "See your classes beside these dates.",
  connected: "Connected",
  connect: "Connect",
  googleNothing: "Dates you add are sent to Google Calendar when you sync.",
  googleAllOn: (n: number) => n === 1 ? "Your 1 date is on Google Calendar." : `All ${n} dates are on Google Calendar.`,
  googleSomeOn: (on: number, total: number) => `${on} of ${plural(total, "date")} are on Google Calendar.`,
  addToGoogle: (n: number) => `Add ${plural(n, "date")} to Google`,
  adding: "Adding…",
  emptyTitle: "Add your semester's dates",
  emptyText: "Import a syllabus and Sapling finds its exams, quizzes and homework. You can fix any date afterwards.",
  emptySteps: [
    ["Upload the syllabus", "A PDF, Word or PowerPoint file from any of your courses."],
    ["Check what we found", "Fix a date, remove one, add one we missed."],
    ["See it all here", "Exams, quizzes and homework, soonest first."],
  ],
  emptyImport: "Import a syllabus",
  emptyAdd: "Add a date yourself",
  emptyGoogle: "Or connect Google Calendar",
  thisWeek: "This week",
} as const;

type View = keyof typeof CALENDAR_COPY.views;
const SEMESTER_WEEKS = 8;

export interface CalendarV2Props {
  assignments: Assignment[];
  courses: EnrolledCourse[];
  /** "now" (lib/testMode in the screen). */
  now: Date;
  googleConnected: boolean;
  importingGoogle: boolean;
  disconnectArmed: boolean;
  onImportSyllabus: () => void;
  onConnectGoogle: () => void;
  /** Sends every dated item not yet on Google; the card waits for it. */
  onSyncGoogle: () => void | Promise<void>;
  onViewGoogleEvents: () => void;
  onDisconnectGoogle: () => void;
  onExportCsv: () => void;
  onReload: () => void;
}

const CHEVRON = { left: "M10 3.5 5.5 8l4.5 4.5", right: "M6 3.5 10.5 8 6 12.5", down: "M3.5 6 8 10.5 12.5 6" } as const;

function Chevron({ dir }: { dir: keyof typeof CHEVRON }) {
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d={CHEVRON[dir]} />
    </svg>
  );
}

/** The header's 34px controls, beside the view switch (Toggle's small size). */
const HEADER_BTN = "h-8.5";

function MoreMenu(p: Pick<CalendarV2Props, "googleConnected" | "importingGoogle" | "disconnectArmed" | "onConnectGoogle" | "onSyncGoogle" | "onViewGoogleEvents" | "onDisconnectGoogle" | "onExportCsv"> & { onAdd: (from: HTMLElement | null) => void }) {
  const button = React.useRef<HTMLButtonElement>(null);
  // Add a date opens the item panel, which takes focus to its heading: the
  // menu must not hand focus back to More as it closes.
  const adding = React.useRef(false);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button ref={button} size="sm" className={`${HEADER_BTN} w-8.5 p-0 justify-center`} aria-label={CALENDAR_COPY.more} data-testid="calendar-more">
          <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="12.5" cy="8" r="1.4" /></svg>
        </Button>
      </MenuTrigger>
      <MenuContent id="calendar-more-menu" label={CALENDAR_COPY.more} align="end" width="w-60" data-testid="calendar-more-menu"
        onCloseAutoFocus={(e) => { if (adding.current) { adding.current = false; e.preventDefault(); } }}>
        <MenuItem onSelect={() => { adding.current = true; p.onAdd(button.current); }} data-testid="calendar-add-date">{CALENDAR_COPY.addDate}</MenuItem>
        <MenuItem onSelect={p.onExportCsv} data-testid="calendar-export-csv">{CALENDAR_COPY.exportCsv}</MenuItem>
        <MenuSeparator />
        {p.googleConnected ? (
          <>
            <MenuItem onSelect={() => void p.onSyncGoogle()} data-testid="calendar-sync-google">{CALENDAR_COPY.syncGoogle}</MenuItem>
            <MenuItem disabled={p.importingGoogle} onSelect={p.onViewGoogleEvents} data-testid="calendar-view-google">{CALENDAR_COPY.viewGoogle}</MenuItem>
            {/* Click twice: the first click arms it and keeps the menu open. */}
            <MenuItem onSelect={(e) => { if (!p.disconnectArmed) e.preventDefault(); p.onDisconnectGoogle(); }}
              className={p.disconnectArmed ? "text-err" : undefined} data-testid="calendar-disconnect-google">
              {p.disconnectArmed ? CALENDAR_COPY.confirmDisconnect : CALENDAR_COPY.disconnectGoogle}
            </MenuItem>
          </>
        ) : (
          <MenuItem onSelect={p.onConnectGoogle} data-testid="calendar-connect-google">{CALENDAR_COPY.connectGoogle}</MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}

function CourseFilter({ courses, hidden, onToggle }: {
  courses: ReturnType<typeof coursesOf>; hidden: ReadonlySet<string>; onToggle: (id: string | null) => void;
}) {
  const shown = courses.filter((c) => !hidden.has(c.id));
  const label = shown.length === courses.length ? CALENDAR_COPY.allCourses
    : shown.length === 1 ? shown[0].label : CALENDAR_COPY.someCourses(shown.length, courses.length);
  // A tick keeps the list open, so several courses can be toggled in a row.
  const stay = (e: Event) => e.preventDefault();
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button size="sm" className={`${HEADER_BTN} font-semibold gap-1.5`} data-testid="calendar-courses">
          {shown.length === 1 && courses.length > 1 && <Swatch color={shown[0].color} />}
          {label}
          <Chevron dir="down" />
        </Button>
      </MenuTrigger>
      <MenuContent id="calendar-courses-menu" label={CALENDAR_COPY.coursesShown} align="end" width="w-60" data-testid="calendar-courses-menu">
        <MenuCheckboxItem checked={hidden.size === 0} onCheckedChange={() => onToggle(null)} onSelect={stay} data-testid="calendar-course-all">
          {CALENDAR_COPY.allCourses}
        </MenuCheckboxItem>
        <MenuSeparator />
        {courses.map((c) => (
          <MenuCheckboxItem key={c.id} checked={!hidden.has(c.id)} onCheckedChange={() => onToggle(c.id)} onSelect={stay} data-testid={`calendar-course-${c.id}`}>
            <Swatch color={c.color} />{c.label}
          </MenuCheckboxItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function MiniMonth({ today, items, onPick }: { today: Date; items: CalItem[]; onPick: (d: Date) => void }) {
  const cells = monthCells(today, items, today);
  return (
    <section aria-labelledby="calendar-mini-h" className={`${styles.card} ${styles.miniCard}`} data-testid="calendar-mini">
      <h2 id="calendar-mini-h" className={styles.cardTitle}>{monthTitle(today)}</h2>
      <div className={styles.mini}>
        {WEEKDAYS.map((d) => <span key={d} className={styles.miniDow} aria-hidden>{d.slice(0, 1)}</span>)}
        {cells.map((c) => (
          <button key={c.iso} type="button" onClick={() => onPick(c.day)}
            className={`${styles.miniDay} ${c.inMonth ? "" : styles.miniOut} ${c.today ? styles.miniToday : ""}`}
            aria-label={`${weekdayShort(c.day)} ${shortDate(c.day)}${c.items.length ? `, ${c.items.length} due` : ""}`}>
            <span className={styles.miniNum}>{c.day.getDate()}</span>
            <span className={styles.dots} aria-hidden>
              {c.items.slice(0, 3).map((it) => <i key={it.id} style={{ "--course": it.color } as React.CSSProperties} />)}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function BusiestCard({ items, today, prepareHref }: { items: CalItem[]; today: Date; prepareHref: (i: CalItem) => string | null }) {
  const busy = busiestWeek(items, today);
  if (!busy) return null;
  const exam = busy.items.find((i) => i.kind === "Exam");
  const href = exam ? prepareHref(exam) : null;
  return (
    <section aria-labelledby="calendar-busy-h" className={`${styles.card} ${styles.cardWarn}`} data-testid="calendar-busiest">
      <h2 id="calendar-busy-h" className={styles.cardTitle}>{CALENDAR_COPY.busiest(busy.range)}</h2>
      <p className={styles.cardText}>{CALENDAR_COPY.busiestText(busy.count, busy.exams)}</p>
      {exam && href && <a href={href} className={styles.textBtn}>{CALENDAR_COPY.prepareFor(`${exam.course} ${exam.title}`)}</a>}
    </section>
  );
}

/** Google Calendar at a glance: connected or not, how many of the dated items
 *  are on Google (an item carries its Google event id once sent), and a way
 *  to send the rest. */
function GoogleCard({ connected, assignments, onConnect, onSync }: {
  connected: boolean; assignments: readonly Assignment[]; onConnect: () => void; onSync: () => void | Promise<void>;
}) {
  const [syncing, setSyncing] = React.useState(false);
  const dated = assignments.filter((a) => a.due_date);
  const onGoogle = dated.filter((a) => a.google_event_id).length;
  const left = dated.length - onGoogle;
  const sync = async () => {
    setSyncing(true);
    try { await onSync(); } finally { setSyncing(false); }
  };
  const text = !connected ? CALENDAR_COPY.googleOff
    : dated.length === 0 ? CALENDAR_COPY.googleNothing
    : left === 0 ? CALENDAR_COPY.googleAllOn(dated.length)
    : CALENDAR_COPY.googleSomeOn(onGoogle, dated.length);
  return (
    <section aria-labelledby="calendar-google-h" className={`${styles.card} ${connected ? "" : styles.cardDashed}`} data-testid="calendar-google-card">
      <div className={styles.cardHead}>
        <h2 id="calendar-google-h" className={styles.cardTitle}>{CALENDAR_COPY.google}</h2>
        {connected && <span className={styles.status} data-testid="calendar-google-status"><i aria-hidden />{CALENDAR_COPY.connected}</span>}
      </div>
      <p className={styles.cardText} data-testid="calendar-google-text">{text}</p>
      {!connected ? (
        <Button size="sm" className="self-start" onClick={onConnect} data-testid="calendar-google-connect">{CALENDAR_COPY.connect}</Button>
      ) : left > 0 && (
        <Button variant="primary" size="sm" className="self-start" disabled={syncing} aria-busy={syncing} onClick={() => void sync()} data-testid="calendar-google-sync">
          {syncing ? CALENDAR_COPY.adding : CALENDAR_COPY.addToGoogle(left)}
        </Button>
      )}
    </section>
  );
}

function WeekStrip({ today, items, onPick }: { today: Date; items: CalItem[]; onPick: (d: Date) => void }) {
  const cells = weekCells(today, items, today);
  return (
    <div className={styles.weekStrip} role="group" aria-label={CALENDAR_COPY.thisWeek}>
      {cells.map((c) => (
        <button key={c.iso} type="button" className={`${styles.stripDay} ${c.today ? styles.stripToday : ""}`}
          aria-current={c.today ? "date" : undefined} onClick={() => onPick(c.day)}
          aria-label={`${weekdayShort(c.day)} ${shortDate(c.day)}${c.items.length ? `, ${c.items.length} due` : ""}`}>
          {weekdayShort(c.day).slice(0, 1)}<strong>{c.day.getDate()}</strong>
          <span className={styles.dots} aria-hidden>
            {c.items.slice(0, 2).map((it) => <i key={it.id} style={{ "--course": it.color } as React.CSSProperties} />)}
          </span>
        </button>
      ))}
    </div>
  );
}

function EmptyCalendar({ onImport, onAdd, onConnect, googleConnected }: { onImport: () => void; onAdd: (from: HTMLElement) => void; onConnect: () => void; googleConnected: boolean }) {
  return (
    <section aria-labelledby="calendar-empty-h" className={styles.empty} data-testid="calendar-empty">
      <div className={styles.form}>
        <h2 id="calendar-empty-h" className={styles.emptyTitle}>{CALENDAR_COPY.emptyTitle}</h2>
        <p className={styles.cardText}>{CALENDAR_COPY.emptyText}</p>
      </div>
      <ol className={styles.steps}>
        {CALENDAR_COPY.emptySteps.map(([t, d], i) => (
          <li key={t} className={styles.step}><span className={styles.stepNum} aria-hidden>{i + 1}</span><strong>{t}</strong>{d}</li>
        ))}
      </ol>
      <div className={styles.emptyActions}>
        <button type="button" className="btn btn--primary" onClick={onImport} data-testid="calendar-empty-import">{CALENDAR_COPY.emptyImport}</button>
        <button type="button" className="btn" onClick={(e) => onAdd(e.currentTarget)} data-testid="calendar-empty-add">{CALENDAR_COPY.emptyAdd}</button>
        {!googleConnected && <button type="button" className={styles.textBtn} onClick={onConnect}>{CALENDAR_COPY.emptyGoogle}</button>}
      </div>
    </section>
  );
}

/** The opened item, held by id (null: a new date) so the panel shows it as
 *  reloaded after a save, and closed when a reload no longer has it. Closing
 *  hands focus back to the control that opened it, or to More if that is gone. */
function useOpenItem(all: CalItem[], undated: CalItem[]) {
  const [open, setOpen] = React.useState<{ id: string | null } | null>(null);
  const opener = React.useRef<HTMLElement | null>(null);
  // The focus hand-back waits a frame; a calendar gone by then must not move
  // focus on whatever replaced it (CI caught one test's frame landing in the next).
  const handBack = React.useRef(0);
  React.useEffect(() => () => cancelAnimationFrame(handBack.current), []);
  const item = open?.id ? all.find((i) => i.id === open.id) ?? undated.find((i) => i.id === open.id) ?? null : null;
  const gone = !!open?.id && !item;
  React.useEffect(() => { if (gone) setOpen(null); }, [gone]);
  const openItem = (it: CalItem | null, from?: HTMLElement | null) => { opener.current = from ?? null; setOpen({ id: it?.id ?? null }); };
  const closeItem = () => {
    setOpen(null);
    cancelAnimationFrame(handBack.current);
    handBack.current = requestAnimationFrame(() => {
      const back = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('[data-testid="calendar-more"]');
      back?.focus();
    });
  };
  return { isOpen: open !== null && !gone, item, openItem, closeItem };
}

function usePeriod(view: View, today: Date) {
  const [cursor, setCursorState] = React.useState(today);
  // which way the last move went, so the new period slides in from that side
  const [dir, setDir] = React.useState<1 | -1 | 0>(0);
  const step = (d: 1 | -1) => {
    setDir(d);
    setCursorState((c) => {
      if (view === "month") return new Date(c.getFullYear(), c.getMonth() + d, 1);
      return addDays(c, d * (view === "semester" ? 28 : 7));
    });
  };
  const setCursor = (c: Date) => { setDir(0); setCursorState(c); };
  return { cursor, setCursor, step, dir };
}

function periodTitle(view: View, cursor: Date): string {
  if (view === "month") return monthTitle(cursor);
  if (view === "week") { const s = startOfWeek(cursor); return rangeText(s, addDays(s, 6)); }
  const s = semesterStart(cursor);
  return rangeText(s, addDays(s, SEMESTER_WEEKS * 7 - 1));
}

export function CalendarV2(props: CalendarV2Props) {
  const { userId } = useUser();
  const today = React.useMemo(() => new Date(props.now.getFullYear(), props.now.getMonth(), props.now.getDate()), [props.now]);
  const [view, setView] = React.useState<View>("agenda");
  const period = usePeriod(view, today);
  const [hidden, setHidden] = React.useState<ReadonlySet<string>>(new Set());
  // `milestones` is a loop flag, and /api/flags does not apply the loop's gate:
  // the calendar (outside the loop) checks the loop itself.
  const loopOn = useFlag(LEARNING_LOOP_FLAG) === "on";
  const milestones = useFlag("milestones") === "on" && loopOn;
  const tutorShown = useFlag("hide_tutor") !== "on";
  const studyShown = useFlag("hide_study") !== "on";

  const all = React.useMemo(() => toItems(props.assignments, props.courses), [props.assignments, props.courses]);
  const undated = React.useMemo(() => undatedOf(props.assignments, props.courses), [props.assignments, props.courses]);
  const { isOpen, item: openItemNow, openItem, closeItem } = useOpenItem(all, undated);
  const items = React.useMemo(() => all.filter((i) => !hidden.has(i.courseId ?? "none")), [all, hidden]);
  const undatedShown = React.useMemo(() => undated.filter((i) => !hidden.has(i.courseId ?? "none")), [undated, hidden]);
  const upcomingExams = React.useMemo(() => all.filter((i) => i.kind === "Exam" && daysBetween(today, i.day) >= 0), [all, today]);
  const readiness = useExamReadiness(upcomingExams, props.courses, milestones);
  const prepareHref = (i: CalItem) => (milestones && tutorShown && i.courseId
    ? `/learn?course=${encodeURIComponent(i.courseId)}&milestone=${encodeURIComponent(i.id)}` : null);

  const toggleCourse = (id: string | null) => setHidden((h) => {
    if (id === null) return new Set();
    const next = new Set(h);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  // A day picked in the mini month, the phone strip or a month cell's "+n"
  // removes the button used: focus moves to the week's heading once it is up.
  const periodHeading = React.useRef<HTMLHeadingElement>(null);
  const focusPeriod = React.useRef(false);
  React.useEffect(() => { if (focusPeriod.current) { focusPeriod.current = false; periodHeading.current?.focus(); } });
  const pickDay = (d: Date) => { focusPeriod.current = true; period.setCursor(d); setView("week"); };

  const agenda = agendaOf(items, today);
  const semStart = semesterStart(period.cursor);
  const title = periodTitle(view, period.cursor);
  const itemProps = { today, readiness, prepareHref, onOpen: (i: CalItem, el: HTMLElement) => openItem(i, el) };

  const actions = (
    <>
      <span id="calendar-view-label" className={styles.srOnly}>{CALENDAR_COPY.viewLabel}</span>
      <Toggle options={(Object.keys(CALENDAR_COPY.views) as View[]).map((v) => ({ value: v, label: CALENDAR_COPY.views[v] }))}
        value={view} onChange={setView} size="sm" testid="calendar-view" labelledBy="calendar-view-label" />
      {all.length + undated.length > 0 && <CourseFilter courses={coursesOf([...all, ...undated])} hidden={hidden} onToggle={toggleCourse} />}
      <Button variant="primary" size="sm" className={HEADER_BTN} onClick={props.onImportSyllabus} data-testid="calendar-import-syllabus">
        {CALENDAR_COPY.importSyllabus}
      </Button>
      <MoreMenu {...props} onAdd={(from) => openItem(null, from)} />
    </>
  );

  return (
    <>
      {/* While an item is open the calendar behind it is inert: the panel is modal. */}
      <div className={styles.shell} inert={isOpen} data-testid="calendar-shell">
      <TopBar title={CALENDAR_COPY.title} actions={actions} />
      <div className={styles.page} data-testid="calendar-v2" data-view={view}>
        {all.length === 0 && undated.length === 0 ? (
          <EmptyCalendar onImport={props.onImportSyllabus} onAdd={(from) => openItem(null, from)} onConnect={props.onConnectGoogle} googleConnected={props.googleConnected} />
        ) : (
          <>
            {view !== "agenda" && (
              <div className={styles.toolbar}>
                <div className={styles.period}>
                  <h2 ref={periodHeading} tabIndex={-1} className={styles.periodTitle} aria-live="polite" data-testid="calendar-period">{title}</h2>
                  <div className={styles.stepper}>
                    <button type="button" className={styles.iconBtn} aria-label={CALENDAR_COPY.prev[view]} onClick={() => period.step(-1)} data-testid="calendar-prev"><Chevron dir="left" /></button>
                    <button type="button" className="btn btn--sm" onClick={() => period.setCursor(today)} data-testid="calendar-today">{CALENDAR_COPY.today}</button>
                    <button type="button" className={styles.iconBtn} aria-label={CALENDAR_COPY.next[view]} onClick={() => period.step(1)} data-testid="calendar-next"><Chevron dir="right" /></button>
                  </div>
                </div>
                <div className={styles.toolbarEnd}><KindKey /></div>
              </div>
            )}

            <div key={view === "agenda" ? view : `${view}:${title}`} className={styles.viewEnter}
              style={{ "--enter-x": `${period.dir * 12}px` } as React.CSSProperties}>
              {view === "agenda" && (
                <>
                  <WeekStrip today={today} items={items} onPick={pickDay} />
                  <div className={styles.agendaLayout}>
                    <AgendaView earlier={agenda.earlier} groups={agenda.groups} undated={undatedShown} {...itemProps} />
                    <aside className={styles.rail} aria-label="At a glance">
                      <MiniMonth today={today} items={items} onPick={pickDay} />
                      <BusiestCard items={items} today={today} prepareHref={prepareHref} />
                      <GoogleCard connected={props.googleConnected} assignments={props.assignments} onConnect={props.onConnectGoogle} onSync={props.onSyncGoogle} />
                    </aside>
                  </div>
                </>
              )}
              {view === "month" && (
                <MonthView cells={monthCells(period.cursor, items, today)} today={today} onOpen={itemProps.onOpen} onMore={pickDay} />
              )}
              {view === "week" && <WeekView cells={weekCells(period.cursor, items, today)} today={today} onOpen={itemProps.onOpen} />}
              {view === "semester" && (
                <>
                  <SemesterView weeks={SEMESTER_WEEKS} loads={weekLoads(semStart, SEMESTER_WEEKS, items)}
                    lanes={semesterLanes(items, semStart, SEMESTER_WEEKS)} today={today} heavyStart={busiestWeek(items, today)?.start ?? null} onOpen={itemProps.onOpen} />
                  <BusiestCard items={items} today={today} prepareHref={prepareHref} />
                </>
              )}
            </div>
          </>
        )}
      </div>
      </div>
      {isOpen && (
        <ItemPanel item={openItemNow} userId={userId} courses={props.courses} today={today}
          readiness={openItemNow ? readiness.get(openItemNow.id) ?? null : null}
          prepareHref={openItemNow && !openItemNow.undated ? prepareHref(openItemNow) : null}
          studyHref={openItemNow && studyShown && openItemNow.courseId ? studyGuideHref({ course: openItemNow.courseId }) : null}
          googleConnected={props.googleConnected} onClose={closeItem}
          onChanged={(closed) => { props.onReload(); if (closed) closeItem(); }} />
      )}
    </>
  );
}
