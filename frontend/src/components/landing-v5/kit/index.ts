/**
 * The landing kit: what every body below the hero is built from
 * (bodies/<key>/Body.tsx). Two primitives (LandingSection, ProductFrame),
 * three display steps, one sentence size and one label style, one entrance,
 * and the fixed sections every body may reuse, each on the app's own
 * components and the sample semester's fixtures (lib/landing).
 */
export type { BodyProps, StageState } from './types';

// Type and measure.
export { D1, D2, D3, DISPLAY_STEP, LABEL, MEASURE, SECTION_Y, SECTION_Y_TIGHT, SENTENCE, WRAP, type DisplayStep } from './typography';

// Motion: the one entrance, and where a frame stands.
export { ENTER, Entrance, useEntrance } from './Entrance';
export { firstUsable } from './useFocusHandOff';
export { useCoarsePointer, useStage } from './stage';

// The two primitives.
export { LandingSection, type LandingSectionProps, type SectionLayout, type SectionSpacing } from './LandingSection';
export { FINE_ONLY, FRAME_SURFACE, ProductFrame, type ProductFrameProps } from './ProductFrame';

// The fixed sections and frames.
export { Constellation, type ConstellationProps } from './Constellation';
export { BEATS as CONSTELLATION_BEATS, HANDOFF_BEATS as CONSTELLATION_HANDOFF_BEATS } from './constellationBeats';
export { GraphFrame, type GraphFit, type GraphFrameProps } from './GraphFrame';
export { TutorFrame, type TutorFrameProps } from './TutorFrame';
export { QuizFrame, type QuizFrameProps } from './QuizFrame';
export { QuizOutcome, QuizStanding, standingLine } from './QuizVerdict';
export { useLandingQuiz, type LandingQuizState, type QuizResultEvent } from './useLandingQuiz';
export { TIER_COLOR, TIER_SOLID, TierMark, tierVar, type TierMarkProps } from './TierMark';
export { GuideStrip, type GuideStripProps } from './GuideStrip';
export { ANSWER_PICKS, Answers, type AnswersProps } from './Answers';
export { BETA_TERMS, Ending, type EndingProps } from './Ending';
export { INDEX_ITEMS, Index, type IndexItem, type IndexProps } from './ToolIndex';
