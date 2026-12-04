'use client';

/**
 * The kit's specimen page (`?body=kit`, unlisted): every kit piece once, in
 * a plain order, so a design agent or a critic can see what the kit gives
 * before building a body on it. Not a design: no copy beyond the kit's own
 * defaults.
 */
import { Answers, Constellation, Ending, GraphFrame, Index, LandingSection, QuizFrame, TutorFrame, type BodyProps } from '.';

export function Body({ onBeta, ctaLabel }: BodyProps) {
  return (
    <>
      <Constellation skipTo="kit-graph" runway="short" handoff />
      <LandingSection id="kit-graph" label="GraphFrame, fit course" statement="One course, filling the frame." layout="centred" pieceClassName="max-w-[1120px]">
        <GraphFrame fit="course" />
      </LandingSection>
      <LandingSection id="kit-tutor" label="TutorFrame" statement="A recorded session, replayed." layout="piece-right">
        <TutorFrame />
      </LandingSection>
      <LandingSection id="kit-quiz" label="QuizFrame" statement="Marked as you go, moved at submit." layout="piece-left">
        <QuizFrame />
      </LandingSection>
      <Index variant="guide" />
      <Answers />
      <Ending onBeta={onBeta} ctaLabel={ctaLabel} />
    </>
  );
}
