import dynamic from 'next/dynamic';
import { RECORDING_WINDOW } from './recording/RecordingWindow';

/** The frame's room while the recording's chunk loads. */
const Placeholder = () => <div className={`w-full max-w-[420px] ${RECORDING_WINDOW}`} />;

const QuizRecording = dynamic(() => import('./quiz/QuizRecording').then((m) => m.QuizRecording), {
  ssr: false,
  loading: Placeholder,
});

/** A quiz on Eigenvalues in the app's own quiz screens, played like a
 *  screen recording (./quiz/QuizRecording): two answers marked right, a
 *  harder one missed and explained, and the results moving the concept. It
 *  plays while its card is at the front and waits at its first question
 *  otherwise. */
export function Quiz({ playing }: { playing: boolean }) {
  return <QuizRecording playing={playing} />;
}
