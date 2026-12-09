'use client';

/**
 * The rest of the guide's first screen, round the bar once it has landed
 * (owner, 2026-12-08: the frame stood empty above and under the bar): the
 * guide's title and its countdown over the bar, its three takeaways under
 * the caption, as the app's reader opens a guide (components/studyGuide/
 * reader GuideHeader and Takeaways). No new words: the sample guide's own
 * title and takeaways, and the reader's own labels. The takeaways are the
 * reader's list in its look, not its component: that one is a labelled
 * region, a landmark the landing has no use for.
 *
 * Pinned, the painter fades each in after the bar (scene.ts BEAT.pageTop,
 * pageFoot) and drops either for good when the frame has no room for it
 * (painter `fits`). Still, both stand round the panel.
 *
 * Wide, the takeaways are a row of three under the bar (the bar's own
 * width); a phone and the still split keep the reader's list.
 */
import type { Ref } from 'react';
import { Chip } from '@/components/ui';
import { countdownLabel, daysUntil, sourcesLabel } from '@/components/studyGuide/reader/readerModel';
import { STAGE_GUIDE_READ_ON } from '@/lib/landing/bodies/stage/guide';
import type { GuideDetail } from '@/lib/studyGuide/types';
import { cn } from '@/lib/cn';

/** The title: the reader's serif, a step down from its page size. */
const TITLE = 'h-serif m-0 text-balance text-text text-[length:clamp(22px,_2.1vw,_30px)] leading-[1.12]';

/** The reader's label over three takeaways (reader/Takeaways). */
const TAKEAWAYS_LABEL = 'If you only remember three things';

/** The takeaways' list: a row of three (`row`), a row from 1024 px
 *  (`'lg'`), or the reader's list. */
const LIST = {
  row: 'grid grid-cols-3 gap-x-[clamp(24px,_3vw,_48px)]',
  lg: 'flex flex-col gap-3 lg:grid lg:grid-cols-3 lg:gap-x-[clamp(24px,_3vw,_48px)]',
  list: 'flex flex-col gap-3',
} as const;

interface PartProps {
  guide: GuideDetail;
  /** Pinned: hidden from a screen reader (the picture is said once, under
   *  the statement). */
  unseen?: boolean;
  partRef?: Ref<HTMLDivElement>;
  className?: string;
}

/** The title and the countdown chip, with the guide's sources and time. */
export function GuideTop({ guide, unseen = false, partRef, className }: PartProps) {
  const days = daysUntil(guide.due_date, STAGE_GUIDE_READ_ON);
  return (
    <div ref={partRef} aria-hidden={unseen || undefined} className={cn('flex flex-col gap-3', className)} data-testid="exam-ready-guide-top">
      <p className={TITLE}>{guide.content.title}</p>
      {/* The reader's chip row, at 15 px and more (the panel's own zoom). */}
      <div className="flex flex-wrap items-center gap-2 font-sans [zoom:1.25]">
        {days !== null && <Chip variant="err">{countdownLabel(guide.scope_label, days)}</Chip>}
        <span className="text-md text-text-muted">{sourcesLabel(guide.content.sources.length, guide.counts.minutes)}</span>
      </div>
    </div>
  );
}

/** The three takeaways, the reader's numbers before each, quieter than the
 *  reader's: no rules between them. */
export function GuideFoot({ guide, row = false, unseen = false, partRef, className }: PartProps & { row?: boolean | 'lg' }) {
  const list = row === true ? LIST.row : row === 'lg' ? LIST.lg : LIST.list;
  return (
    <div ref={partRef} aria-hidden={unseen || undefined} className={cn('flex flex-col gap-2.5 font-sans', className)} data-testid="exam-ready-guide-foot">
      <p className="label-micro m-0">{TAKEAWAYS_LABEL}</p>
      <ol className={cn('m-0 list-none p-0', list)}>
        {guide.content.takeaways.map((takeaway, i) => (
          <li key={takeaway} className="flex items-baseline gap-3 text-[length:clamp(15px,_1.15vw,_17px)] leading-[1.4] text-text-dim">
            <span className="w-5 flex-none font-display text-[22px] leading-none text-sap-500">{i + 1}</span>
            <span>{takeaway}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
