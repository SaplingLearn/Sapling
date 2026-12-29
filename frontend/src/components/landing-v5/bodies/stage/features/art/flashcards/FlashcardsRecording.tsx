'use client';

/**
 * The Flashcards card's recording: the app's own Flashcards page (its list,
 * components/flashcards/home/FlashcardsList under the Study list header; its
 * review's header, components/screens/Flashcards `PageHeader`; its review,
 * components/flashcards/review/Review) on the sample student's MA 242 deck
 * (lib/landing/features/flashcards), played like a screen recording of the
 * student using it (./script): the list's top, "Review cards" on the cards
 * due, and four cards each turned over and rated until "Deck complete". The
 * Study sidebar is left out: the picture is the page's own column.
 *
 * Nothing is faked: every click is a click on the page's own element (the
 * green block's "Review cards", the card, the rating buttons), so the card flips, the
 * strip and the tally take the rating's colour and the next card rises in,
 * exactly as in the app. Only the going is the recording's: playing a deck
 * opens the review here, as the page's own `playDue` does, and a rating is
 * saved nowhere (Review's `recording` seam: no request, no keys). A pointer
 * is drawn over the page so a viewer can follow the clicks.
 *
 * Nothing in it can be reached or clicked (inert, RecordingWindow): it is a
 * picture, named as one. It plays while its card is at the front and on
 * screen with motion allowed (useCardRecording).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlashcardsList } from '@/components/flashcards/home/FlashcardsList';
import { homeModel, type Card } from '@/components/flashcards/home/flashcardsModel';
import { headerPlace } from '@/components/flashcards/home/pageModel';
import type { SetsView } from '@/components/flashcards/home/SetsLists';
import type { SetsState } from '@/components/flashcards/home/useFlashcardsData';
import { Review } from '@/components/flashcards/review/Review';
import { PageHeader } from '@/components/screens/Flashcards';
import fc from '@/components/screens/Flashcards.module.css';
import { ListHeader, StudyShell } from '@/components/study/shell';
import { plural } from '@/lib/plural';
import { studyHref } from '@/lib/toolHrefs';
import { cn } from '@/lib/cn';
import {
  FLASHCARDS_ACCENT,
  FLASHCARDS_CARDS,
  FLASHCARDS_CONCEPTS,
  FLASHCARDS_COURSE,
  FLASHCARDS_COURSE_ID,
  FLASHCARDS_COURSE_LABEL,
  FLASHCARDS_EXAMS,
  FLASHCARDS_SETS,
  FLASHCARDS_TODAY,
} from '@/lib/landing/features/flashcards';
import { RecordingWindow } from '../recording/RecordingWindow';
import { useCardRecording } from '../recording/useCardRecording';
import { REEL, stepOf, type Spot } from './script';

export const FLASHCARDS_LABEL =
  'A recording of Flashcards in Sapling: the MA 242 Due today deck played, each card turned over to its answer and rated, until the deck is complete.';

const still = () => {};
const nothing = async () => null;

/** The saved sets, as the page holds them once loaded; nothing is written. */
const SETS: SetsState = {
  sets: FLASHCARDS_SETS,
  settled: true,
  create: nothing,
  update: nothing,
  remove: async () => false,
};

const MODEL = homeModel({
  cards: FLASHCARDS_CARDS,
  courseId: FLASHCARDS_COURSE_ID,
  courseName: FLASHCARDS_COURSE.course_name,
  concepts: FLASHCARDS_CONCEPTS,
  now: FLASHCARDS_TODAY.getTime(),
});

/** The toolbar as the page opens on it, and the course as its cards name it. */
const VIEW: SetsView = { query: '', setQuery: () => {}, sort: 'recent', setSort: () => {}, dueOnly: false, setDueOnly: () => {} };
const CLASS = { code: FLASHCARDS_COURSE_LABEL, name: FLASHCARDS_COURSE.course_name, color: FLASHCARDS_ACCENT };
const saved = { rate: async () => {} };

/** The window's faded foot, and the room the recording leaves over a place
 *  it scrolls to (RecordingWindow's mask, useCardRecording's AIR), px. */
const FOOT = 36;
const AIR = 22;

/** The page's scale in the window: laid out at the frame's width over 0.6. */
const SCALE = '[zoom:0.6]';

