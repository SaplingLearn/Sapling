'use client';

/**
 * The dashboard, shown whole: right after "Fix a weak topic" has
 * followed one concept, a short silent loop of the real dashboard (recorded
 * from the app, scripts in the PR) under one centred statement. One big
 * framed screen, the page's widest picture.
 *
 * The clip plays on a loop while it is on screen and stops when it leaves,
 * with no visible control (owner, 2026-12-08: it runs continuously). WCAG
 * 2.2.2 still wants a way to pause anything that moves for more than five
 * seconds, so a Pause / Play is there for the keyboard: unseen until Tab
 * reaches it, then shown in the frame's corner. Under reduced motion, or
 * where the browser refuses to start it, it waits on its poster with its
 * Play shown until asked. The frame stands up from a slight lean as it
 * arrives (useReel), its one motion.
 *
 * Sapling's squirrel peeks over the frame's top edge, near its right
 * corner, and leans with it: now and then it ducks behind the edge and
 * comes back up. Decorative.
 */
import { Pause, Play } from 'lucide-react';
import { useRef } from 'react';
import { ENTER, useEntrance } from '@/components/landing-v5/kit/Entrance';
import { D2, SENTENCE, WRAP } from '@/components/landing-v5/kit/typography';
import { fitOneLine } from '@/components/landing-v5/kit/oneLine';
import { cn } from '@/lib/cn';
import { PEEK } from '../../../squirrel/poses/peek';
import { Squirrel } from '../../../squirrel/Squirrel';
import { HALF_SEAMS } from '../seams';
import { useReel } from './useReel';

/** The recording, in public/landing/: 22 s of the real dashboard on the
 *  seeded demo student (hovers on two concepts and a course, the mastery
 *  colours on and off, then the streak, plan and courses cards), H.264 at
 *  1920x1200, ending on its first frame so it loops without a seam. One
 *  format: every browser the landing supports plays H.264. */
const CLIP = '/landing/dashboard-reel';

const SQUIRREL = { peek: PEEK };

export function StageReel() {
  const copy = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  useEntrance(copy);
  const { playing, stuck, toggle } = useReel(frame, video);
  return (
    <section id="dashboard" aria-labelledby="dashboard-title" className={cn('relative z-1', HALF_SEAMS)}>
      <div className={WRAP}>
        <div ref={copy} className={cn(ENTER.group, 'flex flex-col items-center gap-5 text-center')}>
          <h2 id="dashboard-title" ref={fitOneLine} className={cn(D2, ENTER.statement)}>
            Your plan for today
          </h2>
          <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[44ch] text-balance')}>
            Sapling picks what to study first
          </p>
        </div>

        <div className="mt-[clamp(40px,_7vh,_72px)] [perspective:1600px]">
          {/* The frame and the squirrel on its edge lean as one. */}
          <div ref={frame} className="relative origin-[50%_100%] will-change-transform">
            <Squirrel
              pose="peek"
              poses={SQUIRREL}
              shadow={false}
              testId="squirrel-dashboard"
              // On the edge: nothing of it shows below the frame's top.
              className="absolute bottom-full right-[9%] h-[clamp(56px,_7.6vw,_116px)] w-auto [clip-path:inset(-80%_-80%_0_-80%)]"
            />
            <div className="relative overflow-hidden rounded-xl border border-moss-200 bg-bg-panel shadow-lg">
              <video
                ref={video}
                className="block aspect-[16/10] w-full bg-bg-subtle object-cover object-top"
                muted
                loop
                playsInline
                preload="metadata"
                poster={`${CLIP}-poster.webp`}
                aria-label="The Sapling dashboard: a student's courses, their knowledge map and what to study next"
              >
                <source src={`${CLIP}.mp4`} type="video/mp4" />
              </video>
              <button
                type="button"
                onClick={toggle}
                aria-label={playing ? 'Pause the dashboard video' : 'Play the dashboard video'}
                className={cn(
                  'absolute grid place-items-center rounded-full border border-moss-200 bg-bg-panel/90 text-moss-900 shadow-sm backdrop-blur-sm',
                  // Keyboard only: unseen and unclickable in the corner until
                  // Tab reaches it. Stuck on its poster (useReel), it is a
                  // large Play in the middle: in the corner it sat on the
                  // recorded dashboard's own zoom bar and read as part of it.
                  stuck
                    ? 'inset-0 m-auto size-16 shadow-md'
                    : 'right-3 bottom-3 size-10 pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100',
                  '[transition:background-color_var(--dur)_var(--ease-out),scale_var(--dur)_var(--ease-out),opacity_var(--dur)_var(--ease-out)] hover:bg-bg-panel active:scale-95',
                  'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
                )}
              >
                {playing ? <Pause aria-hidden size={16} strokeWidth={2.2} /> : <Play aria-hidden size={stuck ? 26 : 16} strokeWidth={2.2} className={cn(stuck && 'translate-x-0.5')} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
