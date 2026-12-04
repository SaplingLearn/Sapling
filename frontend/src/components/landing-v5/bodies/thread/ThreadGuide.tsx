'use client';

/**
 * The coda's one product crop (ThreadAlso): the app's study-guide reader on
 * the kit's sample guide for MA 242's Exam 2, cropped to its chips and "How
 * this guide spends its space" (guideCrop, its own chunk, fetched when the
 * frame first comes within a screen). Illustrative: a guide's controls need
 * a signed-in student, so the frame is one picture with a sentence for a
 * screen reader that says only what the crop shows, and nothing in it can
 * be pressed. A written guide keeps the mastery it was written with, so it
 * does not follow the quiz.
 */
import dynamic from 'next/dynamic';
import { cn } from '@/lib/cn';
import { ProductFrame } from '../../kit';
import { FRAME_EDGE, FULL_BLEED } from './copy';

const GuideCrop = dynamic(() => import('./guideCrop').then((m) => m.GuideCrop), {
  ssr: false,
  loading: () => null,
});

/** The crop's height, measured from 320 to 1920 wide (thread/v2-fix-3-
 *  probe/guide.mjs): its chips and space list rewrap in steps as the frame
 *  narrows, so the floor steps at the widths where they do, never under the
 *  content (the frame does not grow when the reader's chunk arrives) and
 *  never more than a step over it. All in px, so the steps sort in order. */
const GUIDE_RESERVE = cn(
  'min-h-[373px] min-[365px]:min-h-[354px] min-[440px]:min-h-[348px] min-[460px]:min-h-[329px] min-[480px]:min-h-[303px]',
  'min-[545px]:min-h-[278px] min-[580px]:min-h-[248px] min-[640px]:min-h-[294px] min-[675px]:min-h-[264px] min-[768px]:min-h-[239px]',
  'min-[1024px]:min-h-[345px] min-[1040px]:min-h-[319px] min-[1165px]:min-h-[294px] min-[1230px]:min-h-[264px] min-[1396px]:min-h-[294px]',
);

/** The crop: the screen's width on a phone; its own lit edge wide. */
export function ThreadGuide({ className }: { className?: string }) {
  return (
    <ProductFrame
      name="Study guide"
      summary="A study guide for MA 242’s Exam 2, three days away: its space bar gives Eigenvalues, the weakest concept, the most room."
      role="illustrative"
      touch="scroll-through"
      size="grow"
      reserve={GUIDE_RESERVE}
      className={cn(FRAME_EDGE, FULL_BLEED, className)}
      testid="landing-guide-strip"
    >
      {() => <GuideCrop />}
    </ProductFrame>
  );
}

