"use client";
/**
 * The Study guides page's two lists: "Your guides" (this course's, then a
 * dashed "New study guide" tile) with the toolbar on its right, and "Other
 * courses" (the student's guides in every other course), the same cards in
 * the same grid. Search, sort and Saved filter both.
 *
 * While the list loads, fails, is empty, or Saved or a search keeps nothing,
 * one state stands in for both lists under "Your guides" (./GuidesStates.tsx).
 */
import React from "react";

import type { EnrolledCourse } from "@/lib/api";
import type { GuideCard as Guide } from "@/lib/studyGuide/types";

import { DashedAddTile, ListSection, useShellHeadings } from "../../study/shell";
import { classColor } from "../shared/classColor";
import { GuideCard } from "./GuideCard";
import { savedGuides } from "./guidesModel";
import { GUIDE_GRID, GuidesEmpty, GuidesLoadError, GuidesNoMatch, GuidesNoneSaved, GuidesSkeleton } from "./GuidesStates";
import { GuidesToolbar } from "./GuidesToolbar";
import type { GuidesState } from "./useGuides";
import type { GuidesView } from "./useGuidesView";

function GuideGrid({ guides, label, testId, now, enrolled, children }: {
  guides: Guide[];
  label: string;
  testId: string;
  now: Date;
  enrolled: EnrolledCourse[];
  /** After the cards (the New study guide tile). */
  children?: React.ReactNode;
}) {
  const { section } = useShellHeadings();
  const heading = section === "h3" ? "h4" : "h3";
  return (
    <ul className={GUIDE_GRID} aria-label={label} data-testid={testId}>
      {guides.map(guide => (
        <GuideCard key={guide.id} guide={guide} now={now} color={classColor(enrolled, guide.course_id)} heading={heading} />
      ))}
      {children}
    </ul>
  );
}

export interface GuidesListsProps {
  list: GuidesState;
  view: GuidesView;
  /** The guides Saved and the search keep, in the sort's order, split into
   *  this course's and the rest. */
  own: Guide[];
  other: Guide[];
  now: Date;
  /** The student's classes, for each card's class colour. */
  enrolled: EnrolledCourse[];
  onNew: () => void;
}

/** The one state that stands in for the lists, or null when they show. */
function standIn({ list, view, own, other, onNew }: GuidesListsProps): React.ReactNode {
  if (list.loading) return <GuidesSkeleton />;
  if (list.failed) return <GuidesLoadError onRetry={list.reload} />;
  if (list.guides.length === 0) return <GuidesEmpty onNew={onNew} />;
  if (view.savedOnly && savedGuides(list.guides).length === 0) return <GuidesNoneSaved onShowAll={() => view.setSavedOnly(false)} />;
  if (own.length + other.length === 0) return <GuidesNoMatch query={view.query} savedOnly={view.savedOnly} />;
  return null;
}

export function GuidesLists(props: GuidesListsProps) {
  const { list, view, own, other, now, enrolled, onNew } = props;
  const state = standIn(props);
  const saved = view.savedOnly ? "saved " : "";
  const toolbar = list.failed || (!list.loading && list.guides.length === 0) ? null : (
    <GuidesToolbar query={view.query} onQuery={view.setQuery} sort={view.sort} onSort={view.setSort}
      savedOnly={view.savedOnly} onSavedOnly={view.setSavedOnly} />
  );
  return (
    <>
      <ListSection label="Your guides" control={toolbar} testId="guides-yours" className="gap-3 border-t border-border pt-4">
        {state ?? (
          <GuideGrid guides={own} label={`Your ${saved}study guides`} testId="guides-grid" now={now} enrolled={enrolled}>
            <DashedAddTile label="New study guide" note="For an exam, an assignment or the whole course" onClick={onNew} testId="guides-new" />
          </GuideGrid>
        )}
      </ListSection>
      {!state && other.length > 0 && (
        <ListSection label="Other courses" testId="guides-others" className="gap-3">
          <GuideGrid guides={other} label={`Your ${saved}study guides in other courses`} testId="guides-grid-other" now={now} enrolled={enrolled} />
        </ListSection>
      )}
    </>
  );
}
