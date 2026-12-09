'use client';

/**
 * The journal, back on the stage page before the answers: a front page, not
 * three identical cards (research_notes/Landing variants/journal-research.md).
 *
 * One lead story large, its picture drifting slowly in its frame as the page
 * scrolls; the other two as a rail beside it (under it on a phone), each a
 * small picture and its title. The same articles, words and art as the
 * classic landing's Journal (POSTS, ArticleArt), rescaled.
 *
 * The lead is the founding story whenever it is among the three: its photo
 * is the four of us, under a heading that says "From the team".
 * The rail keeps POSTS's order (newest first). No sign-up here: the closing
 * call to action after the answers is the page's one; a quiet link to every
 * story stands at the header's right (at the end, on a phone).
 */
import Link from 'next/link';
import { useRef } from 'react';
import { ENTER, useEntrance } from '@/components/landing-v5/kit/Entrance';
import { D3, SENTENCE, WRAP } from '@/components/landing-v5/kit/typography';
import { fitOneLine } from '@/components/landing-v5/kit/oneLine';
import { cn } from '@/lib/cn';
import { POSTS } from '@/lib/landing/content';
import { ACORN } from '../../../squirrel/poses/acorn';
import { Squirrel } from '../../../squirrel/Squirrel';
import { HALF_SEAMS } from '../seams';
import { LeadStory, SideStory } from './journal/Stories';

/** The story that leads, when it is among the latest three. */
const LEAD_SLUG = 'why-we-built-sapling';

const SQUIRREL = { acorn: ACORN };

function AllStories({ className }: { className?: string }) {
  return (
    <Link
      href="/news"
      className={cn(
        'group inline-flex items-center gap-2 rounded-xs text-lg font-semibold text-brand-forest underline decoration-brand-forest/35 underline-offset-4',
        '[transition:text-decoration-color_var(--dur)_var(--ease-out)] hover:decoration-brand-forest',
        'outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
        className,
      )}
    >
      All stories
      <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="[transition:translate_var(--dur)_var(--ease-out)] group-hover:translate-x-[3px]">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </Link>
  );
}

export function StageJournal() {
  const copy = useRef<HTMLDivElement>(null);
  useEntrance(copy);
  const lead = POSTS.find((p) => p.slug === LEAD_SLUG) ?? POSTS[0];
  const rail = POSTS.filter((p) => p !== lead);
  if (!lead) return null;
  return (
    <section id="journal" aria-labelledby="journal-title" className={cn('relative z-1', HALF_SEAMS)}>
      <div className={WRAP}>
        <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between sm:gap-12">
          <div ref={copy} className={cn(ENTER.group, 'flex flex-col gap-4')}>
            <h2 id="journal-title" ref={fitOneLine} className={cn(D3, ENTER.statement)}>
              From the team
            </h2>
            <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[46ch]')}>
              Four students building Sapling
            </p>
          </div>
          <AllStories className="max-sm:hidden shrink-0 sm:mb-1.5" />
        </header>

        <div className="relative mt-[clamp(36px,_5.5vh,_56px)] grid gap-y-10 border-t border-moss-200 pt-[clamp(28px,_4.5vh,_44px)] lg:grid-cols-[minmax(0,_7fr)_minmax(0,_5fr)] lg:gap-x-0">
          {/* Sapling's squirrel, nibbling its acorn on the rule: over the
              rail's line on a wide window, clear of "All stories" on a
              tablet, at the right on a phone. */}
          <Squirrel
            pose="acorn"
            poses={SQUIRREL}
            centred
            testId="squirrel-journal"
            className="absolute bottom-full right-2 h-[clamp(64px,_7vw,_104px)] w-auto sm:right-[34%] lg:right-auto lg:left-[58.333%] lg:-translate-x-1/2"
          />
          <div className="lg:pr-12 xl:pr-14">
            <LeadStory post={lead} />
          </div>
          <ul className="m-0 flex list-none flex-col p-0 lg:border-l lg:border-moss-200 lg:pl-10 xl:pl-12">
            {rail.map((post, i) => (
              <li key={post.slug} className={cn('border-t border-moss-200 py-7', i === 0 && 'lg:border-t-0 lg:pt-0')}>
                <SideStory post={post} />
              </li>
            ))}
          </ul>
        </div>

        <AllStories className="mt-4 sm:hidden" />
      </div>
    </section>
  );
}
