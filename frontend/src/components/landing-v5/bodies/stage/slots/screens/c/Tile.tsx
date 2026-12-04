'use client';

/**
 * One tile of the rail: a solid ground (the stage's moss, a step off the
 * page) holding one page's telling detail at the app's own size, and under
 * it a caption with a bold lead-in. The tile is a figure, focusable so a
 * keyboard can walk the rail (useRail moves focus on the arrows); its ring
 * is drawn round the ground, not the caption.
 *
 * The piece sits in a ProductFrame (illustrative: one named picture with a
 * one-sentence description, its inside inert), mounted as soon as the rail
 * is near (`eager`): the window's observer cannot see a tile past the
 * rail's clipped edge, so a frame left to mount itself would arrive empty as
 * it scrolled in. Once mounted it stays (offscreen `keep`).
 */
import { useId, type ReactNode } from 'react';
import { ProductFrame } from '../../../../../kit';
import { cn } from '@/lib/cn';
import type { TileSpec } from './tiles';

/** Tile sizes: phone first (most of the screen, the next one peeking; never
 *  under 296 px, what the narrowest piece needs at the app's size), then
 *  Apple's wide and narrow tiles. */
const SIZE: Record<TileSpec['size'], string> = {
  wide: 'w-[max(82vw,_296px)] sm:w-[min(696px,_82vw)]',
  narrow: 'w-[max(82vw,_296px)] sm:w-[372px]',
};

const CAPTION = 'm-0 mt-4 max-w-[34ch] text-[length:clamp(15px,_1.2vw,_17px)] leading-[1.45] text-moss-700 text-pretty sm:max-w-none';

export function Tile({ tile, mount, children }: { tile: TileSpec; mount: boolean; children: ReactNode }) {
  const captionId = useId();
  const centred = tile.layout === 'centre';
  return (
    <li data-tile={tile.key} className={cn('shrink-0 snap-start list-none', SIZE[tile.size])}>
      <figure tabIndex={0} aria-labelledby={captionId} className="group m-0 outline-none">
        <div
          className={cn(
            'relative h-[404px] overflow-hidden rounded-xl bg-moss-75 sm:h-[452px]',
            'group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-brand-forest group-focus-visible:[outline-style:solid]',
            centred && 'flex items-center justify-center',
          )}
        >
          <ProductFrame
            name={tile.name}
            summary={tile.summary}
            role="illustrative"
            touch="scroll-through"
            reserve={tile.place}
            size={centred ? 'grow' : 'fixed'}
            offscreen="keep"
            eager={mount}
            className={tile.frame}
            innerClassName={tile.inner}
            testid={`landing-screens-${tile.key}`}
          >
            {() => children}
          </ProductFrame>
        </div>
        <figcaption id={captionId} className={CAPTION}>
          <strong className="font-semibold text-moss-900">{tile.lead}</strong> {tile.line}
        </figcaption>
      </figure>
    </li>
  );
}
