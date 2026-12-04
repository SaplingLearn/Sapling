'use client';

/**
 * The tour's Study page: the app's own Study hub (components/study) for
 * MA 242 on the sample semester (lib/landing/slots/screens-a/study), with
 * its header and course, the exam tabs on Exam 2, "Ready for Exam 2", the
 * Up Next block on Eigenvalues and the roadmap under them. Every number on
 * it is the hub's own view (useHubView) of fixtures in the shapes the hub's
 * loaders return; nothing is fetched.
 *
 * The hub's right rail (the daily goal, quick reviews, recent activity) is
 * left out: it reads the student's own minutes and history, which a sample
 * account does not have, and in a window this narrow the hub stacks it under
 * the roadmap, out of sight anyway. Of the controls, the ones that change a
 * student's own data are not drawn (the "+" that adds an exam, a tile's
 * "…" menu); the tool buttons and the Up Next actions stay, as what the hub
 * leads to. As a picture nothing in it can be pressed, and its links go
 * nowhere (no route is prefetched from the landing page).
 */
import { useEffect } from 'react';
import { ExamTabs } from '@/components/study/ExamTabs';
import { FocusCard } from '@/components/study/FocusCard';
import { HubHeader } from '@/components/study/HubHeader';
import { cardsFor, upcomingOf, assessmentsForCourse } from '@/components/study/hubModel';
import { ReadinessBand } from '@/components/study/ReadinessBand';
import { Roadmap } from '@/components/study/Roadmap';
import s from '@/components/study/StudyHub.module.css';
import { useHubState } from '@/components/study/useHubState';
import { useHubView } from '@/components/study/useHubView';
import type { StudyRecords } from '@/components/study/useStudyData';
import type { ToolNav } from '@/components/study/useToolNav';
import { cn } from '@/lib/cn';
import { useIsMobile } from '@/lib/useIsMobile';
import { useThreadMastery } from '@/lib/landing/thread';
import { COURSES, TODAY } from '@/lib/landing/slots/more-a/semester';
import { TOUR_ASSIGNMENTS } from '@/lib/landing/slots/screens-a/calendar';
import { HUB_CARDS, HUB_COURSE, HUB_OUTLINE, hubGraph } from '@/lib/landing/slots/screens-a/study';

const still = () => {};

/** A picture's links: nowhere, so nothing is prefetched. */
const NAV: ToolNav = { leaving: false, leaveTo: still, toolHome: () => '#', quizHref: () => '#', cardsHref: () => '#' };

const RECORDS: StudyRecords = {
  assignments: TOUR_ASSIGNMENTS,
  attempts: [],
  guides: [],
  daily: null,
  reloadAssignments: async () => {},
  saveGoal: async () => false,
};

/** The "+" after the exam tabs ("Add exam or deadline") and a roadmap
 *  tile's "…" menu. */
const NO_DEAD_ENDS = '[&_[role="tablist"]+button[aria-label^="Add"]]:hidden [&_[data-tile-actions]]:hidden';

/** Under 360 px the header's three tool buttons run past the screen's edge
 *  (the hub's own phone layout is for 375 px up): there they are not drawn. */
const SMALLEST = 'max-[359px]:[&_header_nav]:hidden';

/** The landing page's link colour (.landing-dc a) outranks the Up Next
 *  block's own: its second action is white on the block, as in the app. */
const APP_LINKS = '[&_[data-testid="focus-card"]_nav>a+a]:text-accent-fg';

const upcomingIn = (id: string) => upcomingOf(assessmentsForCourse(TOUR_ASSIGNMENTS, id), TODAY).length;

/** `onReady`: told once the page has mounted (the pane fades it in then). */
export function StudyHubPage({ onReady }: { onReady: () => void }) {
  useEffect(() => onReady(), [onReady]);
  const store = useThreadMastery();
  const isMobile = useIsMobile();
  const { st } = useHubState();
  const view = useHubView({
    course: HUB_COURSE,
    graph: hubGraph(store),
    cards: HUB_CARDS,
    records: RECORDS,
    outline: HUB_OUTLINE,
    outlineReady: true,
    st,
    today: TODAY,
  });
  const cid = HUB_COURSE.course_id;
  const { focus } = view;
  return (
    <div inert aria-hidden className={cn(s.shell, 'pointer-events-none h-full overflow-hidden bg-bg', NO_DEAD_ENDS, APP_LINKS, SMALLEST)}>
      <div className={cn(s.hub, 'text-text font-sans text-md leading-[1.45]')}>
        <HubHeader courses={[...COURSES]} courseId={cid} onPickCourse={still} upcomingIn={upcomingIn} isMobile={isMobile} quizShown onTool={still} />
        <ExamTabs
          courseId={cid}
          courseLabel={view.label}
          exams={view.exams}
          exam={view.exam}
          upcoming={view.upcoming}
          soon={view.soon}
          today={TODAY}
          bellOpen={false}
          onBell={still}
          onSelectExam={still}
          onPickDeadline={still}
          onAdd={still}
          onManage={still}
        />
        <section
          aria-label="Readiness"
          className={cn(`${s.areaReady} ${s.readyGrid}`, 'relative [align-content:start] py-4 px-0 border-b border-b-border')}
        >
          <ReadinessBand
            label={view.band.label}
            note={view.band.note}
            concepts={view.band.concepts}
            ready={view.ready}
            selectedId={view.sel?.id ?? null}
            level={st.lvl}
            onSelect={still}
            onLevel={still}
          />
          {focus && (
            <FocusCard
              concept={focus}
              upNext={focus.id === view.rec?.id}
              masteredExam={view.masteredExam}
              prereqs={view.focusPrereqs}
              cardCount={cardsFor(view.cardCount, focus.name)}
              quizShown
              nav={NAV}
            />
          )}
        </section>
        <Roadmap
          columns={view.columns}
          scope={view.scope}
          cards={view.cardCount}
          tileMenu={null}
          openCols={st.openCols}
          quizShown
          nav={NAV}
          set={still}
          closeTileMenu={still}
        />
      </div>
    </div>
  );
}
