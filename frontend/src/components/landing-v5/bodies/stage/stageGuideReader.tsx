'use client';

/**
 * The stage's study guide strip, inside (its own chunk): the app's own
 * reader pieces (components/studyGuide/reader: the chips, "How this guide
 * spends its space", the takeaways), laid out as the reader lays out its
 * article, on the stage's guide (lib/landing/bodies/stage/guide: Saturday's,
 * written after the quiz, Eigenvalues where Grow left it). The kit's strip
 * (kit/guideStripReader) draws the same pieces on the kit's guide; this one
 * only changes the guide.
 */
import { useMemo, type CSSProperties } from 'react';
import { GuideChips, SpacePanel } from '@/components/studyGuide/reader/GuideHeader';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import s from '@/components/studyGuide/reader/reader.module.css';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { Takeaways } from '@/components/studyGuide/reader/Takeaways';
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

export function StageGuideReader() {
  const store = useThreadMastery();
  const guide = useMemo(() => stageGuide(store), [store]);
  const value = useMemo(() => reader(guide), [guide]);
  return (
    <ReaderProvider value={value}>
      <div className={cn(s.shell, 'px-10 py-8 max-sm:px-5 max-sm:py-6')} style={ONE_PALETTE}>
        {/* The reader's article is a 540 px flex basis (a page's column);
            in the strip it is as tall as what it holds. */}
        <article className={cn(s.article, 'basis-auto pt-0')}>
          <header className={s.header}>
            <GuideChips guide={guide} days={daysUntil(guide.due_date, STAGE_GUIDE_READ_ON)} />
            <SpacePanel guide={guide} />
          </header>
          <Takeaways takeaways={guide.content.takeaways} generating={false} />
        </article>
      </div>
    </ReaderProvider>
  );
}
