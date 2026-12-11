"use client";
/**
 * The concept list: the course's concepts as open groups (its own categories,
 * or prerequisite layers when it has none: hubModel's `roadmapColumns`), each
 * a head (name, mastered count, a bar per concept) over one row per concept
 * (./ConceptRow.tsx). A long group shows four rows (more only for the
 * selected concept, Up Next and the selection's links), unmastered first, and
 * folds the rest into "N more" ("N more mastered" when all are). It took the
 * place of the roadmap grid, with the same groups, ring and menu.
 *
 * It follows the selected exam: `groups` then holds only the concepts that
 * exam covers, the label says "On this exam", and a change of exam is
 * animated as the same list rearranging (./useFlip.ts, over the `data-flip`
 * groups and rows).
 */
import React from "react";
import { ConceptCapNote } from "@/components/concepts/ConceptCapNote";
import { cn } from "@/lib/cn";
import { cardsFor, type RoadmapColumn } from "./hubModel";
import { RoadmapColumnHead, RoadmapFold } from "./RoadmapParts";
import { ConceptRow } from "./ConceptRow";
import s from "./StudyHub.module.css";
import { useFlip } from "./useFlip";
import type { SetHub } from "./useHubState";
import type { ToolNav } from "./useToolNav";

/** Groups past this many enter on the same beat as the last (`.colEnter`'s stagger). */
const STAGGER_CAP = 6;

/** Key it on the course, so a course change replays its entrance. */
export interface ConceptListProps {
  groups: RoadmapColumn[];
  /** The course's categories are still being read, so `groups` is empty
   *  because nothing can be grouped YET, not because the course has no
   *  concepts. Keeps the empty state from claiming the latter. */
  pending?: boolean;
  /** The id of the selected exam when the list is cut down to what it covers;
   *  null for the whole course. */
  scopeId: string | null;
  /** Flashcards per concept name (hubModel's `cardCounts`). */
  cards: Map<string, number>;
  /** The concept whose "..." menu is open. */
  tileMenu: string | null;
  openCols: Record<string, boolean>;
  quizShown: boolean;
  /** False while hide_tutor hides the Tutor (no "Learn with Clov" in a row's menu). */
  tutorShown?: boolean;
  nav: ToolNav;
  set: SetHub;
  closeTileMenu: (conceptId: string) => void;
  /** The concept cap (lib/conceptCap.ts, hubModel's `capRoadmap`): how many
   *  are shown of how many, how many of all are mastered, and whether "Show
   *  all" is on. `groups` then holds only the shown concepts. */
  cap?: { total: number; shown: number; mastered: number; expanded: boolean; capable: boolean };
}

export function ConceptList({ groups, pending = false, scopeId, cards, tileMenu, openCols, quizShown, tutorShown = true, nav, set, closeTileMenu, cap }: ConceptListProps) {
  // Every group is its own stacking context (its colEnter animation), so the
  // group AND the row that own the open menu are lifted above their siblings,
  // and the section above what follows it, or they paint over the menu.
  const lift = (on: boolean) => (on ? s.lifted : false);
  const list = React.useRef<HTMLDivElement | null>(null);
  const headId = React.useId();
  useFlip(list, scopeId ?? "");
  const all = groups.flatMap(g => [...g.shown, ...g.hidden]);
  // The label counts every concept on the list, the ones the cap hides too.
  const total = cap ? cap.total : all.length;
  const mastered = cap ? cap.mastered : all.filter(x => x.t.st === "mastered").length;
  return (
    <section aria-labelledby={headId} data-testid="concept-list" className={cn(s.paneEnter, "relative px-1 pt-1", lift(!!tileMenu))}>
      {/* The column's small head (design "Direction A"), with its label: how
          many of the list's concepts are mastered (owner, 2026-12-10). */}
      <div className="flex items-baseline justify-between gap-3 px-1 pb-3.5">
        <h2 id={headId} className="m-0 min-w-0 truncate font-sans text-md font-semibold text-text-dim">{scopeId ? "On this exam" : "Concepts"}</h2>
        {total > 0 && (
          <span className="shrink-0 text-md font-semibold text-text-dim" data-testid="concept-list-label">
            {mastered} of {total} mastered
          </span>
        )}
      </div>
      {/* Positioned, and packed to the top, for useFlip: it reads each
          group's place against this box and tweens this box's height. */}
      <div ref={list} className="relative flex flex-col gap-4">
        {groups.map((group, gi) => (
          <div key={group.key} data-flip={`col:${group.key}`} className={cn(s.colEnter, "relative flex min-w-0 flex-col gap-1.5", lift(group.shown.some(x => x.t.id === tileMenu)))}
            style={{ "--i": Math.min(gi, STAGGER_CAP) } as React.CSSProperties}>
            <RoadmapColumnHead column={group} />
            {group.shown.map(tile => (
              <ConceptRow key={tile.t.id} tile={tile} menuOpen={tileMenu === tile.t.id} cardCount={cardsFor(cards, tile.t.name)}
                quizShown={quizShown} tutorShown={tutorShown} nav={nav} set={set} closeTileMenu={closeTileMenu} />
            ))}
            {group.hidden.length > 0 && (
              <RoadmapFold column={group} hidden={group.hidden.map(x => x.t)} open={group.open} onToggle={() => set({ openCols: { ...openCols, [group.key]: !group.open } })} />
            )}
          </div>
        ))}
      </div>
      {/* Under the list: the rest of the course is past its end. Nothing under the cap. */}
      {cap && !pending && (
        <ConceptCapNote {...cap} testId="concept-list-cap" className="px-1 pt-3" onToggle={() => set({ allConcepts: !cap.expanded })} />
      )}
      {/* Never while `pending`: "this course has nothing" is a claim about
          the student's data, and a course mid-read has not made it yet. */}
      {groups.length === 0 && !pending && <p className="m-0 text-md text-text-muted">Concepts from this course&apos;s knowledge graph will appear here.</p>}
    </section>
  );
}
