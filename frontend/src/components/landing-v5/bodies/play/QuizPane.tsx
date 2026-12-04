'use client';

/**
 * One concept's quiz, live: the app's own answer rows, concept mark,
 * difficulty badge, pager and button (components/ui, components/graph/
 * ConceptNode) in the question screen's own layout and styles (quiz/question/
 * question.css), with the screen's own rules for what a row shows
 * (questionView), as the kit's QuizFrame has them, for whichever concept is
 * picked. The fixture model (lib/landing/quizModel's rules, via
 * lib/landing/bodies/play/quiz) moves the concept: a right answer raises its
 * mastery and the next question is harder, a wrong one lowers it a little
 * and the next is easier, never harder. The mastery goes to the workspace's
 * store, so the graph beside the panel recolours the node as it changes.
 * "Start again" runs three more questions from where the concept stands
 * now: the visitor's progress stays on the graph.
 *
 * Not here, because they need a signed-in student: the attempt is not saved,
 * and there is no Leave or "Ask about this".
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import { arrowStep, nextOptionIndex, optionState, optionStatus } from '@/components/quiz/question/questionView';
import '@/components/quiz/question/question.css';
import { AnswerOption, Badge, Button, ProgressDots } from '@/components/ui';
import type { PlayConcept } from '@/lib/landing/bodies/play/concepts';
import { getMasteries, setMastery } from '@/lib/landing/bodies/play/mastery';
import { nextConceptQuestion, quizDone, startConceptQuiz, submitAnswer } from '@/lib/landing/bodies/play/quiz';
import { QUIZ_LENGTH, type QuizModel } from '@/lib/landing/bodies/roundOneQuiz';
import type { StageState } from '../../kit';
import { PlayVerdict } from './PlayVerdict';
import { TierMark } from './TierMark';

const LETTERS = 'ABCDEF';

/** The question stem's id: "Answer its quiz" hands focus to it. */
export const stemIdFor = (concept: PlayConcept) => `landing-play-stem-${concept.courseId}`;

/** The one button, as on the question screen: its label changes in place. */
function primaryFor(model: QuizModel, selected: number | null) {
  if (!model.answer) return { label: 'Submit', enabled: selected !== null, kind: 'submit' as const };
  return quizDone(model) ? { label: 'Start again', enabled: true, kind: 'restart' as const } : { label: 'Next', enabled: true, kind: 'next' as const };
}

export function QuizPane({ concept, stage }: { concept: PlayConcept; stage: StageState }) {
  const [model, setModel] = useState<QuizModel>(() => startConceptQuiz(concept, getMasteries().get(concept.id)));
  const [selected, setSelected] = useState<number | null>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const { question, answer } = model;
  const verdict = answer ? { isCorrect: answer.correct, correctIndex: question.correct, explanation: question.explanation } : null;
  const primary = primaryFor(model, selected);
  const stemId = stemIdFor(concept);

  const act = () => {
    if (primary.kind === 'submit' && selected !== null) {
      const next = submitAnswer(model, selected);
      setModel(next);
      setMastery(concept.id, next.mastery);
      return;
    }
    setSelected(null);
    if (primary.kind === 'next') {
      setModel(nextConceptQuestion(concept, model));
      return;
    }
    setModel(startConceptQuiz(concept, getMasteries().get(concept.id)));
  };

  const onOptionsKey = (e: KeyboardEvent) => {
    const step = arrowStep(e.key);
    if (answer || step === 0) return;
    // The arrows are this group's, never a page-level shortcut's too (React
    // listens on the document, so only an immediate stop reaches one there).
    e.preventDefault();
    e.nativeEvent.stopImmediatePropagation();
    const next = nextOptionIndex(selected, step, question.options.length);
    setSelected(next);
    optionsRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div
      className="quiz-question flex flex-1 px-6 py-5 max-sm:px-4 [--quiz-q-stem-fs:22px] [--quiz-q-stem-mh:56px] [--quiz-q-stem-my:18px] [--quiz-q-feedback-mt:16px]"
      data-phase={answer ? 'answered' : 'active'}
      data-testid={`landing-play-quiz-${concept.courseId}`}
    >
      <div className="quiz-question__col">
        <div className="quiz-question__header">
          <TierMark size={15} mastery={model.mastery} nodeId={concept.id} />
          <span className="quiz-question__concept">{concept.name} · {concept.courseCode}</span>
          <span className="quiz-question__header-gap" />
          <Badge bg="var(--bg-soft)">{question.difficulty}</Badge>
        </div>

        {/* Keyed on the question, so each one arrives with the screen's own
            short entrance. */}
        <div className="quiz-question__body" key={question.id}>
          <div className="quiz-question__prompt">
            <h3 className="quiz-question__stem h-serif" id={stemId} tabIndex={-1}>{question.text}</h3>
          </div>
          <div ref={optionsRef} className="quiz-question__options" role="radiogroup" aria-labelledby={stemId} onKeyDown={onOptionsKey}>
            {question.options.map((text, i) => (
              <AnswerOption
                key={text}
                letter={LETTERS[i]}
                text={text}
                state={optionState(i, selected, verdict)}
                status={optionStatus(i, selected, verdict)}
                disabled={Boolean(answer)}
                onSelect={() => setSelected(i)}
                tabIndex={i === (selected ?? 0) ? 0 : -1}
                testid={`landing-play-option-${LETTERS[i]}`}
              />
            ))}
          </div>
          <div className="mt-[var(--quiz-q-feedback-mt)]">
            <PlayVerdict concept={concept} model={model} animate={stage !== 'static'} />
          </div>
        </div>

        <div className="quiz-question__grow" />

        <div className="quiz-question__footer">
          <span aria-hidden="true" />
          <nav className="quiz-question__progress" aria-label="Questions">
            <ProgressDots
              total={QUIZ_LENGTH}
              current={model.step}
              answered={model.outcomes.filter((o) => o !== null).length}
              outcomes={model.outcomes}
              orientation="row"
              ariaLabel={`Question ${model.step + 1} of ${QUIZ_LENGTH}`}
            />
          </nav>
          <Button variant="primary" className="[@media(pointer:coarse)]:min-h-11" data-testid="landing-play-primary" disabled={!primary.enabled} onClick={act}>
            {primary.label}
          </Button>
        </div>
      </div>
    </div>
  );
}
