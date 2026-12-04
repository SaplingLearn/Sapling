'use client';

/**
 * The study guide pane (its own chunk): the top of the app's reader, as the
 * reader lays out its article (studyGuide/reader: the header with the
 * guide's title, its menu, the deck, the chips and "How this guide spends
 * its space", then the takeaways), on the stage's guide (lib/landing/
 * bodies/stage/guide: Saturday's, written after the quiz, Eigenvalues where
 * Grow left it). The stage's own strip (bodies/stage/stageGuideReader) draws
 * the same guide from the chips down; the pane has the room for its title.
 *
 * The pane leaves out the guide's deck (a guide may have none; the reader
 * then goes from the title to the chips), so its three takeaways fit the
 * pane whole on a wide window, and a phone's pane stays near one screen.
 *
 * Illustrative: the menu saves or regenerates a student's own guide, so
 * nothing here is pressed (the frame is one picture).
 */
import { useMemo, type CSSProperties } from 'react';
import { GuideHeader } from '@/components/studyGuide/reader/GuideHeader';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import s from '@/components/studyGuide/reader/reader.module.css';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { Takeaways } from '@/components/studyGuide/reader/Takeaways';
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { STAGE_GUIDE_READ_ON, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';

const still = () => {};

/** The guide's "…" menu saves or regenerates a student's own guide, so in
 *  this picture it is not drawn. */
const NO_MENU = '[&_[data-testid="guide-menu"]]:hidden';
/** On the narrowest phones the guide's title, at the reader's smallest
 *  (34 px), breaks "diagonalization" mid-word; here it steps down a size. */
const NARROW_TITLE = 'max-[379px]:[&_[data-testid="guide-title"]]:text-[length:28px]';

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

/** The reader's tier fills pointed at the graph's colours, as on the stage. */
const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;

export function GuidePane({ phone = false }: { phone?: boolean }) {
  const store = useThreadMastery();
  const guide = useMemo(() => {
    const g = stageGuide(store);
    return { ...g, content: { ...g.content, deck: '' } };
  }, [store]);
  const value = useMemo(() => reader(guide), [guide]);
  return (
    <ReaderProvider value={value}>
      <div className={cn(s.shell, NO_MENU, NARROW_TITLE, phone ? 'px-5 py-6' : 'px-12 py-8')} style={ONE_PALETTE}>
        <article className={cn(s.article, 'basis-auto pt-0')}>
          <GuideHeader guide={guide} days={daysUntil(guide.due_date, STAGE_GUIDE_READ_ON)} onSave={still} onRegenerate={still} />
          <Takeaways takeaways={guide.content.takeaways} generating={false} />
        </article>
      </div>
    </ReaderProvider>
  );
}
