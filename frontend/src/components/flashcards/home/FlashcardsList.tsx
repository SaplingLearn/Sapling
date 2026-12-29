"use client";
/**
 * The Flashcards LIST page's main column (inside the Study shell, which
 * screens/Flashcards.tsx mounts), laid out as the Study guides page is
 * (studyGuide/home/GuidesHome.tsx):
 *
 *   1. The green block: the cards due now and their concepts, the week's
 *      reviews, and the way to a new set (FlashcardsNext.tsx).
 *   2. "Your sets": "All of <course>" and the saved sets as cards, and a
 *      dashed "New flashcard set" tile; search, sort and Due on the right.
 *   3. "Other courses": the sets of the student's other courses
 *      (both in SetsLists.tsx).
 *
 * A card practices its set; its menu mixes, edits, renames and deletes
 * (SetCard.tsx). Every way to make or edit a set opens one dialog
 * (NewSetModal.tsx), through the page's `onNew` and `onBuild`; every review
 * goes through `onPlay` / `onPlayDue`. The rules are pure: listModel.ts,
 * decksModel.ts, flashcardsModel.ts.
 */
import React from "react";
import type { FlashcardSet } from "@/lib/flashcardSetsApi";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import { GuidesNextSkeleton } from "../../studyGuide/home/GuidesHomeSkeleton";
import { GuidesSkeleton } from "../../studyGuide/home/GuidesStates";
import type { Concept } from "../../study/studyModel";
import { buildDecks, mixOf, mixable, type Deck } from "./decksModel";
import { FlashcardsNext } from "./FlashcardsNext";
import { namesOnMap, orderNames, type DraftAction, type ExamRef, type HomeModel } from "./flashcardsModel";
import { setCards, type SetCardModel } from "./listModel";
import { NoConcepts } from "./NoConcepts";
import { MixBar, type SetClass } from "./SetCard";
import { SetsLists, type SetsListsProps, type SetsView } from "./SetsLists";
import type { SetsState } from "./useFlashcardsData";
import type { OtherSet } from "./useOtherCourses";
import { useSetActions } from "./useSetActions";
import { startStatus, type StartPlan, type StartProgress } from "./useStart";

/** New cards per concept when a set is practised from its card (the dialog's default). */
const PER_CONCEPT = 5;

export interface FlashcardsListProps {
  courseLabel: string;
  /** "" for a student with no course. */
  courseId: string;
  /** The course as a card names it; null with none. */
  course: SetClass | null;
  concepts: Concept[];
  model: HomeModel;
  exams: ExamRef[];
  today: Date;
  sets: SetsState;
  others: OtherSet[];
  view: SetsView;
  dispatch: React.Dispatch<DraftAction>;
  progress: StartProgress | null;
  running: boolean;
  /** Why the last play started nothing. */
  notice: string | null;
  /** A set of this course to practice at once: it was picked on another
   *  course's page. `onPlayed` is told once it has been. */
  playSetId: string | null;
  onPlayed: () => void;
  /** Starts a review; `deckId` is the deck it was asked from, if one. */
  onPlay: (plan: StartPlan, deckId: string | null) => void;
  onPlayDue: () => void;
  onOther: (set: OtherSet) => void;
  classOf: SetsListsProps["classOf"];
  /** Opens the dialog on nothing chosen yet. */
  onNew: () => void;
  /** Opens the dialog on the draft as it now is. */
  onBuild: (note?: string) => void;
}

/** The sets ticked for the mix bar, by id; one that is gone (a deleted set)
 *  is simply not found. */
function useTicked(decks: Deck[], model: HomeModel) {
  const [ids, setIds] = React.useState<string[]>([]);
  const ticked = decks.filter(deck => ids.includes(deck.id));
  return {
    ids,
    ticked,
    mix: mixOf(ticked, model),
    toggle: (deck: Deck) => setIds(now => (now.includes(deck.id) ? now.filter(id => id !== deck.id) : [...now, deck.id])),
    clear: () => setIds([]),
  };
}

/** Practices the set the page was sent here for, once, when the list is up. */
function usePlayOnArrival(decks: Deck[], { playSetId, onPlayed }: Pick<FlashcardsListProps, "playSetId" | "onPlayed">, play: (deck: Deck) => void) {
  const live = React.useRef({ decks, onPlayed, play });
  React.useEffect(() => { live.current = { decks, onPlayed, play }; });
  React.useEffect(() => {
    if (!playSetId) return;
    const now = live.current;
    const deck = now.decks.find(d => d.id === playSetId);
    now.onPlayed();
    if (deck) now.play(deck);
  }, [playSetId]);
}

