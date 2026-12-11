"use client";
/**
 * The Study hub's Study guide tool (setup board "ModalGuide"): the card, the
 * bar's rows and Start, and the More options dialog.
 *
 * With a guide for the selected exam (or, with none selected, a guide for the
 * whole course), Start carries on reading it. Otherwise Start makes a new one
 * from the settings: the New study guide dialog's last choices (goal, depth,
 * quiz history, which materials); the bar offers the goal, the depth and
 * what it is written from. More options opens that dialog over the hub, on
 * the hub's course and exam ("New guide" when one exists: its banner offers
 * the existing guide).
 */
import React from "react";

import { invalidateReads } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { studyGuideReaderHref } from "@/lib/toolHrefs";

import { NewGuideModal } from "../../studyGuide/home/NewGuideModal";
import { useEnrolled } from "../../studyGuide/home/useGuides";
import {
  cachedGuides, examGuide, guideDefaults, guideRows, guideStartLabel, guideSummary, normalizeGuide, type GuideSettings,
} from "./guideModel";
import type { StudyToolSetup, ToolSetupDialogProps } from "./types";
import { useGuideStart } from "./useGuideStart";

export type { GuideSettings } from "./guideModel";

/** The New study guide dialog over the hub. Mounted per opening, so it opens on the settings. */
export function GuideSetupDialog({ open, ...props }: ToolSetupDialogProps<GuideSettings>) {
  return open ? <OpenGuideSetup {...props} /> : null;
}

function OpenGuideSetup({ onClose, ctx, settings, onSave }: Omit<ToolSetupDialogProps<GuideSettings>, "open">) {
  const { userId, courseId, exam, onNavigate } = ctx;
  // Every course, so a hub course the term list misses still opens; the
  // class is the hub's, and the Class field only comes back as a fallback.
  const term = useEnrolled(userId);
  const refreshGuides = () => invalidateReads([reads.guides(userId).key]);
  return (
    <NewGuideModal
      userId={userId}
      courses={term.enrolled}
      coursesReady={term.ready}
      coursesFailed={term.failed}
      onRetryCourses={term.reload}
      semester=""
      initialTarget={{ courseId, assignmentId: exam?.id ?? null }}
      initialChoices={settings}
      fixedClass
      testId="study-setup-guide"
      onClose={onClose}
      onGenerate={onSave}
      onCreated={guideId => {
        refreshGuides();
        onNavigate(studyGuideReaderHref(guideId));
        onClose();
      }}
      onCreatedLater={refreshGuides}
      onContinue={guideId => {
        onNavigate(studyGuideReaderHref(guideId, { next: true }));
        onClose();
      }}
    />
  );
}

export const guideSetup: StudyToolSetup<GuideSettings> = {
  id: "guide",
  title: "Study guide",
  purpose: "Read a guide made for it",
  defaults: guideDefaults,
  normalize: saved => normalizeGuide(saved),
  // The hub reads the guides list (the read cache's `reads.guides`), and paints
  // again when it lands, so the cache is the list as the hub has it.
  rows: (settings, ctx) => guideRows(settings, ctx, cachedGuides(ctx.userId)),
  summary: (settings, ctx) => guideSummary(settings, ctx, cachedGuides(ctx.userId)),
  changeLabel: (_settings, ctx) => (examGuide(cachedGuides(ctx.userId), ctx) ? "New guide" : "More options"),
  startLabel: (_settings, ctx) => guideStartLabel(ctx, cachedGuides(ctx.userId)),
  useStart: useGuideStart,
  Dialog: GuideSetupDialog,
};
