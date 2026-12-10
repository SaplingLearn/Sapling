'use client';

import { cn } from '@/lib/cn';
import { READ } from '../../../squirrel/poses/read';
import { Squirrel } from '../../../squirrel/Squirrel';

const SQUIRREL = { read: READ };

/** Sapling's squirrel reading on the frame's top edge, near its right
 *  corner: it nods along with its book now and then. Its parent is the
 *  frame's box (relative). `small` for the stacked layout, where it sits
 *  under the heading's end, and only from 640 px: on a phone the heading
 *  runs the screen's width. Decorative. */
export function Reader({ small = false }: { small?: boolean }) {
  return (
    <Squirrel
      pose="read"
      poses={SQUIRREL}
      testId="squirrel-guide"
      className={cn('absolute bottom-full w-auto', small ? 'right-3 h-16 max-sm:hidden' : 'right-[6%] h-[clamp(64px,_7.4vw,_112px)]')}
    />
  );
}
