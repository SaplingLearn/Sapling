'use client';

/**
 * The tour's study guide (its own chunk): the app's reader as its screen
 * lays it out (components/studyGuide/reader: the bar with Read / Skim, the
 * article's header with its chips and "How this guide spends its space",
 * the takeaways and the first section, and the rail with the progress ring,
 * the outline and the ask box), on the stage's guide: Saturday's, written
 * after the quiz, so Eigenvalues stands where Grow left it (lib/landing/
 * bodies/stage/guide), three days before Exam 2.
 *
 * The reader's screen wires its generation, its block rewrites and the
 * tutor hand-off to the server; a guide already written needs none of them,
 * so the pieces are handed a still reader (read mode, nothing being
 * written), as the stage's own strip does. The frame is a picture
 * (illustrative): a guide's controls need a signed-in student.
 */
import { useMemo, type CSSProperties } from 'react';
import { GuideHeader } from '@/components/studyGuide/reader/GuideHeader';
import { Rail } from '@/components/studyGuide/reader/rail/Rail';
import s from '@/components/studyGuide/reader/reader.module.css';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import { daysUntil, sectionPhases } from '@/components/studyGuide/reader/readerModel';
import { ReaderTopBar } from '@/components/studyGuide/reader/ReaderTopBar';
import { SectionView } from '@/components/studyGuide/reader/SectionView';
import { Takeaways } from '@/components/studyGuide/reader/Takeaways';
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { STAGE_GUIDE_READ_ON, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { useThreadMastery } from '@/lib/landing/thread';

const still = () => {};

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

/** The reader's tier fills pointed at the graph's colours: one palette on
 *  the page. */
const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;

export function Pane() {
  const store = useThreadMastery();
  const guide = useMemo(() => stageGuide(store), [store]);
  const value = useMemo(() => reader(guide), [guide]);
  const phases = useMemo(() => sectionPhases(guide.content.sections, false, []), [guide]);
  const days = daysUntil(guide.due_date, STAGE_GUIDE_READ_ON);
  const [first] = guide.content.sections;
  return (
    <ReaderProvider value={value}>
      {/* On a phone the bar wraps into rows of controls: the crop starts
          under it, at the guide's title. */}
      <div className="h-full overflow-hidden bg-bg max-sm:[&>header]:hidden" style={ONE_PALETTE}>
        <ReaderTopBar mode="read" onMode={still} />
        <div className={s.shell}>
          <div className={s.layout}>
            <article className={s.article}>
              <GuideHeader guide={guide} days={days} onSave={still} onRegenerate={still} />
              <Takeaways takeaways={guide.content.takeaways} generating={false} />
              {first && <SectionView section={first} index={0} phase={phases[first.id]} read={false} onToggleRead={still} onRetry={still} />}
            </article>
            <Rail phases={phases} days={days} updated={false} onToggleRead={still} onUpdate={still} />
          </div>
        </div>
      </div>
    </ReaderProvider>
  );
}
