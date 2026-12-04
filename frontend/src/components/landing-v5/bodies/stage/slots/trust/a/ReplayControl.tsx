/**
 * The replay's one control, in the proof's title row beside "Replay of a
 * sample session": Pause while it plays, Play while paused, Play again at
 * the end. A round glyph button of one size in every state, so the title row
 * never re-wraps when the replay ends, and one button, so focus on it
 * survives every press. Its name is the word (aria-label, and a title for a
 * pointer). On a coarse pointer it is 44 px; on a fine one an overlay widens
 * the target without moving the row.
 */
import { Pause, Play, RotateCcw } from 'lucide-react';

export type ReplayState = 'playing' | 'paused' | 'done';

const NAME: Record<ReplayState, string> = { playing: 'Pause', paused: 'Play', done: 'Play again' };
const GLYPH = { playing: Pause, paused: Play, done: RotateCcw } as const;

const BOX =
  "relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-bg text-brand-forest [transition:background-color_var(--dur)_var(--ease-out),border-color_var(--dur)_var(--ease-out)] after:absolute after:-inset-2 after:content-[''] hover:border-brand-forest hover:bg-bg-panel [@media(pointer:coarse)]:size-11";

export function ReplayControl({ state, onPress }: { state: ReplayState; onPress: () => void }) {
  const Glyph = GLYPH[state];
  return (
    <button
      type="button"
      data-testid="guardrails-replay"
      data-state={state}
      aria-label={NAME[state]}
      title={NAME[state]}
      onClick={onPress}
      className={BOX}
    >
      <Glyph aria-hidden className="size-3.5" strokeWidth={2.25} />
    </button>
  );
}
