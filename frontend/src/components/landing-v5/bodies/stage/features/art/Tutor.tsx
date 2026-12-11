import dynamic from 'next/dynamic';
import { cn } from '@/lib/cn';
import { RECORDING_WINDOW } from './recording/RecordingWindow';

/** The window's frame while the recording's chunk loads (RecordingWindow's). */
const PLACEHOLDER = cn('w-full max-w-[420px] rounded-lg border border-moss-100 bg-bg-panel shadow-md', RECORDING_WINDOW);

const TutorRecording = dynamic(() => import('./tutor/TutorRecording').then((m) => m.TutorRecording), {
  ssr: false,
  loading: () => <div className={PLACEHOLDER} />,
});

/** The app's Tutor screen on one chat about eigenvalues, played like a
 *  screen recording (./tutor/TutorRecording): a question typed and sent,
 *  the tutor searching the student's files, a reply from the Lecture 14
 *  slides that ends on a question, the student's answer and the tutor's
 *  follow-up. It plays while its card is at the front and waits at the
 *  chat's opening otherwise. */
export function Tutor({ playing }: { playing: boolean }) {
  return <TutorRecording playing={playing} />;
}
