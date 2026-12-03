"use client";
import React from "react";
import type { Artifact } from "./model";
import { MapView, MaterialView, PlanView, SummaryView } from "./SessionViews";
import { FlashcardsView, GuideView, MistakesView, NotesView } from "./StudyViews";
import { PracticeView } from "./PracticeRun";
import { DiagramView, ExampleView, SheetView, TraceView } from "./LessonViews";

/** Where each artifact links out to; null where that place is hidden (`hide_study`, `hide_quiz`). */
export type ArtifactLinks = {
  flashcards: string | null;
  quiz: string | null;
  newGuide: string | null;
  guide: (guideId: string) => string | null;
  /** The Library, while it is shown (`hide_library`); optional for callers that never show a material. */
  library?: string | null;
};

export function ArtifactView({ a, links, map, word, onConcept, onStartMaterial, onOpen }: {
  a: Artifact;
  links: ArtifactLinks;
  map?: React.ReactNode;
  word: (score: number | null) => string;
  onConcept?: (id: string) => void;
  onStartMaterial?: (title: string) => void;
  /** Open another artifact in the pane (the plan's "See on your map"). */
  onOpen: (id: string) => void;
  /** @deprecated Unused: a deck is rated by the Flashcards review itself.
   *  Kept only until ArtifactPane (owned elsewhere) stops passing it. */
}) {
  switch (a.kind) {
    case "plan": return <PlanView a={a} onConcept={onConcept} onMap={map ? () => onOpen("map") : undefined} />;
    case "summary": return <SummaryView a={a} word={word} />;
    case "map": return map ? <MapView map={map} /> : null;
    case "material": return <MaterialView a={a} libraryHref={links.library ?? null} onStart={onStartMaterial ? () => onStartMaterial(a.title) : undefined} />;
    case "flashcards": return <FlashcardsView key={a.id} a={a} href={links.flashcards} />;
    case "notes": return <NotesView a={a} />;
    case "guide": return <GuideView key={a.id} a={a} href={links.guide(a.guideId)} />;
    case "practice": return <PracticeView key={a.id} a={a} quizHref={links.quiz} />;
    case "mistakes": return <MistakesView a={a} />;
    case "example": return <ExampleView key={a.id} a={a} />;
    case "trace": return <TraceView key={a.id} a={a} />;
    case "diagram": return <DiagramView key={a.id} a={a} />;
    case "sheet": return <SheetView a={a} />;
  }
}
