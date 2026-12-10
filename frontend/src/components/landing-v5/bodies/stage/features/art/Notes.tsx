import dynamic from 'next/dynamic';
import { RECORDING_WINDOW } from './recording/RecordingWindow';

const NotesRecording = dynamic(() => import('./notes/NotesRecording').then((m) => m.NotesRecording), {
  ssr: false,
  loading: () => <div className={RECORDING_WINDOW} />,
});

/** The Lecture 14 note in the app's own Notetaker, played as a recording
 *  (./notes/NotesRecording): typed and saved, its concepts linked with
 *  their tiers, summarized, and a quiz started on it. It plays while its
 *  card is at the front and waits at the note's start otherwise. */
export function Notes({ playing }: { playing: boolean }) {
  return <NotesRecording playing={playing} />;
}
