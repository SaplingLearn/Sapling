'use client';

/**
 * The calendar crop (its own chunk): the app's month grid (calendar/v2
 * MonthView) on the exam's weeks (lib/landing/slots/more-c/calendar), at the
 * width a laptop gives it, cut by the frame at its right and bottom edges as
 * a crop of the screen is. Exam 2 sits in the second row, under the
 * weekday header, a clay diamond on MA 242's colour.
 */
import { MonthView } from '@/components/calendar/v2/CalendarViews';
import { EXAM_WEEKS } from '@/lib/landing/slots/more-c/calendar';

const still = () => {};

export function CalendarCrop() {
  return (
    <div className="absolute inset-0 overflow-hidden bg-bg">
      <div className="w-[760px] pl-6 pt-6 max-sm:pl-4 max-sm:pt-4">
        <MonthView cells={EXAM_WEEKS} onOpen={still} onMore={still} />
      </div>
    </div>
  );
}
