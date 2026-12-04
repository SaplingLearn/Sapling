'use client';

/**
 * One tile of the rail: a solid ground (the stage's moss, a step off the
 * page) holding one corner of the app at the app's own size, and under it
 * a caption with a bold lead-in, Apple's caption-tile pattern. The tile is a
 * figure named by its caption; its picture is one image with a sentence
 * (ProductFrame `illustrative`: the inside inert). Tiles take no focus of
 * their own: the rail is the one stop, its arrows walk the tiles.
 *
 * The piece is mounted as soon as the rail is near (`eager`): the window's
 * observer cannot see a tile past the rail's clipped edge, so a frame left
 * to mount itself would arrive empty as it scrolled in. Once mounted it
 * stays (offscreen `keep`).
 */
import { useId, type ReactNode } from 'react';
import { ProductFrame } from '../../../../../kit';
import { cn } from '@/lib/cn';
import type { TileSpec } from './tiles';

/** Tile widths: phone first (most of the screen, the next one always
 *  peeking, even at 320 px), then the first tile and Apple's wide and
 *  narrow ones. */
const PHONE = 'w-[min(max(84vw,_296px),_calc(100vw_-_56px))]';
const SIZE: Record<TileSpec['size'], string> = {
  feature: cn(PHONE, 'sm:w-[min(580px,_80vw)]'),
  wide: cn(PHONE, 'sm:w-[min(696px,_82vw)]'),
  narrow: cn(PHONE, 'sm:w-[336px]'),
};

/** How the ground holds its piece (see TileSpec `layout`). */
const GROUND: Record<TileSpec['layout'], string | false> = {
  bleed: false,
  centre: 'flex items-center justify-center',
  'centre-sm': 'sm:flex sm:items-center sm:justify-center',
};

const CAPTION =
  'm-0 mt-5 max-w-[36ch] text-[length:clamp(15px,_1.2vw,_17px)] leading-[1.42] text-moss-500 text-pretty sm:pr-4';

export function Tile({ tile, mount, children }: { tile: TileSpec; mount: boolean; children: ReactNode }) {
  const captionId = useId();
  return (
    <li data-tile={tile.key} className={cn('shrink-0 snap-start list-none', SIZE[tile.size])}>
      <figure aria-labelledby={captionId} className="m-0">
        <div
          className={cn(
            'relative h-[420px] overflow-hidden rounded-xl bg-moss-75 sm:h-[468px]',
            GROUND[tile.layout],
          )}
        >
          <ProductFrame
            name={tile.name}
            summary={tile.summary}
            role="illustrative"
            touch="scroll-through"
            reserve={tile.place}
            size={tile.layout === 'bleed' ? 'fixed' : 'grow'}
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
