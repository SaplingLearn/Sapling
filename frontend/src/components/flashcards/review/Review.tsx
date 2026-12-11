"use client";
/**
 * The review: a deck of flip cards, rated forgot / hard / easy.
 *
 * What a session looks like is driven by how each card was rated in it: the
 * strip above the card has one segment per card in that rating's colour, a
 * tally counts the three beside "Card N of M", and the end of the deck is a
 * summary with a way to go again through just the cards that were missed.
 * The rules for those are pure functions in reviewModel.ts.
 *
 * Behaviour pinned since #769: one rating per card however many times the key
 * or button fires while it saves; a failed rating does not advance; the end of
 * the deck is an explicit state. Keyboard: Space flips, the left and right
 * arrows move to the previous / next card without rating, and 1 / 2 / 3 rate
 * once the answer is showing.
 */
import React from "react";
import dynamic from "next/dynamic";
import { motion, type Target } from "framer-motion";
import Link from "next/link";
import { useUser } from "@/context/UserContext";
import { deleteFlashcard, rateFlashcard } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { useMotionPresets } from "@/lib/motion";
import { Icon } from "../../Icon";
import { useToast } from "../../ToastProvider";
import { REVIEW_DONE_NOTE } from "../flashcardsCopy";
import type { Card } from "../home/flashcardsModel";
import rv from "./review.module.css";
import {
  RATING_OPTIONS,
  TALLY_ORDER,
  keyIntent,
  missed,
  ratedAs,
  roundDeck,
  segments,
  tally,
  tallyLabel,
  type Ratings,
  type Tally,
} from "./reviewModel";
import type { ReviewProgress } from "./reviewSession";

// Lazy-load to keep mermaid/katex/highlight.js out of the OpenNext server
// bundle. See ChatPanel.tsx for the rationale.
const MarkdownChat = dynamic(
  () => import("../../chat/MarkdownChat").then((m) => m.MarkdownChat),
  { ssr: false, loading: () => null },
);

export interface ReviewProps {
  /** The cards chosen at Start, in review order. */
  deck: Card[];
  /** The course's colour (any CSS colour): the card's accent. */
  accent: string;
  /** The review was started from the home, so the summary offers the way back. */
  fromHome: boolean;
  onRated: () => void;
  onDeleted: (cardId: string) => void;
  /** Back to the home's sets; absent in `embedded`, where there is no home to go back to. */
  onAllSets?: () => void;
  /** Where to open: a review read back after a reload (reviewSession.ts). */
  initial?: ReviewProgress;
  /** Told where the review is whenever that changes. Must be stable. */
  onProgress?: (progress: ReviewProgress) => void;
  /** Study hub when that nav is visible (W8.4 handoff); absent → no Study link. */
  studyHref?: string | null;
  /**
   * The review inside another surface (the Tutor's artifacts pane): no way back
   * to the sets, keys heard only while the review has focus (the page around it
   * has its own), it lays out by its container's width, and `href` is the one
   * link out, to this deck in Flashcards (null where Flashcards is hidden).
   * `inChat`: the cards a chat turn made, in the conversation itself: a
   * smaller card, no delete and no shortcut line, and only the card takes
   * keys (Space or Enter flip it) so the arrows and the composer stay the
   * page's.
   */
  embedded?: { href: string | null; inChat?: boolean };
  /**
   * The review played in a recording (the landing page's Flashcards card):
   * a rating is saved through `rate` instead of the server, and no key is
   * listened for (the page around it owns the keyboard). Unset, nothing changes.
   */
  recording?: { rate: (cardId: string, rating: number) => Promise<void> };
}

const FROM_THE_TOP: ReviewProgress = { idx: 0, ratings: {}, round: null, done: false };

/** A key pressed while typing in a field is the field's, not the review's. */
const typingIn = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);

export const OPEN_IN_FLASHCARDS = "Open in Flashcards";

/** A button or link of the review's own (not the card): Space is its key. */
const ownControl = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && !!target.closest("button, a") && !target.closest("[data-fc-card]");

/** Space, the arrows and 1/2/3 drive the review: from anywhere on the page,
 *  or (embedded) only while focus is inside the review's own root, where Space
 *  on one of its buttons presses that button instead of flipping. */
