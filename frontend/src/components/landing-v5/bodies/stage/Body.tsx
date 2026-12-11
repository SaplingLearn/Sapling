'use client';

/**
 * Everything between the hero and the footer. Direction C of
 * reports/Award landing pages below the hero.md, after Vizcom, Attio and
 * Granola: one frame that stays while the study loop plays through it.
 *
 * DESIGN PLAN (round 2, on kit v2; fourth pass after a function and a
 * visual critique)
 *
 * Concept. One continuous act. The constellation gathers the semester into
 * a map and leaves on it, its title card gone before its beats end (the
 * kit's short runway with a frame hand-off). Nothing of the stage is drawn
 * until that card has gone; then, both pinned, the act's page becomes the
 * frame (useHandOff): one card, the act's map inside it, shrinks from the
 * window onto the frame, uncovering the stage's ground (moss-75, the page's
 * colour band) and rail round it, while the map's named points slide onto
 * where the real graph of the same semester draws them; the card fades off
 * the real graph, the same picture. After a held breath the camera eases
 * onto MA 242 and the dashboard's own course key marks MA 242. Then one
 * sample student's week
 * before MA 242's Exam 2 goes round the loop in one frame, the rail telling
 * it in the week's voice, the frame showing it in the product's own
 * components:
 *
 *   ┌──────────────────────────────────────────────────────────────────┐
 *   │ A week before              ┌────────────────────────────────────┐│
 *   │ Exam 2               (D3)  │ Map   KnowledgeGraph: the semester,││
 *   │                            │       then MA 242, Eigenvalues     ││
 *   │                            │       ringed and named             ││
 *   │                            │ Ask   ChatPanel: the tutor         ││
 *   │ (1) Map                    │       searches the notes, then     ││
 *   │     Exam 2 is next Tues…   │       its recorded reply           ││
 *   │     ━━━━━━━━━━             │ Check the honest quiz, operable    ││
 *   │ (2) Ask  Wednesday, …      │ Grow  Eigenvalues and neighbours,  ││
 *   │ (3) Check  Saturday, …     │       close up: it changes colour, ││
 *   │ (4) Grow  (line at Grow)   │       "Struggling to learning"     ││
 *   │                            └────────────────────────────────────┘│
 *   │                                                                  │
 *   └──────────────────────────────────────────────────────────────────┘
 *    4fr rail | 8fr frame (4.5 | 7.5 under 1280 px). Every step's line is there from the start; Grow's is the recording's
 *    result until the visitor has one of their own.
 *
 * Honest numbers. The quiz moves the concept by the app's own rule (lib/
 * landing/bodies/stage/bkt: the backend's knowledge tracing on the quiz's
 * mc evidence), so a quiz mostly missed lowers it, as the app would, and
 * the recorded run is 26% to 47%. The tutor is a recording, said so in its
 * title row and its composer.
 *
 * Then the page's tail, every part on the page's one measure (the frame's
 * right edge): the app's reel (reel/: the dashboard, a concept taken to the
 * tutor, the sidebar back), the features as a fanned deck of cards under
 * their tabs (features/), the journal, the answers, and the ending, which
 * calls back to the week ("Start with your next exam.") on the stage's moss
 * ground again: the page closes on the loop's band.
 *
 * Type. The kit's steps only: D3 for the stage's and the index's
 * statements, D1 for the ending alone; the rail's names at 24 px and its
 * lines at the kit's list sizes (stepType), on the stacked page too. Words:
 * one statement, four names, four lines and one scope
 * line; the frame carries the rest, in the product's words.
 *
 * Colour. Tokens only. The stage's ground is moss-75 and its frame the
 * app's panel paper, a clear step apart; every rail line is moss-700 or
 * darker on it. Eigenvalues is one colour everywhere: the graph's mastery
 * colours, in the quiz too (kit TierMark); hubs in their course colour,
 * drawn at half size and toned back so the concept leads.
 *
 * Motion. Native scroll. The act pins for 1.15 screens, then act and stage
 * together for the hand-off's 1, then the stage for 2.7 (Map 0.8, Ask and
 * Grow 0.6, Check 0.7): 4.85 pinned in all. One lead per
 * change: the frame's views crossfade (the arriving one rises 8 px, the
 * leaving one fades in place, faster); the rail's colours and Grow's line
 * follow. Each view keeps one explanatory motion: at Map the camera
 * eases from the semester onto MA 242 (as the pin takes hold); at Ask
 * the tutor's status ("Searching your course materials…") and its last
 * reply arrive within a second, finished if Ask is left or entered from
 * below; at Check the verdict lands on the visitor's own press, and only
 * "See results" moves the concept; at Grow the node changes colour, then
 * its change is written beside it. Grow's graph goes back to Monday only
 * out of sight, so nothing ever plays backwards. The quiz never holds the
 * page: its results fit the frame.
 *
 * Mobile and reduced motion. Not a shorter animation but Thread's chapter
 * build (StackedLoop): the four steps in the rail's type, each with its own
 * frame (edge to edge on a phone, no border: the tone step is the seam), Map
 * as the course framed to the screen and Grow as Eigenvalues and its
 * neighbours close up, Grow's line the verdict, and the quiz's own "See it
 * on the map" down to Grow. Under reduced motion the words and their order
 * are the same: the act's title card on paper, the section's statement on
 * the moss ground under it. The stage pins from 1024 x 680, a 13-inch
 * laptop's browser included (usePinnedLoop, checkFit), clear of the page's
 * bar when it comes back. The quiz's state is the page's, so crossing the
 * pin's threshold keeps the visitor's answers.
 *
 * Accessibility. One h2; the steps an ordered list of h3 buttons
 * (aria-current="step"), then the frame, in reading order; views not shown
 * are inert and aria-hidden; the quiz's results heading is level 4. Each
 * view ends with a "Next: <step>" button (shown when focused) and a stop
 * that, when Tab reaches it, moves the stage on and focus into the next
 * view, so Tab alone walks Map, Ask, Check and Grow before leaving. A polite
 * status names a step once it holds. A skip link passes the stage.
 */
