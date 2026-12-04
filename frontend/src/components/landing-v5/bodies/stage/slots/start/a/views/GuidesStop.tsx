'use client';

/**
 * Exam 2's guide: the study guides home on the stage's Saturday, from the
 * top as the page draws it (studyGuide/home GuidesToolbar: search, Saved,
 * New study guide), then its cards (studyGuide/home GuideCard): first the
 * stage's Exam 2 guide, written that day after the quiz, so its "Most room"
 * row has Eigenvalues where the stage's Grow left it (the thread store);
 * then the two guides written before it. On a phone, the newest alone,
 * under no toolbar. A picture: nothing opens.
 */
import { GuideCard } from '@/components/studyGuide/home/GuideCard';
import { GuidesToolbar } from '@/components/studyGuide/home/GuidesToolbar';
import { stageGuide } from '@/lib/landing/bodies/stage/guide';
import { EARLIER_GUIDES } from '@/lib/landing/slots/start-a/shelf';
import { MA242, STOP_DAY } from '@/lib/landing/slots/start-a/term';
import { COURSE_COLORS } from '@/lib/landing/slots/start-a/views';
import { useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';

const colorOf = (courseId: string) => COURSE_COLORS.get(courseId) ?? 'var(--text-muted)';
const still = () => {};

export function GuidesStop({ compact }: { compact: boolean }) {
  const store = useThreadMastery();
  const guides = compact ? [stageGuide(store)] : [stageGuide(store), ...EARLIER_GUIDES];
  return (
    <div className={cn('flex h-full flex-col @container/guideshome', compact ? 'p-4 sm:p-6' : 'gap-6 px-[clamp(24px,_3vw,_48px)] pt-7')}>
      {!compact && (
        <GuidesToolbar query="" onQuery={still} sort="recent" onSort={still} savedOnly={false} onSavedOnly={still} onNew={still} />
      )}
      <ul className={cn('m-0 grid list-none gap-6 p-0', !compact && 'grid-cols-3')}>
        {guides.map((g) => (
          <GuideCard key={g.id} guide={g} now={STOP_DAY.guide} color={colorOf(g.course_id ?? MA242)} />
        ))}
      </ul>
    </div>
  );
}
