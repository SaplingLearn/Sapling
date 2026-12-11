'use client';

/**
 * The semester and Fix a weak topic on a phone, as one section: the five
 * steps as cards you swipe sideways, the first of them the semester's map
 * (a button per class),
 * under a progress bar (SwipeProgress) that says which step is showing and
 * jumps to any other. It never pins or takes over the page's scroll: up and
 * down scroll the page, sideways moves the cards (useSwipeDeck).
 */
import { useState, type ReactNode } from 'react';
import { STEP_LINES } from '@/lib/landing/bodies/stage/story';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { LOOP_STEPS, type StepKey } from '../steps';
import { PHONE_CARD, PHONE_SECTION, PhoneHead } from './phoneParts';
import { AskCard, BranchCard, CheckCard, GrowCard, MapCard, afterAnswer } from './StepCards';
import { SwipeProgress } from './SwipeProgress';
import { SWIPE_CARD, SWIPE_ROW, useSwipeDeck } from './useSwipeDeck';

export const PHONE_STEPS_LABEL = 'How it works';
export const PHONE_STEPS_TITLE = 'One map for every class';
export const PHONE_STEPS_LINE = 'Sapling colors every concept by how well you know it. Swipe to fix a weak one.';

const NAMES = LOOP_STEPS.map((s) => s.name);

export function PhoneSteps({ id = 'steps', className }: { id?: string; className?: string }) {
  const { rowRef, active, goTo } = useSwipeDeck(LOOP_STEPS.length);
  // The concept's score: the start until the visitor answers the question.
  const [mastery, setMastery] = useState(THREAD_START_MASTERY);
  const grow = LOOP_STEPS.findIndex((s) => s.key === 'grow');
  const body: Record<StepKey, ReactNode> = {
    map: <MapCard />,
    ask: <AskCard />,
    check: <CheckCard onChecked={(right) => setMastery(afterAnswer(right))} onSeeMap={() => goTo(grow)} />,
    grow: <GrowCard mastery={mastery} />,
    branch: <BranchCard mastery={mastery} />,
  };
  return (
    <section id={id} aria-labelledby={`${id}-title`} data-testid="landing-phone-steps" className={cn(PHONE_SECTION, className)}>
      <PhoneHead id={`${id}-title`} label={PHONE_STEPS_LABEL} title={PHONE_STEPS_TITLE} line={PHONE_STEPS_LINE} />
      <div className="mt-5">
        <SwipeProgress names={NAMES} active={active} onPick={goTo} controls={`${id}-cards`} />
      </div>
      <div
        ref={rowRef}
        id={`${id}-cards`}
        role="region"
        aria-roledescription="carousel"
        aria-label="The five steps"
        className={cn(SWIPE_ROW, 'mt-2 items-stretch')}
      >
        {LOOP_STEPS.map((step, i) => (
          <article
            key={step.key}
            role="group"
            aria-roledescription="slide"
            aria-label={`Step ${i + 1} of ${LOOP_STEPS.length}: ${step.name}`}
            data-step={step.key}
            className={cn(SWIPE_CARD, PHONE_CARD, 'gap-4 p-4')}
          >
            <h3 className="m-0 font-display text-2xl font-semibold leading-[1.25] text-moss-900">{STEP_LINES[step.key]}</h3>
            {body[step.key]}
          </article>
        ))}
      </div>
    </section>
  );
}