export function FlashcardsList(props: FlashcardsListProps) {
  const { model, sets, dispatch, concepts, courseLabel } = props;
  const actions = useSetActions(sets, model.columns, props.exams, dispatch);
  const decks = React.useMemo(
    () => buildDecks({ sets: sets.sets, model, exams: props.exams, courseLabel }),
    [sets.sets, model, props.exams, courseLabel],
  );
  const cards = React.useMemo(() => setCards(decks, model), [decks, model]);
  const allDeck = decks.find(deck => deck.kind === "all") ?? null;
  const { ids, ticked, mix, toggle, clear } = useTicked(decks, model);
  const canTick = decks.filter(mixable).length >= 2;
  // Something on the map to make a set of: the course's concepts, or decks.
  const hasMap = model.columns.length > 0;

  const play = (deck: Deck) => props.onPlay({
    names: orderNames(deck.names, model.columns),
    generate: deck.generate,
    onlyDue: deck.onlyDue,
    shuffle: deck.shuffle,
    perConcept: PER_CONCEPT,
    title: deck.name,
  }, deck.id);
  usePlayOnArrival(decks, props, play);

  /** The union of the ticked sets' concepts, shuffled. */
  const studyTogether = () => {
    if (ticked.length === 1) { play(ticked[0]); return; }
    props.onPlay({
      names: mix.names, generate: mix.generate, onlyDue: false, shuffle: true,
      perConcept: PER_CONCEPT, title: `${ticked.length} sets together`,
    }, null);
  };

  const open = (set: FlashcardSet) => {
    if (actions.load(set)) props.onBuild();
  };
  /** The union ticked, no name, no set attached: theirs to name and save. */
  const merge = () => {
    dispatch({ type: "reset" });
    dispatch({ type: "many", names: mix.names, on: true, custom: namesOnMap(mix.names, model.columns).missing });
    props.onBuild();
  };
  const menuFor = (card: SetCardModel) => ({
    ticked: ids.includes(card.deck.id),
    canTick,
    onOpen: open,
    onTick: toggle,
    onRename: actions.rename,
    onDelete: (set: FlashcardSet) => { void actions.remove(set); },
  });

  const status = startStatus(props.progress, props.running, props.notice);

  return (
    <>
      <FlashcardsNext
        model={model}
        concepts={concepts}
        today={props.today}
        from={allDeck?.name ?? (courseLabel ? `All of ${courseLabel}` : "your cards")}
        busy={props.running}
        onReview={props.onPlayDue}
        onPractice={allDeck ? () => play(allDeck) : null}
        onNew={props.courseId ? props.onNew : null}
      />

      {concepts.length === 0 && <NoConcepts hasCourse={!!props.courseId} />}

      {/* Which concept is being made, or why nothing started. Always there to
          be announced; it takes a line only while it says something. */}
      <p className={status ? "m-0 text-sm text-text-dim" : "sr-only"} role="status" data-testid="flashcards-home-status">
        {status}
      </p>

      {(hasMap || props.others.length > 0) && (
        <SetsLists
          view={props.view}
          own={cards}
          others={props.others}
          course={props.course}
          classOf={props.classOf}
          showDue={model.index.showDue}
          now={props.today}
          busy={props.running}
          onPlay={play}
          onOther={props.onOther}
          menuFor={menuFor}
          onNew={props.onNew}
        />
      )}

      {ticked.length > 0 && (
        <MixBar
          sets={ticked.length}
          cards={mix.cards}
          busy={props.running}
          onStudy={studyTogether}
          onMerge={ticked.length > 1 ? merge : undefined}
          onClear={clear}
        />
      )}
    </>
  );
}

/** The list's shape while its data loads: the green block, then the cards in
 *  outline. */
export function FlashcardsListSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading flashcards" data-testid="flashcards-home-loading">
      <GuidesNextSkeleton />
      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <div className="flex min-h-9 items-center justify-between">
          <B className="h-3 w-20 rounded-xs" />
          <B className="h-9 w-60 rounded-md" />
        </div>
        <GuidesSkeleton label="Loading your flashcard sets" testId="flashcards-grid-loading" />
      </div>
    </div>
  );
}
