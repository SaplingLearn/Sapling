"use client";
/**
 * The Study hub's Study guide tool (setup board "ModalGuide"): the card, the
 * bar's rows and Start, and the More options dialog.
 *
 * With a guide for the selected exam (or, with none selected, a guide for the
 * whole course), Start carries on reading it. Otherwise Start makes a new one
 * from the settings: the goal, the depth and what it is written from (the
 * bar's rows), the quiz-history switch and any hand pick of materials (More
 * options). More options opens Study guide options over the hub
 * (studyGuide/home/HubGuideModal.tsx, design "More options" 4c), on the hub's
 * course and exam: the materials, the history switch and the planned outline,
 * with Save for next time and Generate ("New guide" when one exists: its
 * banner offers the existing guide).
 */
import React from "react";

import { invalidateReads } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { studyGuideReaderHref } from "@/lib/toolHrefs";

import { HubGuideModal } from "../../studyGuide/home/HubGuideModal";
import { useEnrolled } from "../../studyGuide/home/useGuides";
import {
  cachedGuides, examGuide, guideDefaults, guideRows, guideStartLabel, guideSummary, normalizeGuide, type GuideSettings,
} from "./guideModel";
import type { StudyToolSetup, ToolSetupDialogProps } from "./types";
import { useGuideStart } from "./useGuideStart";

export type { GuideSettings } from "./guideModel";

/** How many times the dialog has opened: each opening is a new mount, so it
 *  opens on the settings, while a close keeps the same one (the modal plays
 *  its way out on `open`). */
function useOpenings(open: boolean): number {
  const [openings, setOpenings] = React.useState(open ? 1 : 0);
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenings(n => n + 1);
  }
  return openings;
}

/** Study guide options over the hub. */
export function GuideSetupDialog(props: ToolSetupDialogProps<GuideSettings>) {
  const openings = useOpenings(props.open);
  return <GuideSetup key={openings} {...props} />;
}

function GuideSetup({ open, onClose, ctx, settings, onSave }: ToolSetupDialogProps<GuideSettings>) {
  const { userId, courseId, exam, onNavigate } = ctx;
  // Every course, so a hub course the term list misses still opens.
  const term = useEnrolled(open ? userId : "");
  const refreshGuides = () => invalidateReads([reads.guides(userId).key]);
  return (
    <HubGuideModal
      open={open}
      userId={userId}
      courses={term.enrolled}
      coursesReady={term.ready}
      coursesFailed={term.failed}
      onRetryCourses={term.reload}
      courseId={courseId}
      exam={exam}
      choices={settings}
      onClose={onClose}
      onSave={onSave}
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
