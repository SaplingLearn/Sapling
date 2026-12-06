"use client";

/**
 * The birthday screen's date: one field that opens a calendar. The month and
 * the year are dropdowns (a birth year is a long way from this month by the
 * arrows), the day is clicked in the grid, and nothing is typed.
 *
 * The calendar is the app's Popover, which draws outside the onboarding frame
 * and so outside its zoom (`--uiz`, onboarding.css): it is given the same
 * scale here, or it would open larger than the field it belongs to.
 *
 * What a date is and how the keys move through the grid is birthdayCalendar.ts.
 */
import React, { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, Popover, PopoverContent, PopoverTrigger, fieldClass } from "@/components/ui";
import { CustomSelect } from "@/components/CustomSelect";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { MONTHS } from "./flow";
import { uiScale } from "./uiScale";
import {
  WEEKDAYS, addMonths, clampDay, compareDays, dayOf, firstDay, formatDay, formatDayLong, keyMove,
  monthAhead, monthWeeks, openingDay, readDob, sameDay, toDob, yearList,
  type Day, type Dob,
} from "./birthdayCalendar";

const LABEL = "text-left text-sm font-medium text-text-dim";
/** The app's text field, as the name fields a screen earlier draw it. */
const FIELD = cn(
  fieldClass,
  "flex cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left text-base",
  "[transition:border-color_var(--dur-fast)_var(--ease)] hover:border-border-strong aria-expanded:border-border-strong",
);
/** The Month and Year dropdowns' buttons, in the field's own type size. */
const DROPDOWN_BUTTON: React.CSSProperties = { padding: "calc(var(--spacing) * 1.75) calc(var(--spacing) * 2.5)", fontSize: "var(--fs-base)" };
/** The month arrows; off (and faint) at either end of the days on offer. */
const ARROW = "size-8 shrink-0 justify-center p-0 disabled:cursor-not-allowed disabled:text-ink-400 disabled:hover:bg-transparent";
const DAY = cn(
  "mx-auto flex size-9 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0",
  "text-base text-text tabular-nums [font-family:inherit] hover:bg-bg-subtle",
  "focus-visible:rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
  "disabled:cursor-not-allowed disabled:text-ink-400 disabled:hover:bg-transparent",
);
/** A day's cell. Every one has the height, so a week of none still takes its row. */
const CELL = "h-10 p-0";
const DAY_TODAY = "ring-1 ring-border-strong ring-inset";
const DAY_SELECTED = "bg-brand-forest font-semibold text-white hover:bg-brand-forest";

function onResize(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}
const windowScale = () => uiScale(window.innerWidth, window.innerHeight);
const serverScale = () => 1;

/** The onboarding frame's UI scale, as Frame.tsx sets `--uiz` from it. */
function useUiScale(): number {
  return useSyncExternalStore(onResize, windowScale, serverScale);
}

function DayButton({ day, cursor, selected, today, onPick }: {
  day: Day;
  cursor: Day;
  selected: Day | null;
  today: Day;
  onPick: (day: Day) => void;
}) {
  const isSelected = sameDay(day, selected);
  const isCursor = sameDay(day, cursor);
  return (
    <button
      type="button"
      data-testid={`onboarding-dob-day-${day.d}`}
      // The grid is one stop in the tab order: the day the keys are on.
      data-cursor={isCursor ? "" : undefined}
      tabIndex={isCursor ? 0 : -1}
      disabled={compareDays(day, today) > 0}
      aria-label={isSelected ? `${formatDayLong(day)}, selected` : formatDayLong(day)}
      aria-current={sameDay(day, today) ? "date" : undefined}
      className={cn(DAY, sameDay(day, today) && DAY_TODAY, isSelected && DAY_SELECTED)}
      onClick={() => onPick(day)}
    >
      {day.d}
    </button>
  );
}

/** The calendar inside the popover. It is mounted as the popover opens, so it
 * starts on `start` each time. */
