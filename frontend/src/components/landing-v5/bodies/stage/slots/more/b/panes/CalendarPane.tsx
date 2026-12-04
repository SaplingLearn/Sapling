'use client';

/**
 * The tour's calendar (its own chunk): the app's whole calendar screen
 * (calendar/v2/CalendarV2: the bar with its views, the week strip, the
 * Agenda, and the column of the mini month, the busiest week and Google)
 * on the sample semester's dates (lib/landing/slots/more-b/calendar), with
 * "now" the stage's Saturday, so Exam 2 is three days away. Nothing here
 * reads or writes a student's calendar: every handler is still, and the frame
 * around it is a picture (illustrative), so nothing inside can be pressed.
 * Its foot is cropped by whole Agenda groups (useFitAgenda).
 */
import { useRef } from 'react';

import { CalendarV2 } from '@/components/calendar/v2/CalendarV2';
import { TOUR_ASSIGNMENTS, TOUR_COURSES, TOUR_TODAY } from '@/lib/landing/slots/more-b/calendar';

import { useFitAgenda } from './useFitAgenda';

const still = () => {};

export function Pane() {
  const box = useRef<HTMLDivElement>(null);
  useFitAgenda(box);
  return (
    // Under a laptop's width the screen's bar wraps its controls over its
    // title (three rows on a phone): the crop starts under it.
    <div ref={box} className="h-full overflow-hidden bg-bg max-lg:[&>div>header]:hidden">
      <CalendarV2
        assignments={TOUR_ASSIGNMENTS}
        courses={TOUR_COURSES}
        now={TOUR_TODAY}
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
