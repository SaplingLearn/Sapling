'use client';

/**
 * Exam 2's guide: the study guides home on the stage's Saturday (studyGuide/
 * home GuideCard, on the home's own grid): first the stage's Exam 2 guide,
 * written that day after the quiz, so its "Most room" row has Eigenvalues
 * where the stage's Grow left it (the thread store); then the two guides
 * written before it. On a phone, the newest alone. A picture: nothing opens.
 */
import { GuideCard } from '@/components/studyGuide/home/GuideCard';
import { stageGuide } from '@/lib/landing/bodies/stage/guide';
import { EARLIER_GUIDES } from '@/lib/landing/slots/start-a/shelf';
import { MA242, STOP_DAY } from '@/lib/landing/slots/start-a/term';
import { COURSE_COLORS } from '@/lib/landing/slots/start-a/views';
import { useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';

const colorOf = (courseId: string) => COURSE_COLORS.get(courseId) ?? 'var(--text-muted)';

export function GuidesStop({ compact }: { compact: boolean }) {
  const store = useThreadMastery();
  const guides = compact ? [stageGuide(store)] : [stageGuide(store), ...EARLIER_GUIDES];
  return (
    <div className={cn('flex h-full flex-col', compact ? 'p-4 sm:p-6' : 'justify-center-safe px-[clamp(24px,_3vw,_48px)] py-8')}>
      <ul className={cn('m-0 grid list-none gap-6 p-0', !compact && 'grid-cols-3')}>
        {guides.map((g) => (
          <GuideCard key={g.id} guide={g} now={STOP_DAY.guide} color={colorOf(g.course_id ?? MA242)} />
        ))}
      </ul>
    </div>
  );
}
