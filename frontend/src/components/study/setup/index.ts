/**
 * The Study hub's tools, in the order its "Or study your own way" picker
 * shows them: Quiz, Flashcards, Study guide, Ask Clov. The hub reads every
 * tool through `StudyToolSetup` (./types.ts) and nothing else.
 *
 * Which of them a student is offered follows the nav gates the hub already
 * reads (`useFlagMap`): `hide_quiz` drops Quiz, `hide_tutor` drops Ask Clov
 * (the Tutor is where Clov lives). Flashcards and Study guides have no flag
 * of their own: they follow `hide_study`, which hides the hub itself.
 */
import { cardsSetup } from "./cards";
import { clovSetup } from "./clov";
import { guideSetup } from "./guide";
import { quizSetup } from "./quiz";
import type { StudyToolId, StudyToolSetup } from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each tool keeps its own settings type
export type AnyToolSetup = StudyToolSetup<any>;

export const STUDY_TOOLS: readonly AnyToolSetup[] = [quizSetup, cardsSetup, guideSetup, clovSetup];

/** What the hub's gates leave on offer. */
export interface ToolGates {
  quizShown: boolean;
  tutorShown: boolean;
}

/** The tools a student is offered, in picker order. */
export function shownStudyTools(gates: ToolGates, tools: readonly AnyToolSetup[] = STUDY_TOOLS): AnyToolSetup[] {
  const hidden = new Set<StudyToolId>([
    ...(gates.quizShown ? [] : ["quiz" as const]),
    ...(gates.tutorShown ? [] : ["clov" as const]),
  ]);
  return tools.filter(t => !hidden.has(t.id));
}
