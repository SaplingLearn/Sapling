"use client";
// The calendar's four views (design:
// calendar/v2/__fixtures__/*.design.html): Agenda (the default: what is due,
// soonest first), Month, Week and Semester (a grid: a row per course, a
// column per week). Every item opens the same panel (ItemPanel.tsx).
//
// An item's kind is a tint plus a mark, never colour alone: an exam is clay
// with a diamond, a quiz blue with a ring, homework plain with a dot.
import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Button, Chip } from "@/components/ui";
import {
  WEEKDAYS, plural, countdown, daysBetween, loadText, rangeText, addDays, shortDate, weekdayShort,
  type AgendaGroup, type CalItem, type DayCell, type SemesterLane, type WeekLoad,
} from "./calendarModel";
import type { ExamReadiness } from "./useExamReadiness";
import styles from "./CalendarV2.module.css";
import { cn } from "@/lib/cn";

export const VIEWS_COPY = {
  earlierCount: (n: number) => plural(n, "date"),
  showEarlier: "Show",
  hideEarlier: "Hide",
  earlierName: "Earlier",
  undatedName: "No date yet",
  setDate: "Set a date",
  nothingAhead: "Nothing else is due. Import a syllabus or add a date to fill it in.",
  more: (n: number) => `+${n} more`,
  today: "Today",
  thisWeek: "This week",
  busiest: "Busiest",
  course: "Course",
  nothingInSpan: "Nothing is due in these weeks.",
  exam: "Exam",
  /** An upcoming exam's readiness, and the way into its milestone. */
  ready: (r: Pick<ExamReadiness, "ready" | "total">) => `${r.ready} of ${plural(r.total, "concept")} ready`,
  prepare: "Prepare",
  quiz: "Quiz",
  homework: "Homework",
} as const;

const PILLS_SHOWN = 3;

const KIND_CLASS: Record<CalItem["kind"], string> = { Exam: styles.kExam, Quiz: styles.kQuiz, Homework: styles.kHomework, Project: styles.kHomework };

/** An item's kind as its mark: a diamond, a ring or a dot (beside its words). */
export function KindMark({ kind }: { kind: CalItem["kind"] }) {
  return <span aria-hidden className={`${styles.mark} ${KIND_CLASS[kind]}`} />;
}

/** The kind as words, on the app's Chip (ui/Chip), its variant by meaning:
 *  an exam needs attention (warn), a quiz is news (info), homework neutral. */
const KIND_CHIP = { Exam: "warn", Quiz: "info", Homework: "neutral", Project: "neutral" } as const;

export function KindLabel({ kind }: { kind: CalItem["kind"] }) {
  return <Chip variant={KIND_CHIP[kind]} icon={<KindMark kind={kind} />} className="py-0.5 px-2 font-semibold">{kind}</Chip>;
}

/** A course's colour. With `label` it stands in for the course's name on an
 *  item, as the swatch's accessible name (the item's card names the course
 *  for everyone else: no hover tooltip). Without, it sits beside a name
 *  already written out. */
export function Swatch({ color, label }: { color: string; label?: string }) {
  const style = { "--course": color } as React.CSSProperties;
  if (!label) return <span aria-hidden className={styles.swatch} style={style} />;
  return <span role="img" aria-label={label} className={styles.swatch} style={style} data-testid="calendar-swatch" />;
}

export type ItemProps = {
  today: Date;
  onOpen: (item: CalItem, from: HTMLElement) => void;
  /** Each upcoming exam's readiness, and where Prepare goes (null: no Prepare). */
  readiness?: ReadonlyMap<string, ExamReadiness>;
  prepareHref?: (item: CalItem) => string | null;
  /** Agenda: the row opened in place, and what it opens into. */
  expandedId?: string | null;
  renderExpanded?: (item: CalItem) => React.ReactNode;
};

/** A region that opens and closes by easing its height; it clips only while
 *  it moves, so a dropdown's list inside can run past it. */
