/**
 * The Study hub's Quiz tool (./types.ts): its card, its bar's rows and Start,
 * and its More options dialog.
 *
 * Settings: what the quiz is on (the hub's exam, another exam, the whole
 * course, or a hand pick), its length and its style, and the custom mix's
 * question types. The bar offers the style and the length, as the quiz home's
 * Start card does (its tiles and pictures); what it is on follows the hub, and
 * a hand pick, another exam or a custom mix are More options'. Lengths, counts,
 * style names and minutes are always the quiz config's (./quizModel.ts).
 * Start makes one `POST /sessions` with the saved settings and goes to the
 * session through the hub's fade (./useQuizTool.ts); the dialog is
 * ./QuizSetupDialog.tsx.
 */

import { offeredPresets } from "../../quizV2/launcher/launcherModel";
import { styleTiles } from "../../quizV2/launcher/ChoiceTiles";
import { QuizSetupDialog } from "./QuizSetupDialog";
import { lengthOf, normalizeQuiz, presetOf, quizDefaults, quizSummary, type QuizSettings } from "./quizModel";
import type { StudyToolSetup, ToolContext, ToolRows } from "./types";
import { cachedQuizData, useQuizToolStart } from "./useQuizTool";

export type { QuizSettings } from "./quizModel";

/** Style over Length. Until the config is read (the bar's Start hook reads
 *  it and draws the bar again when it lands) the tiles are placeholders. */
export function quizRows(settings: QuizSettings, ctx: Pick<ToolContext, "userId" | "courseId">): ToolRows<QuizSettings> {
  const data = cachedQuizData(ctx.userId, ctx.courseId);
  const config = data?.config ?? null;
  const tiles = data?.tiles ?? [];
  return {
    first: {
      kind: "choice",
      key: "style",
      label: "Style",
      choices: config ? styleTiles(offeredPresets(config, tiles)).map(({ key, label, icon }) => ({ key, label: String(label), icon })) : null,
      value: config ? presetOf(settings, config, tiles) : null,
      pick: (s, preset) => ({ ...s, preset }),
    },
    second: [{
      kind: "choice",
      key: "length",
      label: "Length",
      choices: config ? config.lengths.map(l => ({ key: l.key, label: String(l.items), sub: l.name })) : null,
      value: config ? lengthOf(settings, config) : null,
      pick: (s, length) => ({ ...s, length }),
    }],
  };
}

export const quizSetup: StudyToolSetup<QuizSettings> = {
  id: "quiz",
  title: "Quiz",
  purpose: "Test yourself on the exam",
  defaults: quizDefaults,
  normalize: normalizeQuiz,
  rows: quizRows,
  summary: (settings, ctx) => quizSummary(settings, ctx, cachedQuizData(ctx.userId, ctx.courseId)),
  startLabel: () => "Start quiz",
  useStart: useQuizToolStart,
  Dialog: QuizSetupDialog,
};
