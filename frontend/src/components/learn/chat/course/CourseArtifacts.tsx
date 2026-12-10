"use client";
// The course page's Artifacts section: at most two rows of at most four tiles
// (owner, 2026-12-05) of what the course holds, as the Tutor home's Recent
// artifacts draws them (`ArtifactTile`: the kind's coloured miniature, the
// title, the kind). The grid adds a column as the section widens, up to four,
// and never stretches a tile; it shows two rows of however many columns fit.
// "All N" opens them all. A tile opens its artifact where the page opens
// artifacts (the window beside it, or in the page's place).
import React, { useLayoutEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { ArtifactTile } from "../artifacts/ArtifactTile";
import type { Artifact } from "../artifacts/model";
import { COURSE_PAGE_COPY } from "./coursePlanCopy";
import { LayersGlyph } from "../../tutor/TutorIcons";
import { CourseNote, CourseSection } from "./Section";
import { SectionAction } from "../../tutor/SectionAction";

/** The most columns and rows the section shows; the rest are behind "All N". */
export const ARTIFACT_COLS = 4;
export const ARTIFACT_ROWS = 2;

/** The pane's tile grid (a tile at least 9rem), capped at four columns: a
 *  column is never narrower than a quarter of the row. */
export const GRID = "grid grid-cols-[repeat(auto-fill,minmax(max(--spacing(36),calc((100%_-_--spacing(7.5))/4)),1fr))] gap-2.5";

/** How many tiles fit in two rows: the grid's column count, read off its
 *  laid-out tracks (four before the first layout). */
export function tilesFor(columns: number): number {
  return Math.min(ARTIFACT_COLS, Math.max(1, columns)) * ARTIFACT_ROWS;
}

/** The grid's column count, read off its laid-out tracks as it resizes. A
 *  callback ref, so it is read when the grid first mounts (after the
 *  artifacts load), not only on the section's first render. */
function useColumns(): [(el: HTMLUListElement | null) => void, number] {
  const [grid, setGrid] = useState<HTMLUListElement | null>(null);
  const [columns, setColumns] = useState(ARTIFACT_COLS);
  useLayoutEffect(() => {
    if (!grid || typeof ResizeObserver === "undefined") return;
    const read = () => {
      // "none" (or nothing) until the grid is laid out: keep four
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(" ").filter((t) => t && t !== "none").length;
      if (tracks > 0) setColumns(tracks);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [grid]);
  return [setGrid, columns];
}

export function CourseArtifacts({ artifacts, loading, onOpen, onAll, className }: {
  /** The course's artifacts (its materials are not listed here: they are Course files'). */
  artifacts: Artifact[];
  loading: boolean;
  onOpen: (a: Artifact) => void;
  onAll: () => void;
  className?: string;
}) {
  const [gridRef, columns] = useColumns();
  const tiles = artifacts.slice(0, tilesFor(columns));
  return (
    <CourseSection label={COURSE_PAGE_COPY.artifacts} labelId="chat-course-artifacts" className={className}
      action={artifacts.length > 0 && (
        <SectionAction icon={<LayersGlyph size={16} />} label={COURSE_PAGE_COPY.allArtifacts(artifacts.length)} onClick={onAll} testId="chat-course-all-artifacts" />
      )}>
      {tiles.length > 0 ? (
        <ul ref={gridRef} className={cn(GRID, "m-0 list-none p-0")} data-testid="chat-course-artifact-rows">
          {tiles.map((a) => (
            <li key={a.id} className="grid min-w-0" data-testid={`chat-course-artifact-${a.id}`}>
              <ArtifactTile a={a} onOpen={() => onOpen(a)} />
            </li>
          ))}
        </ul>
      ) : loading ? null : <CourseNote>{COURSE_PAGE_COPY.noArtifacts}</CourseNote>}
    </CourseSection>
  );
}