function BirthdayCalendar({ start, selected, today, onPick }: {
  start: Day;
  selected: Day | null;
  today: Day;
  onPick: (day: Day) => void;
}) {
  // The day the keys are on; the grid shows its month.
  const [cursor, setCursor] = useState(start);
  const captionId = useId();
  const monthRef = useRef<HTMLSpanElement>(null);
  const yearRef = useRef<HTMLSpanElement>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  // A key moved the cursor: focus follows it, into another month if need be.
  const byKey = useRef(false);
  useLayoutEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    gridRef.current?.querySelector<HTMLElement>("[data-cursor]")?.focus();
  }, [cursor]);

  const first = firstDay(today);
  const monthOptions = MONTHS.map((label, i) => ({
    value: String(i + 1),
    label,
    testId: `onboarding-dob-month-${i + 1}`,
    disabled: monthAhead(cursor.y, i + 1, today),
  }));
  const yearOptions = yearList(today).map(y => ({
    value: String(y), label: String(y), testId: `onboarding-dob-year-${y}`,
  }));

  // A list that closes takes focus with it: its own button gets it back.
  const choose = (next: Day, from: React.RefObject<HTMLSpanElement | null>) => {
    setCursor(clampDay(next, today));
    from.current?.querySelector("button")?.focus();
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const next = keyMove(e.key, e.shiftKey, cursor, today);
    if (!next) return;
    e.preventDefault();
    byKey.current = true;
    setCursor(next);
  };

  return (
    <>
      <div className="flex items-center gap-1.5">
        <Button
          variant="ghost" size="sm" className={ARROW} aria-label="Previous month"
          data-testid="onboarding-dob-prev"
          disabled={cursor.y === first.y && cursor.m === first.m}
          onClick={() => setCursor(addMonths(cursor, -1, today))}
        >
          <span className="flex rotate-180"><Icon name="chev" size={14} /></span>
        </Button>
        <span ref={monthRef} className="min-w-0 flex-1">
          <CustomSelect
            className="w-full"
            testId="onboarding-dob-month"
            ariaLabel="Month"
            options={monthOptions}
            value={String(cursor.m)}
            onChange={m => choose({ ...cursor, m: Number(m) }, monthRef)}
            triggerStyle={DROPDOWN_BUTTON}
          />
        </span>
        <span ref={yearRef} className="w-22 shrink-0">
          <CustomSelect
            className="w-full"
            testId="onboarding-dob-year"
            ariaLabel="Year"
            options={yearOptions}
            value={String(cursor.y)}
            onChange={y => choose({ ...cursor, y: Number(y) }, yearRef)}
            triggerStyle={DROPDOWN_BUTTON}
          />
        </span>
        <Button
          variant="ghost" size="sm" className={ARROW} aria-label="Next month"
          data-testid="onboarding-dob-next"
          disabled={monthAhead(cursor.y, cursor.m + 1, today)}
          onClick={() => setCursor(addMonths(cursor, 1, today))}
        >
          <Icon name="chev" size={14} />
        </Button>
      </div>
      {/* The month on show, read out as it changes. */}
      <div id={captionId} className="sr-only" aria-live="polite">{MONTHS[cursor.m - 1]} {cursor.y}</div>
      <table
        ref={gridRef}
        role="grid"
        aria-labelledby={captionId}
        className="w-full table-fixed border-collapse"
        onKeyDown={onGridKey}
      >
        <thead>
          <tr>
            {WEEKDAYS.map(([short, long]) => (
              <th key={short} scope="col" abbr={long} className="h-7 p-0 text-center text-sm font-medium text-text-muted">
                {short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(cursor.y, cursor.m).map((week, row) => (
            <tr key={row}>
              {week.map((d, col) => {
                if (d === null) return <td key={col} className={CELL} />;
                const day = { y: cursor.y, m: cursor.m, d };
                return (
                  <td key={col} role="gridcell" aria-selected={sameDay(day, selected)} className={CELL}>
                    <DayButton day={day} cursor={cursor} selected={selected} today={today} onPick={onPick} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Whether the Month or Year list is open in the calendar. */
function listOpen(calendar: HTMLElement | null): boolean {
  return calendar?.querySelector('[role="listbox"]') != null;
}

export function BirthdayField({ dob, yearHint = "", onDob, describedBy }: {
  dob: Dob;
  /** The year of the date last picked here, for a `dob` that has lost its
   * year ("No, change it"): the calendar reopens on that month of that year. */
  yearHint?: string;
  /** Called with the day picked. */
  onDob: (dob: Dob) => void;
  /** The id of the line that says why the birthday is asked for. */
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const scale = useUiScale();
  const labelId = useId();
  const valueId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const today = dayOf(new Date());
  // Only a whole date is a choice: a month and day without their year is none.
  const selected = readDob(dob, today);

  // Escape, or a press outside, while Month or Year is open closes that list
  // (CustomSelect sees to it) and leaves the calendar up. The popover hears of
  // a press outside on its click, by when the list has closed itself, so
  // whether one was open is noted as the pointer goes down.
  const listAtPress = useRef(false);
  useEffect(() => {
    if (!open) return;
    const note = () => { listAtPress.current = listOpen(contentRef.current); };
    document.addEventListener("pointerdown", note, true);
    return () => document.removeEventListener("pointerdown", note, true);
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="flex w-75 max-w-full flex-col gap-1.5">
        <span id={labelId} className={LABEL}>Birthday</span>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="onboarding-dob"
            className={FIELD}
            aria-labelledby={`${labelId} ${valueId}`}
            aria-describedby={describedBy}
          >
            <span className="flex text-text-muted"><Icon name="date" size={16} /></span>
            <span id={valueId} className={cn("min-w-0 flex-1", !selected && "text-text-muted")}>
              {selected ? formatDay(selected) : "Select your birthday"}
            </span>
            <span className="flex text-text-muted"><Icon name="caret" size={16} /></span>
          </button>
        </PopoverTrigger>
      </div>
      <PopoverContent
        ref={contentRef}
        label="Choose your birthday"
        width="w-75"
        className="gap-1.5 p-3"
        style={{ zoom: scale }}
        sideOffset={8 * scale}
        data-testid="onboarding-dob-calendar"
        // Focus opens on the day the keys start from, as a date picker's does.
        onOpenAutoFocus={e => {
          e.preventDefault();
          contentRef.current?.querySelector<HTMLElement>("[data-cursor]")?.focus();
        }}
        onEscapeKeyDown={e => { if (listOpen(contentRef.current)) e.preventDefault(); }}
        onPointerDownOutside={e => { if (listAtPress.current) e.preventDefault(); }}
      >
        <BirthdayCalendar
          start={openingDay(dob, yearHint, today)}
          selected={selected}
          today={today}
          onPick={day => {
            setOpen(false);
            onDob(toDob(day));
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
