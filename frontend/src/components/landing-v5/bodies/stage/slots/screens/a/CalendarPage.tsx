'use client';

/**
 * The tour's calendar page: the app's own calendar page (calendar/v2/
 * CalendarV2: its header, the week strip, the Agenda, the month and the
 * busiest week) on the sample semester (lib/landing/slots/screens-a/
 * calendar: Fall 2026, "today" Saturday 17 October, MA 242's Exam 2 on the
 * Tuesday after), at whatever width the window gives it, so a phone gets
 * the calendar's own phone layout. A picture: nothing in it can be pressed
 * (an item would open a card that edits a student's own calendar), so it is
 * inert and hidden from the accessibility tree, and the pane names it with
 * one sentence.
 *
 * On a phone the Agenda's title line wraps and leaves the course swatch
 * alone on a line (the week body's calendar frame keeps the two together the
 * same way, bodies/week/CalendarFrame): here too, the title takes the rest
 * of the swatch's line and wraps inside it. And the header's view switch
 * and course filter, which wrap there onto two lines of their own above the
 * title, are left out of the phone's picture (the page is the Agenda; the
 * calendar's own components are untouched), so the title and the Agenda
 * lead.
 *
 * The controls that act on a student's own calendar are not drawn at any
 * width: Import syllabus, the More menu (add a date, export, Google sync)
 * and Connect Google Calendar.
 */
import { useEffect } from 'react';
import { CalendarV2 } from '@/components/calendar/v2/CalendarV2';
import { cn } from '@/lib/cn';
import { TOUR_ASSIGNMENTS, TOUR_COURSES, TOUR_NOW } from '@/lib/landing/slots/screens-a/calendar';

const still = () => {};

/** Phone only: the title (the row's one button) fills the swatch's line. */
const TITLE_WITH_SWATCH =
  'max-sm:[&_li_button]:min-w-0 max-sm:[&_li_button]:grow max-sm:[&_li_button]:basis-[calc(100%_-_10px_-_var(--sp-4))] max-sm:[&_[data-testid="calendar-swatch"]]:self-start max-sm:[&_[data-testid="calendar-swatch"]]:mt-[7px]';

/** Phone only: the view switch and the course filter are not drawn. */
const PHONE_HEADER = 'max-sm:[&_[data-testid="calendar-view"]]:hidden max-sm:[&_[data-testid="calendar-courses"]]:hidden';

/** Import syllabus, More, Connect Google Calendar. */
const NO_DEAD_ENDS =
  '[&_[data-testid="calendar-import-syllabus"]]:hidden [&_[data-testid="calendar-more"]]:hidden [&_[data-testid="calendar-google-connect"]]:hidden';

/** `onReady`: told once the page has mounted (the pane fades it in then). */
export function CalendarPage({ onReady }: { onReady: () => void }) {
  useEffect(() => onReady(), [onReady]);
  return (
    <div inert aria-hidden className={cn('pointer-events-none min-h-full bg-bg', TITLE_WITH_SWATCH, PHONE_HEADER, NO_DEAD_ENDS)}>
      <CalendarV2
        assignments={TOUR_ASSIGNMENTS}
        courses={TOUR_COURSES}
        now={TOUR_NOW}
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
