'use client';

/**
 * The desk's Study page (screens variant b): the Study hub under its header,
 * as the app draws it at the sheet's width in the hub's own container
 * (components/study: ExamTabs, MA 242's exams with Exam 2 selected;
 * ReadinessBand, "Ready for Exam 2" over a square per concept) on the
 * sample semester's fixtures (lib/landing/slots/screens-b/readiness).
 * Eigenvalues sits where the stage's Grow left it (`store`), so the figure
 * follows the visitor's own quiz above. The header (its title repeats the
 * strip's; its course picker and tools cannot be used in a picture) and the
 * controls listed at NO_ADD are not drawn. Every handler is a no-op.
 */
import { ExamTabs } from '@/components/study/ExamTabs';
import { ReadinessBand } from '@/components/study/ReadinessBand';
import { dueThisWeek } from '@/components/study/hubModel';
import { cn } from '@/lib/cn';
import { DESK_NOW } from '@/lib/landing/slots/screens-b/calendar';
import { DESK_EXAMS, DESK_UPCOMING, deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';

const still = () => {};
const TODAY = new Date(DESK_NOW.getFullYear(), DESK_NOW.getMonth(), DESK_NOW.getDate());
const SOON = dueThisWeek(DESK_UPCOMING, TODAY);

/** The exam row's "+" and deadlines bell, and the legend's filter chips
 *  (they act on the hub's roadmap, which the sheet does not reach), are not
 *  drawn. */
const NO_ADD =
  '[&_button[aria-label="Add_exam_or_deadline"]]:hidden [&_button[aria-label^="Upcoming_deadlines"]]:hidden [&_button[title="Highlight_these_on_the_roadmap"]]:hidden';

export function StudyCrop({ store }: { store: number }) {
  const band = deskReadiness(store);
  return (
    <div className={cn('@container/studyhub flex w-full flex-col bg-bg px-5 pt-4 font-sans text-md text-text max-sm:px-4 max-sm:pt-3', NO_ADD)}>
      <ExamTabs
        courseId={THREAD_COURSE_ID}
        courseLabel="MA 242"
        exams={DESK_EXAMS}
        exam={DESK_EXAMS[0]}
        upcoming={DESK_UPCOMING}
        soon={SOON}
        today={TODAY}
        bellOpen={false}
        onBell={still}
        onSelectExam={still}
        onPickDeadline={still}
        onAdd={still}
        onManage={still}
      />
      <div className="py-5">
        <ReadinessBand {...band} note={null} selectedId={null} level={null} onSelect={still} onLevel={still} />
      </div>
    </div>
  );
}
