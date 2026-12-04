'use client';

/**
 * The real component each tile of the rail shows, on the sample semester's
 * Saturday (lib/landing/slots/screens-c). Every piece is the app's own
 * component with its own model's output; nothing here draws a look-alike.
 * Handlers are inert: each tile is a picture (ProductFrame `illustrative`).
 * This module is its own chunk, fetched when the rail first comes near.
 */
import { useMemo } from 'react';
import { MonthView } from '@/components/calendar/v2/CalendarViews';
import { ReadinessBand } from '@/components/study/ReadinessBand';
import { DocCard } from '@/components/library/LibraryPanel';
import { DeckGrid } from '@/components/flashcards/home/Decks';
import { GradeProjector } from '@/components/Gradebook/GradeProjector';
import { CourseCard } from '@/components/Gradebook/CourseCard';
import { MONTH_CELLS } from '@/lib/landing/slots/screens-c/calendar';
import { examReadiness } from '@/lib/landing/slots/screens-c/study';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/screens-c/library';
import { examDeck } from '@/lib/landing/slots/screens-c/flashcards';
import { GRADE_CATEGORIES, GRADED_ASSIGNMENTS, GRADE_SUMMARY } from '@/lib/landing/slots/screens-c/grades';
import { THREAD_COURSE_COLOR, useThreadMastery } from '@/lib/landing/thread';

const still = () => {};
const never = async () => false;

/** Calendar: March's first three weeks, Exam 2 on the Tuesday. */
export function CalendarPiece() {
  return <MonthView cells={MONTH_CELLS} onOpen={still} onMore={still} />;
}

/** Study: the hub's readiness figure for Exam 2. */
export function StudyPiece() {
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

/** Flashcards: the Exam 2 set's deck, alone. */
export function DecksPiece() {
  const store = useThreadMastery();
  const deck = useMemo(() => examDeck(store), [store]);
  return (
    <div className="w-full [&>ul]:grid-cols-1">
      <DeckGrid
        decks={[deck]}
        ticked={[]}
        playing={null}
        busy={false}
        canBuild={false}
        onPlay={still}
        onOpen={still}
        onTick={still}
        onRename={never}
        onDelete={still}
        onBuild={still}
      />
    </div>
  );
}

/** Grades: MA 242's projector; on a phone, where the projector's three
 *  figures cannot sit side by side, the gradebook's own card for it. */
export function GradesPiece() {
  return (
    <>
      <div className="hidden sm:block">
        <GradeProjector categories={[...GRADE_CATEGORIES]} assignments={[...GRADED_ASSIGNMENTS]} currentPercent={null} letterScale={null} />
      </div>
      <div className="sm:hidden">
        <CourseCard course={GRADE_SUMMARY} variant="default" courseColor={THREAD_COURSE_COLOR} semester={GRADE_SUMMARY.semester} />
      </div>
    </>
  );
}
