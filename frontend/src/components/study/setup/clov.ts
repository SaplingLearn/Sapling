/**
 * Ask Clov on the Study hub (design board A's fourth tool). Clov is the Tutor,
 * and the hub builds none of it again (owner, 2026-12-11: no Clov modal): its
 * Start and its Change are links onto the Tutor's own pages, which keep every
 * rule they already have, among them the one active plan a course holds (New
 * plan's 409 "Open it"), the crisis-support card and the AI-plan pause.
 *
 *   - "plan": New plan for the course, the hub's exam picked under "Studying
 *     for" (`?milestone=`, the calendar's Prepare link); with no exam, New
 *     plan with nothing picked (`?view=new-plan`).
 *   - "chat": the course's page in the Tutor, where its Ask box starts a
 *     `just_ask` chat (what the student types is the first message) and its
 *     Chats list holds the ones before. A chat needs that first message, so
 *     the hub cannot start one for them.
 *
 * Change always opens New plan for the exam: Clov's settings are the Tutor's
 * own form. The default follows the hub: a plan when an exam is selected (a
 * plan records the exam it is for), a chat for the whole course.
 *
 * Hidden with the Tutor: under `hide_tutor` the hub leaves Ask Clov out
 * (`clovShown`), as every hub link into the Tutor already is.
 */
import React from "react";
import { handoffLearnHref } from "@/lib/learningHandoffs";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { tutorCourseHref, tutorNewPlanHref } from "@/lib/returnTarget";
import type { SetupChip, StudyToolSetup, ToolContext, ToolStart } from "./types";

export type ClovMode = "plan" | "chat";

export interface ClovSettings {
  mode: ClovMode;
}

const MODES: readonly ClovMode[] = ["plan", "chat"];

/** The flag that hides the Tutor, and with it Ask Clov and every hub link into it. */
export const CLOV_HIDDEN_BY = "hide_tutor";

/** Whether the hub shows Ask Clov (and "Learn with Clov"): the Tutor is not
 *  hidden. Pass `useFlagMap()`'s answer; while the flags are loading the
 *  Tutor counts as hidden, as the hub's other Tutor links do. */
export function clovShown(flags: Readonly<Record<string, string | undefined>>, ready = true): boolean {
  return ready && flags[CLOV_HIDDEN_BY] !== "on";
}

/**
 * Where a "learn this with Clov" goes: New plan for the course with, in this
 * order, the concept picked ("My own pick", as every Learn link in the app
 * does), else the exam picked, else nothing picked.
 */
export function clovPlanHref(opts: {
  courseId: string;
  examId?: string | null;
  conceptId?: string | null;
  conceptName?: string | null;
}): string {
  if (opts.conceptId?.trim()) {
    return handoffLearnHref({ conceptId: opts.conceptId, conceptName: opts.conceptName, courseId: opts.courseId });
  }
  return tutorNewPlanHref(opts.courseId, opts.examId);
}

/** Where a Clov chat starts: the course's page in the Tutor (its Ask box, its chats). */
export const clovChatHref = (courseId: string): string => tutorCourseHref(courseId);

/** Where Start goes for these settings. */
export function clovStartHref(settings: ClovSettings, ctx: Pick<ToolContext, "courseId" | "exam">): string {
  return settings.mode === "chat"
    ? clovChatHref(ctx.courseId)
    : clovPlanHref({ courseId: ctx.courseId, examId: ctx.exam?.id });
}

function normalize(saved: unknown): ClovSettings | null {
  if (!saved || typeof saved !== "object") return null;
  const mode = (saved as { mode?: unknown }).mode;
  return MODES.includes(mode as ClovMode) ? { mode: mode as ClovMode } : null;
}

function chips(settings: ClovSettings, ctx: ToolContext): SetupChip[] {
  // A chat belongs to the course, never to an exam: only a plan names one.
  const target = settings.mode === "plan" && ctx.exam ? ctx.exam.title : ctx.courseLabel;
  return [
    { key: "mode", label: settings.mode === "plan" ? "New plan" : "New chat" },
    { key: "target", label: target },
  ];
}

function useStart(settings: ClovSettings, ctx: ToolContext): ToolStart {
  const href = clovStartHref(settings, ctx);
  const { onNavigate } = ctx;
  const start = React.useCallback(() => onNavigate(href), [onNavigate, href]);
  return { start, busy: false, error: null };
}

export const clovSetup: StudyToolSetup<ClovSettings> = {
  id: "clov",
  title: LEARNING_COPY.askClov,
  purpose: "Work it through with Clov",
  defaults: (ctx) => ({ mode: ctx.exam ? "plan" : "chat" }),
  normalize,
  chips,
  startLabel: (settings) => (settings.mode === "plan" ? LEARNING_COPY.startNewPlan : LEARNING_COPY.startChat),
  useStart,
  Dialog: null,
  changeHref: (ctx) => clovPlanHref({ courseId: ctx.courseId, examId: ctx.exam?.id }),
};
