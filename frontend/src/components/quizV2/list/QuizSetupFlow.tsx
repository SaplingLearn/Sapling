"use client";

/**
 * The quiz setup's dialogs (./useQuizSetupFlow.ts): "Adjust your quiz" or the
 * Advanced panel, whichever the flow has open. The Quizzes page and the Study
 * page's Quiz box both draw these.
 *
 * A failed start is shown in place of the dialogs, by the page that owns the
 * start: no dialog over it, and its "Change the mix" brings back the dialog
 * that was open, with what had been chosen.
 */

import React from "react";

import type { QuizV2ConceptTile, QuizV2Config, QuizV2ReviewPlan } from "@/lib/quizV2/types";

import { AdvancedPanel } from "../launcher/AdvancedPanel";
import { lengthTiles } from "../launcher/launcherModel";
import type { Loaded } from "../launcher/useLauncherData";
import { SetupDialog } from "./SetupDialog";
import type { QuizSetupFlow as Flow } from "./useQuizSetupFlow";
import type { QuizStart } from "./useQuizStart";

export function QuizSetupFlow({ flow, config, tiles, courseId, reviews, start, startOnly, appear }: {
  flow: Flow;
  config: QuizV2Config;
  tiles: QuizV2ConceptTile[];
  courseId: string | null;
  reviews: Loaded<QuizV2ReviewPlan | null>;
  start: QuizStart;
  /** The Study page's Adjust: SetupDialog's `startOnly`. */
  startOnly?: boolean;
  /** SetupDialog's `appear`. */
  appear?: boolean;
}) {
  const { plan } = flow;
  if (start.failure) return null;
  if (flow.dialog === "setup") {
    return (
      <SetupDialog
        plan={plan}
        config={config}
        courseId={courseId}
        reviews={reviews}
        start={start}
        focusDue={flow.focusDue}
        startOnly={startOnly}
        appear={appear}
        onAdvanced={(mode) => flow.openAdvanced(mode, true)}
        onClose={flow.closeSetup}
      />
    );
  }
  if (flow.dialog === "advanced") {
    return (
      <AdvancedPanel
        form={plan.form}
        tiles={tiles}
        lengths={lengthTiles(config)}
        presets={plan.presets}
        library={plan.library.status}
        files={plan.files}
        libraryHref={plan.libraryHref}
        twin={plan.twin}
        busy={start.starting !== null}
        onStart={() => start.open("advanced", plan.advancedRequest())}
        onClose={flow.closeAdvanced}
      />
    );
  }
  return null;
}
