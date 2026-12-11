/** STUB (drop at merge): the real module is the Clov port's (branch port/plans);
 *  same exports and signatures, so the hub compiles against it. */
import React from "react";
import { handoffLearnHref } from "@/lib/learningHandoffs";
import type { StudyToolSetup } from "./types";

export type ClovMode = "plan" | "chat";

export interface ClovSettings {
  mode: ClovMode;
}

export const CLOV_HIDDEN_BY = "hide_tutor";

export function clovShown(flags: Readonly<Record<string, string | undefined>>, ready = true): boolean {
  return ready && flags[CLOV_HIDDEN_BY] !== "on";
}

export function clovPlanHref(opts: {
  courseId: string;
  examId?: string | null;
  conceptId?: string | null;
  conceptName?: string | null;
}): string {
  return handoffLearnHref({ conceptId: opts.conceptId, conceptName: opts.conceptName, courseId: opts.courseId });
}

export const clovSetup: StudyToolSetup<ClovSettings> = {
  id: "clov",
  title: "Ask Clov",
  purpose: "Work it through with Clov",
  defaults: ctx => ({ mode: ctx.exam ? "plan" : "chat" }),
  normalize: () => null,
  chips: (_settings, ctx) => [{ key: "scope", label: ctx.exam?.title ?? ctx.courseLabel }],
  startLabel: () => "Start chat",
  useStart: (_settings, ctx) => {
    const { onNavigate } = ctx;
    const start = React.useCallback(() => onNavigate(clovPlanHref({ courseId: ctx.courseId })), [onNavigate, ctx.courseId]);
    return { start, busy: false, error: null };
  },
  Dialog: null,
};
