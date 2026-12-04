'use client';

/**
 * Thread: everything below the hero follows one concept, Eigenvalues in
 * MA 242, around the study loop (the report's Direction B), in three
 * numbered chapters named by the loop's own words. The act shows the
 * semester; Map finds Eigenvalues struggling three days before Exam 2; Ask
 * replays the tutor teaching it, from the student's own notes; Check
 * quizzes it, and when the quiz is submitted the map beside it follows, in
 * view, by the app's own amounts.
 *
 * DESIGN PLAN (round 2, fix 3)
 *
 * Concept: one margin, one spine. Two centred bookends at D1 (the act's
 * title card and the ending); between them the story reads down one left
 * margin, where the numbered labels 1, 2, 3 stack on one x and every piece
 * of the product hangs from one vertical line, the 5fr | 7fr split (SPINE):
 * the map, the tutor, the quiz, the study guide and the answers all start
 * at x 664 (1440 wide). In the loop the app is the stage: its three frames
 * run off the window's right edge (LOOP_BLEED), cropped by the window, not
 * boxed, each with a lit edge (FRAME_EDGE) on the band's moss. A chapter's
 * copy arrives with its frame's top and rides beside it to the seam
 * (sticky), so the copy column is never a blank band. The page never
 * zig-zags: the subject is a sequence. The payoff is not a link to
 * somewhere else: it is the map, again, unframed on the band, where the
 * reader's eyes already are.
 *
 *   ┌──────────────────── act (kit, pinned, handoff) ─────────────────┐
 *   │ points gather, join, take mastery colour; "See what you know."  │
 *   ░░░░░░ the loop's band (moss-100), risen over the act's tail ░░░░░░░
 *   1 Map                         ┌──────────────────────────────────────
 *   The map shows the weak spot.  │ KnowledgeGraph, MA 242 alone, hub
 *   Exam 2 is in 3 days, and      │ toned back, Eigenvalues ringed, lead
 *   Eigenvalues is still          │ 7 concepts in MA 242 · key
 *   struggling.  (live, sticky)   └──────────────────────────────────────
 *                                 A sample semester. Yours is built …
 *   2 Ask                         ┌──────────────────────────────────────
 *   It asks before it tells.      │ Recorded session · mode row
 *   Stuck after the lecture, …    │ ChatPanel: the last exchange plays,
 *               (sticky)          │ "Searching your course materials…"
 *                                 └──────────────────────────────────────
 *   3 Check                       ┌──────────────────────────────────────
 *   The map follows your answers. │ the app's quiz screen; See results
 *   Three questions at …          │ → the results screen's reading,
 *     the same graph, unframed    │   centred in the held height
 *   ● Struggling, 42%  (sticky)   └──────────────────────────────────────
 *   ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
 *   Also in Sapling / Everything else you study with.  (D3)
 *   ─────────────────────────     ┌─ the reader's chips + space bar ─┐
 *   Study guides / For an exam …  │                                  │
 *   ─────────────────────────     └──────────────────────────────────┘
 *   Flashcards / Scheduled …
 *   ─────────────────────────
 *   Notes / Linked to the concepts they cover.
 *   Questions / It teaches. It won’t do your homework.  │ the answers
 *   ████████████ Find yours before the exam does. (D1, leaf-100) ███████
 *
 * Colour: tokens only. The loop sits on one solid band of the app's moss
 * (BAND, moss-100), so its frames (the app's paper, a moss-200 edge and a
 * lift) stand off the ground and the loop has edges; the ending sits on the
 * page's one leaf field (leaf-100), a clear step from both grounds before
 * it. moss-900 statements, moss-700 sentences, brand-forest labels (the
 * chapters' numbers too) and links. The one accent is the product's: the
 * mastery colours, shared by the act, both graphs (their course hubs
 * toned back, so the weak spot leads), the quiz's marks and the payoff.
 *
 * Type: the display face at three sizes: D1 for the two bookends, D3 for
 * every other statement, and MARK (copy) for the chapters' numbers, the
 * payoff's line and the coda's names; the kit's sentence and label beside
 * them; the answers' questions in the UI face at the sentence's size.
 *
 * Motion lives in the loop only, one lead at a time: the act (kit,
 * scroll-scrubbed, the page's one pin); each chapter's copy enters once (kit
 * entrance); Map: the graph settles into its frame; Ask: the tutor replays
 * its last exchange once, at half in view, showing its search first; Check,
 * on See results, caused by the press: the quiz turns to its results, then
 * (250 ms on) the mirror's Eigenvalues fades to its new tier (1 s), and the
 * line fades to the move. The coda and the ending have no entrance. Reduced
 * motion: every frame in its end state, the colour change at once.
 *
 * Phone: every chapter stacks copy first, every frame runs the screen's
 * width; in Check the line, the mirror and the way back share the band
 * under the quiz with no card of their own, and the results bring the line
 * into view as far as their focused move allows.
 */
