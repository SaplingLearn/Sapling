'use client';

/**
 * The study guide crop (its own chunk): the top of the app's reader
 * (components/studyGuide/reader: the chips and "How this guide spends its
 * space", the bar that gives the weakest concepts the most room) laid out as
 * the reader lays out its article, on STAT 101's Quiz 4 guide
 * (lib/landing/slots/more-c/guide: its bar worked out from the concepts'
 * tiers the way the planner works it out). The crop ends with the space bar:
 * the guide's text below it would be cut wherever the window's width wraps
 * it.
 */
import { GuideChips, SpacePanel } from '@/components/studyGuide/reader/GuideHeader';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import s from '@/components/studyGuide/reader/reader.module.css';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { CROP_GUIDE, GUIDE_READ_ON } from '@/lib/landing/slots/more-c/guide';
import { cn } from '@/lib/cn';
import { ONE_PALETTE } from './palette';

const still = () => {};

/** Read mode, a ready guide, nothing being written. */
const READER: Reader = {
  userId: 'sample-student',
  guide: CROP_GUIDE,
  mode: 'read',
  generating: false,
  rewriting: null,
  update: still,
  regenerateBlock: still,
  askTutor: async () => {},
  tutorBusy: false,
};

const DAYS = daysUntil(CROP_GUIDE.due_date, GUIDE_READ_ON);

export function GuideCrop() {
  return (
    <ReaderProvider value={READER}>
      <div className={cn(s.shell, 'bg-bg p-7 max-sm:p-4')} style={ONE_PALETTE}>
        <article className={cn(s.article, 'basis-auto gap-4 pt-0')}>
          <GuideChips guide={CROP_GUIDE} days={DAYS} />
          <SpacePanel guide={CROP_GUIDE} />
        </article>
      </div>
    </ReaderProvider>
  );
}
