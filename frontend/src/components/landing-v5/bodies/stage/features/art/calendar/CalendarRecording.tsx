'use client';

/**
 * The app's calendar (components/calendar/v2/CalendarV2: its top bar with
 * the view switch and Import syllabus, the empty state, the Month grid and
 * the Agenda with its side column) on MA 242's syllabus, played like a
 * screen recording of a student importing it (./reel): the empty calendar's
 * Import a syllabus is pressed, the syllabus is read (./ImportSheet, the one
 * drawn piece), Month is picked and October fills date by date, then Agenda
 * is picked and Exam 2 opens in its row, with its notes and the concepts it
 * covers. Then it fades and starts again.
 *
 * Every press is a click on the calendar's own button (the empty state's
 * import, the view switch, the exam's title), so the calendar changes view
 * and opens the item exactly as it does in the app. The dates land as the
 * calendar's own `assignments`. Nothing is read or written: the calendar is
 * handed what the graph and the course outline would say (./sample, its
 * `recording`), and it sees no signed-in student (its own UserContext).
 *
 * At rest it shows where the recording gets to: the Agenda, full.
 *
 * Pared down for the small frame (`ROOM`): October shows whole under the
 * top bar, and the Agenda's rows take the page's width.
 */
import { useCallback, useMemo, useRef, useState, type ContextType } from 'react';
import { useReducedMotion } from 'framer-motion';
import { CalendarV2 } from '@/components/calendar/v2/CalendarV2';
import { UserContext } from '@/context/UserContext';
import { CALENDAR_COURSE, CALENDAR_TODAY, SYLLABUS_DATES } from '@/lib/landing/features/calendar';
import { cn } from '@/lib/cn';
import { RecordingWindow } from '../recording/RecordingWindow';
import { useCardRecording } from '../recording/useCardRecording';
import { ImportSheet, type UploadPhase } from './ImportSheet';
import { BATCHES, CALENDAR_REEL, CLOSE_UPLOAD, EXAM_ROW, LAND, OPEN_EXAM, READ_SYLLABUS } from './reel';
import { CALENDAR_SAMPLE } from './sample';

export const CALENDAR_LABEL =
  'A recording of the Sapling calendar: MA 242’s syllabus is imported, October fills with its problem sets, quizzes and Exam 2 on the 20th, and Exam 2 opens with the concepts it covers.';

/** No one signed in: the calendar reads and writes nothing for anyone. */
const NO_USER: ContextType<typeof UserContext> = {
  userId: '',
  userName: '',
  avatarUrl: '',
  userReady: false,
  isAuthenticated: false,
  username: null,
  roles: [],
  equippedCosmetics: {},
  featuredRole: null,
  isAdmin: false,
  profileReady: false,
  setActiveUser: () => {},
  signOut: () => Promise.resolve(),
  refreshProfile: () => Promise.resolve(),
  onboardingCompleted: null,
  markOnboarded: () => {},
  setAvatarUrl: () => {},
};

const COURSES = [CALENDAR_COURSE];
const none = () => {};

/** The page pared down for the frame (see the header): less room round it,
 *  month cells shorter and their dates' pills a little wider, and no side
 *  column beside the Agenda (its small month and status lines), so a row
 *  reads at the frame's size. */
const ROOM =
  '[&_[data-testid=calendar-v2]]:px-3 [&_[data-testid=calendar-v2]]:pb-16 [&_[data-testid^=calendar-day-]]:min-h-20 [&_[data-testid^=calendar-day-]]:px-1 [&_[data-testid^=calendar-pill-]]:px-1 [&_[data-testid^=calendar-pill-]]:text-sm [&_aside]:hidden';

/** A date lands on the month: it grows in from its cell. */
const LANDS =
  '[&_[data-testid^=calendar-pill-]]:[transition:opacity_260ms_var(--ease-out),scale_420ms_var(--ease-emphasized)] [&_[data-testid^=calendar-pill-]]:starting:opacity-0 [&_[data-testid^=calendar-pill-]]:starting:scale-50';

export function CalendarRecording({ playing }: { playing: boolean }) {
  const [phase, setPhase] = useState<UploadPhase>('none');
  const [landed, setLanded] = useState(0);
  const own = useRef<HTMLDivElement | null>(null);

  const onAct = useCallback((name: string) => {
    if (name === READ_SYLLABUS) setPhase('read');
    else if (name === CLOSE_UPLOAD) setPhase('gone');
    else if (name === OPEN_EXAM) own.current?.querySelector<HTMLElement>(`${EXAM_ROW} button[aria-expanded]`)?.click();
    else if (name.startsWith(LAND)) {
      const n = Number(name.slice(LAND.length)) + 1;
      setLanded((now) => Math.max(now, n));
    }
  }, []);
  const onRestart = useCallback(() => {
    setPhase('none');
    setLanded(0);
  }, []);
  const { windowRef, pageRef, take } = useCardRecording({ reel: CALENDAR_REEL, playing, onAct, onRestart });

  // At rest (behind the front card, or under reduced motion) the calendar
  // stands where the recording gets to: the syllabus read, the Agenda full.
  const reduced = useReducedMotion();
  const resting = !playing || !!reduced;
  const shown = resting ? BATCHES.length : landed;
  const assignments = useMemo(() => {
    const ids = new Set(BATCHES.slice(0, shown).flat());
    return SYLLABUS_DATES.filter((a) => ids.has(a.id));
  }, [shown]);

  return (
    <RecordingWindow label={CALENDAR_LABEL} scale="[zoom:0.5]" windowRef={windowRef} pageRef={pageRef} className="px-2" pageClassName={cn(ROOM, LANDS)}>
      <UserContext.Provider value={NO_USER}>
        {/* A take, or a change between resting and playing, is a fresh page
            (it comes in softly). */}
        <div key={`${take}:${resting}`} ref={own} className="relative min-h-[760px] bg-bg [transition:opacity_300ms_var(--ease-out)] starting:opacity-0">
          <CalendarV2
            assignments={assignments}
            courses={COURSES}
            now={CALENDAR_TODAY}
            googleConnected={false}
            importingGoogle={false}
            disconnectArmed={false}
            onImportSyllabus={() => setPhase('reading')}
            onConnectGoogle={none}
            onSyncGoogle={none}
            onViewGoogleEvents={none}
            onDisconnectGoogle={none}
            onExportCsv={none}
            onReload={none}
            recording={CALENDAR_SAMPLE}
          />
          <ImportSheet phase={resting ? 'none' : phase} />
        </div>
      </UserContext.Provider>
    </RecordingWindow>
  );
}
