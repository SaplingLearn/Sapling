'use client';

/**
 * The Check chapter's payoff, where the reader is looking when they press
 * See results: the real graph again (kit GraphFrame, MA 242 alone), cropped
 * to the course with no key and no controls, and one line that says where
 * Eigenvalues stands. Wide, both stay under the chapter's copy beside the
 * quiz (the map, unframed on the band: it is a picture, not a control; then
 * the line as its caption, in the display face, both in view while the quiz
 * is); on a phone the line comes straight under the quiz, then the map, so
 * the line is the next thing under the thumb that pressed See results (and
 * the quiz brings both into view if its results pushed them under the
 * window: bodies/thread/ThreadQuiz).
 *
 * Before the quiz is submitted the line is the standing ("Struggling,
 * 42%"), so the reader knows which dot to watch. Submitting replaces it with
 * the move ("Struggling to learning", or "Still struggling, 42% to 41%") and
 * brings the quiet way back up to the map. The graph reads the page's thread
 * store like the map in chapter 1, so the submit that moves the store moves
 * this node too: its colour fades from one tier to the next (1 s, eased in
 * and out, caught from the corner of the eye; at once under reduced
 * motion), in view, while the quiz's own results land beside it.
 *
 * The way back first sets chapter 1's map to MA 242 if the reader switched
 * it to another course, so the moved node is there when they arrive.
 *
 * The map here is a mirror, not a second control: it is inert and hidden
 * from assistive technology (chapter 1's graph is the operable one). The
 * line is the accessible account of it, in a polite live region held from
 * the start. The way back has its room from the start, last in the column,
 * so nothing moves when it arrives. It goes to chapter 1's map: wide, the
 * map frame in the middle of the view under the bar (the view is worked out
 * from the frame, as the map's copy can be sticky on a short window);
 * narrower, where the copy stands above the map, the chapter from its label
 * under the bar, with the changed sentence and the map's recoloured node
 * under it. Then focus on the map's statement, without moving the view.
 */
import { ArrowUp } from 'lucide-react';
import type { MouseEvent } from 'react';
import { cn } from '@/lib/cn';
import { MASTERY_PALETTE, type MasteryTier } from '@/lib/graph/nodeStyle';
import { THREAD_OPENING } from '@/lib/landing/bodies/thread/quiz';
import { THREAD_CONCEPT, THREAD_COURSE_ID, useThreadMastery } from '@/lib/landing/thread';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { GraphFrame } from '../../kit';
import { BACK_TO_MAP, CHAPTERS, MARK, payoffLine, standingLine } from './copy';
import { HALO_ON_BAND, HUB_DOWN, LEAD_NAME_ONLY } from './graphClasses';

const TARGET = `${CHAPTERS.map.id}-title`;
/** Chapter 1's graph frame, the way back's destination. */
const MAP_FRAME = `#${CHAPTERS.map.id} [data-testid=landing-graph-frame]`;
/** Chapter 1's button for the thread's course (the kit's course buttons
 *  carry data-course): the way back shows MA 242, whichever course the
 *  reader switched the map to, so the moved node is there to see. */
const MAP_COURSE = `#${CHAPTERS.map.id} [data-landing-graph-courses] button[data-course="${THREAD_COURSE_ID}"]`;
/** The site bar's height: the view under it is the reader's. */
const BAR = 96;

/** The mirror's box: the course fills it (the kit's course fit), short
 *  enough wide that the copy, the map and its line all sit in view beside
 *  the quiz's results. Its key and zoom buttons are hidden through the kit's
 *  hooks, and its lane takes the whole box, so the course is drawn as large
 *  as the column allows; on a phone it is short: a confirmation under the
 *  line, not another map. It has no card at any width: it sits on the band
 *  with its line and its way back, one moss field under the quiz, and only
 *  the frames that can be used are framed. It names only what it is there
 *  to show (graphClasses LEAD_NAME_ONLY), and its hub is toned back as the
 *  map's is. A node's colour fades (1 s) a beat after the press (250 ms),
 *  so the eye goes from the quiz's result to the map, not to both at once. */
const MIRROR = cn(
  'h-[clamp(280px,_38vh,_340px)] max-sm:h-[clamp(200px,_56vw,_240px)]',
  '[&_[data-landing-graph-key]]:hidden [&_[data-testid=graph-zoom-controls]]:hidden',
  '[&_[data-landing-graph-lane]]:mx-0 [&_[data-landing-graph-lane]]:mt-2 [&_[data-landing-graph-lane]]:mb-2',
  HUB_DOWN,
  HALO_ON_BAND,
  LEAD_NAME_ONLY,
  'motion-safe:[&_[data-testid=graph-node-circle]]:[transition:fill_1s_cubic-bezier(0.45,0,0.25,1)_250ms,stroke_1s_cubic-bezier(0.45,0,0.25,1)_250ms]',
  'motion-safe:[&_[data-testid=graph-node-highlight]]:[transition:stroke_1s_cubic-bezier(0.45,0,0.25,1)_250ms]',
);

