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
 *   calendar   the calendar page (calendar/v2/CalendarV2), as it opens: the
 *              Agenda's next week, Exam 2 first, in 3 days, then PS 7 (the
 *              strip names the page, so its header and the "At a glance"
 *              rail are left out)
 *   grades     MA 242's page in the gradebook: the masthead and the bar that
 *              splits the grade by the syllabus's weights (without "Edit
 *              Weights", which a picture cannot do)
 *   library    MA 242's folder in the Library's grid (LibraryCrop)
 *   cards      the flashcard review's card, third of the Eigenvalues deck
 *              (without its "press Space" hint)
 *   guide      the study guides home's grid: the Exam 2 guide and the Quiz 4 one
 *
 * Each page is laid out at its sheet's width (the app's own responsive
 * layout, nothing scaled), so the sheet's edge never cuts a line of text;
 * its foot crops the page below. Controls a picture cannot honour are not
 * drawn. Every handler is a no-op: the windows are pictures (inert, hidden from
 * assistive technology; the window carries the name and the sentence). On a
 * phone the components draw their own phone layouts.
 */
import { CalendarV2 } from '@/components/calendar/v2/CalendarV2';
import { FlipCard, Progress } from '@/components/flashcards/review/Review';
import { GradeCompositionBar, Masthead } from '@/components/screens/Gradebook/Course';
import { GuideCard } from '@/components/studyGuide/home/GuideCard';
import gridStyles from '@/components/studyGuide/home/home.module.css';
import type { CSSProperties } from 'react';
import { cn } from '@/lib/cn';
import { paletteFor } from '@/lib/data';
import { STAGE_GUIDE_READ_ON, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { DESK_ASSIGNMENTS, DESK_COURSES, DESK_NOW } from '@/lib/landing/slots/screens-b/calendar';
import { TOUR_GRADES } from '@/lib/landing/slots/more-b/grades';
import { CROP_GUIDE } from '@/lib/landing/slots/more-c/guide';
import { DECK, DECK_ACCENT, DECK_AT, DECK_RATINGS } from '@/lib/landing/slots/more-c/study';
import { THREAD_COURSE_COLOR } from '@/lib/landing/thread';
import { useIsMobile } from '@/lib/useIsMobile';
import type { WindowId } from './layout';
import { LibraryCrop } from './LibraryCrop';
import { StudyCrop } from './StudyCrop';

const still = () => {};

/** The page's header (its title repeats the strip's; its actions cannot be
 *  used in a picture) and its "At a glance" rail are not drawn, and only the
 *  first two dates of next week are: the sheet ends below a whole row. */
const AGENDA_ONLY =
  '[&_header]:hidden [&_aside]:hidden [&_[data-testid="calendar-agenda"]>section~section]:hidden [&_[data-testid="calendar-agenda"]_li:nth-child(n+3)]:hidden';

function CalendarCrop() {
  return (
    <div className={cn('w-full bg-bg', AGENDA_ONLY)}>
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

/** "Edit Weights" (the bar's only underlined button) is not drawn, nor the
 *  masthead's letter and percent (the bar's line says both), so the course
 *  name keeps one line and the bar is whole. */
const NO_EDIT = '[&_button.underline]:hidden [&_header>div[title]]:hidden';

function GradesCrop() {
  const data = TOUR_GRADES;
  return (
    <div className={cn('w-full bg-bg px-6 pt-5 max-sm:px-4 max-sm:pt-4', NO_EDIT)}>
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

/** The deck's course colour, as the review hands it to its card. */
const ACCENT = { '--fc-accent': DECK_ACCENT } as CSSProperties;

/** The face's last line, "Click or press Space to reveal", is not drawn. */
const NO_HINT = '[&_[data-testid="flashcards-card"]>div:first-child>div:last-child]:hidden';

/** The review's progress strip (on a phone, where the card is tall enough
 *  to show both) and its card, the third of the Eigenvalues deck, the first
 *  two rated: the review's own parts (flashcards/review Progress, FlipCard),
 *  without its rating row. */
function CardsCrop() {
  const isMobile = useIsMobile();
  return (
    <div style={ACCENT} className={cn('flex w-full flex-col gap-4 bg-bg px-6 pt-5 max-sm:px-4 max-sm:pt-4', NO_HINT)}>
      {isMobile && <Progress deck={DECK} ratings={DECK_RATINGS} idx={DECK_AT} />}
      <FlipCard flipped={false} onFlip={still} card={DECK[DECK_AT]} />
    </div>
  );
}

const QUIZ_COLOR = paletteFor(CROP_GUIDE.course_id);

/** A card's "Most room" line is not drawn: the card ends at its bar. */
const TO_THE_BAR = '[&_[data-testid^="guides-card-room-"]]:hidden';

function GuideCrop({ store }: { store: number }) {
  return (
    <div className={cn('w-full bg-bg', TO_THE_BAR)}>
      <ul className={cn(gridStyles.grid, 'grid-cols-1! px-6 pt-5 max-sm:px-4 max-sm:pt-4')}>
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
