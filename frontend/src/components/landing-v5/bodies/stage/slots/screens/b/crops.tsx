'use client';

/**
 * What each desk window shows (screens variant b): the top of one app page,
 * the app's own components on the sample semester's fixtures, at the page's
 * own size. The window's edge crops it; nothing is scaled. One chunk for all
 * six, fetched the first time the desk (or the phone's pile) comes within a
 * screen.
 *
 *   study      the Study hub: header, MA 242's exam row, "Ready for Exam 2"
 *              (StudyCrop)
 *   calendar   the calendar page (calendar/v2/CalendarV2), as it opens:
 *              its header and the Agenda, Exam 2 first, in 3 days
 *   grades     MA 242's page in the gradebook: the masthead and the bar that
 *              splits the grade by the syllabus's weights
 *   library    MA 242's folder in the Library's grid (LibraryCrop)
 *   cards      the flashcard review, third card of the Eigenvalues deck
 *   guide      the study guides home's grid: the Exam 2 guide and the Quiz 4 one
 *
 * Every handler is a no-op: the windows are pictures (inert, hidden from
 * assistive technology; the window carries the name and the sentence). On a
 * phone the components draw their own phone layouts.
 */
import { CalendarV2 } from '@/components/calendar/v2/CalendarV2';
import { Review, type ReviewStore } from '@/components/flashcards/review/Review';
import { GradeCompositionBar, Masthead } from '@/components/screens/Gradebook/Course';
import { GuideCard } from '@/components/studyGuide/home/GuideCard';
import gridStyles from '@/components/studyGuide/home/home.module.css';
import { cn } from '@/lib/cn';
import { paletteFor } from '@/lib/data';
import { STAGE_GUIDE_READ_ON, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { DESK_ASSIGNMENTS, DESK_COURSES, DESK_NOW } from '@/lib/landing/slots/screens-b/calendar';
import { TOUR_GRADES } from '@/lib/landing/slots/more-b/grades';
import { CROP_GUIDE } from '@/lib/landing/slots/more-c/guide';
import { DECK, DECK_ACCENT, DECK_AT, DECK_RATINGS } from '@/lib/landing/slots/more-c/study';
import { THREAD_COURSE_COLOR } from '@/lib/landing/thread';
import type { WindowId } from './layout';
import { LibraryCrop } from './LibraryCrop';
import { StudyCrop } from './StudyCrop';

const still = () => {};

/** Phone only: the calendar header's view switch and course filter wrap onto
 *  lines of their own above the title; the picture leaves them out. */
const PHONE_HEADER = 'max-sm:[&_[data-testid="calendar-view"]]:hidden max-sm:[&_[data-testid="calendar-courses"]]:hidden';

function CalendarCrop() {
  return (
    <div className={cn('w-[880px] bg-bg max-sm:w-full', PHONE_HEADER)}>
      <CalendarV2
        assignments={DESK_ASSIGNMENTS}
        courses={DESK_COURSES}
        now={DESK_NOW}
        googleConnected={false}
        importingGoogle={false}
        disconnectArmed={false}
        onImportSyllabus={still}
        onConnectGoogle={still}
        onSyncGoogle={still}
        onViewGoogleEvents={still}
        onDisconnectGoogle={still}
        onExportCsv={still}
        onReload={still}
      />
    </div>
  );
}

function GradesCrop() {
  const data = TOUR_GRADES;
  return (
    <div className="w-[760px] bg-bg px-8 pt-6 max-sm:w-full max-sm:px-4 max-sm:pt-4">
      <Masthead data={data} />
      <GradeCompositionBar
        categories={data.categories}
        assignments={data.assignments}
        letterScale={data.letter_scale}
        currentPercent={data.percent}
        onEditWeights={still}
        onSegmentClick={still}
      />
    </div>
  );
}

const KEEPS_NOTHING: ReviewStore = { rate: async () => undefined, remove: async () => undefined };
const AT = { idx: DECK_AT, ratings: DECK_RATINGS, round: null, done: false };
/** The review's Delete card is never drawn (it would drop a card from a
 *  sample deck); on a touch screen its key hints are not either. */
const NO_DELETE = '[&_button[title^="Delete"]]:hidden [@media(pointer:coarse)]:[&_div:has(>button[title^="Delete"])>span]:hidden';

function CardsCrop() {
  return (
    <div className={cn('-mt-12 w-[600px] bg-bg px-7 max-sm:mt-0 max-sm:w-full max-sm:px-4 max-sm:pt-4', NO_DELETE)}>
      <Review deck={DECK} accent={DECK_ACCENT} fromHome={false} onRated={still} onDeleted={still} onAllSets={still} initial={AT} store={KEEPS_NOTHING} keys={false} />
    </div>
  );
}

const QUIZ_COLOR = paletteFor(CROP_GUIDE.course_id);

function GuideCrop({ store }: { store: number }) {
  return (
    <div className="w-[760px] bg-bg max-sm:w-full">
      <ul className={cn(gridStyles.grid, 'grid-cols-2! px-6 pt-5 max-sm:grid-cols-1! max-sm:px-4 max-sm:pt-4')}>
        <GuideCard guide={stageGuide(store)} now={STAGE_GUIDE_READ_ON} color={THREAD_COURSE_COLOR} />
        <GuideCard guide={CROP_GUIDE} now={STAGE_GUIDE_READ_ON} color={QUIZ_COLOR} />
      </ul>
    </div>
  );
}

/** One window's page. `store` is the thread concept's mastery (the study
 *  guide and the readiness figure follow the visitor's own quiz). */
export function Crop({ id, store }: { id: WindowId; store: number }) {
  switch (id) {
    case 'study':
      return <StudyCrop store={store} />;
    case 'calendar':
      return <CalendarCrop />;
    case 'grades':
      return <GradesCrop />;
    case 'library':
      return <LibraryCrop />;
    case 'cards':
      return <CardsCrop />;
    default:
      return <GuideCrop store={store} />;
  }
}
