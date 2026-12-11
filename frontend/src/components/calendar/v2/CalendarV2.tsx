"use client";
// The calendar (design: the Claude Design boards in
// calendar/v2/__fixtures__). screens/Calendar.tsx keeps the data,
// the Google connection and the syllabus upload, and hands them in; this is
// the page: Agenda (the default), Month, Week and Semester views, a course
// filter, an opened item, and an empty state for a calendar with nothing on it.
import React from "react";
import { useUser } from "@/context/UserContext";
import { useFlag } from "@/context/FlagsContext";
import type { Assignment, EnrolledCourse } from "@/lib/api";
import { TopBar } from "../../TopBar";
import { Button, EmptyState, Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Toggle } from "@/components/ui";
import { Icon } from "@/components/Icon";
import {
  addDays, agendaOf, busiestWeek, coursesOf, monthCells, monthTitle, rangeText,
  semesterLanes, semesterStart, shortDate, startOfWeek, toItems, undatedOf, weekCells, weekLoads, weekdayShort, WEEKDAYS,
  type CalItem,
} from "./calendarModel";
import { AgendaView, MonthView, SemesterView, Swatch, WeekView } from "./CalendarViews";
import { ItemPanel } from "./ItemPanel";
import { ItemPopover } from "./ItemPopover";
import { ItemCard, type CardControl } from "./ItemCard";
import { useExamReadiness, type ExamReadiness } from "./useExamReadiness";
import type { CoveredConcept } from "./useCoverage";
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
  googleConnected: "Google Calendar connected",
  googleAllOn: "all synced",
  googleNoneOn: "nothing synced yet",
  googleSomeOn: (on: number, total: number) => `${on} of ${total} synced`,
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
  prepareFor: (title: string) => `Prepare for ${title}`,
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
  /** Sends every dated item not yet on Google (More → Sync). */
  onSyncGoogle: () => void | Promise<void>;
  onViewGoogleEvents: () => void;
  onDisconnectGoogle: () => void;
  onExportCsv: () => void;
  onReload: () => void;
  /** A recording of the calendar (the landing page's Calendar card): what
   *  the graph and the course outline would say, handed in, so the page
   *  reads nothing. Unset in the app. */
  recording?: CalendarRecording;
}

export interface CalendarRecording {
  /** Each upcoming exam's readiness, by item id. */
  readiness: ReadonlyMap<string, ExamReadiness>;
  /** What each item covers, by item id (none: it covers nothing known). */
  coverage: Readonly<Record<string, CoveredConcept[]>>;
}

const NO_EXAMS: CalItem[] = [];

/** The header's 34px controls, beside the view switch (Toggle's small size). */
const HEADER_BTN = "h-8.5";
/** A 34px square icon button (More). */
const ICON_BTN = `${HEADER_BTN} w-8.5 p-0 justify-center`;
/** A period arrow: round and borderless beside Today, as a calendar app's. */
const STEP_BTN = "size-8.5 p-0 justify-center rounded-full text-text-dim hover:text-text";

