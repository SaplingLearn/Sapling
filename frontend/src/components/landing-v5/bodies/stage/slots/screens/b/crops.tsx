'use client';

/**
 * What each desk window shows (screens variant b): the top of one app page,
 * the app's own components on the sample semester's fixtures, at the page's
 * own size. The window's edge crops it; nothing is scaled. One chunk for all
 * six, fetched the first time the desk (or the phone's pile) comes within a
 * screen.
 *
 *   study      the Study hub under its header: MA 242's exam row, "Ready for
 *              Exam 2" (StudyCrop)
 *   calendar   the calendar page (calendar/v2/CalendarV2), as it opens: the
 *              Agenda's next week, Exam 2 first, in 3 days, then PS 7 and
 *              Quiz 4 (the strip names the page, so its header and the "At a
 *              glance" rail are left out)
 *   grades     MA 242's page in the gradebook: the masthead and the bar that
 *              splits the grade by the syllabus's weights, with its legend,
 *              on the syllabus's whole-letter scale (more-a's GRADE_SCALE),
 *              so the letter it names and the tick it marks agree
 *   library    MA 242's folder in the Library (LibraryCrop)
 *   cards      the flashcard review's progress strip and card, third of the
 *              Eigenvalues deck (without its "press Space" hint)
 *   guide      the study guides home's card for the Exam 2 guide
 *
 * Each page is laid out at its sheet's width (the app's own responsive
 * layout, nothing scaled), and each sheet is as tall as its page's natural
 * stop (layout.ts), so no edge cuts a line of text. Controls a picture
 * cannot honour are not drawn. Every handler is a no-op: the windows are
 * pictures (inert, hidden from assistive technology; the window carries the
 * name and the sentence). On a phone the components draw their own phone
 * layouts.
 */
import { CalendarV2 } from '@/components/calendar/v2/CalendarV2';
import { FlipCard, Progress } from '@/components/flashcards/review/Review';
import { GradeCompositionBar, Masthead } from '@/components/screens/Gradebook/Course';
import { GuideCard } from '@/components/studyGuide/home/GuideCard';
import gridStyles from '@/components/studyGuide/home/home.module.css';
import type { CSSProperties } from 'react';
import { cn } from '@/lib/cn';
import { STAGE_GUIDE_READ_ON, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { DESK_ASSIGNMENTS, DESK_COURSES, DESK_NOW } from '@/lib/landing/slots/screens-b/calendar';
import { GRADE_SCALE } from '@/lib/landing/slots/more-a/grades';
import { TOUR_GRADES } from '@/lib/landing/slots/more-b/grades';
import { DECK, DECK_ACCENT, DECK_AT, DECK_RATINGS } from '@/lib/landing/slots/more-c/study';
import { THREAD_COURSE_COLOR } from '@/lib/landing/thread';
import type { WindowId } from './layout';
import { LibraryCrop } from './LibraryCrop';
import { StudyCrop } from './StudyCrop';

const still = () => {};

/** The page's header (its title repeats the strip's; its actions cannot be
 *  used in a picture), its "At a glance" rail, the phone's "This week" day
 *  strip and every week after next are not drawn: the sheet ends below next
 *  week's three dates, the same picture at every width. */
const AGENDA_ONLY =
  '[&_header]:hidden [&_aside]:hidden [&_[role="group"][aria-label="This_week"]]:hidden [&_[data-testid="calendar-agenda"]>section~section]:hidden';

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
 *  masthead's letter and percent (the bar's line says both, so the course
 *  name keeps one line), nor the line's "Need …% on the rest" (the app
 *  shortens it to fit; the picture leaves it out rather than cut it). */
const NO_EDIT = '[&_button.underline]:hidden [&_header>div[title]]:hidden [&_span.text-ellipsis]:hidden';

/** On a phone the bar is too narrow for its category names (the app cuts
 *  them short there), so they are not drawn; the bar and its legend are. */
const PHONE_NO_NAMES = 'max-sm:[&_button[title*="assignments"]]:hidden';

function GradesCrop() {
  const data = TOUR_GRADES;
  return (
    <div className={cn('w-full bg-bg px-6 pt-5 max-sm:px-4 max-sm:pt-4', NO_EDIT, PHONE_NO_NAMES)}>
      <Masthead data={data} />
      <GradeCompositionBar
        categories={data.categories}
        assignments={data.assignments}
        letterScale={GRADE_SCALE}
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

/** The review's progress strip and its card, the third of the Eigenvalues
 *  deck, the first two rated: the review's own parts (flashcards/review
 *  Progress, FlipCard), without its rating row. The accent is the course's
 *  colour (paletteFor), a runtime value. */
function CardsCrop() {
  return (
    <div style={ACCENT} className={cn('flex w-full flex-col gap-4 bg-bg px-6 pt-5 max-sm:px-4 max-sm:pt-4', NO_HINT)}>
      <Progress deck={DECK} ratings={DECK_RATINGS} idx={DECK_AT} />
      <FlipCard flipped={false} onFlip={still} card={DECK[DECK_AT]} />
    </div>
  );
}

/** A card's "Most room" line is not drawn (it repeats the bar), and its
 *  title is not cut to two lines: the whole of it shows at any width. Under
 *  360 px its two pills (the app would cut the first short) are left out. */
const TO_THE_BAR =
  '[&_[data-testid^="guides-card-room-"]]:hidden [&_h2]:line-clamp-none max-[359px]:[&_[data-testid^="guides-card-"]>div:last-child>span:first-child]:hidden';

function GuideCrop({ store }: { store: number }) {
  return (
    <div className={cn('w-full bg-bg', TO_THE_BAR)}>
      <ul className={cn(gridStyles.grid, 'grid-cols-1! px-6 pt-5 max-sm:px-4 max-sm:pt-4')}>
        <GuideCard guide={stageGuide(store)} now={STAGE_GUIDE_READ_ON} color={THREAD_COURSE_COLOR} />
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
