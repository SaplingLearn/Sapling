// The 38×40 date tile (board 9's sessions): the weekday's micro-label over the
// day of the month. Today is filled forest, a done day is muted, the exam's
// day is outlined.
import { cn } from "@/lib/cn";
import { fmtPlanDay, planDayOf, planWeekday } from "@/lib/plans/usePlans";

export type DateBlockState = "default" | "today" | "done" | "exam";

export function DateBlock({ date, state = "default", className, testId = "plan-date" }: {
  /** ISO date. */
  date: string;
  state?: DateBlockState;
  className?: string;
  testId?: string;
}) {
  const day = planDayOf(date)?.getDate() ?? "";
  const today = state === "today";
  return (
    <span data-testid={testId} data-state={state}
      className={cn(
        "box-border flex h-10 w-9.5 shrink-0 flex-col items-center justify-center rounded-md bg-bg-subtle leading-none",
        today && "bg-brand-forest",
        state === "exam" && "border-[length:--spacing(0.375)] border-text bg-bg-panel",
        className,
      )}>
      <span className="sr-only">{fmtPlanDay(date, null)}</span>
      <span aria-hidden="true" className={cn("text-2xs font-bold tracking-[0.06em] text-text-muted", today && "text-text-on-fill")}>{planWeekday(date)}</span>
      <span aria-hidden="true" className={cn("mt-0.75 text-lg font-bold text-text", today && "text-text-on-fill", state === "done" && "text-text-muted")}>{day}</span>
    </span>
  );
}
