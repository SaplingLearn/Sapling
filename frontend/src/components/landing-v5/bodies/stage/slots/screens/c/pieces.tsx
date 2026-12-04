'use client';

/**
 * The real component each tile of the rail shows, on the sample semester's
 * Saturday (lib/landing/slots/screens-c). Every piece is the app's own
 * component with its own model's output; nothing here draws a look-alike.
 * Handlers are inert: each tile is a picture (ProductFrame `illustrative`).
 * This module is its own chunk, fetched when the rail first comes near.
 */
import { useMemo } from 'react';
import { Roadmap } from '@/components/study/Roadmap';
import { DailyGoalCard } from '@/components/study/DailyGoalCard';
import type { ToolNav } from '@/components/study/useToolNav';
import { TodayColumn } from '@/components/dashboard/TodayColumn';
import { CourseProgressRow } from '@/components/dashboard/CourseProgressRow';
import { DocCard } from '@/components/library/LibraryPanel';
import { DAILY } from '@/lib/landing/slots/screens-c/daily';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/screens-c/library';
import { examRoadmap } from '@/lib/landing/slots/screens-c/roadmap';
import { todayProps } from '@/lib/landing/slots/screens-c/today';
import { useThreadMastery } from '@/lib/landing/thread';
import { LIBRARY_GRID } from './tiles';

const still = () => {};
const never = async () => false;
const nowhere = () => '#';
const NAV: ToolNav = { leaving: false, leaveTo: still, toolHome: nowhere, quizHref: nowhere, cardsHref: nowhere };

/** Study: MA 242's roadmap for Exam 2, Eigenvalues picked. */
export function RoadmapPiece() {
  const store = useThreadMastery();
  const { columns, scope } = useMemo(() => examRoadmap(store), [store]);
  return (
    <Roadmap
      columns={columns}
      scope={scope}
      cards={new Map()}
      tileMenu={null}
      openCols={{}}
      quizShown
      nav={NAV}
      set={still}
      closeTileMenu={still}
    />
  );
}

/** Dashboard: today's plan and the courses under it. Cropped: the streak
 *  card above is left out (its warm wash would outshout every other tile),
 *  and so is the courses card's foot, the all-course mastery total (the
 *  card's third child on; the rows already say it per course). */
export function TodayPiece() {
  const store = useThreadMastery();
  const { courses, ...props } = useMemo(() => todayProps(store), [store]);
  const rows = courses.map((entry) => <CourseProgressRow key={entry.course.course_id} entry={entry} spacing={0} />);
  return (
    <div className='[&_[data-testid="dashboard-streak"]]:hidden [&_[data-testid="dashboard-mastery"]>:nth-child(n+3)]:hidden'>
      <TodayColumn {...props} courseRows={rows} navigate={still} openCourses={still} variant="stage" />
    </div>
  );
}

/** Library: the course's files as the panel view's cards, at its width. */
export function LibraryPiece() {
  return (
    <div className={LIBRARY_GRID}>
      {LIBRARY_VIEWS.map(({ doc, view }) => (
        <DocCard
          key={doc.id}
          view={view}
          doc={doc}
          isTrash={false}
          selected={false}
          checked={false}
          dimmed={false}
          menuOpen={false}
          showCourseDot
          editing={false}
          draft=""
          onDraft={still}
          onCommit={still}
          onCancel={still}
          onSelect={still}
          onOpen={still}
          onCheck={still}
          onMenu={still}
          onRestore={still}
          onDragStart={still}
          onDragEnd={still}
        />
      ))}
    </div>
  );
}

/** Study: the daily goal card. */
export function DailyPiece() {
  return <DailyGoalCard daily={DAILY} onSave={never} />;
}