/** The review rises in over the home it replaces, once the recording has
 *  cut to where it is seen from (the deck is played a moment before its
 *  shot starts). */
const ARRIVE =
  '[transition:opacity_360ms_var(--ease-out)_160ms,translate_360ms_var(--ease-out)_160ms] starting:opacity-0 starting:translate-y-2';

/** What the pointer presses gives under it. */
const PRESS =
  '[&_[data-rec-press]]:[transform:scale(0.94)] [&_[data-rec-press]]:[filter:brightness(0.93)] [&_[data-rec-press]]:[transition:transform_120ms_var(--ease-out),filter_120ms_var(--ease-out)]';

/** Where on a spot's element the pointer lands, as a share of its box. */
const AIM: Record<Exclude<Spot, 'rest'>, { x: number; y: number }> = {
  play: { x: 0.5, y: 0.55 },
  card: { x: 0.66, y: 0.74 },
  easy: { x: 0.42, y: 0.6 },
  hard: { x: 0.42, y: 0.6 },
  forgot: { x: 0.42, y: 0.6 },
};

/** The element a spot is on, and where on it the pointer goes. */
function spotOf(stage: HTMLElement, spot: Spot): { el: Element; x: number; y: number } | null {
  if (spot === 'rest') {
    // The first set's card on the list; at the deck's end, "Review the 2 you
    // missed" (the summary's second button).
    const set = stage.querySelector('[data-testid="flashcards-deck-auto:all"]');
    if (set) return { el: set, x: 0.86, y: 0.3 };
    const missed = stage.querySelector('[data-testid="flashcards-summary"] button:not(.btn--primary)');
    return missed ? { el: missed, x: 0.72, y: 0.66 } : null;
  }
  const selector =
    spot === 'play'
      ? '[data-testid="flashcards-review-due"]'
      : spot === 'card'
        ? '[data-testid="flashcards-card"]'
        : `button[data-kind="${spot}"]`;
  const el = stage.querySelector(selector);
  return el ? { el, ...AIM[spot] } : null;
}

/** The pointer goes to a spot (its left and top are shares of the page). */
function aim(page: HTMLElement, hand: HTMLElement | null, spot: Spot) {
  const at = spotOf(page, spot);
  if (!hand || !at) return;
  const box = page.getBoundingClientRect();
  const r = at.el.getBoundingClientRect();
  if (!box.width || !box.height) return;
  hand.style.left = `${(((r.left + r.width * at.x - box.left) / box.width) * 100).toFixed(2)}%`;
  hand.style.top = `${(((r.top + r.height * at.y - box.top) / box.height) * 100).toFixed(2)}%`;
}

/** The pointer presses (the spot gives under it; the card does not), or
 *  lets go (null). */
function press(page: HTMLElement, hand: HTMLElement | null, spot: Spot | null) {
  page.querySelectorAll('[data-rec-press]').forEach((el) => el.removeAttribute('data-rec-press'));
  hand?.toggleAttribute('data-pressed', spot !== null);
  if (spot && spot !== 'card') spotOf(page, spot)?.el.setAttribute('data-rec-press', '');
}

/** The pointer lets go over a spot: a click on the page's own element. */
function click(page: HTMLElement, hand: HTMLElement | null, spot: Spot) {
  press(page, hand, null);
  const at = spotOf(page, spot);
  if (at?.el instanceof HTMLElement) at.el.click();
}

/** One of the script's acts (its `call`) on the recorded page and its pointer. */
export function perform(page: HTMLElement, hand: HTMLElement | null, name: string) {
  const step = stepOf(name);
  if (!step) return;
  if (step.kind === 'aim') aim(page, hand, step.spot);
  else if (step.kind === 'press') press(page, hand, step.spot);
  else if (step.kind === 'play') click(page, hand, 'play');
  else if (step.kind === 'flip') click(page, hand, 'card');
  else click(page, hand, step.rating);
}

