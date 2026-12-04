'use client';

/**
 * The quiz pane's verdict room, as the kit's QuizVerdict has it, for any
 * concept the workspace quizzes. Never dead space: before an answer it shows
 * the concept's mark and where its mastery stands; after one, why the answer
 * is right or wrong and what it did to the concept, in words (quizModel
 * `verdictLine`), while the mark grows or shrinks to its new mastery. An
 * unseen copy of the longest verdict holds its height. The mark is drawn
 * in its tier's colour, as the chip's dot and the graph's node are.
 */
import { TIER_LABEL, tierFor } from '@/lib/graph/nodeStyle';
import type { PlayConcept } from '@/lib/landing/bodies/play/concepts';
import { verdictLine } from '@/lib/landing/bodies/play/quiz';
import type { QuizModel } from '@/lib/landing/bodies/roundOneQuiz';
import { TierMark } from './TierMark';

const pct = (v: number) => `${Math.round(v * 100)}%`;

function Standing({ concept, mastery }: { concept: PlayConcept; mastery: number }) {
  return (
    <div className="flex items-center gap-3">
      <TierMark size={34} mastery={mastery} nodeId={concept.id} />
      <p className="m-0 text-base text-text-dim">
        <span className="font-semibold text-text">{concept.name}</span> is {TIER_LABEL[tierFor(mastery)]}, at {pct(mastery)}. Answer to move it.
      </p>
    </div>
  );
}

function Verdict({ concept, explanation, line, before, after, animate, ghost = false }: {
  concept: PlayConcept;
  explanation: string;
  line: string;
  before: number;
  after: number;
  animate: boolean;
  ghost?: boolean;
}) {
  return (
    <div className="card quiz-question__verdict-card">
      <p className="quiz-question__explanation body-serif">{explanation}</p>
      <div className="mt-1 flex items-center gap-3">
        <TierMark size={34} mastery={after} nodeId={concept.id} variant={{ kind: 'growth', before, after }} animate={animate} />
        <p className="m-0 text-base font-semibold text-text" data-testid={ghost ? undefined : 'landing-play-change'}>{line}</p>
      </div>
    </div>
  );
}

export function PlayVerdict({ concept, model, animate }: { concept: PlayConcept; model: QuizModel; animate: boolean }) {
  const { answer, question } = model;
  const longest = `${concept.name}: down, still Unexplored, 100%. Next question: Medium.`;
  return (
    <div className="grid [&>*]:[grid-area:1/1]">
      <div aria-hidden inert className="invisible">
        <Verdict concept={concept} explanation={question.explanation} line={longest} before={0} after={0} animate={false} ghost />
      </div>
      <div className="quiz-question__feedback m-0" aria-live="polite" data-outcome={answer ? (answer.correct ? 'correct' : 'incorrect') : undefined}>
        {answer ? (
          <Verdict
            key={model.step}
            concept={concept}
            explanation={question.explanation}
            line={verdictLine(answer, concept.name)}
            before={answer.before}
            after={answer.after}
            animate={animate}
          />
        ) : (
          <Standing concept={concept} mastery={model.mastery} />
        )}
      </div>
    </div>
  );
}
