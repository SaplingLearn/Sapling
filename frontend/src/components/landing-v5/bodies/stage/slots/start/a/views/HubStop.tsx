'use client';

/**
 * Weekly quizzes: MA 242 in the Study hub on the Friday of week 5 (lib/
 * landing/slots/start-a/views hubView), the hub's own pieces as its page
 * lays them: the exam tabs (study/ExamTabs; Exam 2, the next ahead,
 * selected), then the readiness band over Exam 2's concepts (study/
 * ReadinessBand: the figure, this week's gain, a square per concept) over
 * the Up Next block the hub sets beside it (study/FocusCard: the head of
 * Exam 2's study queue, Eigenvalues, and what it rests on), beside Recent
 * Activity (study/RecentActivity: the latest quizzes, each with the mastery
 * it moved). A picture: nothing in it opens, so the exam tabs' "+" (add an
 * exam), the deadlines bell and Up Next's buttons are left out. On a phone,
 * no Up Next: the exams, the band, then the quizzes.
 */
import { ExamTabs } from '@/components/study/ExamTabs';
import { FocusCard } from '@/components/study/FocusCard';
import { ReadinessBand } from '@/components/study/ReadinessBand';
import { RecentActivity } from '@/components/study/RecentActivity';
import type { ToolNav } from '@/components/study/useToolNav';
import { hubView } from '@/lib/landing/slots/start-a/views';
import { MA242 } from '@/lib/landing/slots/start-a/term';
import { cn } from '@/lib/cn';

const HUB = hubView();
/** The three newest: the frame's height holds three (the hub's rail shows
 *  four). Fewer than the rail's count, so no "Show all" is offered. */
const RECENT = HUB.recent.slice(0, 3);
const still = () => {};
const nowhere = () => '';
const NAV: ToolNav = { leaving: false, leaveTo: still, toolHome: nowhere, quizHref: nowhere, cardsHref: nowhere };

export function HubStop({ compact }: { compact: boolean }) {
  return (
    <div
      className={cn(
        'flex h-full flex-col font-sans text-md leading-[1.45] text-text',
        // A picture: the controls that would look pressable are left out
        // (the exams' "+", the deadlines bell, Up Next's quiz and cards).
        '[&_button[aria-label^="Add"]]:hidden [&_button[aria-label^="Upcoming"]]:hidden [&_nav[aria-label^="Study"]]:hidden',
        compact ? 'gap-2 p-4 sm:p-6' : 'gap-3 px-[clamp(24px,_3vw,_48px)] pt-5',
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
      <div className={cn('grid items-start', compact ? 'gap-6 pt-2' : 'grid-cols-[minmax(0,_1fr)_minmax(0,_1.1fr)] gap-x-14 pt-3')}>
        {/* Its own box: the band stretches to its parent and centres itself
            there; here it starts level with Recent Activity, Up Next under it. */}
        <div className="flex flex-col gap-4">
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
          {!compact && HUB.focus && (
            <FocusCard concept={HUB.focus} upNext masteredExam={HUB.masteredExam} prereqs={HUB.prereqs} cardCount={0} quizShown nav={NAV} />
          )}
        </div>
        <RecentActivity rows={RECENT} onPickConcept={still} onShowAll={still} />
      </div>
    </div>
  );
}
