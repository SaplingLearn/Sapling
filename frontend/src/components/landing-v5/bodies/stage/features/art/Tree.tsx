import dynamic from 'next/dynamic';
import { RECORDING_WINDOW } from './recording/RecordingWindow';

const TreeRecording = dynamic(() => import('./tree/TreeRecording').then((m) => m.TreeRecording), {
  ssr: false,
  loading: () => <div className={RECORDING_WINDOW} />,
});

/** MA 242's knowledge tree in the app's own graph and concept card, played
 *  as a recording (./tree/TreeRecording): Eigenvalues lights its
 *  neighbours, its card opens, a quiz lands and it turns from struggling to
 *  learning, and Diagonalization is next. It plays while its card is at the
 *  front and waits at the tree, still, otherwise. */
export function Tree({ playing }: { playing: boolean }) {
  return <TreeRecording playing={playing} />;
}
