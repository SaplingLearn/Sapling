/** STUB (drop at merge): the real module is the Clov port's (branch port/plans);
 *  same exports and signatures, so the hub compiles against it. */
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { tutorSessionHref } from "@/lib/returnTarget";
import type { ClovSettings } from "./clov";
import type { ToolContext } from "./types";

export const CLOV_SESSIONS_READ = 50;

export interface ClovChat {
  id: string;
  topic: string;
  startedAt: string;
  href: string;
}

export interface ClovActivity {
  plansForExam: number;
  sessionsForExam: number;
  plansInCourse: number;
  activePlan: null;
  chats: number;
  chatsMore: boolean;
  lastChat: ClovChat | null;
}

export function clovStatusLine(activity: ClovActivity | null, _settings: ClovSettings, ctx: Pick<ToolContext, "exam" | "courseLabel">): string | null {
  if (!activity) return null;
  return activity.chats ? `${activity.chats} chats in ${ctx.courseLabel}` : `No chats in ${ctx.courseLabel} yet`;
}

export function useClovActivity(ctx: Pick<ToolContext, "userId" | "courseId" | "exam">, enabled = true): ClovActivity | null {
  const on = enabled && !!ctx.userId && !!ctx.courseId;
  const sessions = useRead(on ? reads.sessions(ctx.userId, CLOV_SESSIONS_READ) : null);
  if (!on || !sessions.data) return null;
  const chats = (sessions.data.sessions ?? [])
    .filter(s => s.course_id === ctx.courseId && s.kind !== "plan")
    .sort((a, b) => b.started_at.localeCompare(a.started_at));
  const last = chats[0];
  return {
    plansForExam: 0, sessionsForExam: 0, plansInCourse: 0, activePlan: null,
    chats: chats.length, chatsMore: false,
    lastChat: last ? { id: last.id, topic: last.topic ?? "", startedAt: last.started_at, href: tutorSessionHref(last.id) } : null,
  };
}
