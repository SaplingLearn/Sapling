'use client';

/**
 * GuideStrip's inside (its own chunk): the reader's own pieces, laid out as
 * the reader lays out its article (reader.module.css), from the chips to the
 * end of the takeaways.
 */
import type { CSSProperties } from 'react';
import { GuideChips, SpacePanel } from '@/components/studyGuide/reader/GuideHeader';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import s from '@/components/studyGuide/reader/reader.module.css';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { Takeaways } from '@/components/studyGuide/reader/Takeaways';
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { GUIDE_READ_ON, STRIP_GUIDE } from '@/lib/landing/guide';
import { cn } from '@/lib/cn';

const still = () => {};

/** The reader, as the guide screen hands it to every piece: read mode, a
 *  ready guide, nothing being written. */
const READER: Reader = {
  userId: 'sample-student',
  guide: STRIP_GUIDE,
  mode: 'read',
  generating: false,
  rewriting: null,
  update: still,
  regenerateBlock: still,
  askTutor: async () => {},
  tutorBusy: false,
};

/** The app's tier fills (studyModel), pointed at the graph's colours: one
 *  mastery palette on the page. */
export const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;

export function GuideReaderStrip() {
  const guide = STRIP_GUIDE;
  return (
    <ReaderProvider value={READER}>
      <div className={cn(s.shell, 'px-10 py-8 max-sm:px-5 max-sm:py-6')} style={ONE_PALETTE}>
        <article className={cn(s.article, 'pt-0')}>
          <header className={s.header}>
            <GuideChips guide={guide} days={daysUntil(guide.due_date, GUIDE_READ_ON)} />
            <SpacePanel guide={guide} />
          </header>
          <Takeaways takeaways={guide.content.takeaways} generating={false} />
        </article>
      </div>
    </ReaderProvider>
  );
}
