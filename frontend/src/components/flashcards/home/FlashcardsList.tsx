"use client";
/**
 * The Flashcards LIST page's main column (inside the Study shell, which
 * screens/Flashcards.tsx mounts): the Study list template
 * (docs/design/study-redesign/list-pages-spec.md, "Flashcards").
 *
 *   1. The green block: the cards due now, how long they take and their
 *      concepts. "Review cards" reviews them in the server's order; with
 *      nothing due it reads "Nothing due" and "Practice cards" plays the
 *      course's whole deck. "Make cards" opens the "What do you want to
 *      practice?" prompt (Hero.tsx) in a dialog: describe a set, and the
 *      builder opens with it sorted.
 *   2. "Cards reviewed": the last seven days, from each card's latest review.
 *   3. "Your sets": "All of <course>" then the saved sets (SetRow.tsx), each
 *      with Practice and a menu (mix, edit, rename, delete), and a last row
 *      that builds a set by hand.
 *
 * Every way into the builder goes through the page's `onBuild`; every review
 * through `onPlay` / `onPlayDue`. The rules are pure: listModel.ts,
 * decksModel.ts, flashcardsModel.ts.
 */
import React from "react";
import Link from "next/link";
import Dialog from "@/components/Dialog";
import type { FlashcardSet } from "@/lib/flashcardSetsApi";
import type { ChecklistTopic } from "@/lib/topicChecklistApi";
import { useIsNavHidden } from "@/lib/useNavHidden";
import { Icon } from "../../Icon";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import {
  BarChartTile,
  ConceptChips,
  DashedAddRow,
  ListRows,
  ListSection,
  NextAction,
  NextRow,
} from "../../study/shell";
import type { Concept } from "../../study/studyModel";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../../ui/Menu";
import { buildDecks, examplePrompts, firstUnit, mixOf, mixable, nextExam, type Deck } from "./decksModel";
import { namesOnMap, orderNames, type DraftAction, type ExamRef, type HomeModel } from "./flashcardsModel";
import h from "./home.module.css";
import { Hero } from "./Hero";
import {
  SET_SORTS,
  dueSentence,
  dueSummary,
  dueTitle,
  reviewedFootnote,
  reviewedWeek,
  setRows,
  sortLabel,
  type SetSort,
} from "./listModel";
import { MixBar, SetRow } from "./SetRow";
import type { SetsState } from "./useFlashcardsData";
import { useSetActions } from "./useSetActions";
import { startStatus, type StartPlan, type StartProgress } from "./useStart";

/** New cards per concept when a deck is played from the list (the builder's default). */
const PER_CONCEPT = 5;

export interface FlashcardsListProps {
  courseLabel: string;
  /** "" for a student with no course. */
  courseId: string;
  concepts: Concept[];
  /** The course's outline: whether the map's columns are its own units. */
  outline: ChecklistTopic[];
  model: HomeModel;
  exams: ExamRef[];
  today: Date;
  sets: SetsState;
  dispatch: React.Dispatch<DraftAction>;
  progress: StartProgress | null;
  running: boolean;
  /** Why the last play started nothing. */
  notice: string | null;
  /** Starts a review; `deckId` is the deck it was asked from, if one. */
  onPlay: (plan: StartPlan, deckId: string | null) => void;
  onPlayDue: () => void;
  /** Opens the builder on the draft as it now is; `note`: what a sort did. */
  onBuild: (note?: string) => void;
}

