/**
 * The replay's one control, in the proof's title row: Pause while it plays,
 * Play while paused, Play again at the end. One button whose word changes, so
 * focus on it survives every press. A small glyph leads the word; on a
 * coarse pointer the box is 44 px tall, on a fine one an overlay widens the
 * target past the word without moving the row.
 *
 * `ghost`: the same box, unseen, in the copy that holds the panel's height.
 */
import { Pause, Play, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/cn';

export type ReplayState = 'playing' | 'paused' | 'done';

const WORD: Record<ReplayState, string> = { playing: 'Pause', paused: 'Play', done: 'Play again' };
const GLYPH = { playing: Pause, paused: Play, done: RotateCcw } as const;

const BOX =
  "relative inline-flex min-w-[72px] shrink-0 items-center whitespace-nowrap justify-center gap-1.5 rounded-full border border-border bg-bg px-2.5 py-1 text-sm font-semibold text-brand-forest after:absolute after:inset-x-[-6px] after:inset-y-[-8px] after:content-[''] [@media(pointer:coarse)]:min-h-11";

export function ReplayControl({ state, onPress, ghost = false }: { state: ReplayState; onPress?: () => void; ghost?: boolean }) {
  const Glyph = GLYPH[state];
  const inner = (
    <>
      <Glyph aria-hidden className="size-3 shrink-0" strokeWidth={2.5} />
      {WORD[state]}
    </>
  );
  if (ghost) return <span className={BOX}>{inner}</span>;
  return (
    <button
      type="button"
      data-testid="guardrails-replay"
      data-state={state}
      onClick={onPress}
      className={cn(
        BOX,
        'cursor-pointer [transition:background-color_var(--dur)_var(--ease-out),border-color_var(--dur)_var(--ease-out)] hover:border-brand-forest hover:bg-bg-panel',
      )}
    >
      {inner}
    </button>
  );
}