function MoreMenu(p: Pick<CalendarV2Props, "googleConnected" | "importingGoogle" | "disconnectArmed" | "onConnectGoogle" | "onSyncGoogle" | "onViewGoogleEvents" | "onDisconnectGoogle" | "onExportCsv"> & { onAdd: (from: HTMLElement | null) => void }) {
  const button = React.useRef<HTMLButtonElement>(null);
  // Add a date opens the item panel, which takes focus to its heading: the
  // menu must not hand focus back to More as it closes.
  const adding = React.useRef(false);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button ref={button} size="sm" className={ICON_BTN} aria-label={CALENDAR_COPY.more} data-testid="calendar-more">
          <Icon name="more" size={16} />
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
          <Icon name="chevron-down" size={12} />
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
    <section aria-labelledby="calendar-mini-h" className={`flex flex-col gap-2 ${styles.miniCard}`} data-testid="calendar-mini">
      <h2 id="calendar-mini-h" className="m-0 px-1 text-md font-semibold">{monthTitle(today)}</h2>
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

/** The heaviest week in one quiet line (like the Google status): from this
 *  week on in the Agenda, or within the period the Semester view shows. */
function BusiestCard({ items, from, weeks, prepareHref }: { items: CalItem[]; from: Date; weeks?: number; prepareHref?: (i: CalItem) => string | null }) {
  const busy = busiestWeek(items, from, weeks);
  if (!busy) return null;
  // The week's exam is one click from its milestone.
  const exam = busy.items.find((i) => i.kind === "Exam");
  const href = exam && prepareHref ? prepareHref(exam) : null;
  return (
    <p className="m-0 px-1 text-sm leading-normal text-text-dim" data-testid="calendar-busiest">
      <span className="font-semibold text-text">{CALENDAR_COPY.busiest(busy.range)}</span>
      {" · "}{CALENDAR_COPY.busiestText(busy.count, busy.exams)}
      {exam && href && (
        <a href={href} className="mt-1 block font-semibold text-accent no-underline hover:underline" data-testid="calendar-busiest-prepare">
          {CALENDAR_COPY.prepareFor(`${exam.course} ${exam.title}`)}
        </a>
      )}
    </p>
  );
}

/** Google Calendar in one quiet line: connected (and how much of the
 *  calendar is on Google: an item carries its Google event id once sent), or
 *  a link to connect. Syncing and disconnecting live in the More menu. */
function GoogleStatus({ connected, assignments, onConnect }: {
  connected: boolean; assignments: readonly Assignment[]; onConnect: () => void;
}) {
  if (!connected) {
    return (
      <Button variant="link" className="self-start text-sm" onClick={onConnect} data-testid="calendar-google-connect">
        {CALENDAR_COPY.connectGoogle}
      </Button>
    );
  }
  const dated = assignments.filter((a) => a.due_date);
  const onGoogle = dated.filter((a) => a.google_event_id).length;
  const synced = dated.length === 0 ? null
    : onGoogle === dated.length ? CALENDAR_COPY.googleAllOn
    : onGoogle === 0 ? CALENDAR_COPY.googleNoneOn
    : CALENDAR_COPY.googleSomeOn(onGoogle, dated.length);
  return (
    <p className="m-0 flex items-center gap-1.5 text-sm text-text-dim" data-testid="calendar-google-status">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent" />
      {CALENDAR_COPY.googleConnected}
      {synced && <span data-testid="calendar-google-text">· {synced}</span>}
    </p>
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
    <section aria-label={CALENDAR_COPY.emptyTitle} className={`card ${styles.empty}`} data-testid="calendar-empty">
      <EmptyState title={CALENDAR_COPY.emptyTitle} body={CALENDAR_COPY.emptyText} action={
        <>
          <Button variant="primary" onClick={onImport} data-testid="calendar-empty-import">{CALENDAR_COPY.emptyImport}</Button>
          <Button onClick={(e) => onAdd(e.currentTarget)} data-testid="calendar-empty-add">{CALENDAR_COPY.emptyAdd}</Button>
          {!googleConnected && <Button variant="link" onClick={onConnect} data-testid="calendar-empty-google">{CALENDAR_COPY.emptyGoogle}</Button>}
        </>
      } />
      <ol className={styles.steps}>
        {CALENDAR_COPY.emptySteps.map(([t, d], i) => (
          <li key={t} className={styles.step}><span className={styles.stepNum} aria-hidden>{i + 1}</span><strong>{t}</strong>{d}</li>
        ))}
      </ol>
    </section>
  );
}

/** The opened item, held by id (null: a new date) so the panel shows it as
 *  reloaded after a save, and closed when a reload no longer has it. Closing
 *  hands focus back to the control that opened it, or to More if that is gone. */
/** An Agenda item opened in its row: what its card shows (ItemCard, inline),
 *  on the row's title edge. Escape closes an open dropdown list first, then
 *  leaves editing, then closes the row. */
function AgendaDetails({ item, userId, courses, today, googleConnected, onClose, onChanged, coverage }: {
  item: CalItem; userId: string; courses: readonly EnrolledCourse[]; today: Date; googleConnected: boolean;
  onClose: () => void; onChanged: (closed: boolean) => void; coverage?: CoveredConcept[];
}) {
  const card = React.useRef<CardControl>(null);
  return (
    <div className="ml-14 pb-1" data-testid={`calendar-expanded-${item.id}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.currentTarget.querySelector('[role="listbox"]')) return;
        e.stopPropagation();
        if (card.current?.editing) card.current.stopEdit(); else onClose();
      }}>
      <ItemCard inline item={item} userId={userId} courses={courses} today={today} googleConnected={googleConnected}
        onChanged={onChanged} control={card} coverage={coverage} />
    </div>
  );
}

/** What is open: a dated item's card (`peek`, ItemPopover, which edits in
 *  place) or the side-panel form (`edit`, ItemPanel) for an undated item or a
 *  new date (id null). */
function useOpenItem(all: CalItem[], undated: CalItem[]) {
  type Open = { id: string | null; mode: "peek" | "expand" | "edit"; from: HTMLElement | null };
  const [open, setOpenState] = React.useState<Open | null>(null);
  // What is open as of the last call, not the last render: a close that
  // arrives after another item opened (in the same tick) must see it.
  const current = React.useRef<Open | null>(null);
  const setOpen = (next: Open | null) => { current.current = next; setOpenState(next); };
  const opener = React.useRef<HTMLElement | null>(null);
  const item = open?.id ? all.find((i) => i.id === open.id) ?? undated.find((i) => i.id === open.id) ?? null : null;
  const gone = !!open?.id && !item;
  React.useEffect(() => { if (gone) { current.current = null; setOpenState(null); } }, [gone]);
  // Focus goes back to the opener a frame after closing; a calendar that
  // unmounts first cancels it, so it never lands in whatever comes next.
  const refocus = React.useRef<number | null>(null);
  React.useEffect(() => () => { if (refocus.current != null) cancelAnimationFrame(refocus.current); }, []);
  /** A dated item opens on its card (`inline`: in its Agenda row, where a
   *  second press closes it again); an undated one, or a new date, on the form. */
  const openItem = (it: CalItem | null, from?: HTMLElement | null, inline = false) => {
    // Opening another item cancels a pending refocus on the last one, which
    // would otherwise land outside the new card and close it.
    if (refocus.current != null) { cancelAnimationFrame(refocus.current); refocus.current = null; }
    opener.current = from ?? null;
    const mode = !it || it.undated ? "edit" : inline ? "expand" : "peek";
    const o = current.current;
    setOpen(mode === "expand" && o?.mode === "expand" && o.id === it?.id ? null : { id: it?.id ?? null, mode, from: from ?? null });
  };
  /** `refocusOpener` false: closed by a press elsewhere; focus stays where it
   *  went. `id`: the item whose card is closing. A close for an item no longer
   *  open does nothing at all (not even move focus): a press on another item
   *  opens it BEFORE the old card's press-outside close arrives (Radix fires it
   *  after the click), and a save or delete can finish after another item
   *  opened. */
  const closeItem = (refocusOpener = true, id?: string) => {
    if (id && current.current?.id !== id) return;
    setOpen(null);
    if (refocus.current != null) cancelAnimationFrame(refocus.current);
    refocus.current = null;
    if (!refocusOpener) return;
    refocus.current = requestAnimationFrame(() => {
      refocus.current = null;
      const back = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('[data-testid="calendar-more"]');
      back?.focus();
    });
  };
  const live = open !== null && !gone;
  return {
    peeking: live && open?.mode === "peek",
    expandedId: live && open?.mode === "expand" ? open.id : null,
    editing: live && open?.mode === "edit",
    item, anchor: open?.from ?? null, openItem, closeItem,
  };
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

  const all = React.useMemo(() => toItems(props.assignments, props.courses), [props.assignments, props.courses]);
  const undated = React.useMemo(() => undatedOf(props.assignments, props.courses), [props.assignments, props.courses]);
  const { peeking, expandedId, editing, item: openItemNow, anchor, openItem, closeItem } = useOpenItem(all, undated);
  const items = React.useMemo(() => all.filter((i) => !hidden.has(i.courseId ?? "none")), [all, hidden]);
  const empty = all.length === 0 && undated.length === 0;
  const undatedShown = React.useMemo(() => undated.filter((i) => !hidden.has(i.courseId ?? "none")), [undated, hidden]);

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

  const tutorShown = useFlag("hide_tutor") !== "on";
  const upcomingExams = React.useMemo(
    () => all.filter((i) => i.kind === "Exam" && i.day >= today), [all, today]);
  const liveReadiness = useExamReadiness(props.recording ? NO_EXAMS : upcomingExams, props.courses);
  const readiness = props.recording?.readiness ?? liveReadiness;
  // A recording's item covers what it was handed, and is never read.
  const coverageOf = (i: CalItem) => (props.recording ? props.recording.coverage[i.id] ?? [] : undefined);
  const prepareHref = (i: CalItem) => (tutorShown && i.courseId && i.kind === "Exam" && i.day >= today
    ? `/learn?course=${encodeURIComponent(i.courseId)}&milestone=${encodeURIComponent(i.id)}` : null);

  const agenda = agendaOf(items, today);
  const semStart = semesterStart(period.cursor);
  const title = periodTitle(view, period.cursor);
  const itemProps = { today, readiness, prepareHref, onOpen: (i: CalItem, el: HTMLElement) => openItem(i, el) };
  // The Agenda opens an item in its row, into what its card shows.
  const agendaProps = {
    ...itemProps,
    onOpen: (i: CalItem, el: HTMLElement) => openItem(i, el, true),
    expandedId,
    renderExpanded: (i: CalItem) => (
      <AgendaDetails item={i} userId={userId} courses={props.courses} today={today} googleConnected={props.googleConnected} coverage={coverageOf(i)}
        onClose={() => closeItem(true, i.id)} onChanged={(closed) => { props.onReload(); if (closed) closeItem(true, i.id); }} />
    ),
  };

  const actions = (
    <>
      <span id="calendar-view-label" className="sr-only">{CALENDAR_COPY.viewLabel}</span>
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
      {/* While the form is open the calendar behind it is inert: the panel is modal (an item's card is not). */}
      <div className={styles.shell} inert={editing} data-testid="calendar-shell">
      <TopBar title={CALENDAR_COPY.title} actions={actions} />
      {/* The Agenda (with something on it) fills the screen and scrolls its own list. */}
      <div className={styles.page} data-testid="calendar-v2" data-view={view} data-fill={!empty && view === "agenda" ? "" : undefined}>
        {empty ? (
          <EmptyCalendar onImport={props.onImportSyllabus} onAdd={(from) => openItem(null, from)} onConnect={props.onConnectGoogle} googleConnected={props.googleConnected} />
        ) : (
          <>
            {view !== "agenda" && (
              <div className={styles.toolbar}>
                {/* the period's name on the left; back, Today, forward on the right */}
                <h2 ref={periodHeading} tabIndex={-1} className={styles.periodTitle} aria-live="polite" data-testid="calendar-period">{title}</h2>
                {/* as a calendar app: Today, then round borderless arrows */}
                <div className="ml-auto -mr-1.5 flex items-center gap-1">
                  <Button size="sm" className={`${HEADER_BTN} mr-1.5 px-3.5`} onClick={() => period.setCursor(today)} data-testid="calendar-today">{CALENDAR_COPY.today}</Button>
                  <Button variant="ghost" size="sm" className={STEP_BTN} aria-label={CALENDAR_COPY.prev[view]} onClick={() => period.step(-1)} data-testid="calendar-prev"><Icon name="chevron-left" size={14} /></Button>
                  <Button variant="ghost" size="sm" className={STEP_BTN} aria-label={CALENDAR_COPY.next[view]} onClick={() => period.step(1)} data-testid="calendar-next"><Icon name="chevron-right" size={14} /></Button>
                </div>
              </div>
            )}

            <div key={view === "agenda" ? view : `${view}:${title}`} className={styles.viewEnter}
              style={{ "--enter-x": `${period.dir * 12}px` } as React.CSSProperties}>
              {view === "agenda" && (
                <>
                  <WeekStrip today={today} items={items} onPick={pickDay} />
                  <div className={styles.agendaLayout}>
                    <AgendaView earlier={agenda.earlier} groups={agenda.groups} undated={undatedShown} {...agendaProps} />
                    <aside className={styles.rail} aria-label="At a glance">
                      <MiniMonth today={today} items={items} onPick={pickDay} />
                      <BusiestCard items={items} from={today} prepareHref={prepareHref} />
                      <GoogleStatus connected={props.googleConnected} assignments={props.assignments} onConnect={props.onConnectGoogle} />
                    </aside>
                  </div>
                </>
              )}
              {view === "month" && (
                <MonthView cells={monthCells(period.cursor, items, today)} onOpen={itemProps.onOpen} onMore={pickDay} />
              )}
              {view === "week" && <WeekView cells={weekCells(period.cursor, items, today)} onOpen={itemProps.onOpen} />}
              {view === "semester" && (
                <>
                  <SemesterView weeks={SEMESTER_WEEKS} loads={weekLoads(semStart, SEMESTER_WEEKS, items)}
                    lanes={semesterLanes(items, semStart, SEMESTER_WEEKS)} today={today} heavyStart={busiestWeek(items, semStart, SEMESTER_WEEKS)?.start ?? null} onOpen={itemProps.onOpen} />
                  <BusiestCard items={items} from={semStart} weeks={SEMESTER_WEEKS} prepareHref={prepareHref} />
                </>
              )}
            </div>
          </>
        )}
      </div>
      </div>
      {peeking && openItemNow && (
        <ItemPopover key={openItemNow.id} item={openItemNow} anchor={anchor} userId={userId} courses={props.courses} today={today}
          googleConnected={props.googleConnected} prepareHref={prepareHref(openItemNow)} coverage={coverageOf(openItemNow)} onClose={(how) => closeItem(how !== "outside", openItemNow.id)}
          onChanged={(closed) => { props.onReload(); if (closed) closeItem(true, openItemNow.id); }} />
      )}
      {editing && (
        <ItemPanel item={openItemNow} userId={userId} courses={props.courses} today={today} onClose={closeItem}
          onChanged={(closed) => { props.onReload(); if (closed) closeItem(true, openItemNow?.id); }} />
      )}
    </>
  );
}
