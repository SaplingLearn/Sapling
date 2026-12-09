"use client";

/**
 * The Quiz Builder (Phase 3 step 12; `Quiz Launcher 7.dc.html`, frames 7.1 to
 * 7.13 less 7.10; spec §9.1).
 *
 * The screen before Setup: a whole course laid out by unit (or as a map),
 * concepts picked by clicking them, and one button in the tray that carries
 * the selection forward. §9.1's first lane: Study hub → Quiz Builder →
 * **Set up quiz** → Quiz Setup.
 *
 * **Browsing and configuring are different jobs.** Setup asks "how should
 * this quiz work"; the Builder asks "what is this quiz about". Putting them
 * on one screen was the shape that made both worse: a student scanning
 * thirty concepts does not want a length picker in the corner, and a student
 * who already knows their topic does not want to scroll past the whole
 * course to reach Start.
 *
 * **The shelves are the roadmap's.** They come from the course outline, so
 * "Cell Division: 5" means the same five concepts here as on the Study hub.
 *
 * **No diagnostic.** The prototype's new-course frame (7.10) offers "Start
 * with a quick diagnostic"; the owner has hidden the diagnostic (takeover
 * §10b), so a course with nothing in it says so and nothing more.
 *
 * Which pieces live where: `BuilderHeader` (back, course menu),
 * `BuilderToolbar` (search, focus, view), `BuilderShelf`/`BuilderCard` (By
 * unit), `BuilderMap`, `ConceptDetail`, `BuilderTray`.
 *
 * The page is built from the house components (`components/ui`): an empty
 * course is `ui/EmptyState`, and "Added 4 concepts…" is the app's toast
 * (`ToastProvider`, which the root layout supplies).
 */

import React from "react";

import { useToast } from "@/components/ToastProvider";
import { EmptyState } from "@/components/ui/EmptyState";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { BuilderHeader } from "./BuilderHeader";
import { BuilderMap } from "./BuilderMap";
import { BuilderShelf } from "./BuilderShelf";
import { BuilderFocus, BuilderSearch, BuilderViews } from "./BuilderToolbar";
import type { BuildResult, BuilderView } from "./BuilderToolbar";
import { BuilderTray } from "./BuilderTray";
import { ConceptDetail } from "./ConceptDetail";
import { filtered, shelves } from "./builderModel";
import type { BuilderCourse, BuilderDetail } from "./builderModel";

export type { BuildResult, BuilderView } from "./BuilderToolbar";
export type { BuilderCourse, BuilderDetail } from "./builderModel";

/** How long the "Added 4 concepts…" line stays up. */
const TOAST_MS = 4000;

export interface QuizV2BuilderProps {
  concepts: QuizV2ConceptTile[];
  /** The ids already in the tray. Owned by the caller, like Setup's. */
  selected: string[];
  /** Takes an UPDATER, not a list. Two clicks inside one render both read
   *  the same `selected` prop, so passing a computed array loses the first
   *  one — which is exactly what fast clicking through a shelf does. */
  onSelected: (update: (current: string[]) => string[]) => void;
  /** "Set up quiz": carries the tray to Setup. */
  onSetUp: () => void;
  courseLabel?: string;
  backLabel?: string;
  onBack?: () => void;
  /** Legacy: the old Map button left for the dashboard's graph. The Map is a
   *  view of this page now; this is called only when `inlineMap` is false. */
  onMap?: () => void;
  /** §6.8's "Practice from your files", when it is reachable. */
  onFiles?: () => void;
  /** §16's quick reviews — what is due to be tested again. */
  onReviews?: () => void;

  /** The student's courses, for the header's menu. One is a label. */
  courses?: BuilderCourse[];
  courseId?: string | null;
  onCourse?: (id: string) => void;
  /** What the learner model says about each concept, by id: "Where you
   *  stand" and its prerequisites. Absent, the detail leaves those out. */
  details?: Record<string, BuilderDetail>;
  /** Turns a plain-language request into concepts. Absent, search is names
   *  only and there is no "Build a quiz" row. */
  interpret?: (query: string) => BuildResult | null;
  /** "Quiz this concept": straight to Setup with these concepts. Absent, the
   *  Builder makes them the tray and presses Set up quiz itself. */
  onQuiz?: (ids: string[]) => void;
  /** "Open in study guide". Absent, the link is not drawn. */
  onOpenGuide?: (conceptId: string) => void;
  /** Draw the Map in the page (default). False restores `onMap`'s hand-off. */
  inlineMap?: boolean;
  initialView?: BuilderView;
}

