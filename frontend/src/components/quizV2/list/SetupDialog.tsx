"use client";

/**
 * "Adjust": the quiz home's setup, in a dialog over the Quizzes page.
 *
 * It is the old home's top row, unchanged: the Start card (what the quiz is
 * on, its length and style, Start, and the two ways into the Advanced panel:
 * Pick concepts and Copy an exam) and Due for review (a quick review of what
 * the schedule says is due). What the student changes here is the plan the
 * green block proposes, so closing the dialog keeps it.
 */

import React from "react";

import Dialog from "@/components/Dialog";
import type { QuizV2Config, QuizV2ReviewPlan } from "@/lib/quizV2/types";

import { DueCard } from "../launcher/DueCard";
import { lengthTiles, reviewRequest, startSummary } from "../launcher/launcherModel";
import { StartCard } from "../launcher/StartCard";
import type { AdvancedMode } from "../launcher/useAdvancedForm";
import type { Loaded } from "../launcher/useLauncherData";
import type { QuizPlan } from "./useQuizPlan";
import type { QuizStart } from "./useQuizStart";

/** The setup's title and width, shared by what stands in for it while it is
 *  read or after a start fails (./QuizSetupModal.tsx), so the dialog keeps
 *  its place. */
export const SETUP_TITLE = "Adjust your quiz";
export const SETUP_WIDTH = "min(880px, calc(100vw - 32px))";

export function SetupDialog({ plan, config, courseId, reviews, start, focusDue, startOnly = false, appear = true, onAdvanced, onClose }: {
  plan: QuizPlan;
  config: QuizV2Config;
  courseId: string | null;
  reviews: Loaded<QuizV2ReviewPlan | null>;
  start: QuizStart;
  /** `?reviews=1`: the page was opened for the review, so its card takes focus. */
  focusDue: boolean;
  /** The Study page's Adjust: the Start card's choices alone, straight on the
   *  dialog (no box, no "Start a quiz" title) and no Due for review under it. */
  startOnly?: boolean;
  /** False: it takes the place of a stand-in already open (Dialog's `appear`). */
  appear?: boolean;
  /** Pick concepts / Copy an exam: the Advanced panel, on that job. */
  onAdvanced: (mode: AdvancedMode) => void;
  onClose: () => void;
}) {
  const busy = start.starting !== null;
  const due = reviews.value;
  return (
    <Dialog open onClose={onClose} title={SETUP_TITLE} width={SETUP_WIDTH} appear={appear}>
      <div className="flex flex-col gap-6 text-md text-text" data-testid="quiz-v2-setup">
        <StartCard
          options={plan.options}
          subject={plan.chosen.key}
          onSubject={plan.setSubject}
          presets={plan.presets}
          preset={plan.preset}
          onPreset={plan.setPreset}
          lengths={lengthTiles(config)}
          length={plan.length}
          onLength={plan.setLength}
          summary={startSummary(plan.concepts.length, plan.minutes)}
          blocked={plan.blocked}
          busy={busy}
          starting={start.starting === "simple"}
          onStart={() => start.open("simple", plan.request())}
          onPick={() => onAdvanced("pick")}
          onCopy={() => onAdvanced("twin")}
          plain={startOnly}
        />
        {!startOnly && <DueCard
          plan={due}
          loading={!reviews.ready}
          busy={busy}
          starting={start.starting === "review"}
          onStart={() => {
            if (due) start.open("review", reviewRequest(config, due, courseId, plan.defaultPreset));
          }}
          focused={focusDue}
        />}
      </div>
    </Dialog>
  );
}
