'use client';

/**
 * Saturday: a study guide, in the app's own reader (./GuideArticle, its own
 * chunk), cropped, not shrunk: the article runs at the reader's own type
 * size, the window opens at its chips and ends under the hairline that
 * closes its takeaways. The window's height is the article's measure of
 * those two ends, written to --guide-window; before the article is in, the
 * box reserves about what it measures at each width.
 *
 * Illustrative: a guide's controls (save, regenerate, mark as read, ask the
 * tutor) need a signed-in student, so the frame is one picture with a
 * sentence for a screen reader, and nothing inside it can be pressed. The
 * header's "…" menu and the section's "Mark as read", which would look
 * pressable in a picture, are hidden.
 * Nothing is fetched, written or sent.
 */
import dynamic from 'next/dynamic';
import { useCallback, useState, type CSSProperties } from 'react';
import { ProductFrame } from '../../kit';

const GuideArticle = dynamic(() => import('./GuideArticle').then((m) => m.GuideArticle), {
  ssr: false,
  loading: () => null,
});

/** The window's inside, measured, plus the frame's two hairline borders.
 *  Before the measure, about what it gives (dev server, 390 to 1920 px). */
const RESERVE =
  'h-[calc(var(--guide-window,_530px)_+_2px)] max-sm:h-[calc(var(--guide-window,_780px)_+_2px)] lg:h-[calc(var(--guide-window,_570px)_+_2px)]';

export function GuideFrame({ className }: { className?: string }) {
  const [height, setHeight] = useState<number | null>(null);
  const onWindow = useCallback((h: number) => setHeight((was) => (was === h ? was : h)), []);
  const measured = height === null ? undefined : ({ '--guide-window': `${height}px` } as CSSProperties);
  return (
    <div style={measured}>
      <ProductFrame
        name="Study guide"
        summary="A study guide for MA 242’s Exam 2, three days away: its space bar gives Eigenvalues, the weakest concept, the most room, and it opens with three takeaways."
        role="illustrative"
        touch="scroll-through"
        reserve={RESERVE}
        className={className}
        innerClassName="[&_[data-testid=guide-menu]]:hidden [&_[data-testid^=guide-section-read-]]:hidden"
        testid="landing-week-guide"
      >
        {() => <GuideArticle onWindow={onWindow} />}
      </ProductFrame>
    </div>
  );
}
