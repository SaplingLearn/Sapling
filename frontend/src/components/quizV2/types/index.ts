/**
 * The type registry (Phase 3 steps 5–9).
 *
 * One entry per question type: how to draw it, and when Check lights up.
 * The session renders `RENDERERS[item.type]` and knows nothing else about
 * the twenty-six — which is what keeps the chrome, the keyboard handling and
 * the feedback card written once instead of twenty-six times.
 *
 * A type with no entry yet renders through `FALLBACK`, which is a plain text
 * box. That is deliberate: a student mid-quiz meeting a type we have not
 * built should get a question they can answer in words, not a blank screen —
 * and `short` is the type every question can be asked as.
 */

import type { QuizV2TypeRenderer } from "./contract";
import {
  FillQuestion,
  McQuestion,
  ShortQuestion,
  TfQuestion,
  fillAnswered,
  mcAnswered,
  shortAnswered,
  tfAnswered,
} from "./TypeA";
import {
  CaseQuestion,
  DataQuestion,
  DesignQuestion,
  PassageQuestion,
  ScenarioQuestion,
  WhyQuestion,
  caseAnswered,
  dataAnswered,
  designAnswered,
  passageAnswered,
  scenarioAnswered,
  whyAnswered,
} from "./TypeB";
import {
  CompareQuestion,
  ConnectQuestion,
  DialogueQuestion,
  ExplainQuestion,
  FlawQuestion,
  compareAnswered,
  connectAnswered,
  dialogueAnswered,
  explainAnswered,
  flawAnswered,
} from "./TypeC";
import {
  HighlightQuestion,
  LabelQuestion,
  PositionQuestion,
  SequenceQuestion,
  SketchQuestion,
  SortQuestion,
  highlightAnswered,
  labelAnswered,
  positionAnswered,
  sequenceAnswered,
  sketchAnswered,
  sortAnswered,
} from "./TypeD";
import {
  BuildQuestion,
  CalcQuestion,
  ManipQuestion,
  PredictQuestion,
  StepsQuestion,
  buildAnswered,
  calcAnswered,
  manipAnswered,
  predictAnswered,
  stepsAnswered,
} from "./TypeE";

export * from "./contract";
export * from "./shared";

const ENTRIES: QuizV2TypeRenderer[] = [
  { type: "mc", Component: McQuestion, answered: mcAnswered },
  { type: "tf", Component: TfQuestion, answered: tfAnswered },
  { type: "fill", Component: FillQuestion, answered: fillAnswered },
  { type: "short", Component: ShortQuestion, answered: shortAnswered },
  { type: "data", Component: DataQuestion, answered: dataAnswered },
  { type: "passage", Component: PassageQuestion, answered: passageAnswered },
  { type: "design", Component: DesignQuestion, answered: designAnswered, ownStem: true },
  { type: "scenario", Component: ScenarioQuestion, answered: scenarioAnswered, ownStem: true },
  { type: "why", Component: WhyQuestion, answered: whyAnswered },
  { type: "case", Component: CaseQuestion, answered: caseAnswered, ownStem: true },
  { type: "explain", Component: ExplainQuestion, answered: explainAnswered },
  { type: "connect", Component: ConnectQuestion, answered: connectAnswered },
  { type: "compare", Component: CompareQuestion, answered: compareAnswered },
  { type: "flaw", Component: FlawQuestion, answered: flawAnswered },
  { type: "dialogue", Component: DialogueQuestion, answered: dialogueAnswered },
  { type: "label", Component: LabelQuestion, answered: labelAnswered },
  { type: "sequence", Component: SequenceQuestion, answered: sequenceAnswered },
  { type: "sketch", Component: SketchQuestion, answered: sketchAnswered },
  { type: "sort", Component: SortQuestion, answered: sortAnswered },
  { type: "highlight", Component: HighlightQuestion, answered: highlightAnswered },
  { type: "position", Component: PositionQuestion, answered: positionAnswered },
  { type: "calc", Component: CalcQuestion, answered: calcAnswered },
  { type: "steps", Component: StepsQuestion, answered: stepsAnswered },
  { type: "manip", Component: ManipQuestion, answered: manipAnswered },
  { type: "predict", Component: PredictQuestion, answered: predictAnswered },
  { type: "build", Component: BuildQuestion, answered: buildAnswered },
];

/** Spec §4: all twenty-six. Pinned, so a type lost in a refactor fails a
 *  test rather than quietly falling back to a text box for every student. */
export const TYPE_COUNT = 26;

export const RENDERERS: Record<string, QuizV2TypeRenderer> = Object.fromEntries(
  ENTRIES.map((entry) => [entry.type, entry]),
);

/** Written answer: what every question can be asked as. */
export const FALLBACK: QuizV2TypeRenderer = {
  type: "short",
  Component: ShortQuestion,
  answered: shortAnswered,
};

/** The unknown types already reported, so one missing renderer is one line
 *  in the console and not one per render. */
const reported = new Set<string>();

/** Development only: say that a type has no renderer. The student still
 *  gets the written-answer box; the person building the type gets told. */
function reportUnknown(type: string): void {
  if (process.env.NODE_ENV === "production" || reported.has(type)) return;
  reported.add(type);
  console.warn(
    `[quiz-v2] No renderer for question type "${type}": falling back to a written answer. Add it to types/index.ts.`,
  );
}

export function rendererFor(type: string): QuizV2TypeRenderer {
  const renderer = RENDERERS[type];
  if (renderer) return renderer;
  reportUnknown(type);
  return FALLBACK;
}

/**
 * §9.2: may Check light up for this item?
 *
 * Total by construction — an unknown type falls back rather than throwing,
 * so a type we have not built yet is a question the student can still
 * answer.
 */
export function isAnswered(
  type: string,
  draft: Record<string, unknown> | null,
  payload: Record<string, unknown>,
): boolean {
  try {
    return rendererFor(type).answered(draft, payload);
  } catch {
    // A malformed payload is a question that cannot be submitted, never a
    // screen that will not render.
    return false;
  }
}
