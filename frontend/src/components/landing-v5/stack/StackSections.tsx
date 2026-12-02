'use client';

/**
 * Everything under the hero on the landing page. A scroll act first, in the
 * hero's own material: a course's concepts as points in space that gather,
 * join and take their mastery colours. Then the product itself, each piece
 * the app's own component running on a sample semester (the knowledge graph,
 * the tutor, a quiz), the questions students ask about AI, and the closing
 * question with its button. Each section says
 * one thing in a few words and lets the piece speak.
 */
import { Answers } from './Answers';
import { ConstellationAct } from './ConstellationAct';
import { Ending } from './Ending';
import { GraphMoment } from './GraphMoment';
import { QuizMoment } from './QuizMoment';
import { TutorMoment } from './TutorMoment';

export interface StackSectionsProps {
  onBeta: () => void;
  /** "Sign up" while open access is on (docs/design/open-access-gate.md). */
  ctaLabel?: string;
}

export function StackSections({ onBeta, ctaLabel }: StackSectionsProps) {
  return (
    <>
      <ConstellationAct />
      <GraphMoment />
      <TutorMoment />
      <QuizMoment />
      <Answers />
      <Ending onBeta={onBeta} ctaLabel={ctaLabel} />
    </>
  );
}