function useReviewKeys(root: React.RefObject<HTMLDivElement | null>, embedded: boolean, onKey: (e: KeyboardEvent) => void, off = false) {
  React.useEffect(() => {
    if (off) return;
    const target: HTMLElement | Window | null = embedded ? root.current : window;
    if (!target) return;
    const listener = (e: Event) => {
      const k = e as KeyboardEvent;
      if (embedded && k.code === "Space" && ownControl(k.target)) return;
      onKey(k);
    };
    target.addEventListener("keydown", listener);
    return () => target.removeEventListener("keydown", listener);
  }, [root, embedded, onKey, off]);
}

/**
 * Embedded, the review's keys work only while focus is inside it, so focus
 * must not fall out of it when the control that held it goes away: a rating
 * button disabled while it saves, the card replaced by the next one, the deck
 * ending. Whenever the review moves on and focus has dropped to the page body
 * from inside it, it goes to the card (or, with no card up, the given
 * fallback). A click outside the review lets it go.
 */
function useKeepFocus(root: React.RefObject<HTMLDivElement | null>, on: boolean, moved: unknown[]) {
  const inside = React.useRef(false);
  React.useEffect(() => {
    if (!on) return;
    const track = (e: Event) => { inside.current = !!root.current?.contains(e.target as Node); };
    document.addEventListener("focusin", track);
    document.addEventListener("pointerdown", track);
    return () => {
      document.removeEventListener("focusin", track);
      document.removeEventListener("pointerdown", track);
    };
  }, [root, on]);
  React.useEffect(() => {
    const el = root.current;
    if (!on || !el || !inside.current) return;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (!lost) return;
    const to = el.querySelector<HTMLElement>("[data-fc-card], [data-fc-focus]") ?? el;
    to.focus({ preventScroll: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `moved` is the list of what moving on means
  }, [root, on, ...moved]);
}

export function Review(props: ReviewProps) {
  const { embedded } = props;
  const root = React.useRef<HTMLDivElement>(null);
  if (!embedded) return <ReviewBody {...props} root={root} />;
  return (
    // tabIndex -1: a click anywhere in the review focuses it, so its keys work
    // without listening on the whole page.
    <div ref={root} className={embedded.inChat ? `${rv.embedded} ${rv.inChat}` : rv.embedded} tabIndex={-1} role="group" aria-label="Flashcard review"
      data-testid="flashcards-review-embedded" data-in-chat={embedded.inChat ? "true" : undefined}>
      {embedded.href && (
        <div className={rv.embeddedBar}>
          <span>Ratings here schedule these cards in Flashcards.</span>
          <Link href={embedded.href} className="btn btn--sm" data-testid="flashcards-review-open">
            {OPEN_IN_FLASHCARDS}
          </Link>
        </div>
      )}
      <ReviewBody {...props} root={root} />
    </div>
  );
}

function ReviewBody({ deck, accent, fromHome, onRated, onDeleted, onAllSets, initial = FROM_THE_TOP, onProgress, studyHref = null, embedded, recording, root }: ReviewProps & { root: React.RefObject<HTMLDivElement | null> }) {
  const toast = useToast();
  const { userId } = useUser();
  /** The cards of a "review the ones you missed" round; null: the whole deck. */
  const [round, setRound] = React.useState<string[] | null>(initial.round);
  const active = React.useMemo(() => roundDeck(deck, round), [deck, round]);
  const [idx, setIdx] = React.useState(initial.idx);
  const [flipped, setFlipped] = React.useState(false);
  // Review-session state (#769). `rating` is the in-flight guard: one rating
  // per card, however many times the button/key fires while it's saving
  // (the ref closes the same-tick gap before the state re-renders). `done`
  // is the explicit end-of-deck state — rating the last card used to wrap
  // silently back to card 1.
  const [rating, setRating] = React.useState(false);
  const ratingRef = React.useRef(false);
  /** A delete is in flight (see `remove`). */
  const deletingRef = React.useRef(false);
  const [done, setDone] = React.useState(initial.done);
  /** How each card was rated in this pass. */
  const [ratings, setRatings] = React.useState<Ratings>(initial.ratings);
  React.useEffect(() => { onProgress?.({ idx, ratings, round, done }); }, [idx, ratings, round, done, onProgress]);

  React.useEffect(() => {
    if (idx >= active.length) setIdx(0);
    setFlipped(false);
  }, [active.length, idx]);

  const card = active[idx];
  // Whether a card has been on screen yet: the first one is there with the
  // page; every card after it (next, previous, a new pass) rises in.
  const entered = React.useRef(false);
  React.useEffect(() => { if (card) entered.current = true; }, [card]);

  const rate = React.useCallback(async (r: number) => {
    if (!card || ratingRef.current || deletingRef.current) return;
    ratingRef.current = true;
    setRating(true);
    try {
      await (recording ? recording.rate(card.id, r) : rateFlashcard(userId, card.id, r));
    } catch (err) {
      // On failure the card does NOT advance (#769): it stays up and
      // flipped, so pressing the rating again retries it. Advancing would
      // silently drop the review from the student's schedule.
      console.error("rate failed", err);
      toast.error(humanizeError(err, "Couldn't save that rating. Try again."));
      return;
    } finally {
      ratingRef.current = false;
      setRating(false);
    }
    onRated();
    setRatings(prev => ({ ...prev, [card.id]: ratedAs(r) }));
    setFlipped(false);
    if (idx >= active.length - 1) setDone(true);
    else setIdx(idx + 1);
  }, [card, userId, idx, active.length, toast, onRated, recording]);

  /** A new pass: the whole deck, or only the given cards. */
  const begin = (only: string[] | null) => {
    setRound(only);
    setRatings({});
    setDone(false);
    setIdx(0);
    setFlipped(false);
  };

  // One delete per card, and never across a rating that is still saving: a
  // second press would ask the server to delete a card that is already gone
  // (and say it failed), and a delete under a saving rating would restart the
  // deck just before the rating moves it on.
  const remove = React.useCallback(async () => {
    if (!card || deletingRef.current || ratingRef.current) return;
    deletingRef.current = true;
    try {
      await deleteFlashcard(userId, card.id);
      toast.success("Card deleted");
      // As before, a deck that lost a card starts over at its first. What was
      // rated stays rated; the deleted card just stops counting.
      onDeleted(card.id);
      setDone(false);
      setIdx(0);
      setFlipped(false);
    } catch (err) {
      console.error("flashcard delete failed", err);
      toast.error(humanizeError(err, "Couldn't delete that card."));
    } finally {
      deletingRef.current = false;
    }
  }, [card, userId, toast, onDeleted]);

  /** Step to the previous (-1) or next (+1) card without rating this one. It
   *  stops at either end of the deck (no wrap), and waits out a rating that
   *  is still saving so the save cannot land on a different card. */
  const step = React.useCallback((by: -1 | 1) => {
    if (done || ratingRef.current) return;
    const next = idx + by;
    if (next < 0 || next >= active.length) return;
    setIdx(next);
    setFlipped(false);
  }, [done, idx, active.length]);

  // Keyboard: Space or up/down flips; left/right move between cards; 1/2/3 rate when flipped.
  const canRate = flipped && !!card && !done;
  const onKey = React.useCallback((e: KeyboardEvent) => {
    // A held key auto-repeats: one physical press = one action.
    if (typingIn(e.target) || e.repeat) return;
    const intent = keyIntent(e);
    if (!intent) return;
    if (intent.kind === "rate") {
      if (canRate) rate(intent.n);
      return;
    }
    e.preventDefault();
    if (intent.kind === "flip") setFlipped(f => !f);
    else step(intent.by);
  }, [canRate, rate, step]);
  const inChat = !!embedded?.inChat;
  useReviewKeys(root, !!embedded, onKey, inChat || !!recording);
  useKeepFocus(root, !!embedded, [idx, done, round, rating, deck.length]);

  const stage = { "--fc-accent": accent } as React.CSSProperties;

  if (!deck.length) {
    return (
      <div className={rv.stage}>
        <div className={rv.message}>
          <div className={`h-serif ${rv.messageTitle}`}>No cards left here</div>
          <div className={rv.messageNote}>Every card in this deck was deleted.</div>
          {onAllSets && !embedded && (
            <button type="button" className={`btn btn--primary ${rv.messageAction}`} onClick={onAllSets}>Back to all sets</button>
          )}
        </div>
      </div>
    );
  }

  // Between a deck shrinking and the index following it: nothing to show yet.
  if (!done && !card) return <div className={rv.stage} />;

  if (done) {
    return (
      <div className={rv.stage} style={stage}>
        <Summary
          counts={tally(active, ratings)}
          missedIds={missed(active, ratings)}
          onAgain={() => begin(null)}
          onMissed={ids => begin(ids)}
          onAllSets={fromHome && !embedded ? onAllSets : undefined}
          studyHref={embedded ? null : studyHref}
          enter={entered.current}
          embedded={!!embedded}
        />
      </div>
    );
  }

  return (
    <div className={rv.stage} style={stage}>
      <Progress deck={active} ratings={ratings} idx={idx} />
      <FlipCard flipped={flipped} onFlip={() => setFlipped(f => !f)} card={card} enter={entered.current} embedded={!!embedded} inChat={inChat} />
      <div className={rv.rates}>
        {RATING_OPTIONS.map(r => (
          <button key={r.n} type="button" className={rv.rate} data-kind={r.kind} onClick={() => rate(r.n)}
            disabled={!flipped || rating} title={`${r.kind} (press ${r.hint})`}>
            {r.kind}
            <span className={`mono ${rv.key}`}>{r.hint}</span>
          </button>
        ))}
      </div>
      <div className={rv.foot}>
        {embedded
          ? <StepButtons onStep={step} first={idx === 0} last={idx >= active.length - 1} busy={rating} />
          : <span className={rv.keys}>Space or ↑ ↓ to flip · ← → to go back and forth · 1 / 2 / 3 to rate</span>}
        {!inChat && (
          <button type="button" onClick={remove} className={`btn btn--sm btn--ghost ${rv.delete}`} title="Delete this card">
            <Icon name="x" size={11} /> Delete card
          </button>
        )}
      </div>
      {embedded && !inChat && <span className={`${rv.keys} ${rv.embeddedKeys}`}>Space flips · ← → move · 1 2 3 rate</span>}
    </div>
  );
}

/** Embedded: Back and Next for a pointer, the arrows' twins. Moving on
 *  without rating leaves the card unrated, as the arrows do. */
function StepButtons({ onStep, first, last, busy }: { onStep: (by: -1 | 1) => void; first: boolean; last: boolean; busy: boolean }) {
  return (
    <span className={rv.steps}>
      <button type="button" className="btn btn--sm btn--ghost" onClick={() => onStep(-1)} disabled={first || busy} data-testid="flashcards-review-back">
        <Icon name="chev-left" size={14} /> Back
      </button>
      <button type="button" className="btn btn--sm btn--ghost" onClick={() => onStep(1)} disabled={last || busy} data-testid="flashcards-review-next">
        Next <span className={rv.forward} aria-hidden="true"><Icon name="chev-left" size={14} /></span>
      </button>
    </span>
  );
}

// ── progress ─────────────────────────────────────────────────────────────────

/** The three counts with their colours: beside the card count, and in the summary. */
function TallyDots({ counts, withWords = false, className }: { counts: Tally; withWords?: boolean; className: string }) {
  return (
    <span className={className} role="group" data-testid="flashcards-tally" aria-label={`This session: ${tallyLabel(counts)}`}>
      {TALLY_ORDER.map(kind => (
        <span key={kind} className={rv.tallyItem} data-testid={`flashcards-tally-${kind}`} title={kind}>
          <span aria-hidden="true" className={rv.dot} data-kind={kind} />
          {withWords ? <span><b>{counts[kind]}</b> {kind}</span> : counts[kind]}
        </span>
      ))}
    </span>
  );
}

/** "Card N of M", the running tally, and one segment per card (a plain bar for
 *  a deck too long to show card by card). */
function Progress({ deck, ratings, idx }: { deck: Card[]; ratings: Ratings; idx: number }) {
  const parts = segments(deck, ratings, idx);
  const strip = {
    role: "progressbar",
    "aria-label": "Cards reviewed",
    "aria-valuemin": 1,
    "aria-valuemax": deck.length,
    "aria-valuenow": idx + 1,
  } as const;
  return (
    <div className={rv.column}>
      <div className={rv.meta}>
        <span>Card {idx + 1} of {deck.length}</span>
        <TallyDots counts={tally(deck, ratings)} className={rv.tally} />
      </div>
      {parts ? (
        <div {...strip} className={rv.segments} data-testid="flashcards-segments">
          {parts.map(p => (
            <span key={p.id} className={rv.segment} data-testid="flashcards-segment" data-rated={p.rated ?? "unseen"} data-current={p.current} />
          ))}
        </div>
      ) : (
        <div {...strip} className={rv.progress} data-testid="flashcards-progress-bar">
          <div className={rv.progressFill} style={{ "--progress": (idx + 1) / deck.length } as React.CSSProperties} />
        </div>
      )}
    </div>
  );
}

// ── the card ─────────────────────────────────────────────────────────────────

/** `enter`: the card arrives (rises in) — false for the first card of the
 *  review, which is there with the page. Keyed by card, so the next card is
 *  a new element and plays the entrance. */
function FlipCard({ flipped, onFlip, card, enter, embedded = false, inChat = false }: { flipped: boolean; onFlip: () => void; card: Card; enter: boolean; embedded?: boolean; inChat?: boolean }) {
  const m = useMotionPresets();
  const topic = (card.topic ?? "").trim();
  // Embedded, the card is a button a keyboard can reach (Enter or Space flip
  // it) and only the face that is up is read out.
  const asButton = embedded ? {
    role: "button",
    tabIndex: 0,
    "aria-pressed": flipped,
    "data-fc-card": "",
    // In a chat no listener above it hears Space, so the card takes it too.
    onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === "Enter" || (inChat && e.key === " ")) && !e.repeat) { e.preventDefault(); onFlip(); } },
  } : {};
  return (
    <motion.div
      key={card.id}
      className={rv.card}
      onClick={onFlip}
      initial={enter ? (m.fadeUp.initial as Target) : false}
      animate={m.fadeUp.animate}
      transition={m.fadeUp.transition}
      {...asButton}
    >
      <div className={rv.cardInner} data-flipped={flipped} data-testid="flashcards-card">
        <div className={rv.face} aria-hidden={embedded && flipped ? true : undefined}>
          {topic && (
            <div className={rv.faceHead}>
              <span className={rv.topic} data-testid="flashcards-topic">{topic}</span>
            </div>
          )}
          <div className={`h-serif ${rv.faceText}`}>
            <MarkdownChat>{card.front}</MarkdownChat>
          </div>
          <div className={rv.faceHint}>{inChat ? "Click to see the answer" : embedded ? "Click, or press Space, to see the answer" : "Click or press Space to reveal"}</div>
        </div>
        <div className={`${rv.face} ${rv.faceBack}`} aria-hidden={embedded && !flipped ? true : undefined}>
          {embedded && <div className={rv.faceSide}>Answer</div>}
          <div className={`h-serif ${rv.faceText}`}>
            <MarkdownChat>{card.back}</MarkdownChat>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// ── deck complete ────────────────────────────────────────────────────────────

/** How the session went, and what next. Ratings schedule cards; they do not
 *  establish concept mastery (W8.4). */
function Summary({
  counts, missedIds, onAgain, onMissed, onAllSets, studyHref, enter, embedded = false,
}: {
  counts: Tally;
  missedIds: string[];
  onAgain: () => void;
  onMissed: (ids: string[]) => void;
  /** Absent when the review was not started from the home. */
  onAllSets?: () => void;
  studyHref?: string | null;
  /** The deck was just finished here (not reopened finished after a reload). */
  enter: boolean;
  /** In the Tutor's pane: the title takes the focus the last card held. */
  embedded?: boolean;
}) {
  const m = useMotionPresets();
  const shown = TALLY_ORDER.filter(kind => counts[kind] > 0);
  return (
    <motion.div
      className={rv.summary}
      data-testid="flashcards-summary"
      initial={enter ? (m.fadeUp.initial as Target) : false}
      animate={m.fadeUp.animate}
      transition={m.fadeUp.transition}
    >
      <div className={`h-serif ${rv.summaryTitle}`} {...(embedded ? { "data-fc-focus": "", tabIndex: -1 } : {})}>Deck complete</div>
      <p className={rv.summaryNote} data-testid="flashcards-review-note">{REVIEW_DONE_NOTE}</p>
      <div className={rv.stack} role="img" aria-label={`This session: ${tallyLabel(counts)}`}>
        {shown.map(kind => (
          <span key={kind} className={rv.stackPart} data-kind={kind} data-testid={`flashcards-stack-${kind}`} style={{ flexGrow: counts[kind] }} />
        ))}
      </div>
      <TallyDots counts={counts} withWords className={rv.counts} />
      <div className={rv.summaryActions}>
        <button type="button" className="btn btn--primary" onClick={onAgain}>Review again</button>
        {missedIds.length > 0 && (
          <button type="button" className="btn" onClick={() => onMissed(missedIds)}>
            Review the {missedIds.length} you missed
          </button>
        )}
        {studyHref && (
          <Link href={studyHref} className="btn" data-testid="flashcards-review-study">
            {LEARNING_COPY.review}
          </Link>
        )}
        {onAllSets && (
          <button type="button" className="btn btn--ghost" onClick={onAllSets}>
            <Icon name="chevron-left" size={12} /> All sets
          </button>
        )}
      </div>
    </motion.div>
  );
}
