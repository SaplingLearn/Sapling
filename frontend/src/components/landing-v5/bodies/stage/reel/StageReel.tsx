'use client';

/**
 * The app, shown whole: right after "Fix a weak topic" has followed one
 * concept, the app's own frame (sidebar and page) on a sample student,
 * played like a short screen recording (DashboardRecording: a pointer opens
 * a concept's card on the dashboard, takes it to the tutor with the card's
 * Learn, and comes back by the sidebar), under one centred statement. One big framed
 * screen, the page's widest picture. Not a video: the page is drawn live,
 * so it is sharp at any size and always the app's current look.
 *
 * It plays on a loop while it is on screen and goes back to its start when
 * it leaves, with no visible control (owner, 2026-12-08: it runs
 * continuously). WCAG 2.2.2 still wants a way to pause anything that moves
 * for more than five seconds, so a Pause / Play is there for the keyboard:
 * unseen until Tab reaches it, then shown under the frame's corner. Under
 * reduced motion it stands still at its start until asked. The recording
 * is its own chunk, loaded as the frame comes near; until then the frame
 * holds the stage's plain wash. The frame stands up from a slight lean as
 * it arrives (useReel), its one motion.
 *
 * Sapling's squirrel peeks over the frame's top edge, near its right
 * corner, and leans with it: now and then it ducks behind the edge and
 * comes back up. Decorative.
 */
import { Pause, Play } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRef } from 'react';
import { ENTER, useEntrance } from '@/components/landing-v5/kit/Entrance';
import { D2, SENTENCE, WRAP } from '@/components/landing-v5/kit/typography';
import { fitOneLine } from '@/components/landing-v5/kit/oneLine';
import { cn } from '@/lib/cn';
import { PEEK } from '../../../squirrel/poses/peek';
import { Squirrel } from '../../../squirrel/Squirrel';
import { HALF_SEAMS } from '../seams';
import { useReel } from './useReel';

const DashboardRecording = dynamic(() => import('./DashboardRecording').then((m) => m.DashboardRecording), { ssr: false });

const SQUIRREL = { peek: PEEK };

/**
 * The hold (owner, 2026-12-09: scrolling slows over the recording; it does
 * not stop, and the statement and the frame are held together, centred in
 * the window). On a window that pins (usePinnedLoop's question, in CSS, so
 * the page is one height from the first paint):
 *
 *   block   one window tall and sticky: it stays while the runway under it
 *           scrolls by;
 *   body    the statement and the frame, centred in it. useReel moves it
 *           up through the block as the runway goes, at HOLD_SPEED of the
 *           scroll, so the page slows over the recording and never stops:
 *           a little under centre as the hold begins, a little over as it
 *           ends, centred half way;
 *   slot    the room the frame may take under the statement: the frame is
 *           as wide as a 3:2 frame can be in it (`cqw`, `cqh`), so the
 *           statement and the whole frame show together. The slot is no
 *           taller than the widest frame, so on a tall window the pair is
 *           still centred;
 *   frame   sizes the squirrel on its edge (its own container).
 *
 * No runway on a short or narrow window or under reduced motion: there
 * every class below is off and the page is as it was.
 */
/* Written out in full: Tailwind only builds classes it can read literally
   (the media query is usePinnedLoop's PIN_QUERY with motion allowed; a test
   holds them together). */
const HOLD = {
  block: '[@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:sticky [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:top-0 [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:flex [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:h-screen [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:flex-col [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:py-[4vh]',
  body: '[@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:flex [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:min-h-0 [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:flex-1 [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:flex-col [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:justify-center [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:will-change-[translate]',
  slot: '[@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:mt-[clamp(20px,_4vh,_48px)] [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:flex [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:min-h-0 [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:flex-1 [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:justify-center [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:[container-type:size] [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:max-h-[min(934px,_61vw)]',
  frame: '[@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:w-[min(100cqw,_150cqh)] [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:shrink-0 [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:[container-type:inline-size]',
  squirrel: '[@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:h-[8.3cqw]',
  runway: 'hidden [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:block [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:h-[80vh]',
};

/** The hold's classes, for the test that holds them to PIN_QUERY. */
export const REEL_HOLD = HOLD;

/**
 * The frame off the hold. A laptop's window is 3:2, and so is the frame from
 * a tablet up. A phone's frame is too narrow to show that window whole (its
 * words would be 3 px tall), so the recording shows a part of it there and
 * follows the pointer (./camera), and on a phone held upright the frame
 * stands taller, 3:4, to give that picture room. Held sideways it keeps the
 * laptop's shape: a tall frame in a wide, short window was a 200 px strip.
 * Either way the frame is never taller than the window it is read in: its
 * width is held to what its shape allows in 86% of the window's height.
 */
