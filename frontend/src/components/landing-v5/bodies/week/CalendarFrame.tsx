'use client';

/**
 * Monday: the calendar's Agenda, the app's own view (calendar/v2/
 * CalendarViews AgendaView, the calendar screen's default, a chunk of its
 * own), on the dates read off the sample semester's syllabi (lib/landing/
 * bodies/week/calendar) as its own model groups them: this week, next week,
 * soonest first, each date in its course's colour, Exam 2 marked by its tint
 * and diamond, and the countdown from "today", the Monday the week starts on.
 *
 * Illustrative: an agenda row opens the date's card, which edits a student's
 * own calendar, so the frame is one picture with a sentence for a screen
 * reader, and nothing inside it can be pressed. Nothing is past on that
 * Monday, so the Agenda draws no "Earlier" fold (a toggle in a picture would
 * look pressable and do nothing).
 *
 * On a phone the Agenda's title line (swatch, title, kind) wraps, and the
 * title, a button sized to its text, drops under its course's swatch and
 * leaves the swatch alone on a line. Until the app's own title line keeps
 * the two together, the frame does it here: the title takes the rest of the
 * swatch's line and wraps inside it, and the kind goes under them.
 */
import dynamic from 'next/dynamic';
import { CALENDAR_AGENDA, CALENDAR_TODAY } from '@/lib/landing/bodies/week/calendar';
import { cn } from '@/lib/cn';
import { ProductFrame } from '../../kit';

const AgendaView = dynamic(() => import('@/components/calendar/v2/CalendarViews').then((m) => m.AgendaView), {
  ssr: false,
  loading: () => null,
});

const still = () => {};

/** Phone only: the title (the row's one button) fills the swatch's line
 *  and wraps inside it; the swatch sits on its first line. */
const TITLE_WITH_SWATCH =
  'max-sm:[&_li_button]:min-w-0 max-sm:[&_li_button]:grow max-sm:[&_li_button]:basis-[calc(100%_-_10px_-_var(--sp-4))] max-sm:[&_[data-testid=calendar-swatch]]:self-start max-sm:[&_[data-testid=calendar-swatch]]:mt-[7px]';

export function CalendarFrame({ className }: { className?: string }) {
  return (
    <ProductFrame
      name="Calendar"
      summary="The calendar’s agenda on a Monday: this week an MA 242 problem set and a CS 112 lab, next week Exam 2 in MA 242 on Tuesday, then a CS 112 problem set and a STAT 101 quiz."
      role="illustrative"
      touch="scroll-through"
      size="grow"
      reserve="min-h-[504px] max-sm:min-h-[596px] lg:min-h-[521px]"
      className={className}
      innerClassName={cn('p-[clamp(20px,_2.4vw,_32px)]', TITLE_WITH_SWATCH)}
      testid="landing-week-calendar"
    >
      {() => <AgendaView earlier={[]} groups={CALENDAR_AGENDA.groups} today={CALENDAR_TODAY} onOpen={still} />}
    </ProductFrame>
  );
}
