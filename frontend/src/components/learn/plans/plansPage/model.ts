// Plans (board 10): the words and choices its cards and rows show, as pure
// functions of a plan, so the page's components only lay them out.
import { fmtPlanDate, fmtPlanDay, isPlanToday, nextSession, planDayOf, startLabel } from "@/lib/plans/usePlans";
import type { Plan } from "@/lib/plans/types";

/** The course filter's "All courses" value. */
export const ALL_COURSES = "all";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "3 plans", "1 plan". */
export const plansCount = (n: number) => plural(n, "plan");

/** The plans the course filter shows, in the list's order. */
export function filterPlans(plans: readonly Plan[], filter: string): Plan[] {
  return filter === ALL_COURSES ? [...plans] : plans.filter((p) => p.course_id === filter);
}

/** A card's meta line: "Exam on Thu Dec 10 · 4 sessions", "Assignment on Fri
 *  Dec 12 · 3 sessions", "Your own pace · 6 sessions". A date is a fact, never
 *  a countdown, so it never says "Today". */
export function planMeta(plan: Pick<Plan, "target" | "sessions">): string {
  const sessions = plural(plan.sessions.length, "session");
  const { kind, date } = plan.target;
  if (kind !== "exam" && kind !== "assignment") return `Your own pace · ${sessions}`;
  const what = kind === "exam" ? "Exam" : "Assignment";
  const day = date ? fmtPlanDay(date, null) : "";
  return `${day ? `${what} on ${day}` : what} · ${sessions}`;
}

/** Whether the plan's next session is today (its card gets the forest border). */
export function isPlanNow(plan: Pick<Plan, "status" | "sessions">, today: Date): boolean {
  return isPlanToday(nextSession(plan)?.date ?? null, today);
}

/** The card's start button: which session, its words, and whether it leads. */
export type StartAction = { index: number; label: string; primary: boolean };

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** "Start session 3" (primary) on its day; "Start early" before a later day
 *  once the plan has started, unless that session is already open ("Continue
 *  session N"); otherwise "Start session N". Null when there is no session
 *  left to start. */
export function startAction(plan: Pick<Plan, "status" | "sessions">, today: Date): StartAction | null {
  const next = nextSession(plan);
  if (!next) return null;
  const session = startLabel(next);
  if (isPlanToday(next.date, today)) return { index: next.index, label: session, primary: true };
  const started = plan.sessions.some((s) => s.state === "done");
  const day = next.date ? planDayOf(next.date) : null;
  const later = !!day && day > startOfDay(today);
  return { index: next.index, label: started && later && !next.session_id ? "Start early" : session, primary: false };
}

/** A finished row's middle line: "4 sessions · Nov 12 to Nov 20"; a stopped
 *  one's: "Stopped after 1 of 3 sessions · Nov 6". */
export function endedLine(plan: Pick<Plan, "status" | "sessions" | "created_at" | "ended_at">): string {
  const done = plan.sessions.filter((s) => s.state === "done");
  const end = plan.ended_at ? fmtPlanDate(plan.ended_at) : "";
  if (plan.status === "stopped") {
    return `Stopped after ${done.length} of ${plural(plan.sessions.length, "session")}${end ? ` · ${end}` : ""}`;
  }
  const first = done[0];
  const start = fmtPlanDate(first?.date ?? first?.finished_at ?? plan.created_at);
  const span = start && end && start !== end ? `${start} to ${end}` : end || start;
  return `${plural(done.length, "session")}${span ? ` · ${span}` : ""}`;
}