const FRAME = {
  shape: 'aspect-[3/2] max-sm:portrait:aspect-[3/4]',
  fits: 'max-w-[129svh] max-sm:portrait:max-w-[64.5svh]',
};

/** The frame's classes, for the tests. */
export const REEL_FRAME = FRAME;

/**
 * The squirrel on the frame's top edge, off the hold, and the gap between
 * the sentence and the frame it stands in.
 *
 * On a wide frame the squirrel stands out past the sentence's last word,
 * and the gap is the page's own. A narrow frame puts it under the
 * sentence's words: under 640 px wide, and in a window 560 px tall or less,
 * where the frame is held to the window's height (a phone held sideways).
 * There the gap is the squirrel's height and 16 px, or it rose into the
 * sentence (a 320 px phone) or stood against its last word (844 by 390).
 */
const ON_EDGE = {
  squirrel: 'h-[clamp(56px,_7.6vw,_116px)]',
  gap: 'mt-[clamp(40px,_7vh,_72px)] max-sm:mt-18 [@media(max-height:560px)]:mt-[calc(clamp(56px,_7.6vw,_116px)_+_16px)]',
};

/** The squirrel's and the gap's classes, for the tests. */
export const REEL_PEEK = ON_EDGE;

export function StageReel() {
  const copy = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const held = useRef<HTMLDivElement>(null);
  const runway = useRef<HTMLDivElement>(null);
  useEntrance(copy);
  const { near, run, playing, toggle } = useReel(frame, held, runway);
  return (
    <section id="dashboard" aria-labelledby="dashboard-title" className={cn('relative z-1', HALF_SEAMS)}>
      <div className={WRAP}>
        <div className={HOLD.block}>
          <div ref={held} data-testid="landing-reel-held" className={HOLD.body}>
            <div ref={copy} className={cn(ENTER.group, 'flex shrink-0 flex-col items-center gap-5 text-center')}>
              <h2 id="dashboard-title" ref={fitOneLine} className={cn(D2, ENTER.statement)}>
                Your plan for today
              </h2>
              <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[44ch] text-balance')}>
                Sapling picks what to study first
              </p>
            </div>

            <div className={cn(ON_EDGE.gap, '[perspective:1600px]', HOLD.slot)}>
              {/* The frame and the squirrel on its edge lean as one. */}
              <div ref={frame} className={cn('relative mx-auto origin-[50%_100%]', FRAME.fits, HOLD.frame)}>
                <Squirrel
                  pose="peek"
                  poses={SQUIRREL}
                  shadow={false}
                  // Peeking over the recording: a hover or a click would
                  // bounce it, so here it takes no pointer at all.
                  reacts={false}
                  testId="squirrel-dashboard"
                  // On the edge: nothing of it shows below the frame's top.
                  className={cn('absolute bottom-full right-[9%] w-auto [clip-path:inset(-80%_-80%_0_-80%)]', ON_EDGE.squirrel, HOLD.squirrel)}
                />
                <div className={cn('relative overflow-hidden rounded-xl border border-moss-200 [background:var(--surface-stage)] shadow-lg', FRAME.shape)}>
                  {near && <DashboardRecording run={run} />}
                </div>
                <button
                  type="button"
                  onClick={toggle}
                  aria-label={playing ? 'Pause the dashboard recording' : 'Play the dashboard recording'}
                  className={cn(
                    'absolute right-0 top-full mt-3 grid size-10 place-items-center rounded-full border border-moss-200 bg-bg-panel/90 text-moss-900 shadow-sm backdrop-blur-sm',
                    // Keyboard only: unseen and unclickable until Tab reaches
                    // it, then just under the frame's corner (inside, it sat on
                    // the dashboard's own zoom bar and read as part of it).
                    'pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100',
                    '[transition:background-color_var(--dur)_var(--ease-out),scale_var(--dur)_var(--ease-out),opacity_var(--dur)_var(--ease-out)] hover:bg-bg-panel active:scale-95',
                    'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]',
                  )}
                >
                  {playing ? <Pause aria-hidden size={16} strokeWidth={2.2} /> : <Play aria-hidden size={16} strokeWidth={2.2} />}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div ref={runway} aria-hidden data-testid="landing-reel-hold" className={HOLD.runway} />
      </div>
    </section>
  );
}
