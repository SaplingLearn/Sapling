"use client";
import React from "react";
import type { Artifact } from "./model";
import type { PlanContext } from "./PlanView";
import { MapView, MaterialView, PlanView, SummaryView } from "./SessionViews";
import { FlashcardsView, GuideView, MistakesView, NotesView } from "./StudyViews";
import { PracticeView } from "./PracticeRun";
import { DiagramView, ExampleView, SheetView, TraceView } from "./LessonViews";

/** Where each artifact links out to; null where that place is hidden (`hide_study`, `hide_quiz`, …).
 *  Each link carries `?return=` the host's own place (`back`, links.ts). */
export type ArtifactLinks = {
  flashcards: string | null;
  quiz: string | null;
  guide: (guideId: string) => string | null;
  /** A note in the Notetaker, while it is shown (`hide_notetaker`); optional for callers that never show a note. */
  notes?: (noteId: string) => string | null;
  /** The Library, while it is shown (`hide_library`); optional for callers that never show a material. */
  library?: string | null;
  /** Where a page opened from here comes back to (this session, the course page, the Tutor home). */
  back?: string | null;
};

export function ArtifactView({ a, links, map, word, onStartMaterial, sessionPlan, onAsk }: {
  a: Artifact;
  links: ArtifactLinks;
  map?: React.ReactNode;
  word: (score: number | null) => string;
  onStartMaterial?: (title: string) => void;
  /** Open another artifact in the pane. */
  onOpen: (id: string) => void;
  /** The plan the session belongs to: Today's plan's minutes and goal strip. */
  sessionPlan?: PlanContext | null;
  /** Ask in the current chat (a session's pane only): a study guide's "Ask
   *  tutor" asks here instead of opening a new session. */
  onAsk?: (text: string) => void;
}) {
  switch (a.kind) {
    case "plan": return <PlanView a={a} plan={sessionPlan ?? undefined} />;
    case "summary": return <SummaryView a={a} word={word} />;
    case "map": return map ? <MapView map={map} /> : null;
    case "material": return <MaterialView a={a} libraryHref={links.library ?? null} onStart={onStartMaterial ? () => onStartMaterial(a.title) : undefined} />;
    // keyed on its cards too: a deck a chat just made opens before its cards are read
    case "flashcards": return <FlashcardsView key={`${a.id}:${a.cards.length}`} a={a} href={links.flashcards} />;
    case "notes": return <NotesView a={a} href={links.notes?.(a.noteId) ?? null} />;
    case "guide": return <GuideView key={a.id} a={a} href={links.guide(a.guideId)} onAsk={onAsk} />;
    case "practice": return <PracticeView key={a.id} a={a} quizHref={links.quiz} back={links.back ?? null} />;
    case "mistakes": return <MistakesView a={a} />;
    case "example": return <ExampleView key={a.id} a={a} />;
    case "trace": return <TraceView key={a.id} a={a} />;
    case "diagram": return <DiagramView key={a.id} a={a} />;
    case "sheet": return <SheetView a={a} />;
  }
}
