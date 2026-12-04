'use client';

/**
 * Saturday's guide, in the app's own reader (a chunk of its own, fetched
 * when the frame first comes within a screen: ./GuideFrame). The reader's
 * real pieces (studyGuide/reader: GuideHeader with its chips and "how this
 * guide spends its space" bar, Takeaways, SectionView) laid out as the
 * reader lays out its article, on a sample guide for MA 242's Exam 2
 * (lib/landing/bodies/week/guide).
 *
 * A window onto the article, measured at both ends, since every line wraps
 * with the width: the article is lifted past its title and deck so the
 * window opens at the chips ("Exam 2 in 3 days"), and the window ends just
 * under the hairline that closes the takeaways, where the first section
 * begins, so the frame's edge never cuts a line of text. The product's own
 * heading stays above the window, where it cannot outshout the day's
 * statement. Only what the window can show, and the section that hairline
 * belongs to, is rendered.
 *
 * Its four tiers are drawn in the graph's palette (MASTERY_PALETTE), the
 * way the page already points the app's --state-mastery at its own green
 * for app pieces it shows: one mastery palette on the page. The guide is
 * written after Thursday's quiz, so Eigenvalues stands in the tier that
 * quiz left it in (lib/landing/bodies/week/outcome).
 */
import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { GuideHeader } from '@/components/studyGuide/reader/GuideHeader';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import s from '@/components/studyGuide/reader/reader.module.css';
import { daysUntil } from '@/components/studyGuide/reader/readerModel';
import { SectionView } from '@/components/studyGuide/reader/SectionView';
import { Takeaways } from '@/components/studyGuide/reader/Takeaways';
import { MASTERY_PALETTE, tierFor } from '@/lib/graph/nodeStyle';
import { guideFor } from '@/lib/landing/bodies/week/guide';
import { thursdayMastery } from '@/lib/landing/bodies/week/outcome';
import { SATURDAY } from '@/lib/landing/bodies/week/week';
import { useThreadMastery } from '@/lib/landing/thread';

const still = () => {};

/** The reader, as the guide screen hands it to every piece: read mode, a
 *  ready guide, nothing being written. */
const readerOf = (guide: Reader['guide']): Reader => ({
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

/** The app's tier fills (studyModel TC), pointed at the graph's colours. */
const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;

/** Room above the chips once the title and deck are lifted out of view. */
const AIR = 28;
/** Room under the hairline that closes the takeaways: less than the
 *  section's own 26 px above its heading, so no letter reaches the edge. */
const TAIL = 20;

/** Lifts the shell so its chips row sits AIR below the window's top, and
 *  reports the window's height: down to TAIL under the first section's
 *  hairline. What the lift takes above the window (the title row, the
 *  deck) is also made invisible, so no last line of the deck shows through
 *  the air. */
function useWindowOnGuide(onWindow?: (height: number) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const shell = ref.current;
    if (!shell) return;
    const place = () => {
      const chips = shell.getElementsByClassName(s.chips)[0];
      if (!chips || shell.offsetParent === null) return;
      for (let above = chips.previousElementSibling; above; above = above.previousElementSibling) {
        if (above instanceof HTMLElement) above.style.visibility = 'hidden';
      }
      const chipsTop = chips.getBoundingClientRect().top;
      const top = chipsTop - shell.getBoundingClientRect().top;
      shell.style.marginTop = `${Math.min(0, AIR - top)}px`;
      // From offsets inside the shell only, so the lift's own timing never
      // enters the measure: the chips stand at AIR (or higher, unlifted).
      const section = shell.getElementsByClassName(s.section)[0];
      if (section) onWindow?.(Math.ceil(Math.min(top, AIR) + section.getBoundingClientRect().top - chipsTop + 1 + TAIL));
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(place);
    ro.observe(shell);
    return () => ro.disconnect();
  }, [onWindow]);
  return ref;
}

/** The guide, in a window `onWindow` is told the height of (in px, the
 *  frame's inside). */
export function GuideArticle({ onWindow }: { onWindow?: (height: number) => void }) {
  const guide = guideFor(tierFor(thursdayMastery(useThreadMastery())));
  const reader = useMemo(() => readerOf(guide), [guide]);
  const ref = useWindowOnGuide(onWindow);
  const first = guide.content.sections[0];
  return (
    <ReaderProvider value={reader}>
      <div ref={ref} className={s.shell} style={ONE_PALETTE}>
        <article className={s.article}>
          <GuideHeader guide={guide} days={daysUntil(guide.due_date, SATURDAY)} onSave={still} onRegenerate={still} />
          <Takeaways takeaways={guide.content.takeaways} generating={false} />
          <SectionView section={first} index={0} phase="written" read={false} onToggleRead={still} onRetry={still} />
        </article>
      </div>
    </ReaderProvider>
  );
}
