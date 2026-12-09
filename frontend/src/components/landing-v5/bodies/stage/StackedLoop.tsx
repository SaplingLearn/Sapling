'use client';

/**
 * The loop stage, stacked (phones, windows under 1024 x 680, and reduced
 * motion): not a shorter animation but Thread's chapter build, on the
 * stage's own ground. The same five steps down the page, each a chapter in
 * the rail's own type (StageChapter: number, name, line) with its own
 * frame, nothing pinned.
 *
 *   phone                          wide (4.5fr | 7.5fr)
 *   Fix a weak topic (D2)          Fix a weak topic         (D2)
 *   (1) Map                        (1) Map        ┌──────────────────────┐
 *   See which topics …             See which …    │ the semester, easing │
 *                                  (sticky)       │ onto MA 242          │
 *   ┌──────── full bleed ───────┐                 └──────────────────────┘
 *   │ MA 242, framed to width   │                 A sample semester. …
 *   └───────────────────────────┘  (2) Ask …      [ the tutor ]
 *   A sample semester. …           (3) Check …    [ the quiz ]
 *   (2) Ask … (3) Check …          (3) Check …    [ the quiz ]
 *   (4) Grow  Your map updates …   (4) Grow …     [ Eigenvalues, close ]
 *
 * Map is Monday's map; Grow is Eigenvalues and its neighbours, close on the
 * change, so the two graphs are never the same picture; the graph's foot
 * says the result, the recording's until the visitor submits a quiz. Under reduced motion every frame is in its end state,
 * and the words and their order are the same as with motion: the act's
 * title card on the page's paper, then, on the stage's moss ground (the
 * ground's change is the seam between the two display lines), the
 * section's statement.
 *
 * The quiz's state is the page's (Body), shared with the pinned stage, so
 * a window crossing the pin's threshold keeps the visitor's answers.
 */
import { useRef } from 'react';
import type { GrowAction } from '@/lib/landing/bodies/stage/story';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { cn } from '@/lib/cn';
import { D2, ENTER, Entrance, LABEL, SENTENCE, WRAP, fitOneLine } from '../../kit';
import { GROUND, OVER_ACT, PULL_UP } from './pinnedParts';
import { StageChapter } from './StageChapter';
import { AskFrame, BranchFrame, CheckFrame, GrowFrame, MapFrame, goToChapter } from './stackedFrames';
import { LOOP_LABEL, LOOP_LINE, LOOP_STATEMENT, LOOP_STEPS, lineFor } from './steps';
import { useHandOff } from './useHandOff';
import type { StageCheck } from './useStageQuiz';

const id = (key: string) => `loop-${key}`;
const [map, ask, checkStep, grow, branch] = LOOP_STEPS;

/** `className`: Body hides the stacked page on a window about to pin.
 *  `check`: the page's quiz and its recording (Body). */
export function StackedLoop({ check, className }: { check: StageCheck; className?: string }) {
  const sectionRef = useRef<HTMLElement>(null);
  useHandOff(sectionRef);
  const reduced = usePrefersReducedMotion();
  // Grow's next steps: the quiz (another go starts it over), or the tutor.
  const onGrowAction = (action: GrowAction) => {
    if (action === 'try-again') check.quiz.restart();
    if (action === 'your-turn') check.take();
    goToChapter(id(action === 'ask-tutor' ? 'ask' : 'check'), !reduced);
  };
  return (
    <section
      ref={sectionRef}
      id="loop"
      aria-labelledby="loop-title"
      data-testid="landing-stage"
      data-layout="stacked"
      className={cn(OVER_ACT, 'pb-[clamp(56px,_9vh,_112px)] pt-[clamp(72px,_12vh,_144px)] motion-reduce:pt-[clamp(56px,_8vh,_96px)]', PULL_UP, className)}
    >
      <div aria-hidden className={GROUND} />
      <div className={cn(WRAP, 'relative')}>
        <Entrance className="flex flex-col gap-3">
          <p className={cn(LABEL, ENTER.label)}>{LOOP_LABEL}</p>
          <h2 id="loop-title" ref={fitOneLine} className={cn(D2, ENTER.statement)}>
            {LOOP_STATEMENT}
          </h2>
          <p className={cn(SENTENCE, ENTER.sentence)}>{LOOP_LINE}</p>
        </Entrance>
        <ol className="m-0 mt-[clamp(40px,_7vh,_80px)] flex list-none flex-col gap-[clamp(72px,_12vh,_128px)] p-0 motion-reduce:mt-7">
          <StageChapter id={id('map')} n={1} name={map.name} line={lineFor('map')}>
            <MapFrame />
          </StageChapter>
          <StageChapter id={id('ask')} n={2} name={ask.name} line={lineFor('ask')}>
            <AskFrame />
          </StageChapter>
          <StageChapter id={id('check')} n={3} name={checkStep.name} line={lineFor('check')}>
            <CheckFrame check={check} growId={id('grow')} />
          </StageChapter>
          <StageChapter id={id('grow')} n={4} name={grow.name} line={lineFor('grow')} testid="landing-stage-grow-chapter">
            <GrowFrame onAction={onGrowAction} />
          </StageChapter>
          <StageChapter id={id('branch')} n={5} name={branch.name} line={lineFor('branch')} testid="landing-stage-branch-chapter">
            <BranchFrame />
          </StageChapter>
        </ol>
      </div>
    </section>
  );
}
