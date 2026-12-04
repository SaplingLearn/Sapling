'use client';

/**
 * The tour's dashboard page, wide: the app's own dashboard stage (components/
 * dashboard/DashboardStage, as the dashboard mounts it beside the side nav)
 * on the sample semester (lib/landing/slots/screens-a/dashboard): the
 * greeting, the knowledge graph with Eigenvalues ringed and where the page's
 * thread store has it, the concept count and tier key, and the Today column
 * (components/dashboard/TodayColumn, its stage variant) with the streak and
 * today's plan derived by the column itself. Nothing is fetched (no user id).
 *
 * Left out of the picture: the stage's bottom bar (search, the panels
 * switch, the zoom buttons: a mouse's controls on the graph) and the
 * column's courses card, which a window this short would cut in half and
 * whose courses the graph already shows, with its Manage button (it edits
 * a student's own courses). The header actions stay, as where the page
 * leads. A picture: nothing in it can be pressed.
 */
import { useEffect, useMemo } from 'react';
import { DashboardStage } from '@/components/dashboard/DashboardStage';
import { DashboardActions, TodayColumn } from '@/components/dashboard/TodayColumn';
import { getWeekDays, relativeTime } from '@/components/dashboard/dashboardModel';
import { useCourseFocus } from '@/components/dashboard/useCourseFocus';
import { renderHeroBlock } from '@/components/screens/Dashboard';
import { cn } from '@/lib/cn';
import { SAMPLE_COURSE_COUNT, SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT_ID, useThreadMastery } from '@/lib/landing/thread';
import { TODAY } from '@/lib/landing/slots/more-a/semester';
import {
  DASH_ASSIGNMENTS,
  DASH_NOW,
  DASH_SESSIONS,
  DASH_XP_DAYS,
  dashCourseLabel,
  dashNodes,
  dashStats,
} from '@/lib/landing/slots/screens-a/dashboard';

const still = () => {};
const WEEK = getWeekDays(TODAY);
const relTime = (iso: string | null | undefined) => relativeTime(iso, DASH_NOW);

const NO_DEAD_ENDS =
  '[&_[data-testid="dashboard-stage-bar"]]:hidden [&_[data-testid="dashboard-mastery"]]:hidden';

/** The app greets a student with no first name this way (useGreeting). */
const HERO = renderHeroBlock({
  centered: false,
  isMobile: false,
  greetingText: 'Welcome back',
  greetingDone: true,
  onGreetingDone: still,
  quote: '',
});

/** `onReady`: told once the stage has mounted (the pane fades it in then). */
export function DashboardStagePage({ onReady }: { onReady: () => void }) {
  useEffect(() => {
    const f = requestAnimationFrame(() => onReady());
    return () => cancelAnimationFrame(f);
  }, [onReady]);
  const store = useThreadMastery();
  const nodes = useMemo(() => dashNodes(store), [store]);
  const stats = dashStats(nodes);
  const focus = useCourseFocus();
  return (
    <div inert aria-hidden className={cn('pointer-events-none flex h-full flex-col bg-bg', NO_DEAD_ENDS)}>
      <DashboardStage
        hero={HERO}
        actions={<DashboardActions navigate={still} />}
        suggest={null}
        panels={
          <TodayColumn
            sessions={DASH_SESSIONS}
            nodes={nodes}
            assignments={DASH_ASSIGNMENTS}
            hasCourses
            stats={stats}
            xpDays={DASH_XP_DAYS}
            today={TODAY}
            weekDays={WEEK}
            nowMs={DASH_NOW}
            courseLabel={dashCourseLabel}
            relTime={relTime}
            navigate={still}
            openCourses={still}
            variant="stage"
          />
        }
        nodes={nodes}
        edges={SAMPLE_GRAPH.edges}
        highlightId={THREAD_CONCEPT_ID}
        focus={focus}
        conceptCount={stats.total}
        courseCount={SAMPLE_COURSE_COUNT}
        userId={null}
        reload={still}
        focusNodeId={null}
      />
    </div>
  );
}
