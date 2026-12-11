/**
 * The journal front's two kinds of story (tail/StageJournal).
 *
 * LeadStory: the feature. A large picture that drifts slowly in its frame
 * as the page scrolls (journal.module.css), then a title one step under the
 * section's statement, the meta line under it, the excerpt and the read time.
 *
 * SideStory: a rail entry. A small picture beside the title, the meta line
 * under it and the read time; the excerpt only where the rail has room for it.
 *
 * Each is one link to its article. Its accessible name is the title; the
 * meta line describes it, so a screen reader hears "Why we built Sapling,
 * Founding, 12 Jun 2026" rather than the whole card run together.
 */
import Link from 'next/link';
import { ArticleArt } from '@/components/journal/ArticleArt';
import { cn } from '@/lib/cn';
import type { Post } from '@/lib/landing/content';
import { SENTENCE } from '@/components/landing-v5/kit/typography';
import { ART_FRAME, ART_ZOOM, Meta, ReadTime, STORY_LINK, TITLE } from './parts';
import styles from './journal.module.css';

export function LeadStory({ post }: { post: Post }) {
  const id = `journal-${post.slug}`;
  return (
    <Link
      href={`/news/${post.slug}`}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-meta`}
      className={cn(STORY_LINK, 'flex flex-col gap-6')}
    >
      <div className={cn(ART_FRAME, 'aspect-[3/2] rounded-xl')}>
        <div className={ART_ZOOM}>
          <div className={cn('absolute inset-x-0 top-[-6%] bottom-[-6%]', styles.drift)}>
            <ArticleArt art={post.art} variant="hero" sizes="(max-width: 1023px) 92vw, 680px" />
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <h3 id={`${id}-title`} className={cn(TITLE, 'text-[length:clamp(1.75rem,_2.5vw,_2.375rem)] leading-[1.1]')}>
          {post.title}
        </h3>
        <Meta post={post} id={`${id}-meta`} />
        <p className={cn(SENTENCE, 'max-w-[46ch]')}>{post.excerpt}</p>
        <ReadTime time={post.time} className="mt-1" />
      </div>
    </Link>
  );
}

export function SideStory({ post }: { post: Post }) {
  const id = `journal-${post.slug}`;
  return (
    <Link
      href={`/news/${post.slug}`}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-meta`}
      className={cn(
        STORY_LINK,
        'grid grid-cols-[minmax(0,_7.5rem)_minmax(0,_1fr)] items-start gap-x-4 sm:grid-cols-[minmax(0,_11rem)_minmax(0,_1fr)] sm:gap-x-6',
      )}
    >
      {/* The plate label is for a card-sized drawing; at thumbnail size it
          is clipped mid-word, so the thumbnail shows the drawing alone. */}
      <div className={cn(ART_FRAME, 'aspect-[4/3] rounded-lg [&_span]:hidden')}>
        <div className={ART_ZOOM}>
          <ArticleArt art={post.art} sizes="(max-width: 639px) 120px, 176px" />
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <h3 id={`${id}-title`} className={cn(TITLE, 'text-[length:clamp(1.2rem,_1.6vw,_1.5rem)] leading-[1.18]')}>
          {post.title}
        </h3>
        <Meta post={post} id={`${id}-meta`} />
        <p className="m-0 hidden text-[15px] leading-[1.6] text-moss-700 text-pretty xl:block">{post.excerpt}</p>
        <ReadTime time={post.time} className="mt-1" />
      </div>
    </Link>
  );
}
