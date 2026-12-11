import dynamic from 'next/dynamic';
import { cn } from '@/lib/cn';
import { RECORDING_WINDOW } from './recording/RecordingWindow';

const GradesRecording = dynamic(() => import('./grades/GradesRecording').then((m) => m.GradesRecording), {
  ssr: false,
  loading: () => <div className={cn(RECORDING_WINDOW, 'w-full max-w-[420px]')} />,
});

/** MA 242's gradebook in the app's own course screen, played as a
 *  recording (./grades/GradesRecording): a Gradescope sync brings in Exam 1
 *  and the grade goes up a letter, the new row is in Graded work, and the
 *  predictor tries a score on the final. It plays while its card is at the
 *  front and waits at the page's top otherwise. */
export function Grades({ playing }: { playing: boolean }) {
  return <GradesRecording playing={playing} />;
}
