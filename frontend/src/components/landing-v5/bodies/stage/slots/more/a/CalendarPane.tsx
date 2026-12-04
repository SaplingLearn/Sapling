'use client';

/**
 * The calendar pane (its own chunk): October in the app's own month view
 * (calendar/v2/CalendarViews MonthView) under the period's name as the
 * calendar's toolbar sets it, on the sample semester's dates (lib/landing/
 * slots/more-a/calendar), "today" the stage's Saturday, Exam 2 three days
 * on. On a phone it is the Agenda instead, the calendar's default view and
 * the one a phone reads: what is still ahead, Exam 2 first, "In 3 days".
 *
 * Illustrative (a date opens a card that edits a student's own calendar),
 * so nothing in it is pressed. The month's cells are a little shorter than
 * the calendar page's (its own phone rule shortens them further), so six
 * weeks fit the pane; the month view is otherwise as the app draws it.
 */
import { AgendaView, MonthView } from '@/components/calendar/v2/CalendarViews';
import styles from '@/components/calendar/v2/CalendarV2.module.css';
import { AGENDA_GROUPS, MONTH_CELLS, MONTH_TITLE } from '@/lib/landing/slots/more-a/calendar';
import { TODAY } from '@/lib/landing/slots/more-a/semester';

const still = () => {};

/** Six weeks in the pane, down to its shortest (540 px): each day cell a
 *  little shorter than the calendar page's, and a little less padded above
 *  and below. */
const SHORT_CELLS = '[&_[data-testid^="calendar-day-"]]:min-h-[60px] [&_[data-testid^="calendar-day-"]]:py-3';

/** Phone: an agenda row's title (its one button) keeps its line beside the
 *  course swatch instead of dropping under it. */
const TITLE_BESIDE_SWATCH =
  '[&_li_button]:min-w-0 [&_li_button]:grow [&_li_button]:basis-[calc(100%_-_10px_-_var(--sp-4))] [&_[data-testid="calendar-swatch"]]:mt-[7px] [&_[data-testid="calendar-swatch"]]:self-start';

export function CalendarPane({ phone = false }: { phone?: boolean }) {
  if (phone) {
    return (
      <div className={`px-4 py-5 ${TITLE_BESIDE_SWATCH}`}>
        <AgendaView earlier={[]} groups={AGENDA_GROUPS} today={TODAY} onOpen={still} />
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col justify-center-safe gap-4 overflow-y-auto px-8 py-5">
      <div className={styles.toolbar}>
        <h3 className={styles.periodTitle}>{MONTH_TITLE}</h3>
      </div>
      <div className={SHORT_CELLS}>
        <MonthView cells={MONTH_CELLS} onOpen={still} onMore={still} />
      </div>
    </div>
  );
}
