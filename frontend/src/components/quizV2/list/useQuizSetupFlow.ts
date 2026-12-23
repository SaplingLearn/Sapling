"use client";

/**
 * The quiz setup's dialogs and the plan they edit, as one piece: what
 * "Adjust" opens on the Quizzes page and on the Study page alike.
 *
 * One dialog at a time. "Adjust your quiz" (the setup: Start card and Due for
 * review) and the Advanced panel (Pick concepts / Copy an exam) replace each
 * other, and the panel's Cancel goes back to wherever it was opened from: the
 * setup, or the page itself. The plan is `useQuizPlan`'s, so what the setup
 * changes is what the page's own Start sends.
 */

import React from "react";

import type { QuizV2Entry } from "@/lib/quizV2/entry";
import type { QuizV2ConceptTile, QuizV2Config } from "@/lib/quizV2/types";

import type { AdvancedMode } from "../launcher/useAdvancedForm";
import { useQuizPlan, type QuizPlan } from "./useQuizPlan";
import type { QuizStart } from "./useQuizStart";

export type SetupDialogKind = "setup" | "advanced" | null;

export interface QuizSetupFlow {
  plan: QuizPlan;
  /** The dialog on screen, or null. */
  dialog: SetupDialogKind;
  /** The setup opened for the review (`?reviews=1`): its Due card takes focus. */
  focusDue: boolean;
  openSetup: () => void;
  /** The Advanced panel on one job; `fromSetup`: its Cancel returns to the setup. */
  openAdvanced: (mode: AdvancedMode, fromSetup: boolean) => void;
  /** The setup's close. */
  closeSetup: () => void;
  /** The Advanced panel's Cancel. */
  closeAdvanced: () => void;
}

export function useQuizSetupFlow(opts: {
  userId: string;
  courseId: string | null;
  entry: QuizV2Entry;
  config: QuizV2Config;
  tiles: QuizV2ConceptTile[];
  start: QuizStart;
  /** The dialog the flow opens on. */
  initial?: SetupDialogKind;
  /** The setup opens with Due for review in focus. */
  focusDue?: boolean;
  /** The subject the plan opens on (a `SubjectOption` key). */
  subject?: string | null;
  /** Every dialog has closed. */
  onClosed?: () => void;
}): QuizSetupFlow {
  const { start, onClosed } = opts;
  const [dialog, setDialog] = React.useState<SetupDialogKind>(opts.initial ?? null);
  const [focusDue, setFocusDue] = React.useState(Boolean(opts.focusDue));
  // The Advanced panel's Cancel goes back to where it was opened from.
  const [fromSetup, setFromSetup] = React.useState(false);
  const plan = useQuizPlan({
    userId: opts.userId,
    courseId: opts.courseId,
    entry: opts.entry,
    config: opts.config,
    tiles: opts.tiles,
    subject: opts.subject,
    filesWanted: dialog === "advanced",
    onOpen: start.open,
  });
  const close = () => {
    setDialog(null);
    onClosed?.();
  };

  return {
    plan,
    dialog,
    focusDue,
    openSetup: () => setDialog("setup"),
    openAdvanced: (mode, fromDialog) => {
      plan.form.setMode(mode);
      setFromSetup(fromDialog);
      setDialog("advanced");
    },
    closeSetup: () => {
      setFocusDue(false);
      close();
    },
    closeAdvanced: () => {
      if (fromSetup) setDialog("setup");
      else close();
    },
  };
}
