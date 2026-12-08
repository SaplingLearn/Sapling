'use client';

/**
 * The section's words, in the Stage's grammar: the statement, the exam's
 * countdown chip where the Stage's chip sat (the app's Chip, as the guide's
 * reader writes it: `countdownLabel`), one label that names what the frame
 * shows, and one sentence.
 */
import { CalendarClock } from 'lucide-react';
import { Fragment, type Ref } from 'react';
import { countdownLabel } from '@/components/studyGuide/reader/readerModel';
import { Chip } from '@/components/ui';
import { D3, LABEL, SENTENCE } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { EXAM_DAYS, LABELS, PICTURE_SUMMARY, SENTENCE_TEXT, STATEMENT } from './copy';

export const TITLE_ID = 'exam-ready-title';

export function Statement({ className }: { className?: string }) {
  return (
    <>
      <h2 id={TITLE_ID} className={cn(D3, className)}>
        {STATEMENT}
      </h2>
      <p className="sr-only">{PICTURE_SUMMARY}</p>
    </>
  );
}

/** Exam 2's countdown on the guide's day, as the Stage's chip draws it. */
export function ExamChip({ className }: { className?: string }) {
  return (
    <Chip
      variant="err"
      data-testid="exam-ready-stake"
      icon={<CalendarClock aria-hidden size={16} strokeWidth={2} className="shrink-0" />}
      className={cn('h-8 w-fit shrink-0 gap-2 pl-3 pr-3.5 text-base font-semibold tracking-normal tabular-nums', className)}
    >
      {countdownLabel('Exam 2', EXAM_DAYS)}
    </Chip>
  );
}

/** The label slot: one line in the Stage's label style, its text changing
 *  in place as the frame changes ("Your map", then "Study guide"). `part(i)` is a label's ref: the painter fades and lifts
 *  each. The first is shown until the painter runs. A progress cue, hidden
 *  from a screen reader (the picture is said once, under the statement). */
export function Label({ part, className }: { part: (i: number) => Ref<HTMLSpanElement>; className?: string }) {
  return (
    <p aria-hidden className={cn(LABEL, 'grid [&>span]:[grid-area:1/1]', className)} data-testid="exam-ready-label">
      {LABELS.map((text, i) => (
        <span key={text} ref={part(i)} className={cn('will-change-transform', i > 0 && 'opacity-0')}>
          {text}
        </span>
      ))}
    </p>
  );
}

/** The label slot as a row of steps (the wide layout's header): the two
 *  labels in order, each after a dot, a rule between them. Each label is a
 *  muted copy under the Stage's label colour (`part(i)`, which the painter
 *  fades in while the frame shows that step, with the label slot's timing);
 *  a step's dot fills once it is reached (`dot(i)`) and the rule between
 *  them fills over the morph (`link(i)`). The first step is lit until the
 *  painter runs. A progress cue, hidden from a screen reader. */
export function Steps({
  part,
  dot,
  link,
  className,
}: {
  part: (i: number) => Ref<HTMLSpanElement>;
  dot: (i: number) => Ref<HTMLSpanElement>;
  link: (i: number) => Ref<HTMLSpanElement>;
  className?: string;
}) {
  return (
    <div aria-hidden className={cn('flex items-center gap-x-4', className)} data-testid="exam-ready-label">
      {LABELS.map((text, i) => (
        <Fragment key={text}>
          {i > 0 && (
            <span className="relative h-0.5 w-[clamp(32px,_3.4vw,_52px)] shrink-0 overflow-hidden rounded-full bg-moss-100">
              <span ref={link(i - 1)} className="absolute inset-0 origin-left rounded-full bg-brand-forest will-change-transform [transform:scaleX(0)]" />
            </span>
          )}
          <span className="flex shrink-0 items-center gap-2.5">
            <span className="relative size-2.5 shrink-0 rounded-full border-[1.5px] border-moss-300">
              <span ref={dot(i)} className={cn('absolute -inset-[1.5px] rounded-full bg-brand-forest', i > 0 && 'opacity-0')} />
            </span>
            <span className={cn(LABEL, 'grid whitespace-nowrap text-moss-500 [&>span]:[grid-area:1/1]')}>
              <span>{text}</span>
              <span ref={part(i)} className={cn('text-brand-forest', i > 0 && 'opacity-0')}>
                {text}
              </span>
            </span>
          </span>
        </Fragment>
      ))}
    </div>
  );
}

export function Sentence({ className }: { className?: string }) {
  return <p className={cn(SENTENCE, 'max-w-[30ch]', className)}>{SENTENCE_TEXT}</p>;
}
