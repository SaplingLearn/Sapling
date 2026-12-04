'use client';

/**
 * The row of tiles and its foot. The row is a native horizontal scroller
 * that starts on the page's measure (its leading inset is the kit's WRAP
 * gutter, so the first tile lines up with the statement above) and runs off
 * the right edge of the window, the next tile always peeking. The scroller
 * is a named region and the section's one tab stop in the row (the arrows,
 * Home and End walk it; see useRail). It has no scrollbar: the foot says
 * where the row stands (a hairline with a short thumb that travels it) and
 * carries two paddles at the measure's right edge. Both keep clear of the
 * page's fixed header when focus scrolls them in (scroll-margin).
 *
 * Snapping is mandatory on a touch screen (a swipe lands on a tile) and off
 * on a fine pointer: a trackpad's swipe or a wheel ends where the hand let
 * go, never pulled back to where it started; a mouse drag settles on a tile
 * itself, in the drag's direction (useRail), and the paddles and keys land
 * on tile starts. Every piece mounts when the row first comes within a
 * screen (one chunk, pieces.tsx).
 */
import dynamic from 'next/dynamic';
import { useRef, type ComponentType } from 'react';
import { WRAP, useStage } from '../../../../../kit';
import { cn } from '@/lib/cn';
import { Tile } from './Tile';
import { TILES, type TileKey } from './tiles';
import { useRail } from './useRail';

type PieceName = 'RoadmapPiece' | 'TodayPiece' | 'LibraryPiece' | 'DailyPiece';

const piece = (name: PieceName) => dynamic(() => import('./pieces').then((m) => m[name]), { ssr: false, loading: () => null });

const PIECES: Record<TileKey, ComponentType> = {
  roadmap: piece('RoadmapPiece'),
  today: piece('TodayPiece'),
  library: piece('LibraryPiece'),
  daily: piece('DailyPiece'),
};

/** The leading and trailing inset, and the snap's: where WRAP's content
 *  starts at this window width (half the room past its 1240 px, plus its
 *  gutter). Spelled out whole so Tailwind sees each class. */
const INSET =
  'pl-[max(calc((100%_-_1240px)/2_+_max(4.2vw,_22px)),_max(4.2vw,_22px))] pr-[max(calc((100%_-_1240px)/2_+_max(4.2vw,_22px)),_max(4.2vw,_22px))] scroll-pl-[max(calc((100%_-_1240px)/2_+_max(4.2vw,_22px)),_max(4.2vw,_22px))]';

const ROW = cn(
  'relative scroll-mt-24 overflow-x-auto overscroll-x-contain py-3',
  INSET,
  'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
  'snap-x snap-mandatory [@media(pointer:fine)]:snap-none',
  '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
  '[@media(pointer:fine)]:cursor-grab data-[dragging]:cursor-grabbing data-[dragging]:select-none',
);

function Paddle({ dir, off, onGo, controls }: { dir: 1 | -1; off: boolean; onGo: () => void; controls: string }) {
  return (
    <button
      type="button"
      aria-controls={controls}
      aria-disabled={off || undefined}
      aria-label={dir === 1 ? 'Next' : 'Previous'}
      onClick={off ? undefined : onGo}
      className={cn(
        'grid size-11 shrink-0 cursor-pointer touch-manipulation place-items-center rounded-full border-0 bg-moss-75 text-moss-900',
        'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
        'transition-[background-color,opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
        '[@media(hover:hover)]:hover:bg-moss-100 active:scale-[0.96]',
        'aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:active:scale-100 [@media(hover:hover)]:aria-disabled:hover:bg-moss-75',
      )}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className={cn(dir === -1 && 'rotate-180')}>
        <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** The region's name. */
const LABEL = 'App screens: roadmap, today, library, daily goal';

export function Rail({ id }: { id: string }) {
  const { railRef, thumbRef, ends, go, handlers } = useRail();
  const nearRef = useRef<HTMLDivElement>(null);
  const { seen } = useStage(nearRef);
  const rowId = `${id}-row`;
  return (
    <div ref={nearRef}>
      <div
        ref={railRef}
        id={rowId}
        role="region"
        aria-label={LABEL}
        tabIndex={0}
        className={ROW}
        onDragStart={(e) => e.preventDefault()}
        {...handlers}
      >
        {/* Safari drops a list's role when its markers are hidden. */}
        <ul role="list" className="m-0 flex w-max list-none gap-3 p-0 sm:gap-5">
          {TILES.map((tile) => {
            const Piece = PIECES[tile.key];
            return (
              <Tile key={tile.key} tile={tile} mount={seen}>
                <Piece />
              </Tile>
            );
          })}
        </ul>
      </div>
      <div className={cn(WRAP, 'mt-6 flex scroll-mt-24 items-center gap-6 sm:mt-8')}>
        <span aria-hidden className="relative h-0.5 flex-1 overflow-hidden rounded-full bg-moss-100">
          <span ref={thumbRef} className="absolute inset-y-0 left-0 w-16 rounded-full bg-moss-700" />
        </span>
        <div className="flex gap-2">
          <Paddle dir={-1} off={ends.start} onGo={() => go(-1)} controls={rowId} />
          <Paddle dir={1} off={ends.end} onGo={() => go(1)} controls={rowId} />
        </div>
      </div>
    </div>
  );
}
