/**
 * What Ask Clov's card says the student has done with Clov ("2 Clov sessions
 * on Midterm 1", "3 chats in CS101"), and the last chat to pick up.
 *
 * Only a plan records the exam it is for (`Plan.target.ref_id`, the hub's
 * exam id): a plan's sessions are counted per exam. A chat (`just_ask`)
 * records no exam or concept, so chats are counted per course and the line
 * says so, never "on Midterm 1". Both come from reads the Tutor already makes
 * (`GET /api/learn/plans`, `GET /api/learn/sessions/{user}`); nothing new is
 * stored.
 */
import type { Session } from "@/lib/api/tutor";
import { plural } from "@/lib/learningCopy";
import { listPlans } from "@/lib/plans/api";
import type { Plan } from "@/lib/plans/types";
import { useCachedRead, useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { tutorSessionHref } from "@/lib/returnTarget";
import type { ClovSettings } from "./clov";
import type { ToolContext } from "./types";

/** How many of the student's newest sessions are read: the Tutor sidebar's own count. */
export const CLOV_SESSIONS_READ = 50;

export interface ClovChat {
  id: string;
  /** The chat's name ("Why does my slice skip the last item?"); "" when unnamed. */
  topic: string;
  startedAt: string;
  /** The chat in the Tutor (`/learn?resume=`). */
  href: string;
}

export interface ClovActivity {
  /** Plans made for the selected exam (0 with no exam). */
  plansForExam: number;
  /** Their sessions started so far. */
  sessionsForExam: number;
  /** Every plan in the course. */
  plansInCourse: number;
  /** The course's one active plan, if any. */
  activePlan: Plan | null;
  /** Chats in the course among the sessions read. */
  chats: number;
  /** The read stopped at its limit: there may be more chats than `chats`. */
  chatsMore: boolean;
  /** The course's newest chat ("Pick up where you left off"). */
  lastChat: ClovChat | null;
}

/** A chat in the Tutor's sense: every session no plan runs (`sidebarChats`). */
const isChat = (s: Pick<Session, "kind">) => s.kind !== "plan";

export function clovActivityOf(input: {
  plans: readonly Plan[];
  sessions: readonly Session[];
  courseId: string;
  examId: string | null;
  limit?: number;
}): ClovActivity {
  const course = input.plans.filter((p) => p.course_id === input.courseId);
  const forExam = input.examId ? course.filter((p) => p.target.ref_id === input.examId) : [];
  const chats = input.sessions
    .filter((s) => s.course_id === input.courseId && isChat(s))
    .sort((a, b) => b.started_at.localeCompare(a.started_at));
  const last = chats[0];
  return {
    plansForExam: forExam.length,
    sessionsForExam: forExam.reduce((n, p) => n + p.sessions.filter((s) => s.session_id).length, 0),
    plansInCourse: course.length,
    activePlan: course.find((p) => p.status === "active") ?? null,
    chats: chats.length,
    chatsMore: input.sessions.length >= (input.limit ?? CLOV_SESSIONS_READ),
    lastChat: last ? { id: last.id, topic: last.topic ?? "", startedAt: last.started_at, href: tutorSessionHref(last.id) } : null,
  };
}

function planLine(a: ClovActivity, ctx: Pick<ToolContext, "exam" | "courseLabel">): string {
  if (ctx.exam) {
    if (a.sessionsForExam > 0) return `${plural(a.sessionsForExam, "Clov session")} on ${ctx.exam.title}`;
    return a.plansForExam > 0 ? `Plan made for ${ctx.exam.title}` : `No plan for ${ctx.exam.title} yet`;
  }
  if (a.activePlan) return `Plan for ${a.activePlan.target.title} under way`;
  return a.plansInCourse > 0 ? `${plural(a.plansInCourse, "plan")} in ${ctx.courseLabel}` : `No plans in ${ctx.courseLabel} yet`;
}

function chatLine(a: ClovActivity, courseLabel: string): string {
  if (a.chats === 0) return `No chats in ${courseLabel} yet`;
  const count = a.chatsMore ? `${a.chats}+ chats` : plural(a.chats, "chat");
  return `${count} in ${courseLabel}`;
}

/** Ask Clov's status line for the picked mode; null while the reads are not in. */
export function clovStatusLine(
  activity: ClovActivity | null, settings: ClovSettings, ctx: Pick<ToolContext, "exam" | "courseLabel">,
): string | null {
  if (!activity) return null;
  return settings.mode === "plan" ? planLine(activity, ctx) : chatLine(activity, ctx.courseLabel);
}

const plansKey = (userId: string, courseId: string) =>
  `/api/learn/plans?${new URLSearchParams({ user_id: userId, course_id: courseId })}`;

/**
 * The reads behind the card, cached (a plan or session write drops them,
 * lib/readCacheRules.ts). `enabled` false reads nothing: pass `clovShown(...)`
 * so a hidden Tutor costs no request. Null until both reads are in; a failed
 * read is null too (the card then shows no status line rather than a wrong 0).
 */
export function useClovActivity(
  ctx: Pick<ToolContext, "userId" | "courseId" | "exam">, enabled = true,
): ClovActivity | null {
  const on = enabled && !!ctx.userId && !!ctx.courseId;
  const plans = useCachedRead<Plan[]>(on ? plansKey(ctx.userId, ctx.courseId) : null, () => listPlans(ctx.userId, ctx.courseId));
  const sessions = useRead(on ? reads.sessions(ctx.userId, CLOV_SESSIONS_READ) : null);
  if (!on || !plans.data || !sessions.data) return null;
  return clovActivityOf({
    plans: plans.data, sessions: sessions.data.sessions ?? [], courseId: ctx.courseId, examId: ctx.exam?.id ?? null,
  });
}
