'use client';

/**
 * Weekly quizzes: MA 242 in the Study hub on the Friday of week 5 (lib/
 * landing/slots/start-a/views hubView), the hub's own pieces as its page
 * lays them: the exam tabs (study/ExamTabs; Exam 2, the next ahead,
 * selected), then the readiness band over Exam 2's concepts (study/
 * ReadinessBand: the figure, this week's gain, a square per concept) beside
 * Recent Activity (study/RecentActivity: the latest quizzes, each with the
 * mastery it moved). A picture: nothing in it opens.
 */
import { ExamTabs } from '@/components/study/ExamTabs';
import { ReadinessBand } from '@/components/study/ReadinessBand';
import { RecentActivity } from '@/components/study/RecentActivity';
import { hubView } from '@/lib/landing/slots/start-a/views';
import { MA242 } from '@/lib/landing/slots/start-a/term';
import { cn } from '@/lib/cn';

const HUB = hubView();
/** The three newest: the frame's height holds three (the hub's rail shows
 *  four). Fewer than the rail's count, so no "Show all" is offered. */
const RECENT = HUB.recent.slice(0, 3);
const still = () => {};

export function HubStop({ compact }: { compact: boolean }) {
  return (
    <div
      className={cn(
        'flex h-full flex-col font-sans text-md leading-[1.45] text-text',
        compact ? 'gap-2 p-4 sm:p-6' : 'justify-center-safe gap-4 px-[clamp(24px,_3vw,_48px)] py-8',
      )}
    >
      <ExamTabs
        courseId={MA242}
        courseLabel={HUB.courseLabel}
        exams={HUB.exams}
        exam={HUB.exam}
        upcoming={HUB.upcoming}
        soon={HUB.soon}
        today={HUB.today}
        bellOpen={false}
        onBell={still}
        onSelectExam={still}
        onPickDeadline={still}
        onAdd={still}
        onManage={still}
      />
      <div className={cn('grid items-start', compact ? 'gap-6 pt-2' : 'grid-cols-[minmax(0,_1fr)_minmax(0,_1.1fr)] gap-x-14 pt-4')}>
        {/* Its own box: the band stretches to its parent and centres itself
            there, so in the hub it sits level with the block beside it; here
            it starts level with Recent Activity's label. */}
        <div className={cn('flex', !compact && 'pt-6')}>
          <ReadinessBand
            label={HUB.band.label}
            note={HUB.band.note}
            concepts={HUB.band.concepts}
            ready={HUB.ready}
            selectedId={null}
            level={null}
            onSelect={still}
            onLevel={still}
          />
        </div>
        <RecentActivity rows={RECENT} onPickConcept={still} onShowAll={still} />
      </div>
    </div>
  );
}