export function FlashcardsList(props: FlashcardsListProps) {
  const { model, sets, dispatch, concepts, courseLabel } = props;
  const actions = useSetActions(sets, model.columns, props.exams, dispatch);
  const decks = React.useMemo(
    () => buildDecks({ sets: sets.sets, model, exams: props.exams, courseLabel }),
    [sets.sets, model, props.exams, courseLabel],
  );
  const [sort, setSort] = React.useState<SetSort>("recent");
  const rows = React.useMemo(() => setRows(decks, model.index, sort), [decks, model.index, sort]);
  const allDeck = decks.find(deck => deck.kind === "all") ?? null;
  const [making, setMaking] = React.useState(false);

  // Ticked decks, by id; one that is gone (a deleted set) is simply not found.
  const [tickedIds, setTickedIds] = React.useState<string[]>([]);
  const ticked = decks.filter(deck => tickedIds.includes(deck.id));
  const mix = mixOf(ticked, model);
  const tick = (deck: Deck) =>
    setTickedIds(ids => (ids.includes(deck.id) ? ids.filter(id => id !== deck.id) : [...ids, deck.id]));
  const canTick = decks.filter(mixable).length >= 2;

  const hasCourse = !!props.courseId;
  // Something on the map to make a set of: the course's concepts, or decks.
  const hasMap = model.columns.length > 0;

  const play = (deck: Deck) => {
    if (deck.kind === "due") { props.onPlayDue(); return; }
    props.onPlay({
      names: orderNames(deck.names, model.columns),
      generate: deck.generate,
      onlyDue: deck.onlyDue,
      shuffle: deck.shuffle,
      perConcept: PER_CONCEPT,
      title: deck.name,
    }, deck.id);
  };

  /** The union of the ticked decks' concepts, shuffled. */
  const studyTogether = () => {
    if (ticked.length === 1) { play(ticked[0]); return; }
    props.onPlay({
      names: mix.names, generate: mix.generate, onlyDue: false, shuffle: true,
      perConcept: PER_CONCEPT, title: `${ticked.length} sets together`,
    }, null);
  };

  // Every way into the builder starts from a clean draft.
  const buildByHand = () => {
    dispatch({ type: "reset" });
    props.onBuild();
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
  const sorted = (names: string[], name: string, note: string) => {
    setMaking(false);
    dispatch({ type: "reset" });
    dispatch({ type: "describe", names, name });
    props.onBuild(note);
  };

  return (
    <>
      <NextRow>
        <DueAction
          model={model}
          from={allDeck?.name ?? (courseLabel ? `All of ${courseLabel}` : "your cards")}
          busy={props.running}
          onReview={props.onPlayDue}
          onPractice={allDeck ? () => play(allDeck) : null}
          onMake={() => setMaking(true)}
        />
        <ReviewedTile model={model} today={props.today} />
      </NextRow>

      {concepts.length === 0 && <NoConcepts hasCourse={hasCourse} />}

      {(rows.length > 0 || hasMap) && (
        <ListSection label="Your sets" testId="flashcards-sets" control={<SortMenu sort={sort} onSort={setSort} />}>
          <ListRows label="Your sets">
            {rows.map(row => (
              <SetRow
                key={row.deck.id}
                row={row}
                ticked={tickedIds.includes(row.deck.id)}
                canTick={canTick}
                busy={props.running}
                onPlay={play}
                onOpen={open}
                onTick={tick}
                onRename={actions.rename}
                onDelete={set => { void actions.remove(set); }}
              />
            ))}
            {hasMap && <DashedAddRow label="Build a set by hand" onClick={buildByHand} testId="flashcards-build-by-hand" />}
          </ListRows>
        </ListSection>
      )}

      {/* Which concept is being made, or why nothing started. Its line is
          always there, so it moves nothing. */}
      <p className="m-0 min-h-5 text-sm text-text-dim" role="status" data-testid="flashcards-home-status">
        {startStatus(props.progress, props.running, props.notice)}
      </p>

      {ticked.length > 0 && (
        <MixBar
          sets={ticked.length}
          cards={mix.cards}
          busy={props.running}
          onStudy={studyTogether}
          onMerge={ticked.length > 1 ? merge : undefined}
          onClear={() => setTickedIds([])}
        />
      )}

      <MakeCards
        open={making}
        onClose={() => setMaking(false)}
        courseId={props.courseId}
        model={model}
        concepts={concepts}
        outline={props.outline}
        exams={props.exams}
        today={props.today}
        setCount={(sets.sets ?? []).length}
        onSorted={sorted}
      />
    </>
  );
}

// ── the green block ─────────────────────────────────────────────────────────

function DueAction({ model, from, busy, onReview, onPractice, onMake }: {
  model: HomeModel;
  /** What the due cards are part of ("All of CS 111"). */
  from: string;
  busy: boolean;
  onReview: () => void;
  /** Plays the course's whole deck; null when there is none. */
  onPractice: (() => void) | null;
  onMake: () => void;
}) {
  const due = dueSummary(model);
  const sentence = dueSentence({ due, showDue: model.index.showDue, cards: model.courseCards.length, from });
  const primary = due.count
    ? { label: "Review cards", onClick: onReview, disabled: busy, testId: "flashcards-review-due" }
    : { label: "Practice cards", onClick: onPractice ?? undefined, disabled: busy || !onPractice, testId: "flashcards-practice-all" };
  return (
    <NextAction
      tool="cards"
      label="Cards due"
      testId="flashcards-due"
      kicker="Due now · reschedules cards, does not move mastery"
      title={dueTitle(due)}
      body={sentence}
      chips={<ConceptChips names={due.concepts} label="Due concepts" />}
      primary={primary}
      secondary={{ label: "Make cards", onClick: onMake, testId: "flashcards-make-cards" }}
    />
  );
}

// ── the chart ───────────────────────────────────────────────────────────────

function ReviewedTile({ model, today }: { model: HomeModel; today: Date }) {
  const days = React.useMemo(() => reviewedWeek(model.courseCards, today), [model.courseCards, today]);
  const max = Math.max(1, ...days.map(d => d.count));
  return (
    <BarChartTile
      label="Cards reviewed"
      note="This week"
      tone="cards"
      testId="flashcards-reviewed"
      bars={days.map(d => ({ key: d.key, label: d.label, value: d.count, display: d.count ? String(d.count) : null }))}
      max={max}
      footnote={reviewedFootnote(days)}
    />
  );
}

// ── the list's sort ─────────────────────────────────────────────────────────

function SortMenu({ sort, onSort }: { sort: SetSort; onSort: (sort: SetSort) => void }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" data-testid="flashcards-sets-sort"
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border bg-bg-panel px-3 text-md font-medium text-text transition-colors duration-(--dur-fast) hover:bg-bg-subtle">
          <span className="sr-only">Sort sets: </span>{sortLabel(sort)}
          <Icon name="caret" size={14} />
        </button>
      </MenuTrigger>
      <MenuContent label="Sort sets" align="end" width="w-44">
        <MenuRadioGroup value={sort} onValueChange={value => onSort(value as SetSort)}>
          {SET_SORTS.map(s => (
            <MenuRadioItem key={s.key} value={s.key} check={<Icon name="check" size={14} />}>{s.label}</MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

// ── Make cards ──────────────────────────────────────────────────────────────

/** The "What do you want to practice?" prompt, in a dialog. */
function MakeCards({ open, onClose, courseId, model, concepts, outline, exams, today, setCount, onSorted }: {
  open: boolean;
  onClose: () => void;
  courseId: string;
  model: HomeModel;
  concepts: Concept[];
  outline: ChecklistTopic[];
  exams: ExamRef[];
  today: Date;
  setCount: number;
  onSorted: (names: string[], name: string, note: string) => void;
}) {
  const examples = React.useMemo(
    () => examplePrompts({ exam: nextExam(exams, today), concepts, unit: firstUnit(concepts, outline) }),
    [exams, today, concepts, outline],
  );
  return (
    <Dialog open={open} onClose={onClose} title="Make cards" size="xl">
      {/* .home: the hero's sizes and its container queries. */}
      <div className={h.home}>
      <Hero
        courseId={courseId}
        columns={model.columns}
        canSort={!!courseId && concepts.length > 0}
        examples={examples}
        figures={{ cards: model.courseCards.length, concepts: model.columns.reduce((n, col) => n + col.items.length, 0), sets: setCount }}
        onSorted={onSorted}
      />
      </div>
    </Dialog>
  );
}

// ── empty and loading ───────────────────────────────────────────────────────

/** Nothing to make a set of yet, and where the concepts come from. The way
 *  there is the Library; a student it is hidden from (`hide_library`) is told
 *  the same without a link that would only land on the Dashboard. */
function NoConcepts({ hasCourse }: { hasCourse: boolean }) {
  const libraryHidden = useIsNavHidden()("/library");
  const library = libraryHidden ? null : <Link href="/library">Library</Link>;
  return (
    <p className="m-0 text-md text-text-dim" data-testid="flashcards-no-concepts">
      {hasCourse
        ? library
          ? <>No concepts for this course yet. Upload its material in the {library} and you can make sets of them here.</>
          : <>No concepts for this course yet. Once its material is uploaded you can make sets of them here.</>
        : library
          ? <>Add a course to make flashcards for it. Material you upload in the {library} becomes the concepts your sets are made of.</>
          : <>Add a course to make flashcards for it. Its material becomes the concepts your sets are made of.</>}
    </p>
  );
}

/** The list's shape while its data loads: the green block and the chart as
 *  blocks, then a few rows. */
export function FlashcardsListSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading flashcards" data-testid="flashcards-home-loading">
      <NextRow>
        <B className="h-56 w-full rounded-lg" />
        <B className="h-56 w-full rounded-lg" />
      </NextRow>
      <div className="flex flex-col gap-1" aria-hidden="true">
        <B className="mb-2 h-3 w-20 rounded-xs" />
        {[0, 1, 2].map(i => (
          <div key={i} className="flex items-center gap-3.5 border-b border-border py-3">
            <B className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <B className="h-3.5 w-2/5 rounded-xs" />
              <B className="h-3 w-1/4 rounded-xs" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
