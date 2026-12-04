'use client';

/**
 * The stage's two small sayings:
 *
 *   - StakeChip: Exam 2's countdown on the step's day ("Exam 2 in 8 days" on
 *     Monday's map, "in 3 days" by Saturday), as the study guide's reader
 *     writes it (components/studyGuide/reader: the app's countdown chip,
 *     `countdownLabel`), so the countdown at Check and the one in the guide
 *     strip under the stage are one thing, at landing scale here: the
 *     sample student's week, one concrete stake. It sits with the week's
 *     story: under the rail's heading, or a chapter's line.
 *   - ScopeLine, under the frame: a sample semester, and that a visitor's
 *     own is built from their own files (the graph is built from the
 *     documents a student uploads).
 */
import { CalendarClock } from 'lucide-react';
import { countdownLabel } from '@/components/studyGuide/reader/readerModel';
import { Chip } from '@/components/ui';
import { SCOPE_LINE } from '@/lib/landing/bodies/stage/story';
import { cn } from '@/lib/cn';

/** `reveal`: its place in the hand-off's reveal of the rail (useHandOff). */
export function StakeChip({ days, className, reveal }: { days: number; className?: string; reveal?: number }) {
  return (
    <Chip
      variant="err"
      data-reveal={reveal}
      data-testid="landing-stage-stake"
      icon={<CalendarClock aria-hidden size={16} strokeWidth={2} className="shrink-0" />}
      className={cn('h-8 shrink-0 gap-2 pl-3 pr-3.5 text-base font-semibold tracking-normal tabular-nums', className)}
    >
      {countdownLabel('Exam 2', days)}
    </Chip>
  );
}

export function ScopeLine({ className }: { className?: string }) {
  return (
    <p data-testid="landing-stage-scope" className={cn('m-0 text-base leading-[1.45] text-moss-700', className)}>
      {SCOPE_LINE}
    </p>
  );
}