export function QuizV2Builder({
  concepts,
  selected,
  onSelected,
  onSetUp,
  courseLabel,
  backLabel,
  onBack,
  onMap,
  onFiles,
  onReviews,
  courses,
  courseId,
  onCourse,
  details,
  interpret,
  onQuiz,
  onOpenGuide,
  inlineMap = true,
  initialView = "unit",
}: QuizV2BuilderProps) {
  const [query, setQuery] = React.useState("");
  const [exam, setExam] = React.useState<string | null>(null);
  const [view, setView] = React.useState<BuilderView>(initialView);
  const [open, setOpen] = React.useState<{ id: string; opener: HTMLElement | null } | null>(
    null,
  );
  const toast = useToast();

  const visible = filtered(concepts, query, exam);
  const racks = shelves(visible);
  const byId = new Map(concepts.map((c) => [c.concept_id, c]));
  const opened = open ? byId.get(open.id) : undefined;
  const course = courses?.find((c) => c.id === courseId) ?? courses?.[0];

  const toggle = (id: string) =>
    onSelected((cur) => (cur.includes(id) ? cur.filter((s) => s !== id) : [...cur, id]));
  const addAll = (ids: string[]) =>
    onSelected((cur) => [...cur, ...ids.filter((id) => !cur.includes(id))]);

  const quizNow = (ids: string[]) => {
    if (onQuiz) return onQuiz(ids);
    onSelected(() => ids);
    onSetUp();
  };

  const switchView = (next: BuilderView) => {
    if (next === "map" && !inlineMap && onMap) return onMap();
    setView(next);
  };

  return (
    <div
      className="flex flex-col gap-(--stack-gap) pb-(--section-gap)"
      data-testid="quiz-v2-builder"
    >
      <BuilderHeader
        courseLabel={courseLabel}
        courses={courses}
        courseId={courseId}
        onCourse={onCourse}
        backLabel={backLabel}
        onBack={onBack}
        onFiles={onFiles}
        onReviews={onReviews}
      />

      <div className="flex items-center gap-3.5" role="search">
        <BuilderSearch
          query={query}
          onQuery={setQuery}
          concepts={concepts}
          interpret={interpret}
          // Picking a name adds it; the shelves below already narrow to the
          // query, so the student sees the concept they just took.
          onPickConcept={(id) => addAll([id])}
          onBuild={(result) => {
            addAll(result.ids);
            toast.success(<span data-testid="quiz-v2-builder-toast">{result.message}</span>, {
              duration: TOAST_MS,
            });
            setQuery("");
          }}
        />
        <BuilderFocus concepts={concepts} exam={exam} onExam={setExam} />
        <BuilderViews view={view} onView={switchView} />
      </div>

      {concepts.length === 0 ? (
        <EmptyState
          title="No concepts on this course yet."
          body="Upload something and they will appear here."
          testid="quiz-v2-builder-empty"
        />
      ) : racks.length === 0 ? (
        // A search that found nothing is a line, not a blank page: the way
        // out is the field right above it.
        <p className="m-0 text-base text-text-muted" data-testid="quiz-v2-builder-empty">
          Nothing matches that. Try a different search, or clear the focus.
        </p>
      ) : view === "map" && inlineMap ? (
        <BuilderMap
          racks={racks}
          selected={selected}
          title={course?.label ?? courseLabel ?? "Course"}
          panelOpen={!!opened}
          onOpen={(id, opener) => setOpen({ id, opener })}
        />
      ) : (
        <div className="flex flex-col gap-(--stack-gap)" data-testid="quiz-v2-builder-shelves">
          {racks.map((shelf) => (
            <BuilderShelf
              key={shelf.name}
              shelf={shelf}
              selected={selected}
              onToggle={toggle}
              // Adds the shelf rather than replacing the tray: a student who
              // picked two concepts and then pressed "Quiz unit" meant "and
              // these too".
              onQuizUnit={addAll}
              onDetail={(id, opener) => setOpen({ id, opener })}
            />
          ))}
        </div>
      )}

      {opened && (
        <ConceptDetail
          tile={opened}
          detail={details?.[opened.concept_id]}
          selected={selected.includes(opened.concept_id)}
          trayOpen={selected.length > 0}
          opener={open?.opener ?? null}
          onClose={() => setOpen(null)}
          onToggle={(ids) =>
            selected.includes(ids[0]) ? toggle(ids[0]) : addAll(ids)
          }
          onQuiz={quizNow}
          onGuide={onOpenGuide ? () => onOpenGuide(opened.concept_id) : undefined}
        />
      )}

      {selected.length > 0 && (
        <BuilderTray
          selected={selected}
          byId={byId}
          onRemove={toggle}
          onSetUp={onSetUp}
        />
      )}
    </div>
  );
}