import { useRef } from 'react';
import { Answers, Constellation, type BodyProps } from '../../kit';
import type { ActPort } from '../../kit/constellationParts';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import type { Post } from '@/lib/landing/content';
import { cn } from '@/lib/cn';
import { PhoneSteps } from './phone/PhoneSteps';
import { PinnedLoop } from './PinnedLoop';
import { GROUND_FADE, PIN_PULL_UP } from './pinnedParts';
import { StackedLoop } from './StackedLoop';
import { StageFeatures } from './features/StageFeatures';
import { StageReel } from './reel/StageReel';
import { StageClosing } from './tail/StageClosing';
import { StageJournal } from './tail/StageJournal';
import bands from './bands.module.css';
import { HALF_SEAMS } from './seams';
import { TRACK_HEIGHT } from './steps';
import { HIDE_IF_PINS, SHOW_IF_PINS, usePhoneLanding, usePinnedLoop } from './usePinnedLoop';
import { useStageCheck } from './useStageQuiz';

/** The ending, calling back to the week the stage told. */
export const ENDING = 'Start with your next exam.';

/** Where the stage's skip link lands: the sections after the loop. */
export const AFTER_LOOP = 'after-loop';

/** The answers run the page's whole measure (the kit's accordion stops at
 *  880 px): one right edge from the stage's frame to the ending. The piece
 *  is the section's second column. */
const ANSWERS_FULL = '[&>div>div:nth-child(2)]:max-w-none';

/** A band's own air, over and under its section's half seams: the section
 *  no longer shares a ground with its neighbours, so it stands a full
 *  section's air inside its band. */
const BAND_AIR = 'py-[clamp(20px,_3.5vh,_44px)]';

/** The journal's stories (the server's latest three, newest first); none
 *  leaves the journal section out. */
type StageBodyProps = BodyProps & { posts?: Post[] };

export function Body({ onBeta, ctaLabel, footer, posts = [] }: StageBodyProps) {
  const pinned = usePinnedLoop();
  const phone = usePhoneLanding();
  // One quiz for the page (and one recording of it, until the visitor
  // takes theirs): the pinned stage and the stacked page are the same
  // stage at two window sizes, so crossing the pin keeps the answers.
  const check = useStageCheck(THREAD_START_MASTERY);
  // The act hands its parts to the pinned stage's hand-off.
  const act = useRef<ActPort | null>(null);
  return (
    <>
      {/* A phone draws one section of its own (phone/) for both: the five
          steps as cards swiped sideways, the first the semester's map, with
          nothing pinned. Until hydration says which window this is, CSS
          shows one build. */}
      {!phone && (
        <div className="contents max-sm:hidden">
          <Constellation skipTo="loop" runway="short" handoff="frame" port={act} />
        </div>
      )}
      {/* Its foot fades into the sand band under it (bands.sandLead). */}
      <PhoneSteps className={cn('sm:hidden', bands.sandLead)} />
      {phone ? null : pinned ? (
        <PinnedLoop next={AFTER_LOOP} check={check} act={act} />
      ) : (
        <>
          <StackedLoop check={check} className={cn(HIDE_IF_PINS, 'max-sm:hidden')} />
          {/* Until the pinned stage replaces it: the pinned section's height
              and pull, on a window that will pin, so the page never changes
              height. */}
          <div aria-hidden className={cn(SHOW_IF_PINS, TRACK_HEIGHT, PIN_PULL_UP)} />
        </>
      )}
      {/* The app's reel, under one stable id: the stage's skip link lands
          here. (The map turning into Exam 2's study guide, ready/ExamReady,
          is not on the page: the features' deck has the study guide's card.) */}
      <div className={bands.sand}>
        {/* The moss fade carries the pinned stage's foot into the band; a
            phone has no such stage, so its band starts from the paper. */}
        <div id={AFTER_LOOP} className={cn(GROUND_FADE, 'max-sm:[background:none]')}>
          <StageReel />
        </div>
      </div>
      {/* Every tool, one card each, as a fanned deck under its tabs
          (features/). */}
      <StageFeatures onBeta={onBeta} ctaLabel={ctaLabel} />
      {/* The journal (tail/) and the questions, on the page's deep band
          (bands.module.css): the band's own air around the sections' half
          seams, and room over it for the deck's fan, whose last cards hang
          under the features' section. The questions come right before the
          call to action they lead into, under the kit's own statement (the
          guardrail). */}
      <div data-band="dark" className={cn(bands.deep, BAND_AIR, 'mt-[clamp(20px,_4vh,_56px)]')}>
        <StageJournal posts={posts} />
        <Answers squirrel className={cn(ANSWERS_FULL, HALF_SEAMS)} />
      </div>
      {/* The ending and the footer, on a white ground. */}
      <div className={bands.white}>
        <StageClosing onBeta={onBeta} ctaLabel={ctaLabel} footer={footer} />
      </div>
    </>
  );
}
