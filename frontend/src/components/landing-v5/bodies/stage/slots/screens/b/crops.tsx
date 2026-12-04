'use client';

/**
 * What each desk window shows (screens variant b): one telling part of one
 * page, the app's own component on the sample semester's fixtures (lib/
 * landing/slots/screens-b), laid out at the page's own size. The window's
 * edge crops it; nothing is scaled. One chunk for all six, fetched the first
 * time the desk (or the phone's pile) comes within a screen.
 *
 *   calendar    October's Month view from the exam's week: Exam 2 on the
 *               Tuesday after the stage's Saturday, in MA 242's colour
 *   guide       the study guides home's card for that exam: its space bar
 *   readiness   the Study hub's "Ready for Exam 2" figure
 *   flashcards  the review screen, from its gallery screenshot (the review
 *               component takes the page's Space and arrow keys, so it is
 *               shown as the picture of itself the gallery already holds)
 *   grades      the course page's grade projector
 *   library     the Library's list inside MA 242
 *
 * Every handler is a no-op: the windows are pictures (inert, hidden from
 * assistive technology; the window carries the name and the sentence).
 */
import { MonthView } from '@/components/calendar/v2/CalendarViews';
import { GradeProjector } from '@/components/Gradebook/GradeProjector';
import { DocRow, ListHeader } from '@/components/library/LibraryList';
import { listColumns, rowView } from '@/components/library/rowModel';
import { ReadinessBand } from '@/components/study/ReadinessBand';
import { GuideCard } from '@/components/studyGuide/home/GuideCard';
import { STAGE_GUIDE_READ_ON, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { DESK_CELLS } from '@/lib/landing/slots/screens-b/calendar';
import { DESK_ASSIGNMENTS, DESK_CATEGORIES } from '@/lib/landing/slots/screens-b/grades';
import { DESK_DOCS, DESK_LIBRARY_COURSES } from '@/lib/landing/slots/screens-b/library';
import { deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import { THREAD_COURSE_COLOR } from '@/lib/landing/thread';
import type { WindowId } from './layout';

const still = () => {};

function CalendarCrop() {
  return (
    <div className="w-[960px] p-5 max-sm:p-4">
      <MonthView cells={DESK_CELLS} onOpen={still} onMore={still} />
    </div>
  );
}

function GuideCrop({ store }: { store: number }) {
  return (
    <ul className="m-0 flex list-none p-4">
      <GuideCard guide={stageGuide(store)} now={STAGE_GUIDE_READ_ON} color={THREAD_COURSE_COLOR} />
    </ul>
  );
}

function ReadinessCrop({ store }: { store: number }) {
  const band = deskReadiness(store);
  return (
    <div className="flex w-[360px] p-5 lg:pl-12">
      <ReadinessBand {...band} note={null} selectedId={null} level={null} onSelect={still} onLevel={still} />
    </div>
  );
}

/** The gallery's review screenshot, at 1:1: its progress row and the card's
 *  question (the screenshot is the page at 1440 x 900). On a short window the
 *  crop starts lower, so the question still shows under the card's top. */
function FlashcardsCrop() {
  return (
    <img
      src="/gallery/shot-study.png"
      alt=""
      width={1440}
      height={900}
      loading="lazy"
      decoding="async"
      draggable={false}
      className="absolute left-[-405px] top-[-186px] h-[900px] w-[1440px] max-w-none select-none [@media(max-height:780px)]:top-[-300px]"
    />
  );
}

function GradesCrop() {
  return (
    <div className="w-[520px] px-6 pb-5 pt-6 max-lg:w-full max-lg:px-4">
      <GradeProjector categories={DESK_CATEGORIES} assignments={DESK_ASSIGNMENTS} currentPercent={null} letterScale={null} />
    </div>
  );
}

const COLUMNS = listColumns({ isTrash: false, showCourse: false });

function LibraryCrop() {
  return (
    <div role="table" className="w-[680px] px-3 pt-1">
      <ListHeader columns={COLUMNS} showCourse={false} allChecked={false} onToggleAll={still} />
      {DESK_DOCS.map((doc, index) => {
        // The Library's own row values; no entrance (the desk is the motion).
        const view = { ...rowView({ doc, index, q: '', courses: DESK_LIBRARY_COURSES, leaving: false, showCourse: false }), anim: 'none' };
        return (
          <DocRow
            key={doc.id}
            view={view}
            doc={doc}
            columns={COLUMNS}
            showCourse={false}
            isTrash={false}
            selected={false}
            checked={false}
            dimmed={false}
            menuOpen={false}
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
        );
      })}
    </div>
  );
}

/** One window's content. `store` is the thread concept's mastery (the
 *  guide and the readiness figure follow the visitor's own quiz). */
export function Crop({ id, store }: { id: WindowId; store: number }) {
  switch (id) {
    case 'calendar':
      return <CalendarCrop />;
    case 'guide':
      return <GuideCrop store={store} />;
    case 'readiness':
      return <ReadinessCrop store={store} />;
    case 'flashcards':
      return <FlashcardsCrop />;
    case 'grades':
      return <GradesCrop />;
    default:
      return <LibraryCrop />;
  }
}
