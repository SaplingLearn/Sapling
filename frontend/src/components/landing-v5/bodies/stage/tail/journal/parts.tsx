/**
 * What every story on the journal front shares (tail/StageJournal): the
 * link's focus ring, the meta line (tag, then date), the title's hover
 * underline and the read time. Words exactly as the landing posts give them; only the
 * read time's case follows the page (sentence case, no tracked capitals).
 */
import { cn } from '@/lib/cn';
import type { Post } from '@/lib/landing/content';

/** One link per story: a clear ring for the keyboard, none for the mouse. */
export const STORY_LINK = cn(
  'group relative block rounded-lg text-inherit no-underline outline-none',
  'focus-visible:outline-2 focus-visible:outline-offset-[6px] focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
);

/** The art's frame. `overflow-clip`, not hidden: a hidden overflow is a
 *  scroll container, and the lead's view timeline would bind to it. */
export const ART_FRAME = 'relative w-full overflow-clip bg-moss-75';

/** The art's slow hover zoom (on a wrapper of its own, so it never fights
 *  the lead's scroll drift for the transform). */
export const ART_ZOOM =
  'absolute inset-0 [transition:scale_900ms_var(--ease-out)] group-hover:scale-[1.03] motion-reduce:group-hover:scale-100';

/** A title: the page's display face; on hover an underline draws in. A
 *  word wider than its column breaks (a rail title sits in 140 px beside
 *  its picture on a 320 px phone, and "Orthogonalization" is wider): it ran
 *  off the screen's edge. Words that fit are never broken. */
export const TITLE = cn(
  'm-0 font-display font-semibold tracking-[-0.015em] text-moss-900 text-balance [overflow-wrap:anywhere]',
  'underline decoration-transparent decoration-[0.06em] underline-offset-[0.16em]',
  '[transition:text-decoration-color_var(--dur)_var(--ease-out)] group-hover:decoration-brand-forest/45',
);

export function Meta({ post, id, className }: { post: Post; id?: string; className?: string }) {
  return (
    <p id={id} className={cn('m-0 flex flex-wrap items-baseline gap-x-2 font-sans text-base leading-[1.4]', className)}>
      <span className="font-semibold text-brand-forest">{post.tag}</span>
      <span aria-hidden className="text-moss-500">·</span>
      <span className="text-moss-500">{post.date}</span>
    </p>
  );
}

export function ReadTime({ time, className }: { time: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 font-sans text-base font-semibold text-brand-forest', className)}>
      Read · {time}
      <svg
        aria-hidden
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="[transition:translate_var(--dur)_var(--ease-out)] group-hover:translate-x-[3px]"
      >
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </span>
  );
}
