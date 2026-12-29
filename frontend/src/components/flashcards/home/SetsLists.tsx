"use client";
/**
 * The Flashcards page's two lists, as the Study guides page has them
 * (studyGuide/home/GuidesLists.tsx): "Your sets" (this course's, then a dashed
 * "New flashcard set" tile) with the toolbar on its right, and "Other courses"
 * (the student's sets in every other course). Search, sort and Due filter both.
 *
 * When Due or a search keeps nothing, one line stands in for both lists.
 */
import React from "react";
import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/SearchField";
import { SearchFieldMenu } from "@/components/ui/SearchFieldMenu";
import { Icon } from "../../Icon";
import { DashedAddTile, ListSection, useShellHeadings } from "../../study/shell";
import g from "../../studyGuide/home/home.module.css";
import { GUIDE_GRID } from "../../studyGuide/home/GuidesStates";
import { FILTER_BUTTON } from "../../studyGuide/home/GuidesToolbar";
import { SET_SORTS, keepCards, sortCards, type SetCardModel, type SetSort } from "./listModel";
import { SetCard, type SetCardProps, type SetClass } from "./SetCard";
import type { OtherSet } from "./useOtherCourses";

/** The toolbar's state. It is the page's, so it outlives a course switch. */
export interface SetsView {
  query: string;
  setQuery: (query: string) => void;
  sort: SetSort;
  setSort: (sort: SetSort) => void;
  dueOnly: boolean;
  setDueOnly: (on: boolean) => void;
}

export function useSetsView(): SetsView {
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<SetSort>("recent");
  const [dueOnly, setDueOnly] = React.useState(false);
  return { query, setQuery, sort, setSort, dueOnly, setDueOnly };
}

function SetsToolbar({ view, showDue }: { view: SetsView; showDue: boolean }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <SearchField
        size="sm"
        className="w-85 max-w-full flex-initial"
        testid="flashcards-search"
        placeholder="Search your sets"
        label="Search your flashcard sets"
        value={view.query}
        onChange={view.setQuery}
        trailing={
          <SearchFieldMenu
            label="Sort"
            size="sm"
            testid="flashcards-sort"
            value={view.sort}
            options={SET_SORTS.map(o => ({ value: o.key, label: o.label }))}
            onChange={view.setSort}
          />
        }
      />
      {showDue && (
        <button
          type="button"
          className={FILTER_BUTTON}
          data-testid="flashcards-due-only"
          aria-pressed={view.dueOnly}
          title="Show only the sets with cards due"
          onClick={() => view.setDueOnly(!view.dueOnly)}
        >
          <Icon name="clock" size={13} />
          Due
        </button>
      )}
    </div>
  );
}

export interface SetsListsProps {
  view: SetsView;
  /** This course's: "All of <course>" and its saved sets. */
  own: SetCardModel[];
  others: OtherSet[];
  course: SetClass | null;
  /** The class of another course's set. */
  classOf: (set: OtherSet) => SetClass;
  showDue: boolean;
  now: Date;
  busy: boolean;
  onPlay: SetCardProps["onPlay"];
  /** Practices a set of another course, on that course's page. */
  onOther: (set: OtherSet) => void;
  menuFor: (card: SetCardModel) => SetCardProps["menu"];
  onNew: () => void;
}

/** The line that stands in for the lists, or null when they show. */
function standIn(view: SetsView, dueOnly: boolean): React.ReactNode {
  if (view.query.trim()) {
    return (
      <p className={g.quiet} role="status" data-testid="flashcards-no-match">
        No {dueOnly ? "due " : ""}set matches &ldquo;{view.query.trim()}&rdquo;.
      </p>
    );
  }
  return (
    <div className={g.noneSaved} role="status" data-testid="flashcards-none-due">
      <p>No set has cards due right now.</p>
      <Button onClick={() => view.setDueOnly(false)}>Show all sets</Button>
    </div>
  );
}

export function SetsLists(props: SetsListsProps) {
  const { view, own, others, course, classOf, showDue, now, busy, onPlay, onOther, menuFor, onNew } = props;
  const { section } = useShellHeadings();
  const heading = section === "h3" ? "h4" : "h3";
  // The filter goes with the due dates: a course that tracks none shows all.
  const dueOnly = view.dueOnly && showDue;
  const mine = sortCards(keepCards(own, view.query, dueOnly), view.sort);
  const kept = new Map(others.map(other => [other.card, other]));
  const rest = sortCards(keepCards([...kept.keys()], view.query, dueOnly), view.sort).map(card => kept.get(card)!);
  const nothing = (own.length > 0 || others.length > 0) && mine.length + rest.length === 0;
  const shared = { now, busy, heading } as const;
  return (
    <>
      <ListSection label="Your sets" testId="flashcards-sets" className="gap-3 border-t border-border pt-4"
        control={own.length > 0 || others.length > 0 ? <SetsToolbar view={view} showDue={showDue} /> : null}>
        {nothing ? standIn(view, dueOnly) : (
          <ul className={GUIDE_GRID} aria-label="Your flashcard sets" data-testid="flashcards-grid">
            {mine.map(card => (
              <SetCard key={card.deck.id} card={card} course={course} onPlay={onPlay} menu={menuFor(card)} {...shared} />
            ))}
            <DashedAddTile label="New flashcard set" note="For an exam, the whole course or the concepts you pick" onClick={onNew} testId="flashcards-new" />
          </ul>
        )}
      </ListSection>
      {rest.length > 0 && (
        <ListSection label="Other courses" testId="flashcards-others" className="gap-3">
          <ul className={GUIDE_GRID} aria-label="Your flashcard sets in other courses" data-testid="flashcards-grid-other">
            {rest.map(other => (
              <SetCard key={other.set.id} card={other.card} course={classOf(other)} onPlay={() => onOther(other)} {...shared} />
            ))}
          </ul>
        </ListSection>
      )}
    </>
  );
}
