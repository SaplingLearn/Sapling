/**
 * The Study hub's Quiz tool (./types.ts): its card, its bar's chips and Start,
 * and its Change dialog.
 *
 * Settings: what the quiz is on (the hub's exam, another exam, the whole
 * course, or a hand pick), its length and its style, and the custom mix's
 * question types. Lengths, counts, style names and minutes are always the
 * quiz config's (./quizModel.ts). Start makes one `POST /sessions` with the
 * saved settings and goes to the session through the hub's fade
 * (./useQuizTool.ts); the dialog is ./QuizSetupDialog.tsx.
 */

import { QuizSetupDialog } from "./QuizSetupDialog";
import { normalizeQuiz, quizChips, quizDefaults, type QuizSettings } from "./quizModel";
import type { StudyToolSetup } from "./types";
import { cachedQuizData, useQuizToolStart } from "./useQuizTool";

export type { QuizSettings } from "./quizModel";

export const quizSetup: StudyToolSetup<QuizSettings> = {
  id: "quiz",
  title: "Quiz",
  purpose: "Test yourself on the exam",
  defaults: quizDefaults,
  normalize: normalizeQuiz,
  // The config's numbers once the bar's Start hook has read them (the hook
  // draws the bar again when they land); the subject alone until then.
  chips: (settings, ctx) => quizChips(settings, cachedQuizData(ctx.userId, ctx.courseId)),
  startLabel: () => "Start quiz",
  useStart: useQuizToolStart,
  Dialog: QuizSetupDialog,
};
