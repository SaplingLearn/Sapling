"use client";
import React from "react";
import type { Artifact } from "./model";
import { MapView, MaterialView, PlanView, SummaryView } from "./SessionViews";
import { FlashcardsView, GuideView, MistakesView, NotesView, PracticeView, SavedView } from "./StudyViews";
import { DiagramView, ExampleView, SheetView, TraceView } from "./LessonViews";

/** Where each artifact links out to; null where that place is hidden (`hide_study`, `hide_quiz`). */
export type ArtifactLinks = {
  flashcards: string | null;
  quiz: string | null;
  newGuide: string | null;
  guide: (guideId: string) => string;
  note: (noteId: string) => string;
  library: string | null;
};

export function ArtifactView({ a, links, map, word, onConcept, onStartMaterial, onRate }: {
  a: Artifact;
  links: ArtifactLinks;
  map?: React.ReactNode;
  word: (score: number | null) => string;
  onConcept?: (id: string) => void;
  onStartMaterial?: (title: string) => void;
  onRate: (cardId: string, rating: 1 | 2 | 3) => Promise<unknown>;
}) {
  switch (a.kind) {
    case "plan": return <PlanView a={a} onConcept={onConcept} />;
    case "summary": return <SummaryView a={a} word={word} />;
    case "map": return map ? <MapView map={map} /> : null;
    case "material": return <MaterialView a={a} libraryHref={links.library} onStart={onStartMaterial ? () => onStartMaterial(a.title) : undefined} />;
    case "flashcards": return <FlashcardsView key={a.id} a={a} onRate={onRate} href={links.flashcards} />;
    case "notes": return <NotesView a={a} href={links.note(a.noteId)} />;
    case "guide": return <GuideView a={a} href={links.guide(a.guide.id)} />;
    case "practice": return <PracticeView a={a} quizHref={links.quiz} />;
    case "mistakes": return <MistakesView a={a} />;
    case "saved": return <SavedView a={a} />;
    case "example": return <ExampleView key={a.id} a={a} />;
    case "trace": return <TraceView key={a.id} a={a} />;
    case "diagram": return <DiagramView key={a.id} a={a} />;
    case "sheet": return <SheetView a={a} />;
  }
}
