"use client";
// The session days, as the Dashboard's week strip draws a day: a weekday
// micro-label over a 32px day square, in fixed 44px cells from the left (two
// weeks to a row, then the next row), with no box around them, and the hint
// under them (the strip's description). A session day is filled forest with
// its number under it; today, when it is not one, is dashed; the target's day
// is outlined, "Exam" under it. Tapping a free day moves the nearest session
// (or the one picked up by tapping it) there.
import React, { useId } from "react";
import { cn } from "@/lib/cn";
import { fmtPlanDay, planDayOf } from "@/lib/plans/usePlans";

const NARROW = ["S", "M", "T", "W", "T", "F", "S"];

type DayKind = "session" | "today" | "exam" | "free";

function dayKind(day: string, session: number, today: string, examDay: string | null): DayKind {
  if (day === examDay) return "exam";
  if (session > 0) return "session";
  return day === today ? "today" : "free";
}

const SQUARE: Record<DayKind, string> = {
  session: "bg-brand-forest text-text-on-fill",
  today: "border-[length:--spacing(0.375)] border-dashed border-brand-forest bg-transparent text-sap-700",
  exam: "border-[length:--spacing(0.375)] border-text bg-bg-panel text-text",
  free: "bg-bg-subtle text-text-muted",
};

function underLabel(kind: DayKind, isToday: boolean, session: number, examWord: string): string {
  if (kind === "exam") return examWord;
  if (isToday) return "Today";
  return session > 0 ? String(session) : "";
}

function dayName(day: string, session: number, held: boolean): string {
  const name = fmtPlanDay(day, null);
  if (session === 0) return name;
  return `${name}, session ${session}${held ? ", picked up" : ""}`;
}

export function WeekStrip({ days, examDay, sessionDays, held, today, examWord, onTap }: {
  days: readonly string[];
  examDay: string | null;
  /** The session days, in order (session 1 first). */
  sessionDays: readonly string[];
  /** A session day picked up to move. */
  held: string | null;
  today: string;
  /** What the target's day is called under it ("Exam"). */
  examWord: string;
  onTap: (day: string) => void;
}) {
  const hintId = useId();
  return (
    <div data-testid="new-plan-week" className="flex flex-col gap-2">
      <div role="group" aria-label="Session days" aria-describedby={hintId} className="flex max-w-154 flex-wrap gap-y-3">
        {days.map((day) => {
          const session = sessionDays.indexOf(day) + 1;
          const kind = dayKind(day, session, today, examDay);
          const isHeld = held === day;
          return (
            <div key={day} className="w-11 shrink-0 text-center">
              <div aria-hidden="true" className="label-micro text-xs">{NARROW[planDayOf(day)?.getDay() ?? 0]}</div>
              <button type="button" disabled={kind === "exam"} aria-pressed={session > 0} aria-label={dayName(day, session, isHeld)}
                onClick={() => onTap(day)} data-testid={`new-plan-day-${day}`} data-kind={kind}
                className={cn(
                  "mx-auto mt-1 box-border grid size-8 cursor-pointer place-items-center rounded-sm border-0 p-0 font-sans text-sm font-semibold tabular-nums",
                  "[transition:background-color_var(--dur-fast)_var(--ease),_box-shadow_var(--dur-fast)_var(--ease)] disabled:cursor-default",
                  kind === "free" && "hover:bg-bg-soft",
                  isHeld && "shadow-[0_0_0_--spacing(0.75)_color-mix(in_srgb,var(--brand-forest)_30%,transparent)]",
                  SQUARE[kind],
                )}>
                {planDayOf(day)?.getDate()}
              </button>
              <small aria-hidden="true" className="mt-1 block min-h-4 text-xs font-semibold whitespace-nowrap text-text-muted">
                {underLabel(kind, day === today, session, examWord)}
              </small>
            </div>
          );
        })}
      </div>
      <p id={hintId} data-testid="new-plan-week-hint" className="m-0 text-sm text-text-muted">Tap a day to move one.</p>
    </div>
  );
}