import { useLayoutEffect } from 'react';
import { cn } from '@/lib/cn';
import { THREAD_OPENING } from '@/lib/landing/bodies/thread/quiz';
import { resetThreadMastery, setThreadMastery } from '@/lib/landing/thread';
import { Constellation, type BodyProps } from '../../kit';
import { Chapter } from './Chapter';
import { BAND, CHAPTERS, FULL_BLEED, LOOP_BLEED } from './copy';
import { MapChapter } from './MapChapter';
import { Payoff } from './Payoff';
import { ThreadAlso } from './ThreadAlso';
import { ThreadAnswers } from './ThreadAnswers';
import { ThreadEnding } from './ThreadEnding';
import { ThreadQuiz } from './ThreadQuiz';
import { ThreadTutor } from './ThreadTutor';

const { ask, check } = CHAPTERS;

/** The tutor's reserve: at least its finished height at every width
 *  (measured from 320 to 1920 with the title row's control in: v2-fix-1-
 *  probe and, for the frame run off the window's edge, v2-fix-2-probe/
 *  heights.mjs), so the frame never grows once it is in view. Where a
 *  width's finished height is under it, the spare height is air in the
 *  panel's log. Phones step with the width (more lines in a narrow bubble);
 *  wide, the frame runs 553 px (1024) to 1013 px (1920) and its finished
 *  height falls from 710 to 623 by 1120, then holds. */
const TUTOR_RESERVE = 'min-h-[max(745px,_calc(1152px_-_100vw))] sm:min-h-[704px] md:min-h-[660px] lg:min-h-[max(625px,_calc(1400px_-_66.7vw))] xl:min-h-[625px]';

/** The loop's frames: the screen's width on a phone, off the window's right
 *  edge wide. */
const LOOP_FRAME = cn(FULL_BLEED, LOOP_BLEED);

export function Body({ onBeta, ctaLabel }: BodyProps) {
  // The Thread page opens Eigenvalues at 42% (lib/landing/bodies/thread/
  // quiz): both graphs and the quiz read it from the thread store. Before
  // paint, and back to the sample's own value when the body goes.
  useLayoutEffect(() => {
    setThreadMastery(THREAD_OPENING);
    return () => resetThreadMastery();
  }, []);

  return (
    <>
      <Constellation skipTo={CHAPTERS.map.id} handoff />
      <div className={BAND}>
        <MapChapter />
        <Chapter {...ask} testid="thread-ask">
          <ThreadTutor reserve={TUTOR_RESERVE} className={LOOP_FRAME} />
        </Chapter>
        {/* On a phone the band ends soon after the mirror. */}
        <Chapter {...check} testid="thread-check" aside={<Payoff />} className="max-sm:pb-10">
          <ThreadQuiz mastery={THREAD_OPENING} className={LOOP_FRAME} />
        </Chapter>
      </div>
      <ThreadAlso />
      <ThreadAnswers />
      <ThreadEnding onBeta={onBeta} ctaLabel={ctaLabel} />
    </>
  );
}
