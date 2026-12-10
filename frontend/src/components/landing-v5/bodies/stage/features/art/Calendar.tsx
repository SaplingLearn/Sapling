import dynamic from 'next/dynamic';
import { RECORDING_WINDOW } from './recording/RecordingWindow';

const CalendarRecording = dynamic(() => import('./calendar/CalendarRecording').then((m) => m.CalendarRecording), {
  ssr: false,
  loading: () => <div className={`${RECORDING_WINDOW} w-full max-w-[420px]`} />,
});

/** The app's own calendar on MA 242's syllabus, played as a recording
 *  (./calendar/CalendarRecording): the syllabus imported, October filling
 *  with its dates, Exam 2 opened. It plays while its card is at the front
 *  and waits at its first frame otherwise. */
export function Calendar({ playing }: { playing: boolean }) {
  return <CalendarRecording playing={playing} />;
}
