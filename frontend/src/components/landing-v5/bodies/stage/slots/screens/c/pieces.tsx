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
import { ReadinessBand } from '@/components/study/ReadinessBand';
import { DailyGoalCard } from '@/components/study/DailyGoalCard';
import type { ToolNav } from '@/components/study/useToolNav';
import { TodayColumn } from '@/components/dashboard/TodayColumn';
import { BadgeGrid } from '@/components/screens/achievements/BadgeGrid';
import { DocCard } from '@/components/library/LibraryPanel';
import { ACTIVITY_BADGES, EARNED } from '@/lib/landing/slots/screens-c/badges';
import { DAILY } from '@/lib/landing/slots/screens-c/daily';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/screens-c/library';
import { examRoadmap } from '@/lib/landing/slots/screens-c/roadmap';
import { examReadiness } from '@/lib/landing/slots/screens-c/study';
import { todayProps } from '@/lib/landing/slots/screens-c/today';
import { useThreadMastery } from '@/lib/landing/thread';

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

/** Dashboard: the streak and today's plan (the column's course card is the
 *  next card down, left out). */
export function TodayPiece() {
  const store = useThreadMastery();
  const props = useMemo(() => todayProps(store), [store]);
  return (
    <div className='[&_[data-testid="dashboard-mastery"]]:hidden'>
      <TodayColumn {...props} navigate={still} openCourses={still} variant="stage" />
    </div>
  );
}

/** Library: the course's files as the panel view's cards. */
export function LibraryPiece() {
  return (
    <div className="grid grid-cols-[repeat(3,_236px)] gap-4">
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

/** Study: the readiness figure for Exam 2. */
export function ReadinessPiece() {
  const store = useThreadMastery();
  const band = useMemo(() => examReadiness(store), [store]);
  return (
    <ReadinessBand
      label={band.label}
      note={band.note}
      concepts={band.concepts}
      ready={band.ready}
      selectedId={null}
      level={null}
      onSelect={still}
      onLevel={still}
    />
  );
}

/** Achievements: the Activity badges. */
export function BadgesPiece() {
  return <BadgeGrid achievements={[...ACTIVITY_BADGES]} earnedById={EARNED} onOpen={still} category="activity" />;
}

/** Study: the daily goal card. */
export function DailyPiece() {
  return <DailyGoalCard daily={DAILY} onSave={never} />;
}
