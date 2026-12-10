/**
 * The recording's pointer (the dashboard recording's arrow, reel/
 * DashboardRecording): where the student's mouse is. It is drawn in the
 * page, at the page's scale, but held still on screen while the page
 * scrolls under it (the outer layer undoes the page's `--rec-y`), the way a
 * mouse stays put while a page is wheeled. It glides between the places it
 * is sent, follows a drag exactly, and rings where it presses.
 */
import { cn } from '@/lib/cn';

export interface PointerState {
  /** Where its tip is, in page px from the page's top left (the page held
   *  at its top: the layer below adds the scroll back). */
  x: number;
  y: number;
  /** Glides to a new place (else follows it at once, as in a drag). */
  glide: boolean;
  /** Held down. */
  down: boolean;
  /** Presses so far: each one rings once. */
  presses: number;
  /** The page's scale (its `zoom`), to undo its scroll in page px. */
  zoom: number;
}

/** Where it rests at the start of each take: over the composition, out of
 *  the way of the buttons it goes to. */
export const POINTER_REST: PointerState = { x: 560, y: 470, glide: false, down: false, presses: 0, zoom: 1 };

function Arrow() {
  return (
    <svg aria-hidden width="30" height="42" viewBox="0 0 20 28" className="block overflow-visible [filter:drop-shadow(0_1.5px_2px_rgb(0_0_0/0.35))]">
      <path d="M2 2 L2 22.5 L7.1 17.6 L10.6 25.6 L14 24.1 L10.5 16.3 L17.4 16.3 Z" className="fill-text stroke-bg-panel" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function Pointer({ state }: { state: PointerState }) {
  const { x, y, glide, down, presses, zoom } = state;
  return (
    <div aria-hidden className="pointer-events-none absolute left-0 top-0 z-20" style={{ translate: `0 calc(var(--rec-y, 0) * ${(1 / zoom).toFixed(4)}px)` }}>
      <div className={cn('absolute left-0 top-0', glide && '[transition:translate_640ms_var(--ease-in-out)]')} style={{ translate: `${x.toFixed(1)}px ${y.toFixed(1)}px` }}>
        {presses > 0 && (
          <span
            key={presses}
            className="absolute -left-5 -top-5 size-10 rounded-full border-[3px] border-accent opacity-0 [scale:1.4] [transition:scale_520ms_var(--ease-out),opacity_520ms_var(--ease-out)] starting:opacity-90 starting:[scale:0.3]"
          />
        )}
        <span className={cn('block origin-top-left [transition:scale_120ms_var(--ease-out)]', down ? '[scale:0.86]' : '[scale:1]')}>
          <Arrow />
        </span>
      </div>
    </div>
  );
}
