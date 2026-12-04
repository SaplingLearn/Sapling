'use client';

/**
 * The study guide crop (its own chunk): the top of the app's reader
 * (components/studyGuide/reader: the chips and "How this guide spends its
 * space", the bar that gives the weakest concept the most room) laid out as
 * the reader lays out its article, on the stage's guide
 * (lib/landing/bodies/stage/guide: Saturday's, written after the quiz, so
 * Eigenvalues stands where Grow left it). The crop ends with the space bar:
 * the guide's text below it would be cut wherever the window's width wraps
 * it.
 */
import { useMemo, type CSSProperties } from 'react';
import { GuideChips, SpacePanel } from '@/components/studyGuide/reader/GuideHeader';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import s from '@/components/studyGuide/reader/reader.module.css';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { STAGE_GUIDE_READ_ON, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';

const still = () => {};

/** Read mode, a ready guide, nothing being written. */
const reader = (guide: Reader['guide']): Reader => ({
  userId: 'sample-student',
  guide,
  mode: 'read',
  generating: false,
  rewriting: null,
  update: still,
  regenerateBlock: still,
  askTutor: async () => {},
  tutorBusy: false,
});

/** The app's tier fills pointed at the graph's colours: one palette. */
const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;

export function GuideCrop() {
  const store = useThreadMastery();
  const guide = useMemo(() => stageGuide(store), [store]);
  const value = useMemo(() => reader(guide), [guide]);
  return (
    <ReaderProvider value={value}>
      <div className={cn(s.shell, 'bg-bg p-7 max-sm:p-4')} style={ONE_PALETTE}>
        <article className={cn(s.article, 'basis-auto gap-4 pt-0')}>
          <GuideChips guide={guide} days={daysUntil(guide.due_date, STAGE_GUIDE_READ_ON)} />
          <SpacePanel guide={guide} />
        </article>
      </div>
    </ReaderProvider>
  );
}