function Expand({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [moving, setMoving] = React.useState(true);
  return (
    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
      transition={reduced ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={cn(moving ? "overflow-hidden" : "overflow-visible")}
      onAnimationStart={() => setMoving(true)} onAnimationComplete={() => setMoving(false)}>
      {children}
    </motion.div>
  );
}

/** An Agenda row; its title opens it in place (a list has no room for a card
 *  floating over it), into what the item's card shows (renderExpanded). */
/** How many of an exam's concepts are ready (at Proficient), as a bar and words. */
function Readiness({ r }: { r: ExamReadiness }) {
  const pct = r.total ? Math.round((r.ready / r.total) * 100) : 0;
  return (
    <span className="inline-flex items-center gap-2 text-sm text-text-dim" data-testid="calendar-readiness">
      <span role="meter" aria-label="Concepts ready" aria-valuemin={0} aria-valuemax={r.total} aria-valuenow={r.ready}
        aria-valuetext={VIEWS_COPY.ready(r)} className="inline-block h-1.5 w-18 overflow-hidden rounded-full bg-bg-soft">
        <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
      </span>
      {VIEWS_COPY.ready(r)}
    </span>
  );
}

/** The date block's small line: the weekday, or the month outside this month
 *  ("MAR 20"), since a "Later" group can span months. */
function dowOf(day: Date, today: Date): string {
  const thisMonth = day.getMonth() === today.getMonth() && day.getFullYear() === today.getFullYear();
  return (thisMonth ? weekdayShort(day) : day.toLocaleDateString("en-US", { month: "short" })).toUpperCase();
}

function AgendaRow({ item, today, onOpen, expandedId, renderExpanded, readiness, prepareHref }: ItemProps & { item: CalItem }) {
  const days = daysBetween(today, item.day);
  const open = expandedId === item.id;
  const r = days >= 0 ? readiness?.get(item.id) : undefined;
  const href = item.kind === "Exam" && days >= 0 ? prepareHref?.(item) ?? null : null;
  const rowCls = [styles.row, styles.rowStack, item.kind === "Exam" ? styles.rowExam : "", days < 0 ? styles.rowPast : ""].join(" ");
  return (
    <li className={rowCls} data-testid={`calendar-item-${item.id}`} data-kind={item.kind} data-open={open || undefined}>
      <div className={styles.rowLine}>
      <span className={styles.dateBlock} aria-hidden>
        <span className={styles.dow}>{dowOf(item.day, today)}</span>
        <span className={styles.dayNum}>{item.day.getDate()}</span>
      </span>
      <div className={styles.rowMain}>
        <div className={styles.titleLine}>
          <Swatch color={item.color} label={item.course} />
          <button type="button" className={styles.titleBtn} onClick={(e) => onOpen(item, e.currentTarget)} aria-expanded={renderExpanded ? open : undefined}
            aria-label={`${item.title}, ${item.course}, ${item.kind}, ${shortDate(item.day)}`}>{item.title}</button>
          <KindLabel kind={item.kind} />
        </div>
        {r && <Readiness r={r} />}
      </div>
      <div className={styles.rowEnd}>
        <span className={`${styles.when} ${days >= 0 && days <= 2 ? styles.whenSoon : ""}`}>{countdown(item.day, today)}</span>
        {href && (
          <a href={href} className="btn btn--sm no-underline" data-testid={`calendar-prepare-${item.id}`}
            aria-label={`${VIEWS_COPY.prepare} for ${item.title}`}>{VIEWS_COPY.prepare}</a>
        )}
      </div>
      </div>
      <AnimatePresence initial={false}>
        {open && renderExpanded && <Expand key="open">{renderExpanded(item)}</Expand>}
      </AnimatePresence>
    </li>
  );
}

function AgendaSection({ name, range, items, id, ...rest }: ItemProps & { name: string; range: string; items: CalItem[]; id: string }) {
  return (
    <section aria-labelledby={id} className={styles.list} data-testid={`calendar-group-${id}`}>
      <div className={styles.groupHead}>
        <h2 id={id} className={styles.h2}>{name}</h2>
        {range && <span className={styles.dim}>{range}</span>}
      </div>
      <ul className={styles.list}>
        {items.map((it) => <AgendaRow key={it.id} item={it} {...rest} />)}
      </ul>
    </section>
  );
}

/** Assignments with no due date: each opens on the form, to be given one. */
function UndatedSection({ items, onOpen }: { items: CalItem[]; onOpen: ItemProps["onOpen"] }) {
  return (
    <section aria-labelledby="calendar-undated-h" className={styles.list} data-testid="calendar-undated">
      <div className={styles.groupHead}>
        <h2 id="calendar-undated-h" className={styles.h2}>{VIEWS_COPY.undatedName}</h2>
      </div>
      <ul className={styles.list}>
        {items.map((it) => (
          <li key={it.id} className={styles.row} data-testid={`calendar-undated-${it.id}`}>
            <div className={styles.rowMain}>
              <div className={styles.titleLine}>
                <Swatch color={it.color} label={it.course} />
                <span className={styles.titleText}>{it.title}</span>
                <KindLabel kind={it.kind} />
              </div>
            </div>
            <div className={styles.rowEnd}>
              <Button size="sm" onClick={(e) => onOpen(it, e.currentTarget)}
                aria-label={`${VIEWS_COPY.setDate} for ${it.title}`}>{VIEWS_COPY.setDate}</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A date that came out of an uploaded syllabus (ItemCard's "From your syllabus"). */
const fromSyllabus = (item: CalItem) => item.raw.source === "syllabus";

export function AgendaView({ earlier, groups, undated = [], ...rest }: ItemProps & { earlier: CalItem[]; groups: AgendaGroup[]; undated?: CalItem[] }) {
  const [showEarlier, setShowEarlier] = React.useState(false);
  // Whether a dated item on show is from a syllabus: the deadlines tour's words follow it.
  const syllabus = groups.some((g) => g.items.some(fromSyllabus)) || (showEarlier && earlier.some(fromSyllabus));
  return (
    <div className={styles.agenda} data-testid="calendar-agenda" data-syllabus={syllabus || undefined}>
      {groups.length === 0 ? <p className={styles.nothing}>{VIEWS_COPY.nothingAhead}</p> : groups.map((g) => (
        <AgendaSection key={g.key} id={`calendar-${g.key}-h`} name={g.name} range={g.range} items={g.items} {...rest} />
      ))}
      {undated.length > 0 && <UndatedSection items={undated} onOpen={rest.onOpen} />}
      {/* What is past matters least: last, folded, its toggle in its own header. */}
      {earlier.length > 0 && (
        <section aria-labelledby="calendar-earlier-h" className={styles.list} data-testid="calendar-group-calendar-earlier-h">
          <div className={styles.groupHead}>
            <h2 id="calendar-earlier-h" className={styles.h2}>{VIEWS_COPY.earlierName}</h2>
            <span className={styles.dim}>{VIEWS_COPY.earlierCount(earlier.length)}</span>
            <Button variant="link" className="ml-auto" aria-expanded={showEarlier} aria-controls="calendar-earlier-list"
              aria-label={`${showEarlier ? VIEWS_COPY.hideEarlier : VIEWS_COPY.showEarlier} ${earlier.length === 1 ? "the earlier date" : `the ${earlier.length} earlier dates`}`}
              data-testid="calendar-earlier" onClick={() => setShowEarlier((s) => !s)}>
              {showEarlier ? VIEWS_COPY.hideEarlier : VIEWS_COPY.showEarlier}
            </Button>
          </div>
          {showEarlier && (
            <ul id="calendar-earlier-list" className={styles.list}>
              {[...earlier].reverse().map((it) => <AgendaRow key={it.id} item={it} {...rest} />)}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function Pill({ item, onOpen }: { item: CalItem; onOpen: ItemProps["onOpen"] }) {
  const cls = `${styles.pill} ${KIND_CLASS[item.kind]}`;
  // The pill is tinted with its course's colour; its card names the course.
  return (
    <button type="button" className={cls} style={{ "--course": item.color } as React.CSSProperties} data-testid={`calendar-pill-${item.id}`} onClick={(e) => onOpen(item, e.currentTarget)}
      aria-label={`${item.title}, ${item.course}, ${item.kind}, ${shortDate(item.day)}`}>
      <KindMark kind={item.kind} />
      <span>{item.title}</span>
    </button>
  );
}

function DayCellView({ cell, onOpen, onMore, week = false }: {
  cell: DayCell; onOpen: ItemProps["onOpen"]; onMore: (day: Date) => void; week?: boolean;
}) {
  const shown = week ? cell.items : cell.items.slice(0, PILLS_SHOWN);
  const hidden = cell.items.length - shown.length;
  const cls = [styles.cell, week ? styles.weekCell : "", cell.weekend ? styles.cellWeekend : "", cell.today ? styles.cellToday : ""].join(" ");
  // Today is marked by its cell alone (CalendarV2.module.css .cellToday): its date reads like any other.
  const num = [styles.num, !cell.inMonth ? styles.numOut : cell.past ? styles.numPast : ""].join(" ");
  return (
    <div className={cls} data-testid={`calendar-day-${cell.iso}`} aria-current={cell.today ? "date" : undefined}>
      <div className={styles.cellHead}>
        <span className={num}>{week ? `${weekdayShort(cell.day)} ${cell.day.getDate()}` : cell.day.getDate()}</span>
        {cell.today && <span className="sr-only">{VIEWS_COPY.today}</span>}
      </div>
      {shown.map((it) => <Pill key={it.id} item={it} onOpen={onOpen} />)}
      {hidden > 0 && (
        <button type="button" className={styles.moreBtn} onClick={() => onMore(cell.day)}>{VIEWS_COPY.more(hidden)}</button>
      )}
    </div>
  );
}

export function MonthView({ cells, onOpen, onMore }: {
  cells: DayCell[]; onOpen: ItemProps["onOpen"]; onMore: (day: Date) => void;
}) {
  return (
    <div className={styles.gridScroll}>
      <div className={styles.grid} data-testid="calendar-month">
        <div className={styles.gridHead} aria-hidden>{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
        <div className={styles.cells}>
          {cells.map((c) => <DayCellView key={c.iso} cell={c} onOpen={onOpen} onMore={onMore} />)}
        </div>
      </div>
    </div>
  );
}

export function WeekView({ cells, onOpen }: { cells: DayCell[]; onOpen: ItemProps["onOpen"] }) {
  return (
    <div className={styles.gridScroll}>
      <div className={`${styles.grid} ${styles.weekGrid}`} data-testid="calendar-week">
        <div className={styles.cells}>
          {cells.map((c) => <DayCellView key={c.iso} cell={c} onOpen={onOpen} onMore={() => {}} week />)}
        </div>
      </div>
    </div>
  );
}

function SemesterChip({ item, onOpen }: { item: CalItem; onOpen: ItemProps["onOpen"] }) {
  const name = `${item.title}, ${item.course}, ${item.kind}, ${weekdayShort(item.day)} ${shortDate(item.day)}`;
  return (
    <button type="button" className={`${styles.ev} ${KIND_CLASS[item.kind]}`}
      style={{ "--course": item.color } as React.CSSProperties} onClick={(e) => onOpen(item, e.currentTarget)} aria-label={name} title={name} data-testid={`calendar-mark-${item.id}`}>
      <KindMark kind={item.kind} />
      <span className={styles.evText}>
        <span className={styles.evTitle}>{item.title}</span>
        <span className={styles.evDate}>{weekdayShort(item.day)} {item.day.getDate()}</span>
      </span>
    </button>
  );
}

export function SemesterView({ weeks, loads, lanes, today, heavyStart, onOpen }: {
  weeks: number; loads: WeekLoad[]; lanes: SemesterLane[]; today: Date; heavyStart: Date | null; onOpen: ItemProps["onOpen"];
}) {
  const maxCount = Math.max(1, ...loads.map((w) => w.count));
  const flags = loads.map((w) => ({
    now: daysBetween(w.start, today) >= 0 && daysBetween(w.start, today) < 7,
    heavy: !!heavyStart && w.start.getTime() === heavyStart.getTime(),
    past: daysBetween(addDays(w.start, 6), today) > 0,
  }));
  const colCls = (i: number) => [flags[i].now ? styles.colNow : "", flags[i].heavy ? styles.colHeavy : "", flags[i].past ? styles.colPast : ""].join(" ");
  return (
    <div className={styles.timelineScroll}>
      <div role="table" aria-label="Week by week" className={styles.sem} data-testid="calendar-semester"
        style={{ "--weeks": weeks } as React.CSSProperties}>
        <div role="row" className={styles.semRow}>
          <span role="columnheader" className={styles.semCorner}>{VIEWS_COPY.course}</span>
          {loads.map((w, i) => (
            <div key={w.label} role="columnheader" className={`${styles.semHead} ${colCls(i)}`} data-testid="calendar-week-load"
              aria-label={`Week of ${rangeText(w.start, addDays(w.start, 6))}: ${loadText(w)}`}>
              <span className={styles.semHeadTop}>
                <span className={styles.weekLabel}>{w.label}</span>
                {flags[i].now ? <span className={styles.tagNow}>{VIEWS_COPY.thisWeek}</span>
                  : flags[i].heavy ? <span className={styles.tagHeavy}>{VIEWS_COPY.busiest}</span> : null}
              </span>
              <span aria-hidden className={`${styles.load} ${w.count === 0 ? styles.loadEmpty : ""} ${flags[i].heavy ? styles.loadHeavy : ""}`}
                style={{ "--load": `${w.count === 0 ? 100 : 25 + Math.round((w.count / maxCount) * 75)}%` } as React.CSSProperties} />
              <span className={`${styles.loadText} ${flags[i].heavy ? styles.loadTextHeavy : ""}`}>{loadText(w)}</span>
            </div>
          ))}
        </div>
        {lanes.length === 0 ? <p className={styles.semNothing}>{VIEWS_COPY.nothingInSpan}</p> : lanes.map((l) => (
          <div key={l.id} role="row" className={styles.semRow}>
            <span role="rowheader" className={styles.semCourse}><Swatch color={l.color} />{l.label}</span>
            {l.cells.map((cell, i) => (
              <div key={i} role="cell" className={`${styles.semCell} ${colCls(i)}`}>
                {cell.map((it) => <SemesterChip key={it.id} item={it} onOpen={onOpen} />)}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
