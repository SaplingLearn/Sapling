'use client';

/**
 * The desk's Study page (screens variant b): the top of the Study hub as the
 * app draws it (components/study: HubHeader, the title, the course picker
 * and the three tools; ExamTabs, MA 242's exams with Exam 2 selected and the
 * deadlines bell; ReadinessBand, "Ready for Exam 2") on the sample
 * semester's fixtures (lib/landing/slots/screens-b/readiness). Eigenvalues
 * sits where the stage's Grow left it (`store`), so the figure follows the
 * visitor's own quiz above. Every handler is a no-op: the window is a
 * picture.
 */
import { ExamTabs } from '@/components/study/ExamTabs';
import { HubHeader } from '@/components/study/HubHeader';
import { ReadinessBand } from '@/components/study/ReadinessBand';
import { dueThisWeek } from '@/components/study/hubModel';
import { cn } from '@/lib/cn';
import { DESK_COURSES, DESK_NOW } from '@/lib/landing/slots/screens-b/calendar';
import { DESK_EXAMS, DESK_UPCOMING, deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';
import { useIsMobile } from '@/lib/useIsMobile';

const still = () => {};
const none = () => 0;
const TODAY = new Date(DESK_NOW.getFullYear(), DESK_NOW.getMonth(), DESK_NOW.getDate());
const SOON = dueThisWeek(DESK_UPCOMING, TODAY);

export function StudyCrop({ store }: { store: number }) {
  const isMobile = useIsMobile();
  const band = deskReadiness(store);
  return (
    // On a phone, the hub's own container (StudyHub.module.css `.shell`), so
    // its header wraps as the page's does there; the desk shows the wide
    // page's single header row.
    <div className={cn('flex flex-col bg-bg font-sans text-md text-text', isMobile ? '@container/studyhub w-full px-4 pt-1' : 'w-[760px] px-8 pt-5')}>
      <HubHeader courses={DESK_COURSES} courseId={THREAD_COURSE_ID} onPickCourse={still} upcomingIn={none} isMobile={isMobile} quizShown onTool={still} />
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
