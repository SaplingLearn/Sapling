'use client';

/**
 * The calendar crop (its own chunk): the app's month grid (calendar/v2
 * MonthView) on the exam's weeks (lib/landing/slots/more-c/calendar), cut by
 * the frame at its right and bottom edges as a crop of the screen is. The
 * grid is sized from the crop's own width, so the cut always falls in the
 * same place, past whole days:
 *
 *   wide (sm and up)  Monday to Friday whole, and the start of Saturday,
 *                     today (the grid's wash on the 17th);
 *   phone             a window around the exam: Monday to Wednesday whole
 *                     (Exam 2 on Tuesday 20, PS 7 the day after), and the
 *                     start of Thursday.
 *
 * Exam 2 sits in the second row, under the weekday header, a clay diamond
 * on MA 242's colour.
 */
import { MonthView } from '@/components/calendar/v2/CalendarViews';
import { EXAM_WEEKS } from '@/lib/landing/slots/more-c/calendar';
import { cn } from '@/lib/cn';
import type { Placement } from './Crop';

const still = () => {};

/** The grid's width as a multiple of the crop's, after its inset:
 *  7 / 5.4 days on a wide crop (1.296), 7 / 3.3 on a phone (2.121); never
 *  under 660 px, so a day stays wide enough for "◆ Exam 2" whole (about
 *  92 px) and a narrow crop cuts later in the week instead. */
const WIDE_W = 'w-[max(calc((100%_-_1.5rem)_*_1.296),_660px)]';
const WIDTH: Record<Placement, string> = {
  stack: cn('ml-6 mt-6', WIDE_W),
  flow: cn('ml-4 mt-4 w-[max(calc((100%_-_1rem)_*_2.121),_660px)]', 'sm:ml-6 sm:mt-6 sm:w-[max(calc((100%_-_1.5rem)_*_1.296),_660px)]'),
};

export function CalendarCrop({ placement }: { placement: Placement }) {
  return (
    <div className="absolute inset-0 overflow-hidden bg-bg">
      <div className={WIDTH[placement]}>
        <MonthView cells={EXAM_WEEKS} onOpen={still} onMore={still} />
      </div>
    </div>
  );
}