/** The mirror sheds its card (the frame's surface, kit FRAME_SURFACE). */
const UNFRAMED = 'rounded-none border-0 bg-transparent shadow-none';

/** Phone and narrow: line, map, way back. Wide: map, then the line as its
 *  caption, the way back under it. */
const AREAS = "grid gap-y-3 [grid-template-areas:'line'_'map'_'link'] lg:[grid-template-areas:'map'_'line'_'link']";

/** How far the window moves for the way back (see the header). */
function backBy(heading: HTMLElement, frame: HTMLElement): number {
  if (window.matchMedia?.('(min-width: 1024px)').matches) {
    const box = frame.getBoundingClientRect();
    return box.top - BAR - Math.max(0, (window.innerHeight - BAR - box.height) / 2);
  }
  const lead = heading.previousElementSibling ?? heading;
  return lead.getBoundingClientRect().top - BAR;
}

function Dot({ tier }: { tier: MasteryTier }) {
  return <span aria-hidden className="inline-block h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: MASTERY_PALETTE[tier] }} />;
}

/** The standing, or the move, with its tiers' colours. */
function Line({ mastery }: { mastery: number }) {
  const moved = mastery !== THREAD_OPENING;
  const standing = standingLine(mastery);
  const move = moved ? payoffLine(THREAD_OPENING, mastery) : null;
  const to = move?.to ?? standing.tier;
  return (
    <p
      key={moved ? 'moved' : 'standing'}
      className={cn(
        MARK,
        'm-0 flex min-h-11 items-center gap-3 text-moss-900',
        moved && 'motion-safe:animate-[fade-in_var(--dur-slow)_var(--ease-out)_both]',
      )}
      data-testid="thread-payoff-line"
      data-moved={moved}
    >
      <span className="flex items-center gap-1.5" aria-hidden>
        {move && move.from !== to && <Dot tier={move.from} />}
        <Dot tier={to} />
      </span>
      <span>
        <span className="sr-only">{THREAD_CONCEPT}: </span>
        {move?.text ?? standing.text}
      </span>
    </p>
  );
}

export function Payoff() {
  const mastery = useThreadMastery();
  const moved = mastery !== THREAD_OPENING;
  const reduced = usePrefersReducedMotion();

  // To chapter 1's map, then focus on its statement.
  const onBack = (e: MouseEvent<HTMLAnchorElement>) => {
    const heading = document.getElementById(TARGET);
    const frame = document.querySelector<HTMLElement>(MAP_FRAME);
    if (!heading || !frame) return;
    e.preventDefault();
    const course = document.querySelector<HTMLButtonElement>(MAP_COURSE);
    if (course?.getAttribute('aria-pressed') === 'false') course.click();
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    window.scrollTo({ top: window.scrollY + backBy(heading, frame), behavior: reduced ? 'auto' : 'smooth' });
    heading.focus({ preventScroll: true });
  };

  return (
    <div data-testid="thread-payoff">
      <div className={AREAS}>
        <div aria-live="polite" className="[grid-area:line]">
          <Line mastery={mastery} />
        </div>
        <div className="flex min-h-11 items-center [grid-area:link]">
          {moved && (
            <a
              href={`#${CHAPTERS.map.id}`}
              onClick={onBack}
              data-testid="thread-back-to-map"
              className="group inline-flex min-h-11 items-center gap-1.5 rounded-xs text-lg font-semibold text-brand-forest underline decoration-1 underline-offset-4 [transition:color_var(--dur)_var(--ease-out)] hover:text-moss-900 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-forest motion-safe:animate-[fade-in_var(--dur-slow)_var(--ease-out)_both]"
            >
              {BACK_TO_MAP}
              <ArrowUp aria-hidden size={17} strokeWidth={2.25} className="shrink-0 motion-safe:[transition:translate_var(--dur)_var(--ease-out)] motion-safe:group-hover:-translate-y-0.5" />
            </a>
          )}
        </div>
        <div inert aria-hidden data-testid="thread-payoff-map" className="[grid-area:map]">
          <GraphFrame fit="course" reserve={MIRROR} className={UNFRAMED} />
        </div>
      </div>
    </div>
  );
}