/** The pointer's arrow, drawn at the page's scale (twice its size on screen). */
function Arrow() {
  return (
    <svg aria-hidden width="36" height="50" viewBox="0 0 20 28" className="block overflow-visible [filter:drop-shadow(0_2px_3px_rgb(0_0_0/0.3))]">
      <path d="M2 2 L2 22.5 L7.1 17.6 L10.6 25.6 L14 24.1 L10.5 16.3 L17.4 16.3 Z" className="fill-text stroke-bg-panel" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

const POINTER = cn(
  'pointer-events-none absolute left-[84%] top-[30%] z-10 origin-top-left',
  '[transition:left_540ms_var(--ease-in-out),top_540ms_var(--ease-in-out),scale_120ms_var(--ease-out)]',
  'data-[pressed]:scale-[0.86]',
);

export function FlashcardsRecording({ playing }: { playing: boolean }) {
  const [review, setReview] = useState<{ deck: Card[]; title: string } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLDivElement>(null);

  const playDue = useCallback(() => setReview({ deck: [...MODEL.dueCards], title: 'Due today' }), []);
  const home = useCallback(() => setReview(null), []);

  const onAct = (name: string) => {
    if (stage.current) perform(stage.current, pointer.current, name);
  };

  // The card's text renders through the chat's markdown, loaded lazily by
  // the review: fetched now, so the first card is not blank when it opens.
  useEffect(() => {
    void import('@/components/chat/MarkdownChat');
  }, []);

  const { windowRef, pageRef, take } = useCardRecording({ reel: REEL, playing, onAct, onRestart: home });

  // Where the review is seen from (script REVIEW): the top, unless the
  // window is too short for the card and its ratings under the header; then
  // just far enough down that the ratings clear its faded foot.
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const win = windowRef.current;
    const page = stage.current;
    const rates = page?.querySelector('button[data-kind="forgot"]');
    if (!review || !win || !page || !mark.current || !rates) return;
    const box = page.getBoundingClientRect();
    const need = rates.getBoundingClientRect().bottom - box.top + FOOT - win.getBoundingClientRect().height;
    mark.current.style.top = need > 0 && box.height ? `${(((need + AIR) / box.height) * 100).toFixed(2)}%` : '0';
  }, [review, windowRef]);

  const place = useMemo(
    () => (review ? headerPlace({ kind: 'review', review: { ...review, from: 'home' } }) : null),
    [review],
  );

  return (
    <RecordingWindow label={FLASHCARDS_LABEL} scale={SCALE} windowRef={windowRef} pageRef={pageRef} pageClassName={PRESS}>
      <div key={take} ref={stage} className={cn(fc.page, 'relative min-h-0 pb-24')}>
        <span data-rec-top="" />
        {review && <span ref={mark} data-rec-review="" className="absolute left-0 top-0" />}
        {review ? (
          <>
            <PageHeader isMobile={false} courseId={FLASHCARDS_COURSE_ID} place={place} onBack={home} />
            <div className={cn('flex flex-col', ARRIVE)}>
              <Review
                deck={review.deck}
                accent={FLASHCARDS_ACCENT}
                fromHome
                onRated={still}
                onDeleted={still}
                onAllSets={home}
                recording={saved}
              />
            </div>
          </>
        ) : (
          // The list page's main column, as the Study shell frames it (no
          // sidebar: its title is the page's h1).
          <StudyShell sidebar={null}>
            <div className="@container/main flex min-w-0 flex-1 flex-col gap-5">
              <ListHeader
                title="Flashcards"
                meta={`${FLASHCARDS_COURSE_LABEL} · ${plural(MODEL.courseCards.length, 'card')}`}
                backHref={studyHref(FLASHCARDS_COURSE_ID)}
              />
              <FlashcardsList
                courseLabel={FLASHCARDS_COURSE_LABEL}
                courseId={FLASHCARDS_COURSE_ID}
                concepts={FLASHCARDS_CONCEPTS}
                course={CLASS}
                model={MODEL}
                exams={FLASHCARDS_EXAMS}
                today={FLASHCARDS_TODAY}
                sets={SETS}
                others={[]}
                view={VIEW}
                dispatch={still}
                progress={null}
                running={false}
                notice={null}
                playSetId={null}
                onPlayed={still}
                onPlay={still}
                onPlayDue={playDue}
                onOther={still}
                classOf={() => CLASS}
                onNew={still}
                onBuild={still}
              />
            </div>
          </StudyShell>
        )}
        <div ref={pointer} className={POINTER}>
          <Arrow />
        </div>
      </div>
    </RecordingWindow>
  );
}

