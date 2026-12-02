'use client';

/**
 * A quiz question, live: the app's own answer rows, concept mark, difficulty
 * badge, pager and button (components/ui, components/graph/ConceptNode), in
 * the question screen's own layout and styles (quiz/question/question.css),
 * with the screen's own rules for what a row shows (questionView). Three
 * questions on one concept; choose, submit, read why, go on.
 *
 * What is not here is what needs a signed-in student: the attempt is not
 * saved, and there is no Leave or "Ask about this".
 */
import { useRef, useState } from 'react';
import { ConceptNode } from '@/components/graph/ConceptNode';
import { FadeIn } from '@/components/landing/anim';
import { arrowStep, nextOptionIndex, optionState, optionStatus } from '@/components/quiz/question/questionView';
import '@/components/quiz/question/question.css';
import { AnswerOption, Badge, Button, ProgressDots } from '@/components/ui';
import { SAMPLE_QUIZ } from '@/lib/landing/sampleCourse';
import { cn } from '@/lib/cn';
import { Copy, SECTION_Y, WRAP } from './parts';

const QUESTIONS = SAMPLE_QUIZ.questions;
const LETTERS = 'ABCDEF';

export function QuizMoment() {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [outcomes, setOutcomes] = useState<(boolean | null)[]>(() => QUESTIONS.map(() => null));
  const optionsRef = useRef<HTMLDivElement>(null);

  const question = QUESTIONS[index];
  const last = index === QUESTIONS.length - 1;
  const verdict = revealed
    ? { isCorrect: selected === question.correct, correctIndex: question.correct, explanation: question.explanation }
    : null;

  const submit = () => {
    setRevealed(true);
    setOutcomes((seen) => seen.map((o, i) => (i === index ? selected === question.correct : o)));
  };
  const go = (to: number) => {
    setIndex(to);
    setSelected(null);
    setRevealed(false);
    if (to === 0) setOutcomes(QUESTIONS.map(() => null));
  };
  // One button, as on the question screen: its label changes in place.
  const primary = !revealed
    ? { label: 'Submit', enabled: selected !== null, act: submit }
    : last
      ? { label: 'Start again', enabled: true, act: () => go(0) }
      : { label: 'Next', enabled: true, act: () => go(index + 1) };

  const onOptionsKey = (e: React.KeyboardEvent) => {
    const step = arrowStep(e.key);
    if (revealed || step === 0) return;
    e.preventDefault();
    const next = nextOptionIndex(selected, step, question.options.length);
    setSelected(next);
    optionsRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <section id="quiz" className={cn('relative z-1', SECTION_Y)}>
      <div className={cn(WRAP, 'grid items-center gap-x-16 gap-y-10 lg:grid-cols-[7fr_5fr]')}>
        <FadeIn delay={120} className="order-2 lg:order-1">
          {/* Tall enough that the reading under an answer opens into room
              that is already there (the question screen does the same with
              its footer at the foot of the window): nothing on the page
              moves when a verdict lands. The stem's air is the screen's,
              drawn in a little for a panel. */}
          <div data-testid="landing-quiz" className="flex rounded-xl border border-border bg-bg p-[clamp(20px,_3vw,_40px)] shadow-sm lg:min-h-[690px]">
            <div className="quiz-question flex-1 [--quiz-q-stem-my:28px]" data-phase={revealed ? 'answered' : 'active'}>
              <div className="quiz-question__col">
                <div className="quiz-question__header">
                  <ConceptNode
                    size={15}
                    mastery={SAMPLE_QUIZ.mastery}
                    tier={SAMPLE_QUIZ.tier}
                    courseColor={SAMPLE_QUIZ.courseColor}
                    nodeId={SAMPLE_QUIZ.conceptId}
                  />
                  <span className="quiz-question__concept">{SAMPLE_QUIZ.concept} · {SAMPLE_QUIZ.course}</span>
                  <span className="quiz-question__header-gap" />
                  <Badge bg="var(--bg-soft)">{question.difficulty}</Badge>
                </div>

                {/* Keyed on the question, so each one arrives with the
                    screen's own short entrance. */}
                <div className="quiz-question__body" key={index}>
                  <div className="quiz-question__prompt">
                    <h3 className="quiz-question__stem h-serif" id="landing-quiz-stem">{question.text}</h3>
                  </div>
                  <div
                    ref={optionsRef}
                    className="quiz-question__options"
                    role="radiogroup"
                    aria-labelledby="landing-quiz-stem"
                    onKeyDown={onOptionsKey}
                  >
                    {question.options.map((text, i) => (
                      <AnswerOption
                        key={text}
                        letter={LETTERS[i]}
                        text={text}
                        state={optionState(i, selected, verdict)}
                        status={optionStatus(i, selected, verdict)}
                        disabled={revealed}
                        onSelect={() => setSelected(i)}
                        tabIndex={i === (selected ?? 0) ? 0 : -1}
                        testid={`landing-quiz-option-${LETTERS[i]}`}
                      />
                    ))}
                  </div>
                  <div className="quiz-question__feedback" aria-live="polite">
                    {verdict && (
                      <div className="card quiz-question__verdict-card">
                        <p className="quiz-question__explanation body-serif">{verdict.explanation}</p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="quiz-question__grow" />

                <div className="quiz-question__footer">
                  <span aria-hidden="true" />
                  <nav className="quiz-question__progress" aria-label="Questions">
                    <ProgressDots
                      total={QUESTIONS.length}
                      current={index}
                      answered={outcomes.filter((o) => o !== null).length}
                      outcomes={outcomes}
                      orientation="row"
                      ariaLabel={`Question ${index + 1} of ${QUESTIONS.length}`}
                    />
                  </nav>
                  <Button
                    variant="primary"
                    data-testid="landing-quiz-primary"
                    disabled={!primary.enabled}
                    onClick={primary.act}
                  >
                    {primary.label}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </FadeIn>

        <div className="order-1 lg:order-2">
          <Copy label="Quiz" lead="Questions that" accent="re-tune.">
            Every answer moves the difficulty, and your graph.
          </Copy>
        </div>
      </div>
    </section>
  );
}
