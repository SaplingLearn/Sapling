'use client';

/**
 * ThreadGuide's inside (its own chunk): the app's study-guide reader
 * (components/studyGuide/reader) cropped to the top of its header, its
 * chips ("AI generated", the goal and depth, "Exam 2 in 3 days", its
 * sources) and "How this guide spends its space", laid out as the reader
 * lays out its article (reader.module.css), on the kit's sample guide for
 * MA 242's second exam (lib/landing/guide). The takeaways under them are
 * outside the crop: the page's one numbered sequence is the chapters'.
 *
 * Kit workaround: the kit's GuideStrip always draws the takeaways, and says
 * so in its summary (kitIssues); this is its reader without them.
 */
import type { CSSProperties } from 'react';
import { GuideChips, SpacePanel } from '@/components/studyGuide/reader/GuideHeader';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import s from '@/components/studyGuide/reader/reader.module.css';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { cn } from '@/lib/cn';
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { GUIDE_READ_ON, STRIP_GUIDE } from '@/lib/landing/guide';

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
const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;

export function GuideCrop() {
  const guide = STRIP_GUIDE;
  return (
    <ReaderProvider value={READER}>
      <div className={cn(s.shell, 'px-10 py-8 max-sm:px-5 max-sm:py-6')} style={ONE_PALETTE}>
        <article className={cn(s.article, 'basis-auto pt-0')}>
          {/* The crop ends at the panel: no rule under the header. */}
          <header className={cn(s.header, 'border-b-0 pb-0')}>
            <GuideChips guide={guide} days={daysUntil(guide.due_date, GUIDE_READ_ON)} />
            <SpacePanel guide={guide} />
          </header>
        </article>
      </div>
    </ReaderProvider>
  );
}
