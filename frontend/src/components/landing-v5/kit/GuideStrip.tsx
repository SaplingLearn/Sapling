'use client';

/**
 * A study guide, as one cropped strip of the app's own reader (components/
 * studyGuide/reader): its chips ("AI generated", the goal and depth, "Exam 2
 * in 3 days", its sources), "How this guide spends its space" (the most room
 * for Eigenvalues, the weakest concept) and its three takeaways, on a sample
 * guide for MA 242's second exam (lib/landing/guide). The window opens at the
 * chips and closes under the takeaways; the guide's title, menu and sections
 * are outside it.
 *
 * Illustrative: a guide's controls need a signed-in student, so the frame is
 * one picture with a sentence for a screen reader, and nothing in it can be
 * pressed. Its tiers wear the graph's mastery colours, as everything on the
 * page does. A written guide keeps the mastery it was written with, so the
 * strip does not follow the quiz. The reader is its own chunk, fetched when
 * the frame first comes within a screen.
 */
import dynamic from 'next/dynamic';
import { ProductFrame } from './ProductFrame';

const GuideReaderStrip = dynamic(() => import('./guideStripReader').then((m) => m.GuideReaderStrip), {
  ssr: false,
  loading: () => null,
});

export interface GuideStripProps {
  /** The frame's reserved minimum (size grow). */
  reserve?: string;
  className?: string;
}

export function GuideStrip({ reserve = 'min-h-[600px] max-sm:min-h-[750px]', className }: GuideStripProps) {
  return (
    <ProductFrame
      name="Study guide"
      summary="A study guide for MA 242’s Exam 2, three days away: its space bar gives Eigenvalues, the weakest concept, the most room, and it opens with three takeaways."
      role="illustrative"
      touch="scroll-through"
      size="grow"
      reserve={reserve}
      className={className}
      testid="landing-guide-strip"
    >
      {() => <GuideReaderStrip />}
    </ProductFrame>
  );
}
