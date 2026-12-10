import dynamic from 'next/dynamic';
import { cn } from '@/lib/cn';
import { RECORDING_WINDOW } from './recording/RecordingWindow';

/** The recording's frame while its chunk loads: the window's size. */
const PLACEHOLDER = cn('w-full max-w-[420px] rounded-lg border border-moss-100 bg-bg-panel shadow-md', RECORDING_WINDOW);

const FlashcardsRecording = dynamic(() => import('./flashcards/FlashcardsRecording').then((m) => m.FlashcardsRecording), {
  ssr: false,
  loading: () => <div className={PLACEHOLDER} />,
});

/** Flashcards in the app's own page (owner, 2026-12-09: every card shows
 *  the actual UI, in use): the MA 242 "Due today" deck played from the
 *  home, each card turned over and rated until the deck is complete
 *  (./flashcards/FlashcardsRecording). It plays while its card is at the
 *  front and stands at the home's top otherwise. */
export function Flashcards({ playing }: { playing: boolean }) {
  return <FlashcardsRecording playing={playing} />;
}
