'use client';

/**
 * Syllabus in: the calendar on the first day of class, with every date the
 * three syllabi gave it (lib/landing/slots/start-a/views). Wide, the
 * calendar's Semester view (calendar/v2/CalendarViews SemesterView), the
 * eight weeks the calendar screen spans from the week before today, with its
 * own "Busiest" mark on Exam 2's week. On a phone, where that view scrolls
 * sideways, its Agenda, the calendar's default view, for MA 242's syllabus.
 * A picture: nothing in it opens.
 */
import { AgendaView, SemesterView } from '@/components/calendar/v2/CalendarViews';
import { agendaView, semesterView } from '@/lib/landing/slots/start-a/views';

const SEMESTER = semesterView();
const AGENDA = agendaView();
const still = () => {};

export function CalendarStop({ compact }: { compact: boolean }) {
  if (compact) {
    return (
      <div className="p-4 sm:p-6">
        <AgendaView earlier={AGENDA.earlier} groups={AGENDA.groups} today={AGENDA.today} onOpen={still} />
      </div>
    );
  }
  return (
    // The grid's own border and corners are left off: the frame is its card.
    <div className={'flex h-full flex-col justify-center-safe px-[clamp(20px,_2.4vw,_36px)] py-[clamp(16px,_2vw,_28px)] [&_[role="table"]]:rounded-none [&_[role="table"]]:border-0'}>
      <SemesterView {...SEMESTER} onOpen={still} />
    </div>
  );
}
